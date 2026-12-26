// Lists in the Trash (Delete List › Delete them too). A List row has no lifecycle of its own: `deleteList` removes it,
// keeps what it was in trashed_lists under its id, and marks its top-level Items with that id (items.trashed_list_id)
// while they wait in another List of the Project. Restoring the List, or any one of those Items, brings the List back
// with the same id and every Item that remembers it; Delete forever takes the Items still in the Trash with it.
import { and, asc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";

import { TRASH_RETENTION_DAYS } from "../../shared/enums";
import { afterCommit, db, type Tx } from "../db";
import { items, lists, trashedLists, type List, type TrashedList } from "../db/schema";
import { logActivity, quote } from "./activity";
import { drainUploadCleanup } from "./uploadCleanup";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Put a trashed List back: the same id and settings, at its old place among the Project's Lists as far as they still
 * go (the ones from there on move one along), and every Item that remembers it back in it, in its old order (Items that
 * came later follow them). Those still in the Trash stay in the Trash, now under their List again, except `undelete`.
 * Returns the List and how many of `undelete` came out of the Trash.
 */
export async function reviveTrashedList(tx: Tx, row: TrashedList, undelete: readonly string[]): Promise<{ list: List; restored: string[] }> {
  const { list: was, items: placed } = row.snapshot;
  // Places count the Lists as they stand: a List deleted since leaves a gap, which would put this one after the wrong one
  const others = await tx.select({ id: lists.id, position: lists.position }).from(lists).where(eq(lists.projectId, row.projectId)).orderBy(asc(lists.position), asc(lists.createdAt)).for("update");
  const position = Math.min(was.position, others.length);
  for (const [i, l] of others.entries()) {
    const want = i < position ? i : i + 1;
    if (l.position !== want) await tx.update(lists).set({ position: want }).where(eq(lists.id, l.id));
  }
  const [list] = await tx.insert(lists).values({ id: row.id, projectId: row.projectId, kind: "project", name: row.name, icon: was.icon, color: was.color, statusRole: was.statusRole, statusRolePinned: was.statusRolePinned, position, hidden: was.hidden, version: row.snapshot.version, ...(was.externalId ? { externalId: was.externalId } : {}) }).returning();
  const home = await tx.select({ id: items.id }).from(items).where(and(eq(items.trashedListId, row.id), eq(items.projectId, row.projectId), isNull(items.parentItemId))).orderBy(asc(items.position));
  const at = new Map(placed.map((p) => [p.id, p.position]));
  let next = placed.reduce((m, p) => Math.max(m, p.position + 1), 0);
  for (const { id } of home) await tx.update(items).set({ listId: row.id, priorListId: null, trashedListId: null, position: at.get(id) ?? next++ }).where(eq(items.id, id));
  const ids = home.map((h) => h.id);
  if (ids.length) await tx.update(items).set({ listId: row.id }).where(inArray(items.parentItemId, ids));
  // A pointer left on anything else (a Subitem, an Item since moved to another Project) is stale: forget it.
  await tx.update(items).set({ trashedListId: null }).where(eq(items.trashedListId, row.id));
  const back = undelete.filter((id) => ids.includes(id));
  const restored = back.length ? (await tx.update(items).set({ deletedAt: null }).where(and(inArray(items.id, back), isNotNull(items.deletedAt))).returning({ id: items.id })).map((r) => r.id) : [];
  await tx.delete(trashedLists).where(eq(trashedLists.id, row.id));
  return { list: list!, restored };
}

type Refusal = { ok: false; status: 404 | 409; message: string };

/** Restore from the Trash: the List with the Items that went there with it. */
export async function restoreTrashedList(id: string, actorId: string): Promise<{ ok: true; list: List; restored: string[] } | Refusal> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(trashedLists).where(eq(trashedLists.id, id)).for("update");
    if (!row) return { ok: false, status: 404, message: "That List isn't in the Trash anymore" };
    const [taken] = await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, id));
    if (taken) return { ok: false, status: 409, message: "That List is back already" };
    const { list, restored } = await reviveTrashedList(tx, row, row.snapshot.trashed);
    await logActivity(tx, { projectId: row.projectId, actorId, type: "list", text: `restored the List ${quote(row.name)}${restored.length ? ` and its ${plural(restored.length, "item")}` : ""}` });
    return { ok: true, list, restored };
  });
}

/**
 * An Item that leaves the Trash or the Archive while its List is in the Trash brings the List back (empty but for the
 * Items that remember it, which stay where they are: in the Trash, or archived), so it lands where it was.
 */
export async function reviveListOf(tx: Tx, itemId: string, actorId: string): Promise<void> {
  const [it] = await tx.select({ trashedListId: items.trashedListId }).from(items).where(eq(items.id, itemId));
  if (!it?.trashedListId) return;
  const [row] = await tx.select().from(trashedLists).where(eq(trashedLists.id, it.trashedListId)).for("update");
  const [taken] = row ? await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, row.id)) : [];
  if (!row || taken) {
    // Gone for good, or back already (it took its Items along): nothing to remember.
    await tx.update(items).set({ trashedListId: null }).where(eq(items.id, itemId));
    return;
  }
  await reviveTrashedList(tx, row, []);
  await logActivity(tx, { projectId: row.projectId, actorId, type: "list", text: `restored the List ${quote(row.name)}` });
}

/**
 * The Items that remember these Lists, taken before the Lists' entries in the Trash: restoring one of them takes the
 * Item and then the entry (reviveListOf, inside the Item's update), so removing the entry first deadlocked with it.
 */
async function lockTrashedItems(tx: Tx, ids: string[]) {
  await tx.select({ id: items.id }).from(items).where(inArray(items.trashedListId, ids)).orderBy(items.id).for("update");
}

/** Delete forever: the List's entry and its Items still in the Trash (their Subitems, comments and files with them). */
export async function destroyTrashedList(id: string): Promise<boolean> {
  const gone = await db.transaction(async (tx) => {
    await lockTrashedItems(tx, [id]);
    const [row] = await tx.delete(trashedLists).where(eq(trashedLists.id, id)).returning({ id: trashedLists.id });
    if (!row) return false;
    await tx.delete(items).where(and(eq(items.trashedListId, id), isNotNull(items.deletedAt)));
    await tx.update(items).set({ trashedListId: null }).where(eq(items.trashedListId, id));
    return true;
  });
  if (gone) await afterCommit(drainUploadCleanup);
  return gone;
}

/** The Trash's retention for Lists (lifecycle.ts › purgeTrash does Items and Projects): entries older than `days` go. */
export async function purgeTrashedLists(tx: Tx, days = TRASH_RETENTION_DAYS): Promise<number> {
  const expired = lt(trashedLists.deletedAt, sql`now() - ${days} * interval '1 day'`);
  const ids = (await tx.select({ id: trashedLists.id }).from(trashedLists).where(expired)).map((l) => l.id);
  if (!ids.length) return 0;
  await lockTrashedItems(tx, ids);
  const gone = await tx.delete(trashedLists).where(and(inArray(trashedLists.id, ids), expired)).returning({ id: trashedLists.id });
  if (gone.length) await tx.update(items).set({ trashedListId: null }).where(inArray(items.trashedListId, gone.map((g) => g.id)));
  return gone.length;
}
