// Item behaviours that touch more than one column or row, kept out of the route handlers so the
// board, list, bulk and keyboard paths all share them. Spec: DESIGN.md › Lists & Status linking.
import { and, asc, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { linkInfo, linkName, MAX_LINKS_PER_ITEM, TOO_MANY_LINKS } from "../../shared/attachmentLinks";
import type { CreatorWho } from "../../shared/creator";
import { dateRangeIssue, type MoveItemInput, type MoveRestore } from "../../shared/items";
import type { ImagePreview } from "../../shared/uploads";
import { newEmbridgeId } from "../../shared/embridge";
import { STATUS_NAMES } from "../../shared/item-status";
import { same } from "../../shared/projectDoc/normalize";
import { canonicalAttachment, type DocAttachment } from "../../shared/projectDoc/model";
import { db, inRequestTransaction, type Tx } from "../db";
import { nextPosition } from "../db/position";
import { ApiFailure } from "../errors";
import { attachments, comments, groups, itemAssignees, itemLabels, itemRelations, items, itemWatchers, labels, lists, members, projects, users, type Item, type List, type Project } from "../db/schema";
import { applyCompletion, arrivingRole, checkedMoveTarget, retick, statusChange, untickForNext, type Occurrence } from "../../shared/completion";
import { logActivity, logItemEdit, quote } from "./activity";
import { creatorChange } from "./itemCreator";
import { itemContainersLive, itemIsLive, setItemLifecycle } from "./lifecycle";
import { rememberOldKeys } from "./itemKeys";
import { issueKeyNumbers } from "./projects";

/** Attach each item's label and assignee ids (one query each for the whole set), for an Inbox notification the
 * sender's display (name, image, avatar color) so the row can show who it came from, and for an image cover its
 * preview (services/thumbnails.ts), so a card draws it before the image arrives: null when it has none (yet).
 * Its blockers (the Items it is "blocked by"): `blockedBy` holds the ids of those in its own Project
 * (or Inbox), done or not, live or not, since the views read their state from their own rows; `blockedElsewhere`
 * counts the open, live ones anywhere else, which are never named (the viewer may not be able to read them). */
export type ItemWithRelations = Item & { labelIds: string[]; assigneeIds: string[]; attachmentCount: number; blockedBy: string[]; blockedElsewhere: number; coverPreview?: (ImagePreview & { attachmentId: string }) | null; notificationFrom?: { name: string; image: string | null; avatarColor: string | null } };
export async function withRelations(rows: Item[]): Promise<ItemWithRelations[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  // "Blocks" is stored as the other Item's "blocked by" (routes/content.ts), so one direction covers both.
  const blockerQuery = db
    .select({ itemId: itemRelations.itemId, id: items.id, projectId: items.projectId, listId: items.listId, done: items.done, live: sql<boolean>`(${items.archivedAt} is null and ${items.deletedAt} is null and ${itemContainersLive})` })
    .from(itemRelations)
    .innerJoin(items, eq(items.id, itemRelations.targetId))
    .where(and(inArray(itemRelations.itemId, ids), eq(itemRelations.type, "blocked_by")));
  // The ids as one array, joined like a table. An IN list of thousands is sorted in the database's collation first,
  // ~25 ms per lookup for a 5,000-Item Project; the join isn't. Each item's labels and people come in the order they
  // were stored (ctid), which is the order they were picked in (routes/content.ts inserts them so, and the client
  // appends a new one), as a table scan gave them before: their ids are random, so sorting by them would shuffle a
  // card's chips. The ids' number in the array keeps text out of that sort.
  const wanted = sql`unnest(${sql.param([...new Set(ids)])}::text[]) with ordinality as wanted(id, n)`;
  const labelQuery = db.select({ itemId: itemLabels.itemId, labelId: itemLabels.labelId }).from(itemLabels).innerJoin(wanted, sql`wanted.id = ${itemLabels.itemId}`).orderBy(sql`wanted.n`, sql`${itemLabels}.ctid`);
  const assigneeQuery = db.select({ itemId: itemAssignees.itemId, userId: itemAssignees.userId }).from(itemAssignees).innerJoin(wanted, sql`wanted.id = ${itemAssignees.itemId}`).orderBy(sql`wanted.n`, sql`${itemAssignees}.ctid`);
  const attachmentQuery = db.select({ itemId: attachments.itemId, n: sql<number>`count(*)::int` }).from(attachments).innerJoin(wanted, sql`wanted.id = ${attachments.itemId}`).groupBy(attachments.itemId);
  const senderIds = [...new Set(rows.map((r) => r.notification?.fromUserId).filter((id): id is string => !!id))];
  const senderQuery = senderIds.length ? db.select({ id: users.id, name: users.name, image: users.image, avatarColor: users.avatarColor }).from(users).where(inArray(users.id, senderIds)) : Promise.resolve([]);
  const coverIds = [...new Set(rows.map((r) => r.cover?.attachmentId).filter((id): id is string => !!id))];
  const coverQuery = coverIds.length
    ? db.select({ attachmentId: attachments.id, thumbhash: attachments.thumbhash, width: attachments.width, height: attachments.height, focus: attachments.focus }).from(attachments).where(inArray(attachments.id, coverIds))
    : Promise.resolve([]);
  // A queued write uses one transaction connection; ordinary reads can use the pool in parallel.
  const [labelRows, assigneeRows, attachmentRows, senderRows, coverRows, blockerRows] = inRequestTransaction()
    ? [await labelQuery, await assigneeQuery, await attachmentQuery, await senderQuery, await coverQuery, await blockerQuery]
    : await Promise.all([labelQuery, assigneeQuery, attachmentQuery, senderQuery, coverQuery, blockerQuery]);
  // Grouped by item once: looking each item's rows up in the whole result made a 5,000-Item Project quadratic.
  const labelsOf = byItem(labelRows, (l) => l.labelId), assigneesOf = byItem(assigneeRows, (a) => a.userId), blockersOf = byItem(blockerRows, (b) => b);
  const attachmentCounts = new Map(attachmentRows.map((a) => [a.itemId, a.n]));
  const senders = new Map(senderRows.map((u) => [u.id, u]));
  const blockers = (r: Item) => {
    const all = blockersOf.get(r.id) ?? [];
    // Relations join Items of one Project or one Inbox (access.ts); one made before that rule, or carried in by an
    // import, may reach further: it still blocks while open, but only as a number.
    const sameScope = (b: (typeof all)[number]) => b.projectId === r.projectId && (r.projectId !== null || b.listId === r.listId);
    return { blockedBy: all.filter(sameScope).map((b) => b.id), blockedElsewhere: all.filter((b) => !sameScope(b) && b.live && !b.done).length };
  };
  const previews = new Map(coverRows.flatMap((c) => (c.thumbhash && c.width && c.height ? [[c.attachmentId, { attachmentId: c.attachmentId, thumbhash: c.thumbhash, width: c.width, height: c.height, focus: c.focus }] as const] : [])));
  // A cover the server found no image in (thumbhash ""; a damaged PNG made cover by its name) would draw an empty strip
  // on the card and in the Item window: the Item shows none, and its cover can be picked again. The
  // stored choice stays, for the project file.
  const unreadable = new Set(coverRows.filter((c) => c.thumbhash === "").map((c) => c.attachmentId));
  return rows.map((r) => {
    const sender = r.notification?.fromUserId ? senders.get(r.notification.fromUserId) : undefined;
    return { ...r, cover: r.cover?.attachmentId && unreadable.has(r.cover.attachmentId) ? null : r.cover, labelIds: [...(labelsOf.get(r.id) ?? [])], assigneeIds: [...(assigneesOf.get(r.id) ?? [])], attachmentCount: attachmentCounts.get(r.id) ?? 0, ...blockers(r), coverPreview: (r.cover?.attachmentId && previews.get(r.cover.attachmentId)) || null, ...(sender ? { notificationFrom: { name: sender.name, image: sender.image, avatarColor: sender.avatarColor } } : {}) };
  });
}

/** Each item's rows, in the order the query returned them. */
function byItem<T extends { itemId: string }, V>(rows: T[], value: (row: T) => V): Map<string, V[]> {
  const out = new Map<string, V[]>();
  for (const row of rows) {
    const list = out.get(row.itemId);
    if (list) list.push(value(row));
    else out.set(row.itemId, [value(row)]);
  }
  return out;
}

export type ItemState = { done?: boolean; status?: Item["status"]; ifDue?: string; retickSubitems?: string[] };


/**
 * Update an item in one locked transaction: plain fields, then done / Status by the shared completion rules
 * (a recurring item moves to its next occurrence), then archive / restore. A completion whose `ifDue` no
 * longer matches was already applied (a retry) and changes nothing.
 */
export async function updateItem(id: string, state: ItemState, fields: Partial<Item>, lifecycle: { archived?: boolean; deleted?: boolean }, actorId: string, { creator, links }: { creator?: CreatorWho | null; links?: DocAttachment[] } = {}): Promise<{ item: Item; occurrence: Occurrence | null } | null> {
  return db.transaction(async (tx) => {
    if (state.done !== undefined) await takeLists(tx, await listsOfCheck(tx, id));
    const [cur] = await tx.select().from(items).where(eq(items.id, id)).for("update");
    if (!cur) return null;
    const next = { ...cur, ...fields };
    const { patch, occurrence } = applyCompletion(next, state);
    const changes: Partial<Item> = { ...fields, ...patch };
    // Any other change of list forgets where a check moved the item from.
    if (fields.listId !== undefined && fields.listId !== cur.listId) Object.assign(changes, { priorListId: null, trashedListId: null });
    const moved = state.done === undefined ? null : await checkedMove(tx, cur, changes.done ?? cur.done, changes.status === undefined ? cur.status : changes.status, changes);
    // A time belongs to a due: clearing the due drops it.
    if (fields.dueDate === null && fields.dueTime === undefined && cur.dueTime) changes.dueTime = null;
    if (links) {
      if (links.length > MAX_LINKS_PER_ITEM && links.length > linksOf(cur).length) throw new ApiFailure(400, TOO_MANY_LINKS, { links: TOO_MANY_LINKS });
      if (!same(links.map(canonicalAttachment), linksOf(cur))) changes.syncExtra = withLinks(cur.syncExtra, links.map(canonicalAttachment));
    }
    // A cover picked here is the only one: the cover marks an imported file put on the Item's other attachments and
    // links go, so an export writes `cover: true` on the new cover's line alone.
    if (fields.cover !== undefined && !same(fields.cover ?? null, cur.cover ?? null)) {
      await tx.update(attachments).set({ syncExtra: sql`nullif(${attachments.syncExtra} - 'cover', '{}'::jsonb)` }).where(and(eq(attachments.itemId, id), sql`${attachments.syncExtra} ? 'cover'`));
      const extra = changes.syncExtra === undefined ? cur.syncExtra : changes.syncExtra;
      if (extra?.attachments?.some((a) => a.cover)) changes.syncExtra = withLinks(extra, extra.attachments.map(({ cover: _cover, ...a }) => a));
    }
    if (creator !== undefined) Object.assign(changes, await creatorChange(tx, cur, creator, actorId, changes.syncExtra === undefined ? cur.syncExtra : changes.syncExtra));
    if ("startDate" in fields || "dueDate" in fields || "dueTime" in fields) {
      const issue = dateRangeIssue({ ...next, ...changes });
      // An update the stored dates make invalid (a start after the due it keeps): nothing is written.
      if (issue) throw new ApiFailure(400, issue.message, { [issue.path]: issue.message });
    }
    const unticked = await tickSubitemsFor(tx, id, occurrence, state.retickSubitems);
    // Nothing left to write (a retried completion): answer with the item as it is.
    if (!Object.keys(changes).length && lifecycle.archived === undefined && lifecycle.deleted === undefined) return { item: cur, occurrence: null };
    const row = await setItemLifecycle(id, lifecycle, actorId, changes, tx);
    if (!row) return null;
    // Subitems follow their parent's list.
    if (moved) await tx.update(items).set({ listId: row.listId }).where(eq(items.parentItemId, id));
    if (row.done !== cur.done || occurrence) {
      const verb = occurrence || row.done ? (row.status === "CANCELED" && !occurrence ? "canceled" : "completed") : "reopened";
      const repeats = occurrence && !occurrence.ended ? " — it repeats" : "";
      const where = !moved ? "" : row.done ? ` — moved from ${moved.from} to ${moved.to}` : ` — moved back to ${moved.to}`;
      await logActivity(tx, { projectId: row.projectId, actorId, type: "item", text: `${verb} ${quote(row.title)}${repeats}${where}`, itemId: row.id, itemKey: keyOf(row) });
    }
    // Renames and description edits leave a trace; a quick follow-up folds into the entry before it.
    const entry = { projectId: row.projectId, actorId, type: "item" as const, itemId: row.id, itemKey: keyOf(row) };
    if (row.title !== cur.title) {
      // A quick rename right after adding (a Calendar day's "New Item", named next) rewrites the "added" entry.
      const to = ` to ${quote(cur.title)}`, added = `added ${quote(cur.title)} `;
      await logItemEdit(tx, { ...entry, text: `renamed ${quote(cur.title)} to ${quote(row.title)}` }, (t) => t.startsWith(added) || (t.startsWith("renamed “") && t.endsWith(to)), (t) => {
        if (t.startsWith(added)) return `added ${quote(row.title)} ${t.slice(added.length)}`;
        const from = t.slice("renamed ".length, -to.length);
        return from === quote(row.title) ? null : `renamed ${from} to ${quote(row.title)}`;
      });
    }
    if ((row.description ?? "") !== (cur.description ?? "")) {
      const text = `${row.description?.trim() ? "edited" : "removed"} the description of ${quote(row.title)}`;
      await logItemEdit(tx, { ...entry, text }, (t) => /^(edited|removed) the description of /.test(t), () => text);
    }
    // Links: attached and removed, as a file is; a renamed one is the same link.
    if (links) {
      const [was, now] = [linksOf(cur), linksOf(row)];
      const said = (some: DocAttachment[]) => (some.length === 1 ? `the link ${quote(linkName(some[0]!))}` : `${some.length} links`);
      const added = now.filter((l) => !was.some((w) => w.url === l.url)), removed = was.filter((w) => !now.some((l) => l.url === w.url));
      if (added.length) await logActivity(tx, { ...entry, text: `attached ${said(added)} to ${quote(row.title)}` });
      if (removed.length) await logActivity(tx, { ...entry, text: `removed ${said(removed)} from ${quote(row.title)}` });
    }
    // Priority, due date and an open Status pick leave a line too, folded like a rename; set by the
    // maker right after adding, it is part of the "added" entry. Closing and reopening have their own line above; moves
    // log theirs in moveItem.
    const field = async (name: string, from: string | null, to: string | null) => {
      if (from === to) return;
      const text = to ? `set the ${name} of ${quote(row.title)} to ${to}` : `cleared the ${name} of ${quote(row.title)}`;
      const sameKind = (t: string) => t.startsWith(`set the ${name} of “`) || t.startsWith(`cleared the ${name} of “`);
      await logItemEdit(tx, { ...entry, text }, (t) => sameKind(t) || t.startsWith("added “"), (t) => (sameKind(t) ? text : t));
    };
    await field("priority", cur.priority && PRIORITY_NAMES[cur.priority], row.priority && PRIORITY_NAMES[row.priority]);
    // A recurring Item's move to its next due is the completion's line ("— it repeats")
    if (!occurrence) await field("due date", activityDate(cur.dueDate), activityDate(row.dueDate));
    if (row.done === cur.done && row.status !== cur.status) await field("Status", cur.status && STATUS_NAMES[cur.status], row.status && STATUS_NAMES[row.status]);
    return { item: row, occurrence: occurrence && unticked.length ? { ...occurrence, unticked } : occurrence };
  });
}

const linksOf = (it: Pick<Item, "syncExtra">): DocAttachment[] => it.syncExtra?.attachments ?? [];
/** What a file keeps with an Item, with these links in place of its own; null when that is nothing. */
function withLinks(extra: Item["syncExtra"], links: DocAttachment[]): Item["syncExtra"] {
  const { attachments: _was, ...rest } = extra ?? {};
  return links.length ? { ...rest, attachments: links } : Object.keys(rest).length ? rest : null;
}

/**
 * A recurring item's Subitems belong to the occurrence: the move to its next due unticks the ticked
 * ones, and its Undo (`retickSubitems`, sent with the due it puts back) ticks those again. Returns the ids unticked.
 */
async function tickSubitemsFor(tx: Tx, id: string, occurrence: Occurrence | null, retickIds: readonly string[] = []): Promise<string[]> {
  if (!occurrence?.next && !retickIds.length) return [];
  const subitems = await liveSubitems(tx, id);
  const unticks = untickForNext(occurrence, subitems);
  const again = occurrence?.next ? [] : subitems.filter((s) => !s.done && retickIds.includes(s.id)).map((s) => ({ id: s.id, patch: retick(s) }));
  for (const { id: subId, patch } of [...unticks, ...again]) await tx.update(items).set(patch).where(eq(items.id, subId));
  return unticks.map((u) => u.id);
}

/**
 * "Checked items move to Done" (DESIGN.md › Lists & Status linking): a check also moves a top-level project item
 * to the Done-role list, at its end, and remembers the list it left; an uncheck there sends it back. Writes the
 * list and position into `changes`; returns the two list names for the activity row, or null when it stays.
 */
async function checkedMove(tx: Tx, cur: Item, done: boolean, status: Item["status"], changes: Partial<Item>): Promise<{ from: string; to: string } | null> {
  if (!cur.projectId || cur.parentItemId || done === cur.done) return null;
  const [project] = await tx.select({ checkedMove: projects.checkedMove, linkStatuses: projects.linkStatuses }).from(projects).where(eq(projects.id, cur.projectId));
  if (!project) return null;
  const projectLists = await tx.select({ id: lists.id, name: lists.name, statusRole: lists.statusRole, hidden: lists.hidden }).from(lists).where(eq(lists.projectId, cur.projectId)).orderBy(asc(lists.position), asc(lists.createdAt));
  const target = checkedMoveTarget(cur, done, { ...project, lists: projectLists }, status);
  if (!target) return null;
  changes.listId = target;
  changes.priorListId = done ? cur.listId : null;
  await placeAmongSiblings(tx, cur.id, target, undefined, changes);
  const nameOf = (id: string) => projectLists.find((l) => l.id === id)?.name ?? "the List";
  return { from: nameOf(cur.listId), to: nameOf(target) };
}

const PRIORITY_NAMES: Record<NonNullable<Item["priority"]>, string> = { URGENT: "Urgent", HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
const ACTIVITY_DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
/** "Dec 18, 2026": the log is one text for every reader, so a due date reads in one unambiguous form */
const activityDate = (iso: string | null) => (iso ? ACTIVITY_DATE.format(new Date(`${iso}T00:00:00Z`)) : null);

/** "MP-112" from a row, when it has a key (the prefix is looked up by the caller when needed). */
const keyOf = (row: Item) => (row.keyNumber != null ? String(row.keyNumber) : null);

export interface MoveResult {
  item: Item;
  /** What changed besides the list, so the toast can say "— Status set to Doing" */
  changed: {
    list: boolean;
    project: boolean;
    status: { from: Item["status"]; to: Item["status"] } | null;
    /** The new "PREFIX-N" key when the move re-issued it */
    key: string | null;
    /** Subitems that travelled with the item to another project */
    subitems: number;
    /** Labels created in the destination so the family keeps its labels */
    labelsCreated: string[];
    labelsRemoved: number;
    assigneesRemoved: number;
    watchersRemoved: number;
    relationsRemoved: number;
  };
  /** A cross-project move's record of what it took away, for its Undo to hand back */
  undo: MoveRestore | null;
}

/**
 * The Lists a change puts Items in or takes them out of, taken before any of their Items and in one order (by id).
 * Adding an Item always began this way; a move, a duplicate and a check that moves its Item to Done took their Item
 * first and reached the Lists and the Items beside it after, so two of them, or one and a delete of the Project
 * (lifecycle.ts › lockForRemoval, which takes Lists, then Items), could each hold what the other asked for (40P01).
 */
export async function takeLists(tx: Tx, ids: ReadonlyArray<string | null | undefined>) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length) await tx.select({ id: lists.id }).from(lists).where(inArray(lists.id, wanted)).orderBy(asc(lists.id)).for("update");
}

/**
 * The Lists a check or uncheck may move its Item between ("Checked Items move to Done"): the one it is in, the one it
 * left, and the Project's Done and Canceled Lists. Read without a lock, which is all takeLists needs to keep the order.
 */
export async function listsOfCheck(tx: Tx, id: string): Promise<string[]> {
  const [it] = await tx.select({ listId: items.listId, priorListId: items.priorListId, projectId: items.projectId, parentItemId: items.parentItemId }).from(items).where(eq(items.id, id));
  if (!it?.projectId || it.parentItemId) return [];
  const closed = await tx.select({ id: lists.id }).from(lists).where(and(eq(lists.projectId, it.projectId), inArray(lists.statusRole, ["DONE", "CANCELED"])));
  return [it.listId, ...(it.priorListId ? [it.priorListId] : []), ...closed.map((l) => l.id)];
}

/** The Lists a move takes its Item from and puts it in. */
export async function listsOfMove(tx: Tx, id: string, listId: string): Promise<Array<string | undefined>> {
  const [from] = await tx.select({ listId: items.listId }).from(items).where(eq(items.id, id));
  return [from?.listId, listId];
}

/** The item and every descendant, root first, locked for the move. */
async function familyOf(tx: Tx, rootId: string): Promise<Item[]> {
  const family = await tx.select().from(items).where(eq(items.id, rootId)).for("update");
  for (let frontier = family.map((it) => it.id); frontier.length; ) {
    const children = await tx.select().from(items).where(inArray(items.parentItemId, frontier)).orderBy(asc(items.position), asc(items.createdAt)).for("update");
    family.push(...children);
    frontier = children.map((it) => it.id);
  }
  return family;
}

/** An item's live Subitems, every level, locked: one in the Archive or the Trash, or under one, is out of its checklist. */
async function liveSubitems(tx: Tx, rootId: string): Promise<Item[]> {
  const [root, ...rest] = await familyOf(tx, rootId);
  const live = new Set(root ? [root.id] : []);
  return rest.filter((it) => {
    if (it.archivedAt || it.deletedAt || !it.parentItemId || !live.has(it.parentItemId)) return false;
    live.add(it.id);
    return true;
  });
}

/** Keep a key number the destination project does not use (or the one an Undo hands back); issue the rest. */
async function familyKeys(tx: Tx, family: Item[], dest: Project | null, restore: MoveRestore | undefined): Promise<{ keys: Map<string, number | null>; prefix: string | null }> {
  if (!dest) return { keys: new Map(family.map((it) => [it.id, null])), prefix: null };
  const [group] = await tx.select().from(groups).where(eq(groups.id, dest.groupId));
  const sourceId = family[0]!.projectId;
  const sameGroup = !!sourceId && (await tx.select({ groupId: projects.groupId }).from(projects).where(eq(projects.id, sourceId)))[0]?.groupId === dest.groupId;
  const restored = new Map((restore?.keys ?? []).map((k) => [k.itemId, k.keyNumber]));
  const wantedOf = (it: Item) => {
    const n = restored.get(it.id) ?? (sameGroup ? it.keyNumber : null);
    return n != null && n < group!.nextItemNumber ? n : null;
  };
  const wanted = family.map(wantedOf).filter((n): n is number => n != null);
  const taken = new Set(
    wanted.length
      ? (await tx.select({ n: items.keyNumber }).from(items).where(and(eq(items.projectId, dest.id), inArray(items.keyNumber, wanted), notInArray(items.id, family.map((it) => it.id))))).map((r) => r.n)
      : [],
  );
  const keys = new Map<string, number | null>();
  const missing: Item[] = [];
  for (const it of family) {
    const n = wantedOf(it);
    if (n != null && !taken.has(n)) {
      keys.set(it.id, n);
      taken.add(n);
    } else missing.push(it);
  }
  let next = missing.length ? await issueKeyNumbers(tx, dest.groupId, missing.length) : 0;
  for (const it of missing) keys.set(it.id, next++);
  return { keys, prefix: group!.keyPrefix };
}

/** The labels on these items, with the name, color and project they belong to. */
const labelRowsOf = (tx: Tx, ids: string[]) =>
  tx
    .select({ itemId: itemLabels.itemId, labelId: itemLabels.labelId, name: labels.name, color: labels.color, projectId: labels.projectId })
    .from(itemLabels)
    .innerJoin(labels, eq(labels.id, itemLabels.labelId))
    .where(inArray(itemLabels.itemId, ids));

/** Who may be assigned in a list: its project's members, or the owner of an Inbox. */
const assignableIn = async (tx: Tx, dest: List) =>
  new Set(dest.projectId ? (await tx.select({ userId: members.userId }).from(members).where(eq(members.projectId, dest.projectId))).map((m) => m.userId) : [dest.userId]);

/** Labels belong to a project: the destination's label of the same name, created when missing; none in an Inbox. */
async function carryLabels(tx: Tx, ids: string[], destProjectId: string | null, undo: MoveRestore, changed: MoveResult["changed"]) {
  const rows = await labelRowsOf(tx, ids);
  const foreign = rows.filter((l) => l.projectId !== destProjectId);
  if (!foreign.length) return;
  await tx.delete(itemLabels).where(and(inArray(itemLabels.itemId, ids), inArray(itemLabels.labelId, foreign.map((l) => l.labelId))));
  if (!destProjectId) {
    undo.labels.push(...foreign.map(({ itemId, labelId }) => ({ itemId, labelId })));
    changed.labelsRemoved = new Set(foreign.map((l) => l.labelId)).size;
    return;
  }
  const { byName, created } = await labelsByName(tx, destProjectId, foreign);
  undo.createdLabelIds.push(...created.map((l) => l.id));
  changed.labelsCreated.push(...created.map((l) => l.name));
  await tx.insert(itemLabels).values(foreign.map((l) => ({ itemId: l.itemId, labelId: byName.get(l.name.toLowerCase())! }))).onConflictDoNothing();
}

/** A project's labels by lower-case name, creating those it lacks (same name and color) at the end. */
async function labelsByName(tx: Tx, projectId: string, wanted: Array<{ name: string; color: string }>) {
  const existing = await tx.select().from(labels).where(eq(labels.projectId, projectId));
  const byName = new Map(existing.map((l) => [l.name.toLowerCase(), l.id]));
  let position = existing.reduce((max, l) => Math.max(max, l.position), -1);
  const created: Array<{ id: string; name: string }> = [];
  for (const l of wanted) {
    if (byName.has(l.name.toLowerCase())) continue;
    const [made] = await tx.insert(labels).values({ id: nanoid(), projectId, name: l.name, color: l.color, position: ++position }).returning({ id: labels.id });
    byName.set(l.name.toLowerCase(), made!.id);
    created.push({ id: made!.id, name: l.name });
  }
  return { byName, created };
}

/** Keep only the people the destination allows on the family; record the rest for the Undo. */
async function carryPeople(tx: Tx, table: typeof itemAssignees | typeof itemWatchers, ids: string[], allowed: (userId: string) => boolean, removed: MoveRestore["assignees"], back: MoveRestore["assignees"] | undefined): Promise<number> {
  const rows = await tx.select({ itemId: table.itemId, userId: table.userId }).from(table).where(inArray(table.itemId, ids));
  const gone = rows.filter((r) => !allowed(r.userId));
  for (const r of gone) await tx.delete(table).where(and(eq(table.itemId, r.itemId), eq(table.userId, r.userId)));
  removed.push(...gone);
  const restore = (back ?? []).filter((r) => ids.includes(r.itemId) && allowed(r.userId));
  if (restore.length) await tx.insert(table).values(restore).onConflictDoNothing();
  return gone.length;
}

/** The guests among those who watch these items or come back with an Undo: they can't read a Shared Project. */
async function guestsAmong(tx: Tx, ids: string[], back: MoveRestore["watchers"] | undefined): Promise<Set<string>> {
  const watching = tx.select({ userId: itemWatchers.userId }).from(itemWatchers).where(inArray(itemWatchers.itemId, ids));
  const returning = (back ?? []).map((r) => r.userId);
  const rows = await tx.select({ id: users.id }).from(users).where(and(eq(users.isAnonymous, true), or(inArray(users.id, watching), returning.length ? inArray(users.id, returning) : undefined)));
  return new Set(rows.map((r) => r.id));
}

/** Relations only join items in one project (or one Inbox), the rule the API applies when they are made. */
async function carryRelations(tx: Tx, ids: string[], dest: { projectId: string | null; listId: string }, undo: MoveRestore, back: MoveRestore["relations"] | undefined): Promise<number> {
  const inFamily = new Set(ids);
  const rows = await tx.select({ itemId: itemRelations.itemId, targetId: itemRelations.targetId, type: itemRelations.type }).from(itemRelations).where(or(inArray(itemRelations.itemId, ids), inArray(itemRelations.targetId, ids)));
  const returning = (back ?? []).filter((r) => inFamily.has(r.itemId) || inFamily.has(r.targetId));
  const others = [...new Set([...rows, ...returning].flatMap((r) => [r.itemId, r.targetId]).filter((id) => !inFamily.has(id)))];
  const scope = new Map((others.length ? await tx.select({ id: items.id, projectId: items.projectId, listId: items.listId }).from(items).where(inArray(items.id, others)) : []).map((o) => [o.id, o]));
  const together = (r: { itemId: string; targetId: string }) =>
    [r.itemId, r.targetId].every((id) => {
      if (inFamily.has(id)) return true;
      const o = scope.get(id);
      return !!o && o.projectId === dest.projectId && (!!dest.projectId || o.listId === dest.listId);
    });
  const gone = rows.filter((r) => !together(r));
  for (const r of gone) await tx.delete(itemRelations).where(and(eq(itemRelations.itemId, r.itemId), eq(itemRelations.targetId, r.targetId), eq(itemRelations.type, r.type)));
  undo.relations.push(...gone);
  const restore = returning.filter(together);
  if (restore.length) await tx.insert(itemRelations).values(restore).onConflictDoNothing();
  return gone.length;
}

/**
 * Renumber a list's top-level items to make room for `id` just before the live item now at index
 * `position` (or append), and set its own position in `patch`. Archived and trashed items keep their
 * slots, so stored positions can have gaps; `position` is always an index among live items.
 * Moves and creations both place items through here.
 */
export async function placeAmongSiblings(tx: Tx, id: string, listId: string, position: number | undefined, patch: Partial<Item>) {
  // Archived and trashed siblings are renumbered too, so a restored item comes back to its own place.
  const siblings = await tx
    .select({ id: items.id, position: items.position, live: sql<boolean>`(${items.archivedAt} is null and ${items.deletedAt} is null and ${itemContainersLive})` })
    .from(items)
    .where(and(eq(items.listId, listId), isNull(items.parentItemId), ne(items.id, id)))
    .orderBy(asc(items.position), asc(items.createdAt));
  // `position` counts the items people see: land just before the live sibling now at that index.
  const live = siblings.filter((s) => s.live);
  const before = position == null ? undefined : live[Math.max(0, position)];
  const at = before ? siblings.indexOf(before) : siblings.length;
  patch.position = at;
  const shifted = siblings.flatMap((s, i) => {
    const next = i < at ? i : i + 1;
    return s.position === next ? [] : [{ id: s.id, position: next }];
  });
  if (!shifted.length) return;
  // One statement for the whole renumbering (one per row made a move to the top of a 500-Item List take ~140 ms). The
  // rows are locked first in list order, the order those single updates took them in, so two writers in one list
  // still queue rather than deadlock.
  const moved = sql`unnest(${sql.param(shifted.map((s) => s.id))}::text[], ${sql.param(shifted.map((s) => s.position))}::int[]) as moved(id, position)`;
  await tx.select({ id: items.id }).from(items).innerJoin(moved, sql`moved.id = ${items.id}`).orderBy(asc(items.position), asc(items.createdAt)).for("update", { of: items });
  await tx.update(items).set({ position: sql`moved.position` }).from(moved).where(sql`${items.id} = moved.id`);
}

/**
 * Move an item to a list (same or another project) at a position among the destination's top-level items.
 * A linked destination role updates the Status atomically. Into another project the whole family travels
 * under the destination's rules (keys, labels, members, relations); `restore` is an Undo handing back what that took.
 */
export async function moveItem(id: string, { listId, position, restore }: MoveItemInput, actorId: string | null = null): Promise<MoveResult | null> {
  return db.transaction(async (tx) => {
    await takeLists(tx, await listsOfMove(tx, id, listId));
    const family = await familyOf(tx, id);
    const cur = family[0];
    if (!cur) return null;
    const [dest] = await tx.select().from(lists).where(eq(lists.id, listId));
    if (!dest) return null;
    const destProject = dest.projectId ? (await tx.select().from(projects).where(eq(projects.id, dest.projectId)))[0] ?? null : null;
    const crossProject = dest.projectId !== cur.projectId || (!dest.projectId && dest.id !== cur.listId);

    // A move forgets the list a check took the item from ("Checked items move to Done").
    const patch: Partial<Item> = { listId: dest.id, projectId: dest.projectId, priorListId: null, trashedListId: null };
    const changed: MoveResult["changed"] = { list: dest.id !== cur.listId, project: crossProject, status: null, key: null, subitems: 0, labelsCreated: [], labelsRemoved: 0, assigneesRemoved: 0, watchersRemoved: 0, relationsRemoved: 0 };
    // Placing an item in a Done list is a literal Status change: it is done there, not a recurring occurrence.
    const role = arrivingRole(dest, destProject?.linkStatuses, cur);
    if (role) {
      changed.status = { from: cur.status, to: role };
      Object.assign(patch, statusChange(cur, role));
    }
    // A subitem leaving its parent's project becomes an item of its own there; its Undo nests it again.
    if (crossProject && cur.parentItemId) patch.parentItemId = null;
    const [parent] = crossProject && restore?.parentItemId ? await tx.select().from(items).where(eq(items.id, restore.parentItemId)) : [];
    if (parent && !parent.parentItemId && parent.listId === dest.id && !family.some((it) => it.id === parent.id)) {
      patch.parentItemId = parent.id;
      patch.position = position ?? 0;
    } else {
      // Position: shift the destination's top-level siblings to make room (or append).
      await placeAmongSiblings(tx, id, dest.id, position, patch);
    }

    let undo: MoveRestore | null = null;
    if (crossProject) {
      const ids = family.map((it) => it.id);
      undo = { keys: [], labels: [], assignees: [], watchers: [], relations: [], createdLabelIds: [], parentItemId: cur.parentItemId };
      const { keys, prefix } = await familyKeys(tx, family, destProject, restore);
      // Links that name the keys the family has in the Project it leaves still find it there (services/itemKeys.ts).
      await rememberOldKeys(tx, cur.projectId, family);
      for (const it of family) {
        if (it.keyNumber != null && keys.get(it.id) !== it.keyNumber) undo.keys.push({ itemId: it.id, keyNumber: it.keyNumber });
        // One row at a time, so the destination's (project, key) index only ever sees final, distinct numbers.
        if (it.id !== id) await tx.update(items).set({ listId: dest.id, projectId: dest.projectId, keyNumber: keys.get(it.id) ?? null }).where(eq(items.id, it.id));
      }
      patch.keyNumber = keys.get(id) ?? null;
      if (prefix && patch.keyNumber !== cur.keyNumber) changed.key = `${prefix}-${patch.keyNumber}`;
      // A file id is the Project's own: one the destination already has (an Item from another copy of the same
      // archive) gets a new one, so the Project's file never names two rows alike.
      const fileIds = family.map((it) => it.externalId).filter((e): e is string => !!e);
      const taken = dest.projectId && fileIds.length ? new Set((await tx.select({ externalId: items.externalId }).from(items).where(and(eq(items.projectId, dest.projectId), inArray(items.externalId, fileIds), notInArray(items.id, ids)))).map((r) => r.externalId)) : new Set<string | null>();
      for (const it of family.filter((f) => f.externalId && taken.has(f.externalId)))
        if (it.id === id) patch.externalId = newEmbridgeId();
        else await tx.update(items).set({ externalId: newEmbridgeId() }).where(eq(items.id, it.id));
      changed.subitems = family.length - 1;
      await carryLabels(tx, ids, dest.projectId, undo, changed);
      if (restore?.labels.length && dest.projectId) {
        const valid = new Set((await tx.select({ id: labels.id }).from(labels).where(and(eq(labels.projectId, dest.projectId), inArray(labels.id, restore.labels.map((l) => l.labelId))))).map((l) => l.id));
        const back = restore.labels.filter((l) => ids.includes(l.itemId) && valid.has(l.labelId));
        if (back.length) await tx.insert(itemLabels).values(back).onConflictDoNothing();
      }
      // Only labels the forward move created in the project being left, and only once nothing uses them.
      if (restore?.createdLabelIds.length && cur.projectId) {
        await tx.delete(labels).where(and(inArray(labels.id, restore.createdLabelIds), eq(labels.projectId, cur.projectId), sql`not exists (select 1 from ${itemLabels} where ${itemLabels.labelId} = ${labels.id})`));
      }
      // Assignees must be members; watchers must be able to read it (access.ts: a Shared Project isn't for guests).
      // An Inbox belongs to its owner alone.
      const memberIds = await assignableIn(tx, dest);
      const guests = destProject?.visibility === "shared" ? await guestsAmong(tx, ids, restore?.watchers) : new Set<string>();
      const canRead = (userId: string) => memberIds.has(userId) || destProject?.visibility === "public" || (destProject?.visibility === "shared" && !guests.has(userId));
      changed.assigneesRemoved = await carryPeople(tx, itemAssignees, ids, (u) => memberIds.has(u), undo.assignees, restore?.assignees);
      changed.watchersRemoved = await carryPeople(tx, itemWatchers, ids, canRead, undo.watchers, restore?.watchers);
      changed.relationsRemoved = await carryRelations(tx, ids, { projectId: dest.projectId, listId: dest.id }, undo, restore?.relations);
    }

    const [row] = await tx.update(items).set(patch).where(eq(items.id, id)).returning();
    // Subitems follow their parent's list.
    if (!crossProject) await tx.update(items).set({ listId: dest.id }).where(eq(items.parentItemId, id));
    if (dest.id !== cur.listId) {
      const [src] = await tx.select({ name: lists.name }).from(lists).where(eq(lists.id, cur.listId));
      const status = changed.status ? ` — Status set to ${changed.status.to ? STATUS_NAMES[changed.status.to] : "None"}` : "";
      // Across projects each log names only its own project's lists: members of one may not see the other.
      if (crossProject) {
        await logActivity(tx, { projectId: cur.projectId, actorId, type: "item", text: `moved ${quote(cur.title)} from ${src?.name ?? "the Inbox"} to another Project`, itemId: id, itemKey: keyOf(cur) });
        await logActivity(tx, { projectId: dest.projectId, actorId, type: "item", text: `moved ${quote(cur.title)} from another Project to ${dest.name}${status}`, itemId: id, itemKey: keyOf(row!) });
      } else {
        await logActivity(tx, { projectId: dest.projectId, actorId, type: "item", text: `moved ${quote(cur.title)} from ${src?.name ?? "the Inbox"} to ${dest.name}${status}`, itemId: id, itemKey: keyOf(row!) });
      }
    }
    return { item: row!, changed, undo };
  });
}

/** What a copy carried over differently from its original, so the toast can say so instead of implying a full copy. */
export interface DuplicateReport {
  subitems: number;
  /** Labels made in the destination project so the copy keeps its labels */
  labelsCreated: string[];
  /** Labels left off (an Inbox has none) */
  labelsDropped: number;
  /** People left off because they are not members of the destination project */
  assigneesDropped: number;
  /** Content that stays with the original: never copied */
  left: { comments: number; attachments: number; relations: number };
}

/**
 * Copy an item (and its live subitems) into a list. Copied: title, description, Status and done (a linked
 * destination role sets the Status, as a move does), priority, dates and time, repeat, a color or sample
 * cover, labels (by name in another project, created when missing) and assignees who are members there.
 * Never copied: comments, activity, attachments (and an attachment cover), relations and watchers.
 * Next to its original in the same list (a subitem stays under its parent); at the end of another list.
 */
export async function duplicateItem(sourceId: string, { id, listId }: { id: string; listId: string }, actorId: string): Promise<{ items: Item[]; report: DuplicateReport } | null> {
  return db.transaction(async (tx) => {
    await takeLists(tx, [listId]);
    const family = (await familyOf(tx, sourceId)).filter((it, i) => i === 0 || (!it.archivedAt && !it.deletedAt));
    const root = family[0];
    if (!root) return null;
    const [dest] = await tx.select().from(lists).where(eq(lists.id, listId));
    if (!dest) return null;
    const destProject = dest.projectId ? (await tx.select().from(projects).where(eq(projects.id, dest.projectId)))[0] ?? null : null;
    const sameList = dest.id === root.listId;
    const ids = family.map((it) => it.id);
    const newId = new Map(family.map((it, i) => [it.id, i === 0 ? id : nanoid()]));

    // Where the copy goes: beside its original, or at the end of another list.
    const placed: { position?: number } = {};
    const parentItemId = sameList ? root.parentItemId : null;
    if (parentItemId) {
      placed.position = await nextPosition(tx, items, eq(items.parentItemId, parentItemId));
    } else {
      const live = sameList ? await tx.select({ id: items.id }).from(items).where(and(eq(items.listId, dest.id), isNull(items.parentItemId), itemIsLive)).orderBy(asc(items.position), asc(items.createdAt)) : [];
      const at = live.findIndex((s) => s.id === root.id);
      await placeAmongSiblings(tx, id, dest.id, at >= 0 ? at + 1 : undefined, placed);
    }
    const role = arrivingRole(dest, destProject?.linkStatuses, root);
    const state = role ? statusChange(root, role) : {};
    const first = destProject ? await issueKeyNumbers(tx, destProject.groupId, family.length) : null;

    const report: DuplicateReport = { subitems: family.length - 1, labelsCreated: [], labelsDropped: 0, assigneesDropped: 0, left: { comments: 0, attachments: 0, relations: 0 } };
    // One statement, root first: the copies' parent links are checked at its end.
    const made = await tx
      .insert(items)
      .values(
        family.map((it, i) => ({
          id: newId.get(it.id)!, listId: dest.id, projectId: dest.projectId, parentItemId: i === 0 ? parentItemId : newId.get(it.parentItemId!)!,
          keyNumber: first == null ? null : first + i, title: it.title, description: it.description, status: it.status, priorStatus: it.priorStatus, done: it.done,
          priority: it.priority, startDate: it.startDate, dueDate: it.dueDate, dueTime: it.dueTime, repeatRule: it.repeatRule, repeatCount: it.repeatCount,
          // An attachment cover stays with the original's files.
          cover: it.cover?.attachmentId ? null : it.cover,
          // A link is an address, so the copy has it too; a path into the original's repository stays there.
          syncExtra: withLinks(null, linksOf(it).filter((l) => linkInfo(l.url)).map(({ cover: _cover, id: _id, ...l }) => l)),
          position: i === 0 ? placed.position! : it.position, createdBy: actorId, ...(i === 0 ? state : {}),
        })),
      )
      .returning();
    made.sort((a, b) => Number(b.id === id) - Number(a.id === id));

    // Labels: the same ones in the same project; by name in another; none in an Inbox.
    const labelRows = await labelRowsOf(tx, ids);
    if (labelRows.length && !dest.projectId) report.labelsDropped = new Set(labelRows.map((l) => l.labelId)).size;
    else if (labelRows.length) {
      const foreign = labelRows.filter((l) => l.projectId !== dest.projectId);
      const { byName, created } = foreign.length ? await labelsByName(tx, dest.projectId!, foreign) : { byName: new Map<string, string>(), created: [] };
      report.labelsCreated = created.map((l) => l.name);
      await tx.insert(itemLabels).values(labelRows.map((l) => ({ itemId: newId.get(l.itemId)!, labelId: l.projectId === dest.projectId ? l.labelId : byName.get(l.name.toLowerCase())! }))).onConflictDoNothing();
    }
    // Assignees must be members of the destination (an Inbox belongs to its owner).
    const assigneeRows = await tx.select().from(itemAssignees).where(inArray(itemAssignees.itemId, ids));
    const memberIds = await assignableIn(tx, dest);
    const kept = assigneeRows.filter((a) => memberIds.has(a.userId));
    report.assigneesDropped = new Set(assigneeRows.filter((a) => !memberIds.has(a.userId)).map((a) => a.userId)).size;
    if (kept.length) await tx.insert(itemAssignees).values(kept.map((a) => ({ itemId: newId.get(a.itemId)!, userId: a.userId }))).onConflictDoNothing();

    const count = async (table: typeof comments | typeof attachments) => Number((await tx.select({ n: sql<string>`count(*)` }).from(table).where(inArray(table.itemId, ids)))[0]!.n);
    report.left = {
      comments: await count(comments),
      attachments: (await count(attachments)) + family.flatMap(linksOf).filter((l) => !linkInfo(l.url)).length,
      relations: Number((await tx.select({ n: sql<string>`count(*)` }).from(itemRelations).where(or(inArray(itemRelations.itemId, ids), inArray(itemRelations.targetId, ids))))[0]!.n),
    };
    await logActivity(tx, { projectId: dest.projectId, actorId, type: "item", text: `added ${quote(made[0]!.title)} to ${dest.name} as a copy`, itemId: id, itemKey: keyOf(made[0]!) });
    return { items: made, report };
  });
}
