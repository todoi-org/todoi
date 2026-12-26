import { and, eq, exists, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";

import { TRASH_RETENTION_DAYS } from "../../shared/enums";
import { afterCommit, db, type Tx } from "../db";
import { activity, attachments, comments, groups, itemAssignees, itemLabels, itemRelations, items, itemWatchers, lists, members, projects, type Item } from "../db/schema";
import { logActivity, quote } from "./activity";
import { purgeTrashedLists, reviveListOf } from "./trashedLists";
import { drainUploadCleanup } from "./uploadCleanup";

/** Removal is inherited, not copied: restoring a container preserves each child's own state. `states`: which removals count. */
const itemContainersFree = (states: ReadonlyArray<"archived_at" | "deleted_at">) => {
  const removed = (alias: string) => sql.raw(states.map((c) => `${alias}.${c} is not null`).join(" or "));
  return sql`(
  (${items.projectId} is null or exists (
    select 1 from projects as container_project where container_project.id = ${items.projectId}
      and not (${removed("container_project")})
  )) and not exists (
    with recursive ancestors as (
      select id, parent_item_id, archived_at, deleted_at from items as parent where parent.id = ${items.parentItemId}
      union
      select parent.id, parent.parent_item_id, parent.archived_at, parent.deleted_at
      from items as parent join ancestors on parent.id = ancestors.parent_item_id
    ) select 1 from ancestors where ${removed("ancestors")}
  )
)`;
};
export const itemContainersLive = itemContainersFree(["archived_at", "deleted_at"]);
/** Neither the item nor its project or parent is in the Trash; archived ones pass (Search's "Include archived"). */
export const itemNotDeleted = and(isNull(items.deletedAt), itemContainersFree(["deleted_at"]));
/** The item, its project or its parent is archived. */
export const itemArchived = sql<boolean>`not (${and(isNull(items.archivedAt), itemContainersFree(["archived_at"]))})`;
export const itemIsLive = and(isNull(items.archivedAt), isNull(items.deletedAt), itemContainersLive);
/** Where an Item stands, its Project and parent included: "deleted" (in the Trash), "archived" or "live". */
export const itemState = sql<"live" | "archived" | "deleted">`case when not ${itemNotDeleted} then 'deleted' when ${itemArchived} then 'archived' else 'live' end`;

type LifecycleChange = { archived?: boolean; deleted?: boolean };
const timestamps = ({ archived, deleted }: LifecycleChange) => ({
  ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }),
  ...(deleted === undefined ? {} : { deletedAt: deleted ? new Date() : null }),
});

/** `outer`: run inside the caller's transaction (an item update that also archives or restores). */
export async function setItemLifecycle(id: string, change: LifecycleChange, actorId: string, fields: Partial<Item> = {}, outer?: Tx) {
  const update = async (connection: typeof db | Tx) => {
    const [item] = await connection.update(items).set({ ...fields, ...timestamps(change) }).where(eq(items.id, id)).returning();
    return item;
  };
  if (change.archived === undefined && change.deleted === undefined) return update(outer ?? db);
  const run = async (tx: Tx) => {
    // Out of the Trash or the Archive while its List is in the Trash: the List comes back first, with the Item in it.
    if (change.deleted === false || change.archived === false) await reviveListOf(tx, id, actorId);
    const item = await update(tx);
    if (item) {
      const verb = change.deleted ? "deleted" : change.archived ? "archived" : "restored";
      await logActivity(tx, { projectId: item.projectId, actorId, type: "item", text: `${verb} ${quote(item.title)}`, itemId: id, itemKey: item.keyNumber == null ? null : String(item.keyNumber) });
    }
    return item;
  };
  return outer ? run(outer) : db.transaction(run);
}

export async function setProjectLifecycle(id: string, change: LifecycleChange) {
  const [project] = await db.update(projects).set(timestamps(change)).where(eq(projects.id, id)).returning();
  return project;
}

/** Restore a project from the archive or the Trash; a group deleted around it comes back with it, or it would stay out of sight. */
export async function restoreProject(id: string) {
  return db.transaction(async (tx) => {
    const [project] = await tx.update(projects).set(timestamps({ archived: false, deleted: false })).where(eq(projects.id, id)).returning();
    if (project) await tx.update(groups).set({ deletedAt: null }).where(and(eq(groups.id, project.groupId), isNotNull(groups.deletedAt)));
    return project;
  });
}

export type GroupDeletion = { ok: true; projectIds: string[] } | { ok: false; status: 404 | 409 | 403; message: string };
/**
 * Delete a group (soft). One that still holds live projects is deleted only `withProjects`, and then those projects go
 * to the Trash with it, which takes their owner: the viewer must own every one of them. Archived projects stay
 * archived; restoring any project of the group brings the group back (`restoreProject`).
 */
export async function deleteGroup(id: string, actorId: string, withProjects: boolean): Promise<GroupDeletion> {
  return db.transaction(async (tx) => {
    const inside = await tx.select({ id: projects.id, name: projects.name }).from(projects).where(and(eq(projects.groupId, id), isNull(projects.archivedAt), isNull(projects.deletedAt)));
    if (inside.length && !withProjects) return { ok: false, status: 409, message: "This group still has Projects" };
    const ids = inside.map((p) => p.id);
    if (ids.length) {
      const owned = new Set((await tx.select({ projectId: members.projectId }).from(members).where(and(inArray(members.projectId, ids), eq(members.userId, actorId), eq(members.role, "owner")))).map((m) => m.projectId));
      const other = inside.find((p) => !owned.has(p.id));
      if (other) return { ok: false, status: 403, message: `${quote(other.name)} belongs to someone else. Ask its owner to move or delete it first` };
      await tx.update(projects).set(timestamps({ deleted: true })).where(inArray(projects.id, ids));
    }
    const [row] = await tx.update(groups).set({ deletedAt: new Date() }).where(eq(groups.id, id)).returning({ id: groups.id });
    return row ? { ok: true, projectIds: ids } : { ok: false, status: 404, message: "Not found" };
  });
}

/** Undo a group's deletion: the group and those of `projectIds` that went to the Trash with it (still in it, still the actor's). */
export async function restoreGroup(id: string, actorId: string, projectIds: string[]) {
  return db.transaction(async (tx) => {
    const [row] = await tx.update(groups).set({ deletedAt: null }).where(eq(groups.id, id)).returning({ id: groups.id });
    if (!row || !projectIds.length) return row;
    const owned = tx.select({ projectId: members.projectId }).from(members).where(and(eq(members.userId, actorId), eq(members.role, "owner")));
    await tx.update(projects).set(timestamps({ deleted: false })).where(and(inArray(projects.id, projectIds), eq(projects.groupId, id), inArray(projects.id, owned)));
    return row;
  });
}

/** Foreign keys remove dependents; the attachment trigger queues file cleanup in the same commit. */
export async function destroyItem(id: string) {
  const [item] = await db.delete(items).where(eq(items.id, id)).returning({ id: items.id });
  await afterCommit(drainUploadCleanup);
  return item;
}

/**
 * The Undo of adding an Item (the Calendar's "+" or a double-click on a day): it never really existed,
 * so it goes for good with its Log entries instead of to the Trash. Only while it is still the caller's alone
 * (`sharedSinceAdded`); otherwise it goes to the Trash like any delete, so an Undo never wipes anyone else's work.
 * `purged` says which it was; null when there is no such Item. Delete forever itself (`destroyItem`) keeps the Log.
 */
export async function undoCreate(id: string, actorId: string): Promise<{ purged: boolean } | null> {
  return db.transaction(async (tx) => {
    const [item] = await tx.select().from(items).where(eq(items.id, id)).for("update");
    if (!item) return null;
    if (await sharedSinceAdded(tx, item, actorId)) {
      if (!item.deletedAt) await setItemLifecycle(id, { deleted: true }, actorId, {}, tx);
      return { purged: false };
    }
    await tx.delete(activity).where(eq(activity.itemId, id));
    await tx.delete(items).where(eq(items.id, id));
    return { purged: true };
  });
}

/**
 * Whether an Item is more than its maker's own fresh addition: someone else made it, corrected its creator, logged a change on it or was
 * told about it (a watcher, an assignee, an Inbox notification, which may also have been emailed), or it has gathered
 * things of its own (Subitems, Comments, files, links to other Items).
 */
async function sharedSinceAdded(tx: Tx, item: Item, actorId: string): Promise<boolean> {
  if (item.createdBy !== actorId || (item.creator?.edit && item.creator.edit.by !== actorId)) return true;
  const id = item.id;
  const one = sql`1`;
  const shared: SQL[] = [
    exists(tx.select({ one }).from(items).where(eq(items.parentItemId, id))),
    exists(tx.select({ one }).from(comments).where(eq(comments.itemId, id))),
    exists(tx.select({ one }).from(attachments).where(eq(attachments.itemId, id))),
    exists(tx.select({ one }).from(itemRelations).where(or(eq(itemRelations.itemId, id), eq(itemRelations.targetId, id)))),
    exists(tx.select({ one }).from(activity).where(and(eq(activity.itemId, id), or(isNull(activity.actorId), ne(activity.actorId, actorId))))),
    exists(tx.select({ one }).from(itemWatchers).where(and(eq(itemWatchers.itemId, id), ne(itemWatchers.userId, actorId)))),
    exists(tx.select({ one }).from(itemAssignees).where(and(eq(itemAssignees.itemId, id), ne(itemAssignees.userId, actorId)))),
    exists(tx.select({ one }).from(items).where(and(isNotNull(items.notification), sql`${items.notification}->>'aboutItemId' = ${id}`))),
  ];
  const [row] = (await tx.execute<{ shared: boolean }>(sql`select ${or(...shared)} as shared`)).rows;
  return !!row?.shared;
}

/**
 * Takes the Lists and Items a delete is about to remove, before it takes what holds them (their Project, the account):
 * the Lists first, then the Items. A change being written holds one of them and then asks for the Project or the
 * account (the foreign keys of the Item or Log entry it adds); a delete that held those first and reached the Lists and
 * Items through its cascade deadlocked with it (40P01, five times in the dev database's log, 2026-12-19 to 21).
 *
 * The order is the one that stops most writers before they hold anything: adding an Item starts by taking its List
 * (routes/items.ts), and an edit by taking its Item. The Lists are taken without their keys (FOR NO KEY UPDATE), which
 * keeps an Item being added out and still lets an edit that holds its Item point it at a List here, finish and let go.
 * Not every writer keeps one order (a check that moves its Item to Done, a duplicate): those can still meet a delete.
 */
export async function lockForRemoval(tx: Tx, where: { lists: SQL | undefined; items: SQL | undefined }) {
  await tx.select({ id: lists.id }).from(lists).where(where.lists).orderBy(lists.id).for("no key update");
  await tx.select({ id: items.id }).from(items).where(where.items).orderBy(items.id).for("update");
}

/**
 * Takes the Items a change reaches through what hangs off them (a file, a Comment, a relation, a label), before it takes
 * those rows, and in the same order (by id). Writing such a row writes its Item too (the triggers that raise its version
 * and stamp it for the change feed), so a change that began with the row held it and then asked for the Item, while a
 * delete held the Items and then reached the row through its cascade (40P01: a Project's delete was refused because an
 * image in it was getting its preview).
 */
export async function takeItems(tx: Tx, where: SQL | undefined) {
  await tx.select({ id: items.id }).from(items).where(where).orderBy(items.id).for("update");
}
/** The Item a file or a Comment hangs off, for `takeItems` */
export const itemOf = (table: typeof attachments | typeof comments, id: string) => inArray(items.id, db.select({ id: table.itemId }).from(table).where(eq(table.id, id)));

/** The Items a label is on, for `takeItems` */
export const itemsWithLabel = (id: string) => inArray(items.id, db.select({ id: itemLabels.itemId }).from(itemLabels).where(eq(itemLabels.labelId, id)));

/** Deletes a Project forever, with everything in it; it waits for a change being written into it (lockForRemoval). */
export async function destroyProject(id: string) {
  const project = await db.transaction(async (tx) => {
    await lockForRemoval(tx, { lists: eq(lists.projectId, id), items: eq(items.projectId, id) });
    const [gone] = await tx.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id });
    return gone;
  });
  await afterCommit(drainUploadCleanup);
  return project;
}

/**
 * The Trash keeps what's in it for TRASH_RETENTION_DAYS (the promise the UI makes), then it goes for good:
 * items, projects and Lists whose own removal is that old, with everything under them (cascades), files included.
 */
export async function purgeTrash(days = TRASH_RETENTION_DAYS): Promise<{ items: number; projects: number; lists: number }> {
  const cutoff = sql`now() - ${days} * interval '1 day'`;
  const result = await db.transaction(async (tx) => {
    const expired = and(isNotNull(projects.deletedAt), lt(projects.deletedAt, cutoff));
    const ids = (await tx.select({ id: projects.id }).from(projects).where(expired)).map((p) => p.id);
    // A Project restored while this waited for a change being written into it stays (the condition is asked again)
    if (ids.length) await lockForRemoval(tx, { lists: inArray(lists.projectId, ids), items: inArray(items.projectId, ids) });
    const gone = ids.length ? await tx.delete(projects).where(and(inArray(projects.id, ids), expired)).returning({ id: projects.id }) : [];
    const goneLists = await purgeTrashedLists(tx, days);
    // Deleting a parent removes its subitems too (the parent key cascades).
    const goneItems = await tx.delete(items).where(and(isNotNull(items.deletedAt), lt(items.deletedAt, cutoff))).returning({ id: items.id });
    return { items: goneItems.length, projects: gone.length, lists: goneLists };
  });
  if (result.items || result.projects) await drainUploadCleanup();
  return result;
}
