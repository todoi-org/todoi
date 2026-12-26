// TanStack Query hooks for the workspace: groups + projects (sidebar), one project with its lists,
// the items of a project or the Inbox, labels. Keys are grouped so a mutation can invalidate a scope.
import { CancelledError, infiniteQueryOptions, queryOptions, useQuery, type FetchQueryOptions, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { create } from "zustand";

import type { ItemStatus } from "../../shared/item-status";
import { api, ApiError, unwrap, type GroupWithProjects, type Item, type ItemDetails, type ItemLocation, type Label, type ProjectDetail, type ActivityEntry, type FullSearchPage, type SearchHit, type SearchPerson } from "./api";
import { useSyncState } from "./sync";

export const keys = {
  groups: ["groups"] as const,
  project: (id: string) => ["project", id] as const,
  projectLink: (slug: string) => ["project-link", slug] as const,
  itemByKey: (projectId: string, key: string) => ["item-key", projectId, key.toUpperCase()] as const,
  items: (scope: { projectId: string } | { listId: string }) => ["items", scope] as const,
  itemDetails: (id: string) => ["item", id, "details"] as const,
  itemLocation: (id: string) => ["item", id, "location"] as const,
  labels: (projectId: string) => ["labels", projectId] as const,
  activity: (projectId: string) => ["activity", projectId] as const,
  search: (q: string) => ["search", q] as const,
  // Under "search", so item changes refresh them too (ITEM_DEPENDENTS); not kept for offline use (sync.ts queryPath).
  fullSearch: (p: FullSearchParams) => ["search", { full: p }] as const,
  searchPeople: ["search", { people: true }] as const,
};

export const groupsQuery = () =>
  queryOptions({
    queryKey: keys.groups,
    queryFn: ({ signal }) => api.api.groups.$get(undefined, { init: { signal } }).then((r) => unwrap<GroupWithProjects[]>(r)),
  });

/**
 * fetchQuery for an action that waits for the answer (a drop's Lists, a notification's Item). When a saved change is
 * acknowledged, the sync layer aborts the snapshots under way, since they may predate it (sync.ts › replay), and only
 * shown queries start again by themselves: this one is asked again, rather than fail the action with "CancelledError".
 */
export async function fetchSnapshot<T, K extends QueryKey>(qc: QueryClient, options: FetchQueryOptions<T, Error, T, K>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await qc.fetchQuery(options);
    } catch (err) {
      if (!(err instanceof CancelledError) || tries === 3) throw err;
    }
  }
}

export const projectQuery = (id: string) =>
  queryOptions({
    queryKey: keys.project(id),
    queryFn: ({ signal }) => api.api.projects[":id"].$get({ param: { id } }, { init: { signal } }).then((r) => unwrap<ProjectDetail>(r)),
    enabled: !!id,
    gcTime: Infinity,
  });

// "Doesn't exist" and "not yours" are answers, not hiccups.
const retryUnlessAnswered = (n: number, err: unknown) => !(err instanceof ApiError && err.status < 500) && n < 1;

/** The project behind the short id in a link (/epd5vjxy38). A slug never changes, so the answer keeps. */
export const projectLinkQuery = (slug: string) =>
  queryOptions({
    queryKey: keys.projectLink(slug),
    queryFn: ({ signal }) => api.api.projects.$get({ query: { slug } }, { init: { signal } }).then((r) => unwrap<{ id: string; slug: string }>(r)),
    staleTime: Infinity,
    retry: retryUnlessAnswered,
  });

/** The id of the item a link names by key (?item=MP-102) when it is not among the project's live items. */
export const itemByKeyQuery = (projectId: string, key: string) =>
  queryOptions({
    queryKey: keys.itemByKey(projectId, key),
    queryFn: ({ signal }) => api.api.projects[":id"].items[":key"].$get({ param: { id: projectId, key } }, { init: { signal } }).then((r) => unwrap<{ id: string }>(r)),
    retry: retryUnlessAnswered,
  });

export const projectItemsQuery = (projectId: string) =>
  queryOptions({
    queryKey: keys.items({ projectId }),
    queryFn: ({ signal }) => api.api.items.$get({ query: { projectId } }, { init: { signal } }).then((r) => unwrap<Item[]>(r)),
    enabled: !!projectId,
    gcTime: Infinity,
  });

/** The caller's Inbox (no listId) or any one list. */
export const listItemsQuery = (listId?: string) =>
  queryOptions({
    queryKey: keys.items({ listId: listId ?? "inbox" }),
    queryFn: ({ signal }) => api.api.items.$get({ query: listId ? { listId } : {} }, { init: { signal } }).then((r) => unwrap<Item[]>(r)),
  });

export const labelsQuery = (projectId: string) =>
  queryOptions({
    queryKey: keys.labels(projectId),
    queryFn: ({ signal }) => api.api.labels.$get({ query: { projectId } }, { init: { signal } }).then((r) => unwrap<Label[]>(r)),
    enabled: !!projectId,
    gcTime: Infinity,
  });

export const itemDetailsQuery = (id: string) =>
  queryOptions({
    queryKey: keys.itemDetails(id),
    queryFn: ({ signal }) => api.api.items[":id"].details.$get({ param: { id } }, { init: { signal } }).then((r) => unwrap<ItemDetails>(r)),
  });

/** Where an item is and whether it is live, archived or in the Trash — for a link to an item not on screen. */
export const itemLocationQuery = (id: string) =>
  queryOptions({
    queryKey: keys.itemLocation(id),
    queryFn: ({ signal }) => api.api.items[":id"].$get({ param: { id } }, { init: { signal } }).then((r) => unwrap<ItemLocation>(r)),
    retry: retryUnlessAnswered,
  });

export const activityQuery = (projectId: string) =>
  queryOptions({
    queryKey: keys.activity(projectId),
    queryFn: ({ signal }) => api.api.activity.$get({ query: { projectId } }, { init: { signal } }).then((r) => unwrap<ActivityEntry[]>(r)),
    enabled: !!projectId,
  });

/** Items across the viewer's projects and Inbox by title or key (bounded by the server). */
export const searchQuery = (q: string) =>
  queryOptions({
    queryKey: keys.search(q),
    queryFn: ({ signal }) => api.api.search.$get({ query: { q } }, { init: { signal } }).then((r) => unwrap<SearchHit[]>(r)),
    enabled: !!q,
    staleTime: 10_000,
  });

/** The Search page's request: the query plus its filters (`assignee: "none"` = unassigned). */
export interface FullSearchParams {
  q: string;
  projectId?: string;
  status?: ItemStatus;
  assignee?: string;
  archived?: boolean;
}
export const FULL_SEARCH_PAGE = 20;
/** The Search page: titles, descriptions and comments, a page of 20 at a time with the total. */
export const fullSearchQuery = (p: FullSearchParams) =>
  infiniteQueryOptions({
    queryKey: keys.fullSearch(p),
    queryFn: ({ pageParam, signal }) =>
      api.api.search.full
        .$get({ query: { q: p.q, projectId: p.projectId, status: p.status, assignee: p.assignee, archived: p.archived ? "true" : undefined, offset: String(pageParam), limit: String(FULL_SEARCH_PAGE) } }, { init: { signal } })
        .then((r) => unwrap<FullSearchPage>(r)),
    initialPageParam: 0,
    getNextPageParam: (last, _pages, offset) => (offset + FULL_SEARCH_PAGE < last.total ? offset + FULL_SEARCH_PAGE : undefined),
    staleTime: 10_000,
  });

/** Whom the Search page's Assignee filter offers. */
export const searchPeopleQuery = () =>
  queryOptions({
    queryKey: keys.searchPeople,
    queryFn: ({ signal }) => api.api.search.people.$get(undefined, { init: { signal } }).then((r) => unwrap<SearchPerson[]>(r)),
    staleTime: 60_000,
  });

/**
 * Start loading what a project's screen waits for (ProjectView: the project, its items, its labels) once someone
 * points at or focuses its link, so the click finds them here instead of waiting a round trip. Fresh data is reused.
 */
export function prefetchProject(qc: QueryClient, id: string) {
  return Promise.all([qc.prefetchQuery(projectQuery(id)), qc.prefetchQuery(projectItemsQuery(id)), qc.prefetchQuery(labelsQuery(id))]);
}

/** Resolves once nothing of the person's own is being sent or saved. */
const quiet = () => new Promise<void>((resolve) => {
  const idle = ({ operations, saving, persisting } = useSyncState.getState()) => !saving && !persisting && !operations.some((op) => op.state === "pending");
  if (idle()) return resolve();
  const stop = useSyncState.subscribe((state) => {
    if (!idle(state)) return;
    stop();
    resolve();
  });
});

/** How much of the workspace is on this device (Settings › Storage & sync shows it) */
export const useWorkspaceDownload = create<{ done: number; total: number }>(() => ({ done: 0, total: 0 }));

/**
 * The whole open workspace on this device (docs/adr/0002): once the first view is up, every project of the
 * account's own (and the Inbox) loads in the background, one at a time and only while nothing of the person's own is
 * waiting to be sent or saved (their edits share device storage with it), so any later switch reads from memory. They stay
 * for the session (gcTime Infinity above) and in the device copy; the change feed keeps both current. Projects already
 * here are skipped, so calling it again when the sidebar gains a project fetches just that one.
 */
export async function downloadWorkspace(qc: QueryClient, projectIds: string[]) {
  const missing = projectIds.filter((id) => !qc.getQueryData(keys.items({ projectId: id })) || !qc.getQueryData(keys.project(id)) || !qc.getQueryData(keys.labels(id)));
  useWorkspaceDownload.setState({ total: projectIds.length, done: projectIds.length - missing.length });
  if (!qc.getQueryData(keys.items({ listId: "inbox" }))) await qc.prefetchQuery(listItemsQuery());
  for (const id of missing) {
    await quiet();
    await prefetchProject(qc, id);
    useWorkspaceDownload.setState((state) => ({ done: Math.min(state.total, state.done + 1) }));
  }
}

export const useGroups = () => useQuery(groupsQuery());
/** Every project in the sidebar order, each carrying its group's name. */
export const projectsOf = (groups: GroupWithProjects[] | undefined) => (groups ?? []).flatMap((g) => g.projects.map((p) => ({ ...p, groupName: g.name })));
export const useProject = (id: string) => useQuery(projectQuery(id));
export const useProjectItems = (projectId: string) => useQuery(projectItemsQuery(projectId));
export const useLabels = (projectId: string) => useQuery(labelsQuery(projectId));
export const useItemDetails = (id: string) => useQuery(itemDetailsQuery(id));
export const useActivity = (projectId: string) => useQuery(activityQuery(projectId));
