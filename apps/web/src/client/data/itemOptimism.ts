import type { CreateItemInput, UpdateItemInput } from "../../shared/items";
import { keepAgentFacts } from "../../shared/creator";
import { applyCompletion, arrivingRole, checkedMoveTarget, initialStatus, retick, statusChange, untickForNext, type CheckedMoveProject } from "../../shared/completion";
import type { ItemStatus } from "../../shared/item-status";
import type { Item } from "./api";

/** Where a create lands: the list (with its Status role) and the project the API files it in */
export interface CreateDestination {
  listId: string;
  projectId: string | null;
  statusRole: ItemStatus | null;
}

/** The new item on its own, by the API's rules (Status and done from the list's role); its place is optimisticCreate's. */
export function predictCreated(vars: CreateItemInput, dest: CreateDestination): Item {
  const now = new Date().toISOString();
  const state = initialStatus(vars.status === undefined ? dest.statusRole : vars.status);
  return {
    version: 0,
    id: vars.id,
    title: vars.title,
    listId: dest.listId,
    projectId: dest.projectId,
    parentItemId: vars.parentItemId ?? null,
    keyNumber: null,
    description: vars.description ?? null,
    ...state,
    priority: vars.priority ?? null,
    startDate: vars.startDate ?? null,
    dueDate: vars.dueDate ?? null,
    dueTime: vars.dueTime ?? null,
    repeatRule: null,
    repeatCount: 0,
    cover: null,
    notification: null,
    unread: false,
    priorListId: null,
    trashedListId: null,
    position: 0,
    createdBy: null,
    creator: null,
    externalId: null,
    syncExtra: null,
    archivedAt: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    // A label named with the Item (quick add's #new) shows at once; the server's answer brings the id it settled on.
    labelIds: [...(vars.labelIds ?? []), ...(vars.newLabels ?? []).map((l) => l.id)],
    assigneeIds: vars.assigneeIds ?? [],
    attachmentCount: 0,
    blockedBy: [],
    blockedElsewhere: 0,
  };
}

/**
 * The item a create will produce, predicted by the API's own rules so nothing jumps when the refetch lands:
 * a Status from the list's role (and done in a Done list), and the place among the list's top-level
 * items (`placeAmongSiblings` on the server: top or end, siblings renumbered). Subitems go last.
 */
export function optimisticCreate(items: Item[], vars: CreateItemInput, dest: CreateDestination): Item[] {
  const item = predictCreated(vars, dest);
  if (vars.parentItemId) return [...items, { ...item, position: Math.max(-1, ...items.filter((it) => it.listId === dest.listId).map((it) => it.position)) + 1 }];
  const siblings = items.filter((it) => it.listId === dest.listId && !it.parentItemId).sort((x, y) => x.position - y.position || x.createdAt.localeCompare(y.createdAt));
  const at = vars.position === "top" ? 0 : siblings.length;
  const renumbered = new Map(siblings.map((it, i) => [it.id, i < at ? i : i + 1]));
  return [...items.map((it) => (renumbered.has(it.id) && it.position !== renumbered.get(it.id) ? { ...it, position: renumbered.get(it.id)! } : it)), { ...item, position: at }];
}

/** The item and its descendants, as one id set. */
export const familyIds = (items: readonly Item[], id: string) => {
  const ids = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const it of items) {
      if (!it.parentItemId || !ids.has(it.parentItemId) || ids.has(it.id)) continue;
      ids.add(it.id);
      grew = true;
    }
  }
  return ids;
};

/** What a move reads from the destination project: "Status follows List" and the lists' roles */
export interface MoveProject {
  linkStatuses?: boolean | null;
  lists: ReadonlyArray<{ id: string; statusRole: ItemStatus | null }>;
}

/**
 * A move within the project predicted by the API's rules (`moveItem`): the item lands at `position` among the list's
 * top-level items (siblings renumbered, the end without one) and, with "Status follows List" on, takes the Status its
 * new list's role gives it (`arrivingRole`). Predicting the Status too keeps the item window from showing its Status
 * field until the reply lands. `project` is the cached project detail; without it the Status stays.
 */
export function optimisticMove(items: Item[], id: string, listId: string, position: number | null | undefined, project: MoveProject | null | undefined): Item[] {
  const moving = items.find((it) => it.id === id);
  if (!moving) return items;
  const dest = project?.lists.find((l) => l.id === listId);
  const role = dest ? arrivingRole(dest, project?.linkStatuses, moving) : null;
  const moved = { ...moving, listId, ...(role ? statusChange(moving, role) : {}) };
  const rest = items.filter((it) => it.id !== id);
  const siblings = rest.filter((it) => it.listId === listId && !it.parentItemId).sort((a, b) => a.position - b.position);
  const at = position == null ? siblings.length : Math.max(0, Math.min(position, siblings.length));
  const order = [...siblings.slice(0, at), moved, ...siblings.slice(at)];
  const pos = new Map(order.map((it, i) => [it.id, i]));
  return [...rest.map((it) => (pos.has(it.id) ? { ...it, position: pos.get(it.id)! } : it)), { ...moved, position: pos.get(id)! }];
}

/**
 * An update predicted by the API's rules: the fields, then done / Status by the shared completion rules (a recurring
 * item that moves on to its next due unticks its Subitems; `retickSubitems`, its Undo, ticks them again), and —
 * "Checked items move to Done" — a check that takes the item (and its subitems) to the end of the Done list,
 * or an uncheck that sends it back. `project` is the cached project detail; without it nothing moves.
 */
export function optimisticUpdate(items: Item[], id: string, { links, ...changes }: Partial<Item> & Pick<UpdateItemInput, "links">, request: { done?: boolean; status?: ItemStatus | null; ifDue?: string; retickSubitems?: string[] }, project: CheckedMoveProject | null | undefined): Item[] {
  const cur = items.find((it) => it.id === id);
  if (!cur) return items;
  // Links are kept with what a file says about the Item (attachmentLinks.ts)
  if (links) changes = { ...changes, syncExtra: { ...cur.syncExtra, attachments: links } };
  // A corrected creator reads as edited at once; the server's answer brings who and when.
  // What is known of the agent, its AI and who answers for it, stays while the same agent is named.
  if (changes.creator) changes = { ...changes, creator: { ...keepAgentFacts(changes.creator, cur.creator), edit: { by: "", at: cur.creator?.edit?.at ?? new Date().toISOString() } } };
  const next = { ...cur, ...changes };
  const { patch, occurrence } = applyCompletion(next, request);
  const updated: Item = { ...next, ...patch };
  const subitems = new Map<string, Partial<Item>>();
  if (occurrence?.next || request.retickSubitems?.length) {
    const family = familyIds(items, id);
    const own = items.filter((it) => it.id !== id && family.has(it.id));
    for (const u of untickForNext(occurrence, own)) subitems.set(u.id, u.patch);
    if (!occurrence?.next) for (const s of own) if (!s.done && request.retickSubitems?.includes(s.id)) subitems.set(s.id, retick(s));
  }
  const withSubitems = (it: Item) => (subitems.has(it.id) ? { ...it, ...subitems.get(it.id) } : it);
  const to = request.done === undefined ? null : checkedMoveTarget(cur, updated.done, project, updated.status);
  if (!to) return items.map((it) => (it.id === id ? updated : withSubitems(it)));
  const end = Math.max(-1, ...items.filter((it) => it.listId === to && !it.parentItemId && it.id !== id).map((it) => it.position)) + 1;
  return items.map((it) => (it.id === id ? { ...updated, listId: to, priorListId: updated.done ? cur.listId : null, position: end } : it.parentItemId === id ? { ...withSubitems(it), listId: to } : withSubitems(it)));
}
