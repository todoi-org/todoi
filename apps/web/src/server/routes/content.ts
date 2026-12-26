// Everything that hangs off an item or a project besides lists: labels, assignees, watchers, comments,
// reactions, relations, saved views, the activity log and the Inbox's "Mark all read".
import { and, asc, desc, eq, getTableColumns, inArray, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import {
  createCommentSchema,
  createLabelSchema,
  createSavedViewSchema,
  mergeLabelSchema,
  reactSchema,
  restoreLabelSchema,
  relationSchema,
  setAssigneesSchema,
  setItemLabelsSchema,
  setWatchingSchema,
  updateCommentSchema,
  updateLabelSchema,
  updateSavedViewSchema,
} from "../../shared/content";
import type { RelationType } from "../../shared/enums";
import { idSchema } from "../../shared/items";
import { unusedAtVersionSchema } from "../../shared/projects";
import { isProjectMember, readableItemIds } from "../access";
import { maybeViewer, viewerOf } from "../auth";
import { db } from "../db";
import { nextPosition } from "../db/position";
import { activity, attachments, commentReactions, comments, itemAssignees, itemLabels, itemRelations, itemWatchers, items, labels, savedViews, users } from "../db/schema";
import { logActivity, quote, withoutAddresses } from "../services/activity";
import { creationOf } from "../services/itemCreator";
import { deliver, notifyComment, notifyPeople } from "../services/notifications";

import { restoreLabel, takeLabel } from "../services/labels";
import { itemIsLive, itemOf, itemState, takeItems } from "../services/lifecycle";
import { ApiFailure, fail, idParam, validate } from "../errors";

const projectQuery = validate("query", z.object({ projectId: idSchema }));

const INVERSE: Record<RelationType, RelationType> = { blocked_by: "blocks", blocks: "blocked_by", related: "related" };

// ── Labels (per project) ───────────────────────────────────────────────────────
export const labelsRoute = new Hono()
  .get("/", projectQuery, async (c) => {
    const rows = await db.select().from(labels).where(eq(labels.projectId, c.req.valid("query").projectId)).orderBy(asc(labels.position), asc(labels.name));
    return c.json(rows);
  })
  .post("/", validate("json", createLabelSchema), async (c) => {
    const input = c.req.valid("json");
    const position = await nextPosition(db, labels, eq(labels.projectId, input.projectId));
    const [row] = await db
      .insert(labels)
      .values({ ...input, position })
      .returning();
    return c.json(row!, 201);
  })
  .patch("/:id", idParam, validate("json", updateLabelSchema), async (c) => {
    const [row] = await db.update(labels).set(c.req.valid("json")).where(eq(labels.id, c.req.valid("param").id)).returning();
    return row ? c.json(row) : fail(c, 404, "Not found");
  })
  // Merge: every item with this label gets the target instead; the source label disappears. The answer carries what
  // Undo needs: the source as it was, its Items, and the ones that only now have the target.
  .post("/:id/merge", idParam, validate("json", mergeLabelSchema), async (c) => {
    const { id } = c.req.valid("param");
    const { intoLabelId } = c.req.valid("json");
    if (intoLabelId === id) return fail(c, 400, "A label can't be merged into itself");
    const result = await db.transaction(async (tx) => {
      const deleted = await takeLabel(tx, id);
      if (!deleted) return null;
      const had = new Set((await tx.select({ itemId: itemLabels.itemId }).from(itemLabels).where(eq(itemLabels.labelId, intoLabelId))).map((r) => r.itemId));
      if (deleted.itemIds.length) await tx.insert(itemLabels).values(deleted.itemIds.map((itemId) => ({ itemId, labelId: intoLabelId }))).onConflictDoNothing();
      await tx.delete(labels).where(eq(labels.id, id));
      return { moved: deleted.itemIds.length, deleted, added: deleted.itemIds.filter((itemId) => !had.has(itemId)) };
    });
    return result ? c.json(result) : fail(c, 404, "Not found");
  })
  // Answers with the label and its Items, for Undo (POST /restore).
  .delete("/:id", idParam, validate("query", z.object({ unusedAtVersion: unusedAtVersionSchema }).optional()), async (c) => {
    const { id } = c.req.valid("param");
    const unusedAtVersion = c.req.valid("query")?.unusedAtVersion;
    const deleted = await db.transaction(async (tx) => {
      // Lock the label before checking for uses, including those on archived or trashed Items.
      const current = unusedAtVersion === undefined ? undefined : (await tx.select({ version: labels.version }).from(labels).where(eq(labels.id, id)).for("update"))[0];
      const taken = await takeLabel(tx, id);
      if (taken && unusedAtVersion !== undefined && (taken.itemIds.length || String(current?.version) !== unusedAtVersion)) {
        const message = `Kept label ${quote(taken.label.name)} because it is in use or was edited.`;
        throw new ApiFailure(409, message, { unusedAtVersion: message });
      }
      if (taken) await tx.delete(labels).where(eq(labels.id, taken.label.id));
      return taken;
    });
    return deleted ? c.json(deleted) : fail(c, 404, "Not found");
  })
  .post("/restore", validate("json", restoreLabelSchema), async (c) => {
    await restoreLabel(c.req.valid("json"));
    return c.body(null, 204);
  });

/** "Sam", "Sam and Robin", "Sam, Robin and Ana" — no Oxford comma, as the app's copy is written. */
const andList = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// ── On one item ────────────────────────────────────────────────────────────────
export const itemContentRoute = new Hono()
  // Labels, assignees, watchers, comments (with reactions) and relations (both directions) of an item. A related Item
  // says whether it is live, archived or in the Trash: only a live one blocks, as on the cards.
  .get("/:id/details", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const viewer = viewerOf(c);
    const [item] = await db.select().from(items).where(eq(items.id, id));
    if (!item) return fail(c, 404, "Not found");
    const [labelRows, assigneeRows, watcherRows, commentRows, relationRows, subitems, attachmentRows, creation] = await Promise.all([
      db.select({ labelId: itemLabels.labelId }).from(itemLabels).where(eq(itemLabels.itemId, id)),
      db.select({ userId: itemAssignees.userId }).from(itemAssignees).where(eq(itemAssignees.itemId, id)),
      db.select({ userId: itemWatchers.userId }).from(itemWatchers).where(eq(itemWatchers.itemId, id)),
      db.select().from(comments).where(eq(comments.itemId, id)).orderBy(asc(comments.createdAt)),
      db.select().from(itemRelations).where(or(eq(itemRelations.itemId, id), eq(itemRelations.targetId, id))),
      db.select().from(items).where(and(eq(items.parentItemId, id), itemIsLive)).orderBy(asc(items.position)),
      db.select().from(attachments).where(eq(attachments.itemId, id)).orderBy(asc(attachments.createdAt)),
      creationOf(item),
    ]);
    const reactionRows = commentRows.length ? await db.select().from(commentReactions).where(inArray(commentReactions.commentId, commentRows.map((r) => r.id))) : [];
    const relations = relationRows.map((r) => (r.itemId === id ? { type: r.type, itemId: r.targetId } : { type: INVERSE[r.type], itemId: r.itemId }));
    const relatedIds = relations.map((r) => r.itemId);
    const relatedRows = relatedIds.length ? await db.select({ id: items.id, title: items.title, keyNumber: items.keyNumber, listId: items.listId, projectId: items.projectId, status: items.status, done: items.done, state: itemState }).from(items).where(inArray(items.id, relatedIds)) : [];
    // Relations stay within one project, but never describe an item the viewer could not open themselves.
    const readable = await readableItemIds(viewer, relatedRows);
    const related = relatedRows.filter((r) => readable.has(r.id)).map(({ projectId: _projectId, ...r }) => r);
    return c.json({
      labelIds: labelRows.map((r) => r.labelId),
      assigneeIds: assigneeRows.map((r) => r.userId),
      watching: watcherRows.some((r) => r.userId === viewer.userId),
      watcherIds: watcherRows.map((r) => r.userId),
      comments: commentRows.map((cm) => ({ ...cm, reactions: reactionRows.filter((r) => r.commentId === cm.id) })),
      relations: relations.flatMap((r) => {
        const target = related.find((x) => x.id === r.itemId);
        return target ? [{ ...r, item: target }] : [];
      }),
      subitems,
      attachments: attachmentRows,
      creation,
    });
  })
  .put("/:id/labels", idParam, validate("json", setItemLabelsSchema), async (c) => {
    const { id } = c.req.valid("param");
    const { labelIds } = c.req.valid("json");
    await db.transaction(async (tx) => {
      await takeItems(tx, eq(items.id, id));
      await tx.delete(itemLabels).where(eq(itemLabels.itemId, id));
      if (labelIds.length) await tx.insert(itemLabels).values(labelIds.map((labelId) => ({ itemId: id, labelId })));
    });
    return c.json({ labelIds });
  })
  .put("/:id/assignees", idParam, validate("json", setAssigneesSchema), async (c) => {
    const { id } = c.req.valid("param");
    const { userIds } = c.req.valid("json");
    const before = await db.transaction(async (tx) => {
      await takeItems(tx, eq(items.id, id));
      const prior = (await tx.delete(itemAssignees).where(eq(itemAssignees.itemId, id)).returning({ userId: itemAssignees.userId })).map((a) => a.userId);
      if (userIds.length) await tx.insert(itemAssignees).values(userIds.map((userId) => ({ itemId: id, userId })));
      // One line per change of the assignees: "assigned “X” to Sam", "unassigned Robin from “X”"
      const gained = userIds.filter((u) => !prior.includes(u)), lost = prior.filter((u) => !userIds.includes(u));
      if (gained.length || lost.length) {
        const [it] = await tx.select({ projectId: items.projectId, title: items.title, keyNumber: items.keyNumber }).from(items).where(eq(items.id, id));
        const named = new Map((await tx.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...gained, ...lost]))).map((u) => [u.id, u.name]));
        const names = (ids: string[]) => andList(ids.map((u) => named.get(u) ?? "someone"));
        const text = [gained.length ? `assigned ${quote(it?.title ?? "")} to ${names(gained)}` : "", lost.length ? `unassigned ${names(lost)}${gained.length ? "" : ` from ${quote(it?.title ?? "")}`}` : ""].filter(Boolean).join(" and ");
        if (it) await logActivity(tx, { projectId: it.projectId, actorId: viewerOf(c).userId, type: "item", text, itemId: id, itemKey: it.keyNumber != null ? String(it.keyNumber) : null });
      }
      return prior;
    });
    // Only people newly assigned hear about it.
    const added = userIds.filter((u) => !before.includes(u));
    const [item] = added.length ? await db.select().from(items).where(eq(items.id, id)) : [];
    if (item) await deliver(notifyPeople("assignment", added, viewerOf(c), item));
    return c.json({ userIds });
  })
  .put("/:id/watch", idParam, validate("json", setWatchingSchema), async (c) => {
    const { id } = c.req.valid("param");
    const viewer = viewerOf(c);
    const { watching } = c.req.valid("json");
    await db.transaction(async (tx) => {
      await takeItems(tx, eq(items.id, id));
      if (watching) await tx.insert(itemWatchers).values({ itemId: id, userId: viewer.userId }).onConflictDoNothing();
      else await tx.delete(itemWatchers).where(and(eq(itemWatchers.itemId, id), eq(itemWatchers.userId, viewer.userId)));
    });
    return c.json({ watching });
  })
  .post("/:id/comments", idParam, validate("json", createCommentSchema), async (c) => {
    const { id } = c.req.valid("param");
    const viewer = viewerOf(c);
    const [item] = await db.select().from(items).where(eq(items.id, id));
    if (!item) return fail(c, 404, "Not found");
    // The client keeps one id per draft, so a retry after a lost response updates instead of duplicating.
    const [row] = await db
      .insert(comments)
      .values({ ...c.req.valid("json"), itemId: id, authorId: viewer.userId })
      .onConflictDoUpdate({ target: comments.id, set: { body: sql`excluded.body` }, setWhere: and(eq(comments.itemId, id), eq(comments.authorId, viewer.userId)) })
      .returning({ ...getTableColumns(comments), inserted: sql<boolean>`(xmax = 0)` });
    if (!row) return fail(c, 409, "That Comment id is already in use");
    const { inserted, ...comment } = row;
    if (inserted) {
      await logActivity(db, { projectId: item.projectId, actorId: viewer.userId, type: "comment", text: `commented on ${quote(item.title)}`, itemId: id });
      await deliver(notifyComment(viewer, item, comment.body));
    }
    return c.json({ ...comment, reactions: [] }, 201);
  })
  .post("/:id/relations", idParam, validate("json", relationSchema), async (c) => {
    const { id } = c.req.valid("param");
    const { targetId, type } = c.req.valid("json");
    if (targetId === id) return fail(c, 400, "An Item cannot relate to itself");
    // Stored once: "blocks" is written as the target's "blocked_by".
    const stored = type === "blocks" ? { itemId: targetId, targetId: id, type: "blocked_by" as const } : { itemId: id, targetId, type };
    await db.transaction(async (tx) => {
      await takeItems(tx, inArray(items.id, [id, targetId]));
      await tx.insert(itemRelations).values(stored).onConflictDoNothing();
    });
    return c.json({ targetId, type }, 201);
  })
  .delete("/:id/relations", idParam, validate("json", relationSchema), async (c) => {
    const { id } = c.req.valid("param");
    const { targetId, type } = c.req.valid("json");
    const stored = type === "blocks" ? { itemId: targetId, targetId: id, type: "blocked_by" as const } : { itemId: id, targetId, type };
    await db.transaction(async (tx) => {
      await takeItems(tx, inArray(items.id, [id, targetId]));
      await tx.delete(itemRelations).where(and(eq(itemRelations.itemId, stored.itemId), eq(itemRelations.targetId, stored.targetId), eq(itemRelations.type, stored.type)));
    });
    return c.body(null, 204);
  });

// ── Comments ───────────────────────────────────────────────────────────────────
export const commentsRoute = new Hono()
  .patch("/:id", idParam, validate("json", updateCommentSchema), async (c) => {
    const { id } = c.req.valid("param");
    const [row] = await db.transaction(async (tx) => {
      await takeItems(tx, itemOf(comments, id));
      return tx.update(comments).set({ body: c.req.valid("json").body, editedAt: new Date() }).where(eq(comments.id, id)).returning();
    });
    return row ? c.json(row) : fail(c, 404, "Not found");
  })
  .delete("/:id", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const [row] = await db.transaction(async (tx) => {
      await takeItems(tx, itemOf(comments, id));
      return tx.delete(comments).where(eq(comments.id, id)).returning({ id: comments.id });
    });
    return row ? c.body(null, 204) : fail(c, 404, "Not found");
  })
  // Toggle the caller's reaction.
  .post("/:id/reactions", idParam, validate("json", reactSchema), async (c) => {
    const { id } = c.req.valid("param");
    const { emoji } = c.req.valid("json");
    const viewer = viewerOf(c);
    const where = and(eq(commentReactions.commentId, id), eq(commentReactions.userId, viewer.userId), eq(commentReactions.emoji, emoji));
    const reacted = await db.transaction(async (tx) => {
      await takeItems(tx, itemOf(comments, id));
      const [existing] = await tx.select().from(commentReactions).where(where);
      if (existing) await tx.delete(commentReactions).where(where);
      else await tx.insert(commentReactions).values({ commentId: id, userId: viewer.userId, emoji });
      return !existing;
    });
    return c.json({ emoji, reacted });
  });

// ── Saved views ────────────────────────────────────────────────────────────────
export const savedViewsRoute = new Hono()
  // Shared views plus the caller's own.
  .get("/", projectQuery, async (c) => {
    const viewer = viewerOf(c);
    const rows = await db
      .select()
      .from(savedViews)
      .where(and(eq(savedViews.projectId, c.req.valid("query").projectId), or(eq(savedViews.shared, true), eq(savedViews.ownerId, viewer.userId))))
      .orderBy(asc(savedViews.position), asc(savedViews.createdAt));
    return c.json(rows);
  })
  .post("/", validate("json", createSavedViewSchema), async (c) => {
    const viewer = viewerOf(c);
    const input = c.req.valid("json");
    const position = await nextPosition(db, savedViews, eq(savedViews.projectId, input.projectId));
    const [row] = await db
      .insert(savedViews)
      .values({ ...input, shared: input.shared ?? false, ownerId: viewer.userId, position })
      .returning();
    return c.json(row!, 201);
  })
  .patch("/:id", idParam, validate("json", updateSavedViewSchema), async (c) => {
    const [row] = await db.update(savedViews).set(c.req.valid("json")).where(eq(savedViews.id, c.req.valid("param").id)).returning();
    return row ? c.json(row) : fail(c, 404, "Not found");
  })
  .delete("/:id", idParam, async (c) => {
    const [row] = await db.delete(savedViews).where(eq(savedViews.id, c.req.valid("param").id)).returning({ id: savedViews.id });
    return row ? c.body(null, 204) : fail(c, 404, "Not found");
  });

// ── Activity (read) ────────────────────────────────────────────────────────────
export const activityRoute = new Hono().get("/", validate("query", z.object({ projectId: idSchema, limit: z.coerce.number().int().min(1).max(200).default(60) })), async (c) => {
  const { projectId, limit } = c.req.valid("query");
  const member = await isProjectMember(maybeViewer(c), projectId);
  const rows = await db
    .select({ entry: activity, actor: { id: users.id, name: users.name, nickname: users.nickname, avatarColor: users.avatarColor, image: users.image } })
    .from(activity)
    .leftJoin(users, eq(users.id, activity.actorId))
    .where(eq(activity.projectId, projectId))
    .orderBy(desc(activity.createdAt))
    .limit(limit);
  return c.json(rows.map((r) => ({ ...r.entry, text: member || r.entry.type !== "member" ? r.entry.text : withoutAddresses(r.entry.text), actor: r.actor })));
});

// ── Inbox ──────────────────────────────────────────────────────────────────────
export const inboxRoute = new Hono()
  .get("/unread", async (c) => {
    const viewer = viewerOf(c);
    const n = (await db.select({ n: sql<number>`count(*)::int` }).from(items).where(and(eq(items.listId, viewer.inboxListId), eq(items.unread, true), itemIsLive)))[0]?.n ?? 0;
    return c.json({ unread: n });
  })
  .post("/mark-all-read", async (c) => {
    const viewer = viewerOf(c);
    const rows = await db
      .update(items)
      .set({ unread: false })
      .where(and(eq(items.listId, viewer.inboxListId), eq(items.unread, true)))
      .returning({ id: items.id });
    return c.json({ marked: rows.length });
  });
