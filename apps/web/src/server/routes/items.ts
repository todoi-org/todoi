import { and, asc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import { createItemSchema, duplicateItemSchema, idSchema, isoDateSchema, moveItemSchema, updateItemSchema } from "../../shared/items";
import { viewerOf } from "../auth";
import { db } from "../db";
import { nextPosition } from "../db/position";
import { groups, itemAssignees, itemLabels, items, labels, lists, members, projects } from "../db/schema";
import { initialStatus } from "../../shared/completion";
import { duplicateItem, moveItem, placeAmongSiblings, takeLists, updateItem, withRelations } from "../services/items";
import { logActivity, quote } from "../services/activity";
import { itemContainersLive, itemIsLive, setItemLifecycle, undoCreate } from "../services/lifecycle";
import { issueKeyNumber } from "../services/projects";
import { deliver, notifyPeople } from "../services/notifications";
import { fail, idParam, validate } from "../errors";

const listQuery = validate(
  "query",
  z.object({
    listId: idSchema.optional(),
    projectId: idSchema.optional(),
    /** Open Items assigned to this person ("me", a user id) or to no one ("none") */
    assignee: z.string().min(1).max(64).optional(),
    /** Open Items due on or before this day */
    dueBy: isoDateSchema.optional(),
  }),
);

/** Neither done nor canceled */
const isOpen = and(eq(items.done, false), sql`${items.status} is distinct from 'CANCELED'`);

export const itemsRoute = new Hono()
  // GET /api/items?listId= | ?projectId= — defaults to the caller's Inbox. With assignee or dueBy, only open Items, and
  // with neither a List nor a Project, across every Project the caller is a member of (that a token reaches) and the
  // Inbox: "what's on my plate" (API v1).
  .get("/", listQuery, async (c) => {
    const { listId, projectId, assignee, dueBy } = c.req.valid("query");
    const filtered = assignee !== undefined || dueBy !== undefined;
    const across = filtered && !projectId && !listId;
    // Public Projects are read without a session, so the viewer is asked for only where the reply depends on them
    if (!filtered) {
      const scope = projectId ? eq(items.projectId, projectId) : eq(items.listId, listId ?? viewerOf(c).inboxListId);
      return c.json(await withRelations(await db.select().from(items).where(and(scope, itemIsLive)).orderBy(asc(items.position), asc(items.createdAt))));
    }
    const viewer = viewerOf(c);
    const person = assignee === "me" ? viewer.userId : assignee;
    const mine = db.select({ id: members.projectId }).from(members).where(eq(members.userId, viewer.userId));
    const reach = viewer.grant?.projectIds;
    const scope = across
      ? or(and(inArray(items.projectId, mine), reach ? inArray(items.projectId, reach.length ? reach : [""]) : undefined), !reach && (person === undefined || person === viewer.userId) ? eq(items.listId, viewer.inboxListId) : undefined)
      : projectId ? eq(items.projectId, projectId) : eq(items.listId, listId ?? viewer.inboxListId);
    const assigned = person === "none"
      ? sql`not exists (select 1 from ${itemAssignees} where ${itemAssignees.itemId} = ${items.id})`
      : person !== undefined
        ? across && person === viewer.userId
          ? or(eq(items.listId, viewer.inboxListId), sql`exists (select 1 from ${itemAssignees} where ${itemAssignees.itemId} = ${items.id} and ${itemAssignees.userId} = ${person})`)
          : sql`exists (select 1 from ${itemAssignees} where ${itemAssignees.itemId} = ${items.id} and ${itemAssignees.userId} = ${person})`
        : undefined;
    const rows = await db
      .select()
      .from(items)
      .where(and(scope, itemIsLive, isOpen, assigned, dueBy ? lte(items.dueDate, dueBy) : undefined))
      .orderBy(...(across ? [asc(items.dueDate), asc(items.createdAt)] : [asc(items.position), asc(items.createdAt)]))
      .limit(across ? 500 : 100_000);
    return c.json(await withRelations(rows));
  })
  // One item by id, whatever its state: an overlay link can say the item is archived, in the Trash, inside
  // an archived project or parent, or now lives elsewhere — instead of showing nothing.
  .get("/:id", idParam, async (c) => {
    const [row] = await db
      .select({ item: items, live: sql<boolean>`${itemContainersLive}`, projectName: projects.name, projectSlug: projects.slug, keyPrefix: groups.keyPrefix })
      .from(items)
      .leftJoin(projects, eq(projects.id, items.projectId))
      .leftJoin(groups, eq(groups.id, projects.groupId))
      .where(eq(items.id, c.req.valid("param").id));
    if (!row) return fail(c, 404, "This Item doesn't exist");
    const { item } = row;
    const state = item.deletedAt ? "deleted" : item.archivedAt ? "archived" : row.live ? "live" : "container";
    const [current] = await withRelations([item]);
    return c.json({ ...current!, projectName: row.projectName, projectSlug: row.projectSlug, keyPrefix: row.keyPrefix, state } as const);
  })
  .post("/", validate("json", createItemSchema), async (c) => {
    const viewer = viewerOf(c);
    const input = c.req.valid("json");
    const listId = input.listId ?? viewer.inboxListId;
    const [list] = await db.select().from(lists).where(eq(lists.id, listId));
    if (!list) return fail(c, 404, "List not found");
    const { labelIds: given = [], newLabels = [], assigneeIds = [], position: where = "bottom", ...fields } = input;
    const labelIds = [...given];
    // Created in a Done list (or as Done) means done, by the same rule as every other path.
    const state = initialStatus(fields.status === undefined ? (list.statusRole ?? null) : fields.status);
    const row = await db.transaction(async (tx) => {
      // Additions to one list take turns, so simultaneous ones each get their own place.
      await takeLists(tx, [listId]);
      const placed: { position?: number } = {};
      if (fields.parentItemId) placed.position = await nextPosition(tx, items, eq(items.listId, listId));
      else await placeAmongSiblings(tx, fields.id, listId, where === "top" ? 0 : undefined, placed);
      // Items in a project get a key from the group's counter at once; Inbox items get one when filed.
      let keyNumber: number | null = null;
      if (list.projectId) {
        const [project] = await tx.select({ groupId: projects.groupId }).from(projects).where(eq(projects.id, list.projectId));
        if (project) keyNumber = await issueKeyNumber(tx, project.groupId);
      }
      const [created] = await tx
        .insert(items)
        .values({ ...fields, ...state, listId, projectId: list.projectId, keyNumber, position: placed.position!, createdBy: viewer.userId })
        .returning();
      // Labels named in the same request: one the Project already has, in any case, is used; a new one is made. So an
      // Item never fails, or waits, on a label made beside it (quick add's unknown #name).
      if (list.projectId) for (const nl of newLabels) {
        const named = and(eq(labels.projectId, list.projectId), sql`lower(${labels.name}) = lower(${nl.name})`);
        let [found] = await tx.select({ id: labels.id }).from(labels).where(named);
        if (!found) {
          await tx.insert(labels).values({ id: nl.id, projectId: list.projectId, name: nl.name, color: nl.color, position: await nextPosition(tx, labels, eq(labels.projectId, list.projectId)) }).onConflictDoNothing();
          [found] = await tx.select({ id: labels.id }).from(labels).where(named);
        }
        if (found && !labelIds.includes(found.id)) labelIds.push(found.id);
      }
      if (labelIds.length) await tx.insert(itemLabels).values(labelIds.map((labelId) => ({ itemId: created!.id, labelId }))).onConflictDoNothing();
      if (assigneeIds.length) await tx.insert(itemAssignees).values(assigneeIds.map((userId) => ({ itemId: created!.id, userId }))).onConflictDoNothing();
      await logActivity(tx, { projectId: list.projectId, actorId: viewer.userId, type: "item", text: `added ${quote(created!.title)} to ${list.name}`, itemId: created!.id, itemKey: keyNumber != null ? String(keyNumber) : null });
      return created!;
    });
    if (assigneeIds.length) await deliver(notifyPeople("assignment", assigneeIds, viewer, row));
    const [current] = await db.select().from(items).where(eq(items.id, row.id));
    return c.json({ ...(current ?? row), labelIds, assigneeIds, attachmentCount: 0 }, 201);
  })
  .patch("/:id", idParam, validate("json", updateItemSchema), async (c) => {
    const { id } = c.req.valid("param");
    const { done, status, ifDue, retickSubitems, archived, deleted, parentItemId, creator, links, ...rest } = c.req.valid("json");
    const changes: Partial<typeof items.$inferSelect> = { ...rest };
    if (parentItemId !== undefined) {
      // A subitem lives in its parent's list; promoting keeps the list it is in.
      changes.parentItemId = parentItemId;
      if (parentItemId) {
        // Items hold subitems, subitems hold nothing: an item with subitems, or a subitem as the parent, would nest a third level.
        if (parentItemId === id) return fail(c, 400, "An Item can't be its own Subitem");
        const [parent] = await db.select({ listId: items.listId, projectId: items.projectId, parentItemId: items.parentItemId }).from(items).where(eq(items.id, parentItemId));
        if (!parent) return fail(c, 404, "Not found");
        if (parent.parentItemId) return fail(c, 409, "A Subitem can't hold Subitems. Pick a top-level Item.");
        const [child] = await db.select({ id: items.id }).from(items).where(and(eq(items.parentItemId, id), itemIsLive)).limit(1);
        if (child) return fail(c, 409, "This Item has its own Subitems, so it can't become a Subitem. Move or convert them first.");
        changes.listId = parent.listId;
        changes.projectId = parent.projectId;
      }
    }
    const result = await updateItem(id, { done, status, ifDue, retickSubitems }, changes, { archived, deleted }, viewerOf(c).userId, { creator, links });
    if (!result) return fail(c, 404, "Not found");
    // `occurrence`: the recurring occurrence this request completed (and the Subitems it unticked), for the client's toast and Undo.
    const [item] = await withRelations([result.item]);
    return c.json({ ...item!, occurrence: result.occurrence });
  })
  // Move within or across lists; a linked list role updates the Status in the same transaction.
  .post("/:id/move", idParam, validate("json", moveItemSchema), async (c) => {
    const result = await moveItem(c.req.valid("param").id, c.req.valid("json"), viewerOf(c).userId);
    if (!result) return fail(c, 404, "Not found");
    // Canonical relations travel with the acknowledgment so a reload need not await another read.
    const family = await db.select().from(items).where(sql`${items.id} = ${result.item.id} or ${items.parentItemId} = ${result.item.id}`);
    const moved = await withRelations(family);
    return c.json({ ...result, item: moved.find((item) => item.id === result.item.id)!, items: moved });
  })
  // Copy into a list: the copy and its subitems (root first), and what was not carried over.
  .post("/:id/duplicate", idParam, validate("json", duplicateItemSchema), async (c) => {
    // A resent copy id fails on the primary key (409, "That already exists") and changes nothing.
    const result = await duplicateItem(c.req.valid("param").id, c.req.valid("json"), viewerOf(c).userId);
    if (!result) return fail(c, 404, "Not found");
    return c.json({ items: await withRelations(result.items), report: result.report }, 201);
  })
  .delete("/:id", idParam, async (c) => {
    // Delete = move to the Trash (90 days); "Delete forever" is a later, explicit action.
    const row = await setItemLifecycle(c.req.valid("param").id, { deleted: true }, viewerOf(c).userId);
    if (!row) return fail(c, 404, "Not found");
    return c.body(null, 204);
  })
  // The Undo of adding an Item: gone for good with its Log entries while it is still the caller's own, else to the
  // Trash like a delete (services/lifecycle.ts › undoCreate); `purged` says which.
  .delete("/:id/creation", idParam, async (c) => {
    const result = await undoCreate(c.req.valid("param").id, viewerOf(c).userId);
    if (!result) return fail(c, 404, "Not found");
    return c.json(result);
  });
