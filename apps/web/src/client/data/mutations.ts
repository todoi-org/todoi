// Item and list mutations with optimistic cache patches. Each mutation knows the items scope it touches so the patch lands in the right cache.
import { useMutation, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { nanoid } from "nanoid";
import { useCallback, useEffect, useRef } from "react";

import type { ItemStatus } from "../../shared/item-status";
import type { CreateItemInput, DuplicateItemInput, MoveItemInput, UpdateItemInput } from "../../shared/items";
import type { CreateListInput, DeletedList, DeleteListReport, UpdateListInput } from "../../shared/projects";
import { ITEM_CHANGE } from "./itemChange";
import { familyIds, optimisticCreate, optimisticMove, optimisticUpdate } from "./itemOptimism";
export { optimisticCreate } from "./itemOptimism";
import { api, ApiError, unwrap, type DuplicateResult, type Item, type MoveResult, type ProjectDetail, type UpdatedItem } from "./api";
import { keys } from "./queries";
import { catchUp, NOT_ROW_KINDS } from "./sync";

export const newId = () => nanoid();

/** A call that reports its own failure (next to its draft, in an Undo toast, in a summary) passes `quiet`. */
export type Quiet = { quiet?: boolean };

export type ItemsScope = { projectId: string } | { listId: string };
/** The caller's Inbox as an items scope (its list id is the server's to know). */
export const INBOX_SCOPE = { listId: "inbox" } as const;
/** A project's items, or the Inbox's when there is no project. */
export const scopeOf = (projectId: string | null): ItemsScope => (projectId ? { projectId } : INBOX_SCOPE);

/**
 * What any item change can leave stale besides the items cache it patched (DESIGN.md › Data freshness):
 * the sidebar and Projects counts, Archive and Trash, the Inbox badge, item details, activity and search.
 * Caches on screen refetch at once; the rest are only marked stale and refetch when shown.
 */
export const ITEM_DEPENDENTS: readonly QueryKey[] = [keys.groups, ["archive"], ["item"], ["activity"], ["search"]];

/** Mark these queries stale (those on screen refetch); resolves once the refetches are done. */
export const invalidate = (qc: QueryClient, queryKeys: readonly QueryKey[]) => Promise.all(queryKeys.map((queryKey) => qc.invalidateQueries({ queryKey })));

/** What the change feed can't patch: results computed per query rather than rows (archive lists, activity, search). */
export const NOT_ROWS: readonly QueryKey[] = NOT_ROW_KINDS.map((kind) => [kind]);
/**
 * The sidebar's counts too: by the time the feed answers, this device's own change is already in its stored replies
 * (the acknowledgement), so the feed can't tell whether it moved a count. Other devices' changes it can (syncModel ›
 * foldFeed).
 */
const OWN_EDIT_FALLOUT: readonly QueryKey[] = [...NOT_ROWS, keys.groups];
/**
 * After a confirmed item change: catch up through the change feed (docs/adr/0004), which brings the change and its
 * side effects (keys, counts, other people's edits) as rows, then refresh only what isn't rows. If the feed can't be
 * reached, refresh `scopes` whole as before.
 */
export const afterItemChange = (qc: QueryClient, scopes: readonly QueryKey[]) => catchUp().then((ok) => invalidate(qc, ok ? OWN_EDIT_FALLOUT : scopes));

/** Optimistic helper: patch the scope's items cache before the request, roll back on error, refetch after. */
function useOptimistic<TVars extends { id: string } & Quiet, TResult>(scope: ItemsScope, mutationFn: (vars: TVars) => Promise<TResult>, patch: (items: Item[], vars: TVars) => Item[], extraKeys: QueryKey[] | ((vars: TVars) => QueryKey[]) = []) {
  const qc = useQueryClient();
  const key = keys.items(scope);
  const mutation = useMutation({
    mutationKey: ITEM_CHANGE,
    mutationFn,
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<Item[]>(key);
      qc.setQueryData<Item[]>(key, (old = []) => patch(old, vars));
      return { previous };
    },
    // Roll back; the query client's mutation cache says why (src/client/queryClient.ts).
    onError: (err, _vars, ctx) => {
      if (err instanceof ApiError && err.operationId) return;
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSettled: (_data, _err, vars) => void afterItemChange(qc, [key, ...ITEM_DEPENDENTS, ...(typeof extraKeys === "function" ? extraKeys(vars) : extraKeys)]),
  });
  // TanStack Query answers only the latest mutate() of a component: of two quick changes the first got no toast, and no
  // place in the Undo history. Here every call gets its answer, as long as the view that asked is there. One that was
  // still waiting (offline) when an Undo put the same Item back has nothing left to say.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  const asked = useRef(0);
  const putBack = useRef(new Map<string, number>());
  const send = mutation.mutateAsync;
  const mutateAsync = useCallback(
    (vars: TVars) => {
      if (vars.quiet) putBack.current.set(vars.id, ++asked.current);
      return send(vars);
    },
    [send],
  );
  const mutate = useCallback(
    (vars: TVars, { onSuccess }: { onSuccess?: (result: TResult) => void } = {}) => {
      const at = ++asked.current;
      void send(vars).then(
        (result) => { if (here.current && (putBack.current.get(vars.id) ?? 0) < at) onSuccess?.(result); },
        () => { /* The query client says why */ },
      );
    },
    [send],
  );
  return { ...mutation, mutate, mutateAsync };
}


export function useCreateItem(scope: ItemsScope) {
  const qc = useQueryClient();
  const projectId = "projectId" in scope ? scope.projectId : null;
  const destOf = (vars: CreateItemInput, cached: Item[]) => {
    // Without a list the API files the item in the caller's Inbox: the list the Inbox screen's items are in.
    const listId = vars.listId ?? cached[0]?.listId ?? ("listId" in scope ? scope.listId : "");
    const list = projectId ? qc.getQueryData<ProjectDetail>(keys.project(projectId))?.lists.find((l) => l.id === listId) : undefined;
    return { listId, projectId, statusRole: list?.statusRole ?? null };
  };
  return useOptimistic(
    scope,
    // The returned record (its key, server timestamps) is on screen by now: the acknowledgement projects it with the
    // changes still queued (sync.ts › replay), so its place agrees with theirs.
    (vars: CreateItemInput) =>
      api.api.items.$post({ json: vars }).then(async (r) => {
        const made = await unwrap<Item>(r);
        if (projectId && vars.newLabels?.length) void qc.invalidateQueries({ queryKey: keys.labels(projectId) });
        return made;
      }),
    (items, vars) => optimisticCreate(items, vars, destOf(vars, items)),
    projectId ? [keys.project(projectId)] : [],
  );
}

export function useUpdateItem(scope: ItemsScope) {
  const qc = useQueryClient();
  return useOptimistic(
    scope,
    ({ quiet: _quiet, ...vars }: { id: string } & Quiet & UpdateItemInput) => api.api.items[":id"].$patch({ param: { id: vars.id }, json: vars }).then((r) => unwrap<UpdatedItem>(r)),
    // The API's own rules predict the result: a recurring item moves to its next due, a checked item to the Done list.
    (items, { id, quiet: _quiet, done, status, ifDue, retickSubitems, ...changes }) => {
      const projectId = items.find((it) => it.id === id)?.projectId;
      return optimisticUpdate(items, id, changes as Partial<Item>, { done, status, ifDue, retickSubitems }, projectId ? qc.getQueryData<ProjectDetail>(keys.project(projectId)) : null);
    },
  );
}

export function useDeleteItem(scope: ItemsScope) {
  const projectId = "projectId" in scope ? scope.projectId : null;
  return useOptimistic(
    scope,
    ({ id }: { id: string } & Quiet) => api.api.items[":id"].$delete({ param: { id } }).then((r) => unwrap<void>(r)),
    (items, { id }) => items.filter((it) => it.id !== id && it.parentItemId !== id),
    projectId ? [keys.project(projectId)] : [],
  );
}

/**
 * The Undo of adding an Item: the API removes it for good, Log entries too, while it is still the caller's own, and
 * otherwise moves it to the Trash; `purged` says which. Either way it leaves the screen at once.
 */
export function useUndoCreate(scope: ItemsScope) {
  const projectId = "projectId" in scope ? scope.projectId : null;
  return useOptimistic(
    scope,
    ({ id }: { id: string } & Quiet) => api.api.items[":id"].creation.$delete({ param: { id } }).then((r) => unwrap<{ purged: boolean }>(r)),
    (items, { id }) => {
      const family = familyIds(items, id);
      return items.filter((it) => !family.has(it.id));
    },
    projectId ? [keys.project(projectId)] : [],
  );
}

/**
 * Restore the existing record, then fetch its complete relationships instead of reconstructing it. The scope's Items
 * are fetched again too: the delete dropped the Item's Subitems from this page's copy, and the change feed only brings
 * rows that changed, which they didn't (Undo looked like it lost the checklist until a reload).
 */
export function useRestoreItem(scope: ItemsScope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string } & Quiet) => api.api.items[":id"].$patch({ param: { id }, json: { deleted: false } }).then((r) => unwrap(r)),
    onSuccess: async () => {
      await afterItemChange(qc, [keys.items(scope), ...ITEM_DEPENDENTS, ...("projectId" in scope ? [keys.project(scope.projectId)] : [])]);
      await qc.invalidateQueries({ queryKey: keys.items(scope) });
    },
  });
}

export function useSetItemLabels(scope: ItemsScope) {
  return useOptimistic(
    scope,
    (vars: { id: string; labelIds: string[] }) => api.api.items[":id"].labels.$put({ param: { id: vars.id }, json: { labelIds: vars.labelIds } }).then((r) => unwrap<{ labelIds: string[] }>(r)),
    (items, { id, labelIds }) => items.map((it) => (it.id === id ? { ...it, labelIds } : it)),
  );
}

export function useSetItemAssignees(scope: ItemsScope) {
  return useOptimistic(
    scope,
    (vars: { id: string; userIds: string[] }) => api.api.items[":id"].assignees.$put({ param: { id: vars.id }, json: { userIds: vars.userIds } }).then((r) => unwrap<{ userIds: string[] }>(r)),
    (items, { id, userIds }) => items.map((it) => (it.id === id ? { ...it, assigneeIds: userIds } : it)),
  );
}

/**
 * Move within or across lists; the server returns what changed (list, Status, key, adjustments) for the toast.
 * `toProjectId` names another project (or null for an Inbox): the family leaves this cache, and both sides refresh.
 */
export function useMoveItem(scope: ItemsScope) {
  const qc = useQueryClient();
  const projectId = "projectId" in scope ? scope.projectId : null;
  return useOptimistic(
    scope,
    (vars: { id: string; toProjectId?: string | null } & Quiet & MoveItemInput) => api.api.items[":id"].move.$post({ param: { id: vars.id }, json: { listId: vars.listId, position: vars.position, restore: vars.restore } }).then((r) => unwrap<MoveResult>(r)),
    (items, { id, listId, position, toProjectId }) => {
      if (toProjectId !== undefined && toProjectId !== projectId) {
        const family = familyIds(items, id);
        return items.filter((it) => !family.has(it.id));
      }
      return optimisticMove(items, id, listId, position, projectId ? qc.getQueryData<ProjectDetail>(keys.project(projectId)) : null);
    },
    // Across projects both sides change (items, keys, labels, counts); inactive caches only go stale.
    ({ toProjectId }) => (toProjectId === undefined ? (projectId ? [keys.project(projectId)] : []) : [["items"], ["project"], ["labels"]]),
  );
}

/**
 * Copy an item (with its subitems) into a list. The API decides keys, labels and placement, so nothing is
 * predicted: a copy in this scope lands from the response; a copy elsewhere only refreshes that destination.
 */
export function useDuplicateItem(scope: ItemsScope) {
  const qc = useQueryClient();
  const projectId = "projectId" in scope ? scope.projectId : null;
  return useMutation({
    mutationFn: ({ sourceId, id, listId }: { sourceId: string; toProjectId: string | null } & DuplicateItemInput) =>
      api.api.items[":id"].duplicate.$post({ param: { id: sourceId }, json: { id, listId } }).then((r) => unwrap<DuplicateResult>(r)),
    // A copy in this scope (same project, or the Inbox) lands from the response; the refetch follows.
    onSuccess: (made, { toProjectId }) => {
      if (toProjectId === projectId) qc.setQueryData<Item[]>(keys.items(scope), (old) => (old ? [...old.filter((it) => !made.items.some((m) => m.id === it.id)), ...made.items] : old));
    },
    onSettled: (_data, _err, { toProjectId }) =>
      void afterItemChange(qc, [keys.items(scope), ...ITEM_DEPENDENTS, ...(toProjectId ? [keys.project(toProjectId), keys.items({ projectId: toProjectId }), ["labels"]] : [["items"]])]),
  });
}

// ── Lists ──────────────────────────────────────────────────────────────────────
export function useCreateList(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: Omit<CreateListInput, "projectId">) => api.api.lists.$post({ json: { ...vars, projectId } }).then((r) => unwrap<{ version: number }>(r)),
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.project(projectId) }),
  });
}

/** A list update made of these changes only the list's look, which no Item shows */
const LIST_LOOK_KEYS = new Set(["id", "quiet", "icon", "color"]);

export function useUpdateList(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    // `rewritten`: how many items an applyToExisting role change updated.
    mutationFn: ({ quiet: _quiet, ...vars }: { id: string } & Quiet & UpdateListInput) => api.api.lists[":id"].$patch({ param: { id: vars.id }, json: vars }).then((r) => unwrap<{ rewritten: number; list: { statusRole: ItemStatus | null } }>(r)),
    // The sync model shows the change in the cached project at once (syncModel › reconcileSnapshot). A new icon or color
    // changes only the project; a name or role reaches items: a role applied to existing items changes their Status and
    // done, so counts and activity too.
    onSettled: (_data, _err, vars) =>
      void (Object.keys(vars).every((k) => LIST_LOOK_KEYS.has(k)) ? qc.invalidateQueries({ queryKey: keys.project(projectId) }) : afterItemChange(qc, [keys.project(projectId), keys.items({ projectId }), ...ITEM_DEPENDENTS])),
  });
}

/** Delete list: a list with items says where they go, `itemsTo` another list or `withItems` the Trash.
 * Answers with what the list was, which `useRestoreList` takes back (Undo). */
export function useDeleteList(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, itemsTo, withItems }: { id: string; itemsTo?: string; withItems?: boolean }) =>
      api.api.lists[":id"].$delete({ param: { id }, query: { ...(itemsTo ? { itemsTo } : {}), ...(withItems ? { withItems: "true" as const } : {}) } }).then((r) => unwrap<DeletedList & DeleteListReport>(r)),
    // Items moved or went to the Trash: the project, its items and every count that shows them
    onSettled: () => void afterItemChange(qc, [keys.project(projectId), keys.items({ projectId }), ...ITEM_DEPENDENTS]),
  });
}

/** The project's lists in a new order: every list's id, hidden ones too. The sync model reorders the
 * cached project at once, so a drop lands before the server answers. */
export function useReorderLists(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ids }: { ids: string[] } & Quiet) => api.api.lists.order.$post({ json: { projectId, ids } }).then((r) => unwrap<{ ids: string[] }>(r)),
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.project(projectId) }),
  });
}

export function useRestoreList(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ quiet: _quiet, ...deleted }: DeletedList & Quiet) => api.api.lists.restore.$post({ json: { ...deleted, projectId } }).then((r) => unwrap<void>(r)),
    onSettled: () => void afterItemChange(qc, [keys.project(projectId), keys.items({ projectId }), ...ITEM_DEPENDENTS]),
  });
}
