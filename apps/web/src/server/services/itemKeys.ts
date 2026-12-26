// The keys in links (?item=MP-102, docs/links.md). An Item's key is its group's prefix and a number the group
// issues, so a move into another Project group's Project, or of its Project into another group, gives it a new one.
// Links already sent (emails, chats, calendars) keep the old key, and the old number may now belong to another
// Item of the same Project. The old keys are kept (item_old_keys) so such a link finds the Item it meant.
import { and, eq, inArray, sql } from "drizzle-orm";

import { itemKeyNumber, itemKeyPrefix } from "../../shared/projectLinks";
import { db, type Tx } from "../db";
import { groups, itemOldKeys, items, members, projects } from "../db/schema";

/** The prefix of a Project's group: what its Items' keys start with */
async function prefixOf(tx: Tx | typeof db, projectId: string): Promise<{ keyPrefix: string; groupId: string } | undefined> {
  const [row] = await tx.select({ keyPrefix: groups.keyPrefix, groupId: groups.id }).from(projects).innerJoin(groups, eq(groups.id, projects.groupId)).where(eq(projects.id, projectId));
  return row;
}

/**
 * Remember the keys these Items have now, in `projectId`, before a move gives them new ones. Call it inside the
 * move's transaction, before the numbers change. A key remembered twice names the Item that had it last.
 */
export async function rememberOldKeys(tx: Tx, projectId: string | null, family: readonly { id: string; keyNumber: number | null }[]): Promise<void> {
  const keyed = family.filter((it): it is { id: string; keyNumber: number } => it.keyNumber != null);
  if (!projectId || !keyed.length) return;
  const group = await prefixOf(tx, projectId);
  if (!group) return;
  await tx
    .insert(itemOldKeys)
    .values(keyed.map((it) => ({ projectId, keyPrefix: group.keyPrefix.toUpperCase(), keyNumber: it.keyNumber, itemId: it.id })))
    .onConflictDoUpdate({ target: [itemOldKeys.projectId, itemOldKeys.keyPrefix, itemOldKeys.keyNumber], set: { itemId: sql`excluded.item_id`, createdAt: sql`now()` } });
}

/**
 * The Item a link's key names in a Project (/<slug>?item=MP-102), wherever it is now, or null. A key with the
 * Project's own prefix is today's key: an Item of the Project, or one moved to another Project of the group, which
 * keeps its number; failing that, an Item that had it before leaving. A key with another prefix is an old key first,
 * and today's number only when no Item had that key here: that is what a renamed prefix looks like, so a made-up
 * prefix with a real number also opens today's Item. An old key whose Item was deleted forever names nothing.
 * Only the id: reading it is checked there.
 */
export async function itemIdByKey(projectId: string, key: string): Promise<string | null> {
  const keyNumber = itemKeyNumber(key);
  const keyPrefix = itemKeyPrefix(key);
  if (keyNumber == null || keyPrefix == null) return null;
  const group = await prefixOf(db, projectId);
  if (!group) return null;
  const today = async () => {
    const [here] = await db.select({ id: items.id }).from(items).where(and(eq(items.projectId, projectId), eq(items.keyNumber, keyNumber)));
    if (here) return here.id;
    const siblings = db.select({ id: projects.id }).from(projects).where(eq(projects.groupId, group.groupId));
    const [moved] = await db.select({ id: items.id }).from(items).where(and(inArray(items.projectId, siblings), eq(items.keyNumber, keyNumber)));
    return moved?.id ?? null;
  };
  // undefined: no Item had this key here; null: one did, and it is deleted forever.
  const before = async (): Promise<string | null | undefined> => {
    const [old] = await db.select({ id: itemOldKeys.itemId }).from(itemOldKeys).where(and(eq(itemOldKeys.projectId, projectId), eq(itemOldKeys.keyPrefix, keyPrefix), eq(itemOldKeys.keyNumber, keyNumber)));
    return old ? old.id : undefined;
  };
  if (keyPrefix === group.keyPrefix.toUpperCase()) return (await today()) ?? (await before()) ?? null;
  const old = await before();
  return old !== undefined ? old : await today();
}

/**
 * The Item a key names among the Projects a person is a member of (and their token reaches), wherever its group
 * issued the key: API v1 takes keys wherever it takes an Item's id (apiV1.ts). "ambiguous" when two of their
 * Projects' groups share the prefix and both have that number; null when none has it today or had it before.
 */
export async function itemIdForKey(viewer: { userId: string; grant?: { projectIds: string[] | null } }, key: string): Promise<string | "ambiguous" | null> {
  const keyNumber = itemKeyNumber(key);
  const keyPrefix = itemKeyPrefix(key);
  if (keyNumber == null || keyPrefix == null) return null;
  const mine = db.select({ id: members.projectId }).from(members).where(eq(members.userId, viewer.userId));
  const reach = viewer.grant?.projectIds;
  const scope = (column: typeof items.projectId | typeof itemOldKeys.projectId) => and(inArray(column, mine), reach ? inArray(column, reach.length ? reach : [""]) : undefined);
  const today = await db
    .select({ id: items.id })
    .from(items)
    .innerJoin(projects, eq(projects.id, items.projectId))
    .innerJoin(groups, eq(groups.id, projects.groupId))
    .where(and(eq(items.keyNumber, keyNumber), sql`upper(${groups.keyPrefix}) = ${keyPrefix}`, scope(items.projectId)))
    .limit(2);
  if (today.length > 1) return "ambiguous";
  if (today[0]) return today[0].id;
  const old = await db.select({ id: itemOldKeys.itemId }).from(itemOldKeys).where(and(eq(itemOldKeys.keyPrefix, keyPrefix), eq(itemOldKeys.keyNumber, keyNumber), scope(itemOldKeys.projectId))).limit(2);
  if (old.length > 1) return "ambiguous";
  return old[0]?.id ?? null;
}
