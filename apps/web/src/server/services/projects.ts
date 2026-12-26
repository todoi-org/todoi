// Group / project / list behaviours shared by the routes and the seed. Spec: DESIGN.md › Project lifecycle,
// Lists & Status linking.
import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { initialStatus, statusChange } from "../../shared/completion";
import { LABEL_COLORS, type IconColor } from "../../shared/enums";
import { importedCommentBody, namesImporter, type ImportPlan, type PlanComment, type PlanItem, type PlanSubitem } from "../../shared/import";
import { isClosedStatus, listRolePatch, newListRole, statusForDone, type ItemStatus, type ListRole } from "../../shared/item-status";
import type { CreateProjectInput, DeletedList, DeleteListReport, UpdateListInput } from "../../shared/projects";
import { db, type Tx } from "../db";
import { nextPosition } from "../db/position";
import { comments, groups, itemAssignees, itemLabels, items, labels, lists, members, projects, trashedLists, users, type List, type Project } from "../db/schema";
import { itemIsLive, lockForRemoval } from "./lifecycle";
import { logActivity, quote } from "./activity";
import { rememberOldKeys } from "./itemKeys";
import { reviveTrashedList } from "./trashedLists";

/** The ids of every project the user is a member of (private projects are visible to members only). */
export const memberProjectIds = async (userId: string): Promise<string[]> => (await db.select({ projectId: members.projectId }).from(members).where(eq(members.userId, userId))).map((m) => m.projectId);

/** Reserve `count` consecutive item key numbers in a group and return the first (keys are per group, never reused). */
export async function issueKeyNumbers(tx: Tx | typeof db, groupId: string, count: number): Promise<number> {
  const [g] = await tx
    .update(groups)
    .set({ nextItemNumber: sql`${groups.nextItemNumber} + ${count}` })
    .where(eq(groups.id, groupId))
    .returning({ n: groups.nextItemNumber });
  if (!g) throw new Error("Group not found");
  return g.n - count;
}
export const issueKeyNumber = (tx: Tx | typeof db, groupId: string) => issueKeyNumbers(tx, groupId, 1);

export interface GroupMoveKeys {
  itemId: string;
  keyNumber: number;
}

/**
 * Move a project to another group (the viewer's permission is checked by the access layer: project owner + owner of
 * the destination group). Item keys are per group, so every keyed item of the project — archived and in Trash too —
 * takes a fresh number from the destination's counter, in its old order; `keys` (an Undo's `restore.keys`) hands back
 * numbers the destination issued before and no other project in it uses. The project goes to the end of the group's
 * shared order. Returns what an Undo needs: the old group and the old numbers.
 */
export async function moveProjectToGroup(projectId: string, groupId: string, keys: GroupMoveKeys[] = []): Promise<{ project: Project; rekeyed: number; restore: { groupId: string; keys: GroupMoveKeys[] } } | null> {
  return db.transaction(async (tx) => {
    // Every Item gets a new key below: they are taken before the Project, as an edit takes its Item and then asks for
    // the Project (its Log entry). The other way round the two deadlocked.
    await lockForRemoval(tx, { lists: eq(lists.projectId, projectId), items: eq(items.projectId, projectId) });
    const [cur] = await tx.select().from(projects).where(eq(projects.id, projectId)).for("update");
    if (!cur) return null;
    if (cur.groupId === groupId) return { project: cur, rekeyed: 0, restore: { groupId, keys: [] } };
    const [dest] = await tx.select().from(groups).where(eq(groups.id, groupId)).for("update");
    if (!dest) return null;
    const keyed = await tx.select({ id: items.id, keyNumber: items.keyNumber }).from(items).where(and(eq(items.projectId, projectId), isNotNull(items.keyNumber))).orderBy(asc(items.keyNumber));
    // Handed-back numbers: issued by the destination before, and free in every project of that group
    const wanted = new Map(keys.filter((k) => k.keyNumber < dest.nextItemNumber).map((k) => [k.itemId, k.keyNumber]));
    const siblings = (await tx.select({ id: projects.id }).from(projects).where(eq(projects.groupId, groupId))).map((p) => p.id);
    const taken = new Set(
      wanted.size && siblings.length
        ? (await tx.select({ n: items.keyNumber }).from(items).where(and(inArray(items.projectId, siblings), inArray(items.keyNumber, [...wanted.values()])))).map((r) => r.n)
        : [],
    );
    const next = new Map<string, number>();
    const fresh: string[] = [];
    for (const it of keyed) {
      const n = wanted.get(it.id);
      if (n != null && !taken.has(n)) {
        next.set(it.id, n);
        taken.add(n);
      } else fresh.push(it.id);
    }
    if (fresh.length) {
      const first = await issueKeyNumbers(tx, groupId, fresh.length);
      fresh.forEach((id, i) => next.set(id, first + i));
    }
    // Links that name the keys the items have now still find them (services/itemKeys.ts).
    await rememberOldKeys(tx, projectId, keyed);
    // (project, number) is unique: clear the old numbers before writing the new ones
    if (keyed.length) await tx.update(items).set({ keyNumber: null }).where(and(eq(items.projectId, projectId), isNotNull(items.keyNumber)));
    for (const it of keyed) await tx.update(items).set({ keyNumber: next.get(it.id)! }).where(eq(items.id, it.id));
    const position = await nextPosition(tx, projects, eq(projects.groupId, groupId));
    const [project] = await tx.update(projects).set({ groupId, position }).where(eq(projects.id, projectId)).returning();
    return { project: project!, rekeyed: keyed.length, restore: { groupId: cur.groupId, keys: keyed.map((it) => ({ itemId: it.id, keyNumber: it.keyNumber! })) } };
  });
}

/** Create a project with its lists from a template or by copying another project's lists; the creator becomes owner. */
export async function createProject(input: CreateProjectInput, userId: string, outer?: Tx): Promise<{ project: Project; lists: List[] }> {
  const run = async (tx: Tx) => {
    const position = await nextPosition(tx, projects, eq(projects.groupId, input.groupId));
    let seed: Array<ListRole & { name: string; icon: string | null; color: IconColor | null }> = (input.lists ?? []).map(([name, role]) => ({ name, ...newListRole(name, role), icon: null, color: null }));
    let copyFrom: Project | undefined;
    if (input.copyFrom) {
      [copyFrom] = await tx.select().from(projects).where(eq(projects.id, input.copyFrom));
      if (!copyFrom) throw new Error("Project to copy not found");
      const src = await tx.select().from(lists).where(eq(lists.projectId, input.copyFrom)).orderBy(asc(lists.position));
      seed = src.map((l) => ({ name: l.name, statusRole: l.statusRole, statusRolePinned: l.statusRolePinned, icon: l.icon, color: l.color }));
    }
    const [project] = await tx
      .insert(projects)
      .values({
        id: input.id,
        groupId: input.groupId,
        name: input.name,
        icon: input.icon ?? copyFrom?.icon ?? "kanban",
        color: input.color ?? copyFrom?.color ?? "blue",
        background: copyFrom?.background ?? null,
        visibility: input.visibility ?? copyFrom?.visibility ?? "private",
        defaultView: copyFrom?.defaultView ?? input.defaultView ?? "list",
        linkStatuses: copyFrom?.linkStatuses ?? true,
        checkedMove: copyFrom?.checkedMove ?? null,
        position,
      })
      .returning();
    const created = seed.length ? await tx.insert(lists).values(seed.map((l, i) => ({ id: nanoid(), projectId: project!.id, ...l, position: i }))).returning() : [];
    await tx.insert(members).values({ projectId: project!.id, userId, role: "owner" });
    return { project: project!, lists: created };
  };
  return outer ? run(outer) : db.transaction(run);
}

/**
 * Import a reviewed plan (Trello, CSV, older Markdown) as a new project — project, lists, labels, items, subitems and
 * comments in one transaction, keys from one counter bump. A todoi or Embridge file comes as its document instead
 * (importDocument.ts).
 */
export async function importProject({ id, groupId, name, plan }: { id: string; groupId: string; name: string; plan: ImportPlan }, userId: string): Promise<{ project: Project; lists: List[]; items: number }> {
  return db.transaction(async (tx) => {
    const { project, lists: made } = await createProject({ id, groupId, name, lists: plan.lists.map((l) => [l.name, l.statusRole ?? null]) }, userId, tx);
    // By position, not name: a file may repeat a list name.
    const byPosition = [...made].sort((a, b) => a.position - b.position);
    const labelRows = plan.labels.length ? await tx.insert(labels).values(plan.labels.map((l, i) => ({ id: nanoid(), projectId: project.id, name: l.name, color: l.color ?? LABEL_COLORS[i % LABEL_COLORS.length]! }))).returning() : [];
    const labelId = new Map(labelRows.map((l) => [l.name.toLowerCase(), l.id]));
    // The new Project's only member is the importer: an assignee that names them is kept, any other arrives unassigned (Review warns).
    const [me] = await tx.select({ name: users.name, nickname: users.nickname, email: users.email }).from(users).where(eq(users.id, userId));
    const assigned: Array<typeof itemAssignees.$inferInsert> = [];
    const total = plan.lists.reduce((n, l) => n + l.items.reduce((m, it) => m + 1 + it.subitems.length, 0), 0);
    let key = total ? await issueKeyNumbers(tx, project.groupId, total) : 0;
    const rows: Array<typeof items.$inferInsert> = [];
    const links: Array<typeof itemLabels.$inferInsert> = [];
    const notes: Array<typeof comments.$inferInsert> = [];
    const at = Date.now();
    const addComments = (itemId: string, list: PlanComment[]) => {
      const thread: Array<{ id: string; depth: number }> = [];
      for (const c of list) {
        const commentId = nanoid();
        while (thread.length && thread[thread.length - 1]!.depth >= c.depth) thread.pop();
        // A millisecond apart, so the file's order is the order comments show in.
        notes.push({ id: commentId, itemId, authorId: userId, body: importedCommentBody(c), replyToId: thread[thread.length - 1]?.id ?? null, createdAt: new Date(at + notes.length) });
        thread.push({ id: commentId, depth: c.depth });
      }
    };
    const addDetails = (itemId: string, it: PlanItem | PlanSubitem) => {
      addComments(itemId, it.comments ?? []);
      for (const n of it.labels ?? []) {
        const lab = labelId.get(n.toLowerCase());
        if (lab) links.push({ itemId, labelId: lab });
      }
      if (me && namesImporter(it.assignee, me)) assigned.push({ itemId, userId });
    };
    plan.lists.forEach((l, i) => {
      const lid = byPosition[i]?.id;
      if (!lid) return;
      // The item's own Status, else the list's role; a done item remembers it for reopening (the shared invariant).
      const state = (done: boolean, status: ItemStatus | null | undefined) => {
        const open = status && !isClosedStatus(status) ? status : (l.statusRole ?? null);
        return statusChange(initialStatus(open), done || isClosedStatus(status) ? statusForDone(true, status) : open);
      };
      l.items.forEach((it, position) => {
        const itemId = nanoid();
        rows.push({ id: itemId, listId: lid, projectId: project.id, title: it.title, description: it.description ?? null, startDate: it.start ?? null, dueDate: it.due ?? null, priority: it.priority ?? null, ...state(it.done, it.status), keyNumber: key++, position, createdBy: userId });
        addDetails(itemId, it);
        it.subitems.forEach((s, j) => {
          const subId = nanoid();
          rows.push({ id: subId, listId: lid, projectId: project.id, parentItemId: itemId, title: s.title, description: s.description ?? null, startDate: s.start ?? null, dueDate: s.due ?? null, priority: s.priority ?? null, ...state(s.done, s.status), keyNumber: key++, position: j, createdBy: userId });
          addDetails(subId, s);
        });
      });
    });
    for (let i = 0; i < rows.length; i += 500) await tx.insert(items).values(rows.slice(i, i + 500));
    for (let i = 0; i < notes.length; i += 500) await tx.insert(comments).values(notes.slice(i, i + 500));
    if (links.length) await tx.insert(itemLabels).values(links).onConflictDoNothing();
    for (let i = 0; i < assigned.length; i += 500) await tx.insert(itemAssignees).values(assigned.slice(i, i + 500)).onConflictDoNothing();
    await logActivity(tx, { projectId: project.id, actorId: userId, type: "settings", text: `imported ${rows.length} item${rows.length === 1 ? "" : "s"} into ${plan.lists.length} list${plan.lists.length === 1 ? "" : "s"}` });
    return { project, lists: made, items: rows.length };
  });
}

/**
 * Patch a list. A role in the patch is a person's pick and pins it; a new name alone gives the list the role that
 * name reads as, unless the role is pinned (listRoleForName). Either way a role change rewrites existing items only
 * when asked (never silently).
 */
export async function updateList(id: string, { applyToExisting, ...patch }: UpdateListInput): Promise<{ list: List; rewritten: number } | null> {
  return db.transaction(async (tx) => {
    const [cur] = await tx.select().from(lists).where(eq(lists.id, id)).for("update");
    if (!cur) return null;
    // An Inbox is one app-managed list: no role, whatever it is called.
    const role = cur.kind === "project" ? listRolePatch(cur, patch) : {};
    const [list] = await tx.update(lists).set({ ...patch, ...role }).where(eq(lists.id, id)).returning();
    if (!list) return null;
    let rewritten = 0;
    if ((patch.statusRole !== undefined || role.statusRole !== undefined) && applyToExisting && list.statusRole) {
      // The shared invariant in SQL: a closed role (Done, Canceled) remembers each open item's Status; any other role clears it.
      const done = isClosedStatus(list.statusRole);
      const rows = await tx
        .update(items)
        .set({ status: list.statusRole, done, priorStatus: done ? sql`case when ${items.done} or ${items.status} in ('DONE', 'CANCELED') then ${items.priorStatus} else ${items.status} end` : null })
        // Exactly the items the review dialog counted: live top-level items (archived ones keep their Status).
        .where(and(eq(items.listId, id), isNull(items.parentItemId), itemIsLive))
        .returning({ id: items.id });
      rewritten = rows.length;
    }
    return { list, rewritten };
  });
}

type Refusal = { ok: false; status: 400 | 404 | 409; message: string; fields?: Record<string, string> };
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Delete a project's list. Its live items go to `itemsTo` (another list of the project, after that list's
 * own) or, `withItems`, to the Trash; a list that still has some and says neither is refused. Archived and trashed
 * items, which still point at the list, move to `itemsTo` or the project's first other list. A List whose Items end up in
 * the Trash goes there too (trashedLists.ts): its Items wait in that other List remembering it, and restoring the List or
 * one of them brings it back. Items waiting here for another List in the Trash stay that List's: they move along quietly,
 * so restoring either List brings back only its own. Answers with what the list was, for Undo (`restoreList`).
 */
export async function deleteList(id: string, actorId: string, opts: { itemsTo?: string; withItems?: boolean; unusedAtVersion?: string }): Promise<{ ok: true; deleted: DeletedList; report: DeleteListReport } | Refusal> {
  return db.transaction(async (tx) => {
    const [list] = await tx.select().from(lists).where(eq(lists.id, id)).for("update");
    if (!list?.projectId) return { ok: false, status: 404, message: "Not found" };
    const projectId = list.projectId;
    if (opts.unusedAtVersion !== undefined) {
      // Include archived Items, Trash and any Item that could return here on uncheck. The List
      // stays locked during this check and the delete, so new foreign-key references can't race it.
      const [reference] = await tx.select({ id: items.id }).from(items)
        .where(or(eq(items.listId, id), eq(items.priorListId, id))).limit(1);
      if (reference || String(list.version) !== opts.unusedAtVersion) {
        const message = `Kept List ${quote(list.name)} because it has Items or was edited.`;
        return { ok: false, status: 409, message, fields: { unusedAtVersion: message } };
      }
    }
    const top = await tx
      .select({ id: items.id, position: items.position, trashedListId: items.trashedListId, live: sql<boolean>`${items.archivedAt} is null and ${items.deletedAt} is null`, archived: sql<boolean>`${items.archivedAt} is not null and ${items.deletedAt} is null` })
      .from(items)
      .where(and(eq(items.listId, id), isNull(items.parentItemId)))
      .orderBy(asc(items.position), asc(items.createdAt));
    // Another List's Items, in the Trash or archived, waiting here while that List is in the Trash: they stay its own
    const own = top.filter((r) => r.live || !r.trashedListId || r.trashedListId === id);
    const live = own.filter((r) => r.live);
    if (live.length && !opts.itemsTo && !opts.withItems) return { ok: false, status: 409, message: `${quote(list.name)} has ${plural(live.length, "item")}. Move them to another List or delete them with it.` };
    let dest: { id: string; name: string } | undefined;
    if (opts.itemsTo) {
      [dest] = await tx.select({ id: lists.id, name: lists.name }).from(lists).where(and(eq(lists.id, opts.itemsTo), eq(lists.projectId, projectId), ne(lists.id, id)));
      if (!dest) return { ok: false, status: 400, message: "Pick another List of this Project for its Items" };
    } else if (top.length) {
      [dest] = await tx.select({ id: lists.id, name: lists.name }).from(lists).where(and(eq(lists.projectId, projectId), ne(lists.id, id))).orderBy(asc(lists.position)).limit(1);
      if (!dest) return { ok: false, status: 409, message: "This is the Project's only List, and it still holds Items (archived or in the Trash). Add another List first." };
    }
    // "Delete them too" takes the archived ones as well: the dialog counts them as the List's (Undo brings them back,
    // still archived). Items already in the Trash move quietly, so restoring one from there still works.
    const archived = own.filter((r) => r.archived);
    const trashed = opts.withItems ? [...live, ...archived].map((r) => r.id) : [];
    if (trashed.length) await tx.update(items).set({ deletedAt: new Date() }).where(inArray(items.id, trashed));
    // Its Items are in the Trash now (these, or ones already there): the List goes to the Trash with them.
    if (!opts.itemsTo && (trashed.length || own.some((r) => !r.live && !r.archived))) {
      const { name, icon, color, statusRole, statusRolePinned, position, hidden, externalId } = list;
      const snapshot = { list: { name, icon, color, statusRole, statusRolePinned, position, hidden, externalId }, items: own.map(({ id: itemId, position: p }) => ({ id: itemId, position: p })), trashed, version: list.version };
      await tx.insert(trashedLists).values({ id, projectId, name, snapshot, deletedBy: actorId }).onConflictDoUpdate({ target: trashedLists.id, set: { projectId, name, snapshot, deletedBy: actorId, deletedAt: new Date() } });
      await tx.update(items).set({ trashedListId: id }).where(inArray(items.id, own.map((r) => r.id)));
    }
    if (dest && top.length) {
      // In their order, after the destination's own; subitems keep their places under their parents.
      const start = await nextPosition(tx, items, and(eq(items.listId, dest.id), isNull(items.parentItemId)));
      await tx.execute(sql`update ${items} set list_id = ${dest.id}, prior_list_id = null, position = ${start} + o.n - 1
        from (select id, row_number() over (order by position, created_at) as n from ${items} where list_id = ${id} and parent_item_id is null) o
        where ${items.id} = o.id`);
      await tx.update(items).set({ listId: dest.id }).where(eq(items.listId, id));
    }
    await tx.delete(lists).where(eq(lists.id, id));
    const moved = trashed.length ? 0 : dest ? live.length + archived.length : 0;
    const ofThem = archived.length && archived.length < trashed.length + moved ? ` (${archived.length} archived)` : "";
    const its = (n: number) => (archived.length === n ? plural(n, "archived item") : `${plural(n, "item")}${ofThem}`);
    const what = trashed.length ? ` and its ${its(trashed.length)}` : moved ? ` and moved its ${its(moved)} to ${quote(dest!.name)}` : "";
    await logActivity(tx, { projectId, actorId, type: "list", text: `deleted the List ${quote(list.name)}${what}` });
    const { name, icon, color, statusRole, statusRolePinned, position, hidden, externalId } = list;
    return { ok: true, deleted: { list: { id, projectId, name, icon, color, statusRole, statusRolePinned, position, hidden, externalId, version: list.version }, items: top.map(({ id: itemId, position: p }) => ({ id: itemId, position: p })), trashed }, report: { moved, archived: archived.length, movedTo: moved ? dest!.id : null } };
  });
}

/** Undo of `deleteList`: the list again, with the same id, and its items back where they were (only items still in its project). */
export async function restoreList({ projectId, list, items: placed, trashed }: DeletedList & { projectId: string }, actorId: string): Promise<{ ok: true } | Refusal> {
  if (list.projectId !== projectId) return { ok: false, status: 400, message: "That List belongs to another Project" };
  return db.transaction(async (tx) => {
    const [taken] = await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, list.id));
    if (taken) return { ok: false, status: 409, message: "That List is back already" };
    // A List that went to the Trash comes back from there, the Items that remember it with it.
    const [inTrash] = await tx.select().from(trashedLists).where(and(eq(trashedLists.id, list.id), eq(trashedLists.projectId, projectId))).for("update");
    if (inTrash) {
      await reviveTrashedList(tx, inTrash, trashed);
      await logActivity(tx, { projectId, actorId, type: "list", text: `restored the List ${quote(list.name)}` });
      return { ok: true };
    }
    await tx.insert(lists).values({ ...list, kind: "project" });
    const ids = placed.map((p) => p.id);
    for (const p of placed) await tx.update(items).set({ listId: list.id, position: p.position }).where(and(eq(items.id, p.id), eq(items.projectId, projectId), isNull(items.parentItemId)));
    if (ids.length) await tx.update(items).set({ listId: list.id }).where(and(inArray(items.parentItemId, ids), eq(items.projectId, projectId)));
    if (trashed.length) await tx.update(items).set({ deletedAt: null }).where(and(inArray(items.id, trashed), eq(items.projectId, projectId), isNotNull(items.deletedAt)));
    await logActivity(tx, { projectId, actorId, type: "list", text: `restored the List ${quote(list.name)}` });
    return { ok: true };
  });
}

/** Put a project's lists in the order `ids` names; its other lists follow in the order they had. */
export async function reorderLists(projectId: string, ids: string[]): Promise<{ ok: true; ids: string[] } | Refusal> {
  return db.transaction(async (tx) => {
    const current = await tx.select({ id: lists.id, position: lists.position }).from(lists).where(eq(lists.projectId, projectId)).orderBy(asc(lists.position), asc(lists.createdAt)).for("update");
    const known = new Set(current.map((l) => l.id));
    const named = [...new Set(ids)].filter((id) => known.has(id));
    if (!named.length) return { ok: false, status: 400, message: "Those Lists aren't in this Project" };
    const order = [...named, ...current.map((l) => l.id).filter((id) => !named.includes(id))];
    const was = new Map(current.map((l) => [l.id, l.position]));
    for (const [position, id] of order.entries()) if (was.get(id) !== position) await tx.update(lists).set({ position }).where(eq(lists.id, id));
    return { ok: true, ids: order };
  });
}

/** Lists of a project in order, with their live top-level item counts, and their archived ones (Delete list names them;
 * not another List's, waiting there while that List is in the Trash: deleteList leaves them to it). */
export async function listsWithCounts(projectId: string) {
  const ls = await db.select().from(lists).where(eq(lists.projectId, projectId)).orderBy(asc(lists.position));
  const counts = await db
    .select({ listId: items.listId, n: sql<number>`(count(*) filter (where ${itemIsLive}))::int`, archived: sql<number>`(count(*) filter (where ${items.archivedAt} is not null and ${items.deletedAt} is null and ${items.trashedListId} is null))::int` })
    .from(items)
    .where(and(eq(items.projectId, projectId), isNull(items.parentItemId)))
    .groupBy(items.listId);
  const byList = new Map(counts.map((c) => [c.listId, c]));
  return ls.map((list) => ({ list, count: byList.get(list.id)?.n ?? 0, archived: byList.get(list.id)?.archived ?? 0 }));
}
