import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import { idSchema } from "../../shared/items";
import { isProjectSlug } from "../../shared/projectLinks";
import { importProjectSchema } from "../../shared/import";
import { newListRole } from "../../shared/item-status";
import { createGroupSchema, createListSchema, createProjectSchema, deleteListQuerySchema, memberRoleSchema, moveProjectGroupSchema, reorderListsSchema, restoreListSchema, updateGroupSchema, updateListSchema, updateProjectSchema } from "../../shared/projects";
import { grantReachesPersonal, isProjectMember, withinGrant } from "../access";
import { viaV1 } from "../apiV1";
import { maybeViewer, viewerOf } from "../auth";
import { db } from "../db";
import { env } from "../env";
import { readProjectFile } from "../services/projectDoc";
import { nextPosition } from "../db/position";
import { groups, items, lists, members, projects, trashedLists, users } from "../db/schema";
import { importDocument } from "../services/importDocument";
import { itemIdByKey } from "../services/itemKeys";
import { createProject, deleteList, importProject, listsWithCounts, memberProjectIds, moveProjectToGroup, reorderLists, restoreList, updateList } from "../services/projects";
import { changeMembership } from "../services/members";
import { destroyTrashedList, restoreTrashedList } from "../services/trashedLists";

import { deleteGroup, destroyItem, destroyProject, itemContainersLive, itemIsLive, restoreGroup, restoreProject, setProjectLifecycle } from "../services/lifecycle";
import { fail, idParam, validate } from "../errors";

const liveGroups = and(isNull(groups.archivedAt), isNull(groups.deletedAt));
const liveProjects = and(isNull(projects.archivedAt), isNull(projects.deletedAt));

export const groupsRoute = new Hono()
  // The sidebar: every live group with its live projects.
  .get("/", async (c) => {
    const viewer = viewerOf(c);
    // The viewer's role per project: the client offers a move to another group only where the API allows it
    const roles = new Map((await db.select({ projectId: members.projectId, role: members.role }).from(members).where(eq(members.userId, viewer.userId))).map((m) => [m.projectId, m.role]));
    // A token limited to some projects sees only those, in their groups (access.ts).
    const mine = withinGrant(viewer, [...roles.keys()]);
    const ps = mine.length ? await db.select().from(projects).where(and(liveProjects, inArray(projects.id, mine))).orderBy(asc(projects.position), asc(projects.createdAt)) : [];
    const groupIds = [...new Set(ps.map((p) => p.groupId))];
    const gs = await db.select().from(groups).where(and(liveGroups, or(grantReachesPersonal(viewer) ? eq(groups.ownerId, viewer.userId) : undefined, groupIds.length ? inArray(groups.id, groupIds) : undefined))).orderBy(asc(groups.position), asc(groups.createdAt));
    const [counts, owners] = await Promise.all([
      db
        .select({ projectId: items.projectId, items: sql<number>`count(*)::int`, done: sql<number>`count(*) filter (where ${items.done})::int` })
        .from(items)
        .where(and(inArray(items.projectId, mine), isNull(items.parentItemId), itemIsLive))
        .groupBy(items.projectId),
      db.select({ projectId: members.projectId, name: users.name, avatarColor: users.avatarColor, image: users.image }).from(members).innerJoin(users, eq(users.id, members.userId)).where(and(inArray(members.projectId, mine), eq(members.role, "owner"))),
    ]);
    const stat = (id: string) => {
      const count = counts.find((x) => x.projectId === id);
      const lead = owners.find((o) => o.projectId === id);
      // The lead's color and picture, as the members list has them, are for the app's own avatars: API v1 gives the name.
      const picture = viaV1(c) ? undefined : { leadAvatarColor: lead?.avatarColor ?? null, leadImage: lead?.image ?? null };
      return { itemCount: count?.items ?? 0, doneCount: count?.done ?? 0, lead: lead?.name ?? null, ...picture };
    };
    return c.json(gs.map((g) => ({ ...g, projects: ps.filter((p) => p.groupId === g.id).map((p) => ({ ...p, ...stat(p.id), role: roles.get(p.id)! })) })));
  })
  .post("/", validate("json", createGroupSchema), async (c) => {
    const viewer = viewerOf(c);
    const position = await nextPosition(db, groups, eq(groups.ownerId, viewer.userId));
    const [row] = await db
      .insert(groups)
      .values({ ...c.req.valid("json"), ownerId: viewer.userId, position })
      .returning();
    return c.json(row!, 201);
  })
  .patch("/:id", idParam, validate("json", updateGroupSchema), async (c) => {
    const [row] = await db.update(groups).set(c.req.valid("json")).where(eq(groups.id, c.req.valid("param").id)).returning();
    return row ? c.json(row) : fail(c, 404, "Not found");
  })
  // ?withProjects=true: its live projects go to the Trash with it (the viewer's own only); without it a group that still
  // has some is refused (409). The answer lists the projects it took, for Undo (POST /:id/restore).
  .delete("/:id", idParam, validate("query", z.object({ withProjects: z.enum(["true"]).optional() })), async (c) => {
    const result = await deleteGroup(c.req.valid("param").id, viewerOf(c).userId, !!c.req.valid("query").withProjects);
    return result.ok ? c.json({ projectIds: result.projectIds }) : fail(c, result.status, result.message);
  })
  .post("/:id/restore", idParam, validate("json", z.object({ projectIds: z.array(idSchema).max(1000).default([]) })), async (c) => {
    const row = await restoreGroup(c.req.valid("param").id, viewerOf(c).userId, c.req.valid("json").projectIds);
    return row ? c.body(null, 204) : fail(c, 404, "Not found");
  });

export const projectsRoute = new Hono()
  // Whose link this is: the project behind the short id in /epd5vjxy38 (access.ts checks it may be read).
  .get("/", validate("query", z.object({ slug: z.string().refine(isProjectSlug, "Not a Project link") })), async (c) => {
    const [project] = await db.select({ id: projects.id, slug: projects.slug }).from(projects).where(eq(projects.slug, c.req.valid("query").slug));
    return project ? c.json(project) : fail(c, 404, "Not found");
  })
  // The item a link names by key (?item=MP-102) when it is not among the project's live items: archived, in the
  // Trash, moved to another project of the group (where it keeps its number), or an old key: the Item, or this
  // Project, moved from another group (services/itemKeys.ts). Only the id; reading it is checked there.
  .get("/:id/items/:key", validate("param", z.object({ id: idSchema, key: z.string().max(40) })), async (c) => {
    const { id, key } = c.req.valid("param");
    const found = await itemIdByKey(id, key);
    return found ? c.json({ id: found }) : fail(c, 404, "This Item doesn't exist");
  })
  // The whole Project as a project file holds it, for the Export menu's downloads (file
  // ids, Comments, hidden Lists and done Items), read at one moment without writing anything, uploaded files as links
  // back here. A selection (a view, an Item) is picked from it by row id.
  .get("/:id/document", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const [project] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, id), liveProjects));
    if (!project) return fail(c, 404, "Not found");
    const attachmentLink = (a: { id: string }) => new URL(`/api/attachments/${a.id}/file`, env.APP_URL).href;
    return c.json(await db.transaction((tx) => readProjectFile(tx, id, { attachmentLink }), { isolationLevel: "repeatable read", accessMode: "read only" }));
  })
  .get("/:id", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const [project] = await db.select().from(projects).where(eq(projects.id, id));
    if (!project) return fail(c, 404, "Not found");
    const [group] = await db.select().from(groups).where(eq(groups.id, project.groupId));
    const ls = await listsWithCounts(id);
    const ms = await db
      .select({ projectId: members.projectId, userId: members.userId, role: members.role, createdAt: members.createdAt, name: users.name, email: users.email, nickname: users.nickname, avatarColor: users.avatarColor, image: users.image, isAnonymous: users.isAnonymous })
      .from(members)
      .innerJoin(users, eq(users.id, members.userId))
      .where(eq(members.projectId, id))
      // By name, so the pickers and the members list read the same on every load.
      .orderBy(asc(sql`lower(${users.name})`), asc(users.id));
    // Members' email addresses are for the other members; a Shared or Public Project's other readers get names only.
    const member = await isProjectMember(maybeViewer(c), id);
    const [archived] = await db.select({ n: sql<number>`count(*)::int` }).from(items).where(and(eq(items.projectId, id), isNotNull(items.archivedAt), isNull(items.deletedAt), itemContainersLive));
    return c.json({ ...project, keyPrefix: group?.keyPrefix ?? "", groupName: group?.name ?? "", lists: ls.map((r) => ({ ...r.list, count: r.count, archived: r.archived })), members: ms.map((m) => ({ ...m, email: member ? m.email : undefined })), archivedCount: archived?.n ?? 0 });
  })
  .post("/", validate("json", createProjectSchema), async (c) => {
    const viewer = viewerOf(c);
    const result = await createProject(c.req.valid("json"), viewer.userId);
    return c.json(result, 201);
  })
  // A reviewed import becomes a project in one transaction: a plan (Trello, CSV, older Markdown), or a todoi or
  // Embridge file's document.
  // Its size is capped in app.ts, before workspace access reads the body.
  .post("/import", validate("json", importProjectSchema), async (c) => {
    const viewer = viewerOf(c);
    const { doc, plan, ...input } = c.req.valid("json");
    const result = doc ? await importDocument({ ...input, doc }, viewer.userId) : await importProject({ ...input, plan: plan! }, viewer.userId);
    return c.json(result, 201);
  })
  .patch("/:id", idParam, validate("json", updateProjectSchema), async (c) => {
    const [row] = await db.update(projects).set(c.req.valid("json")).where(eq(projects.id, c.req.valid("param").id)).returning();
    return row ? c.json(row) : fail(c, 404, "Not found");
  })
  // Another group: owner of the project and of the destination group (access.ts); every item key is reissued there
  .post("/:id/group", idParam, validate("json", moveProjectGroupSchema), async (c) => {
    const { groupId, keys } = c.req.valid("json");
    const result = await moveProjectToGroup(c.req.valid("param").id, groupId, keys);
    return result ? c.json(result) : fail(c, 404, "Not found");
  })
  .post("/:id/archive", idParam, async (c) => {
    const row = await setProjectLifecycle(c.req.valid("param").id, { archived: true });
    return row ? c.json(row) : fail(c, 404, "Not found");
  })
  .post("/:id/restore", idParam, async (c) => {
    const row = await restoreProject(c.req.valid("param").id);
    return row ? c.json(row) : fail(c, 404, "Not found");
  })
  .delete("/:id", idParam, async (c) => {
    const row = await setProjectLifecycle(c.req.valid("param").id, { deleted: true });
    return row ? c.body(null, 204) : fail(c, 404, "Not found");
  });

const roleBody = validate("json", z.object({ role: memberRoleSchema }));
export const membersRoute = new Hono()
  .post("/:id/ownership", idParam, validate("json", z.object({ userId: z.string().min(1) })), async (c) => {
    await changeMembership(c.req.valid("param").id, viewerOf(c).userId, { kind: "transfer", userId: c.req.valid("json").userId });
    return c.body(null, 204);
  })
  .put("/:id/members/:userId", validate("param", z.object({ id: idSchema, userId: z.string().min(1) })), roleBody, async (c) => {
    const { id, userId } = c.req.valid("param");
    const { role } = c.req.valid("json");
    if (role === "owner") return fail(c, 400, "Use Transfer ownership to choose a new owner");
    await changeMembership(id, viewerOf(c).userId, { kind: "set", userId, role });
    return c.json({ projectId: id, userId, role });
  })
  .delete("/:id/members/:userId", validate("param", z.object({ id: idSchema, userId: z.string().min(1) })), async (c) => {
    const { id, userId } = c.req.valid("param");
    await changeMembership(id, viewerOf(c).userId, { kind: "remove", userId });
    return c.body(null, 204);
  });

/** Archived and trashed projects and items, and Lists in the Trash, account-wide or for one project. */
export const archiveRoute = new Hono()
  .get("/", validate("query", z.object({ projectId: idSchema.optional() })), async (c) => {
    const { projectId } = c.req.valid("query");
    const viewer = viewerOf(c);
    const mine = await memberProjectIds(viewer.userId);
    const removed = or(isNotNull(items.archivedAt), isNotNull(items.deletedAt));
    const its = await db
      // An Item whose List is in the Trash names that List, where Restore puts it back.
      .select({ item: items, listName: sql<string | null>`coalesce(${trashedLists.name}, ${lists.name})`, projectName: projects.name, keyPrefix: groups.keyPrefix })
      .from(items)
      .leftJoin(lists, eq(lists.id, items.listId))
      .leftJoin(trashedLists, eq(trashedLists.id, items.trashedListId))
      .leftJoin(projects, eq(projects.id, items.projectId))
      .leftJoin(groups, eq(groups.id, projects.groupId))
      .where(and(removed, itemContainersLive, projectId ? and(inArray(items.projectId, mine), eq(items.projectId, projectId)) : or(inArray(items.projectId, mine), eq(items.listId, viewer.inboxListId))))
      .orderBy(desc(items.updatedAt));
    const ps = projectId
      ? []
      : await db
          .select({ project: projects, groupName: groups.name })
          .from(projects)
          .leftJoin(groups, eq(groups.id, projects.groupId))
          .where(and(inArray(projects.id, mine), or(isNotNull(projects.archivedAt), isNotNull(projects.deletedAt))))
          .orderBy(desc(projects.updatedAt));
    // Lists in the Trash, with the Items that went there with them and are still there: the ones Restore brings back.
    const ls = mine.length
      ? await db
          .select({ list: trashedLists, projectName: projects.name, itemIds: sql<string[]>`coalesce(array_agg(${items.id}) filter (where ${items.id} is not null), '{}')` })
          .from(trashedLists)
          .innerJoin(projects, eq(projects.id, trashedLists.projectId))
          .leftJoin(items, and(eq(items.trashedListId, trashedLists.id), isNull(items.parentItemId), isNotNull(items.deletedAt)))
          .where(and(inArray(trashedLists.projectId, projectId ? [projectId].filter((id) => mine.includes(id)) : mine), isNull(projects.archivedAt), isNull(projects.deletedAt)))
          .groupBy(trashedLists.id, projects.name)
          .orderBy(desc(trashedLists.deletedAt))
      : [];
    return c.json({
      items: its.map((r) => ({ ...r.item, listName: r.listName, projectName: r.projectName, keyPrefix: r.keyPrefix })),
      projects: ps.map((r) => ({ ...r.project, groupName: r.groupName })),
      lists: ls.map(({ list: { snapshot, ...l }, projectName, itemIds: all }) => {
        const itemIds = all.filter((id) => snapshot.trashed.includes(id));
        // trashCount: every Item of this List still in the Trash, the ones Delete forever removes with it.
        return { ...l, ...snapshot.list, name: l.name, projectName, itemIds, itemCount: itemIds.length, trashCount: all.length };
      }),
    });
  })
  // Restore a List from the Trash, with the Items that went there with it; the answer is the List and those Items.
  .post("/lists/:id/restore", idParam, async (c) => {
    const result = await restoreTrashedList(c.req.valid("param").id, viewerOf(c).userId);
    if (!result.ok) return fail(c, result.status, result.message);
    const back = result.restored.length ? await db.select().from(items).where(or(inArray(items.id, result.restored), inArray(items.parentItemId, result.restored))) : [];
    return c.json({ list: result.list, items: back });
  })
  .delete("/lists/:id", idParam, async (c) => {
    return (await destroyTrashedList(c.req.valid("param").id)) ? c.body(null, 204) : fail(c, 404, "Not found");
  })
  // Delete forever: an item row or a project with everything in it.
  .delete("/items/:id", idParam, async (c) => {
    await destroyItem(c.req.valid("param").id);
    return c.body(null, 204);
  })
  .delete("/projects/:id", idParam, async (c) => {
    await destroyProject(c.req.valid("param").id);
    return c.body(null, 204);
  });

export const listsRoute = new Hono()
  .post("/", validate("json", createListSchema), async (c) => {
    const input = c.req.valid("json");
    const position = await nextPosition(db, lists, eq(lists.projectId, input.projectId));
    const [row] = await db
      .insert(lists)
      // No role given: the one the name reads as ("Done" is linked to Done from the start).
      .values({ ...input, ...newListRole(input.name, input.statusRole), position })
      .returning();
    return c.json(row!, 201);
  })
  .patch("/:id", idParam, validate("json", updateListSchema), async (c) => {
    const result = await updateList(c.req.valid("param").id, c.req.valid("json"));
    return result ? c.json(result) : fail(c, 404, "Not found");
  })
  // A list with items says where they go (?itemsTo= another list, or ?withItems=true: the Trash); the answer is what
  // the list was, for Undo (POST /restore).
  .delete("/:id", idParam, validate("query", deleteListQuerySchema), async (c) => {
    const { itemsTo, withItems, unusedAtVersion } = c.req.valid("query");
    const result = await deleteList(c.req.valid("param").id, viewerOf(c).userId, { itemsTo, withItems: !!withItems, unusedAtVersion });
    return result.ok ? c.json({ ...result.deleted, ...result.report }) : fail(c, result.status, result.message, { fields: result.fields });
  })
  // The project's lists in a new order (a drag on the Board, ⋯ › Move left / right); answers with the order it kept
  .post("/order", validate("json", reorderListsSchema), async (c) => {
    const { projectId, ids } = c.req.valid("json");
    const result = await reorderLists(projectId, ids);
    return result.ok ? c.json({ ids: result.ids }) : fail(c, result.status, result.message);
  })
  .post("/restore", validate("json", restoreListSchema), async (c) => {
    const result = await restoreList(c.req.valid("json"), viewerOf(c).userId);
    return result.ok ? c.body(null, 204) : fail(c, result.status, result.message);
  });
