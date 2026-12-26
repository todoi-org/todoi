// Search wiring shared by the search field's dropdown and the Ctrl+K palette: the Device copy searched at once, the server's
// debounced search merged in behind it, and one resolver from a result to its route (by ids, never by what the
// current view happens to render); the Search page's paged full-text search. Spec: DESIGN.md ›
// Search dropdown, Command palette, Search page.
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import type { ItemStatus } from "../../shared/item-status";
import { errorMessage, type GroupWithProjects, type Item, type ProjectDetail, type SearchHit } from "../data/api";
import { fullSearchQuery, keys, projectsOf, searchQuery, type FullSearchParams } from "../data/queries";
import { SEARCH_MIN_QUERY, UNASSIGNED } from "../design/navigation/SearchResults";
import { useOpenProject, useProjectNavigate, useRouteProject } from "./projectNav";

export type SearchStatus = "idle" | "loading" | "offline" | "error" | "ready";

const DEBOUNCE_MS = 150;

/** `value` once it has stopped changing for the debounce time (an object must keep its identity while unchanged). */
function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [value]);
  return settled;
}

/** As many hits as the server sends (services/search.ts SEARCH_LIMIT). */
const SEARCH_LIMIT = 20;
const likeKey = (q: string) => /^(?:([a-z0-9]{1,5})-)?(\d{1,9})$/i.exec(q);

/**
 * The server's item search (`GET /api/search`) run over the Device copy: every live Item and Subitem of the viewer's
 * Projects (the sidebar's) and their Inbox that this device holds, by title or key, in the server's order: the exact key
 * first, then titles that start with the query, open before done, recently changed first.
 */
export function searchDeviceCopy(qc: QueryClient, query: string, limit = SEARCH_LIMIT): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const projects = new Map(projectsOf(qc.getQueryData<GroupWithProjects[]>(keys.groups)).map((p) => [p.id, p]));
  const prefixOf = new Map((qc.getQueryData<GroupWithProjects[]>(keys.groups) ?? []).map((g) => [g.id, g.keyPrefix]));
  const byId = new Map<string, Item>();
  for (const [key, data] of qc.getQueriesData<Item[]>({ queryKey: ["items"] })) {
    const scope = key[1] as { projectId?: string; listId?: string } | undefined;
    if (!Array.isArray(data) || !scope || (scope.projectId ? !projects.has(scope.projectId) : scope.listId !== "inbox")) continue;
    for (const it of data) if (!byId.has(it.id)) byId.set(it.id, it);
  }
  const key = likeKey(q);
  const hits: Array<{ it: Item; prefix: string | null; rank: number; at: string }> = [];
  for (const it of byId.values()) {
    const project = it.projectId ? projects.get(it.projectId) : undefined;
    if (it.projectId && !project) continue;
    const prefix = project ? (prefixOf.get(project.groupId) ?? null) : null;
    const title = it.title.toLowerCase();
    const keyHit = !!key && it.keyNumber === Number(key[2]) && (!key[1] || prefix?.toUpperCase() === key[1].toUpperCase());
    if (!keyHit && !title.includes(q)) continue;
    hits.push({ it, prefix, rank: (keyHit ? 4 : 0) + (title.startsWith(q) ? 2 : 0) + (it.done ? 0 : 1), at: String(it.updatedAt ?? "") });
  }
  hits.sort((a, b) => b.rank - a.rank || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return hits.slice(0, limit).map(({ it, prefix }) => {
    const project = it.projectId ? projects.get(it.projectId) : undefined;
    const listName = project ? (qc.getQueryData<ProjectDetail>(keys.project(project.id))?.lists.find((l) => l.id === it.listId)?.name ?? "") : "Inbox";
    const parent = it.parentItemId ? byId.get(it.parentItemId) : undefined;
    return {
      id: it.id, title: it.title, done: it.done, keyNumber: it.keyNumber, keyPrefix: prefix, projectId: it.projectId, projectName: project?.name ?? null,
      listId: it.listId, listName, parentItemId: it.parentItemId, parentTitle: parent?.title ?? null,
    };
  });
}

/**
 * Item hits for `query`: the Device copy's at once (on every keystroke), then the server's (debounced) merged in behind
 * them — the rows already shown keep their place and the server only adds what this device doesn't hold. With hits from
 * the device there is no "Searching…" or offline line: those speak only when there is nothing to show.
 */
export function useItemSearch(query: string, enabled = true): { hits: SearchHit[]; status: SearchStatus } {
  const qc = useQueryClient();
  const q = query.trim();
  const settled = useSettled(q);
  const res = useQuery({ ...searchQuery(settled), enabled: enabled && !!settled, placeholderData: keepPreviousData });
  const local = useMemo(() => (enabled && q ? searchDeviceCopy(qc, q) : []), [qc, q, enabled]);
  const fresh = settled === q && !res.isPlaceholderData ? res.data : undefined;
  const hits = useMemo(() => {
    if (!fresh?.length) return local;
    const shown = new Set(local.map((h) => h.id));
    return [...local, ...fresh.filter((h) => !shown.has(h.id))].slice(0, Math.max(SEARCH_LIMIT, local.length));
  }, [local, fresh]);
  if (!q || !enabled) return { hits: [], status: "idle" };
  // Offline, TanStack pauses the request rather than failing it: say so instead of "Searching…" forever.
  if (res.fetchStatus === "paused") return { hits: local.length ? hits : (res.data ?? []), status: local.length ? "ready" : "offline" };
  const pending = settled !== q || res.isPlaceholderData || (res.isFetching && !res.data);
  if (local.length) return { hits, status: "ready" };
  return { hits: pending ? (res.data ?? []) : hits, status: res.isError && !pending ? "error" : pending ? "loading" : "ready" };
}

/** The Search page's filters, as SearchResults holds them. */
export interface PageSearchFilters {
  project: string | null;
  status: string | null;
  /** A user id, or UNASSIGNED */
  assignee: string | null;
  archived: boolean;
}

/**
 * The Search page's server search (debounced): pages of 20 with the total, the next page on demand. While a newer
 * query or filter is pending the last results stay, marked loading. Queries under SEARCH_MIN_QUERY aren't sent.
 */
export function useFullSearch(query: string, filters: PageSearchFilters) {
  const q = query.trim();
  const { project, status: statusFilter, assignee, archived } = filters;
  const params = useMemo<FullSearchParams>(
    () => ({ q, projectId: project ?? undefined, status: (statusFilter as ItemStatus | null) ?? undefined, assignee: assignee === UNASSIGNED ? "none" : (assignee ?? undefined), archived: archived || undefined }),
    [q, project, statusFilter, assignee, archived],
  );
  const settled = useSettled(params);
  const enabled = settled.q.length >= SEARCH_MIN_QUERY;
  const res = useInfiniteQuery({ ...fullSearchQuery(settled), enabled, placeholderData: keepPreviousData });
  const pages = res.data?.pages ?? [];
  const hits = pages.flatMap((p) => p.hits);
  const total = pages[0]?.total ?? 0;
  const pending = settled !== params || res.isPlaceholderData || (res.isFetching && !res.data);
  const offline = res.fetchStatus === "paused";
  const status: "idle" | "loading" | "ready" | "error" = q.length < SEARCH_MIN_QUERY ? "idle" : pending && !res.isFetchNextPageError ? "loading" : res.isError && !res.isFetchNextPageError ? "error" : "ready";
  return {
    hits: q.length < SEARCH_MIN_QUERY ? [] : hits,
    total,
    status,
    // Offline means no fresh answer for this query: the previous query's kept results don't count
    offline: offline && (!res.data || res.isPlaceholderData),
    error: res.isError && !res.isFetchNextPageError ? errorMessage(res.error) : undefined,
    retry: () => void res.refetch(),
    more: () => void res.fetchNextPage(),
    moreStatus: (res.isFetchingNextPage ? "loading" : res.isFetchNextPageError ? "error" : "idle") as "idle" | "loading" | "error",
  };
}

/** The item key ("MP-115") of a hit, when it has one. */
export const hitKey = (h: Pick<SearchHit, "keyPrefix" | "keyNumber">) => (h.keyPrefix && h.keyNumber != null ? `${h.keyPrefix}-${h.keyNumber}` : undefined);

/** Where a hit lives, in words: its parent for a subitem, else its list (and project when elsewhere). */
export function hitContext(h: SearchHit, currentProjectId?: string): string {
  if (h.parentTitle) return `Subitem of ${h.parentTitle}`;
  if (!h.projectId) return "Inbox";
  return h.projectId === currentProjectId ? h.listName : `${h.projectName ?? "Project"} · ${h.listName}`;
}

/** Open search results by id: projects, groups, project items (in the overlay) and Inbox items. */
export function useOpenResult() {
  const navigate = useNavigate();
  const openProject = useOpenProject();
  const goToProject = useProjectNavigate();
  const { match, projectId } = useRouteProject();
  return {
    project: openProject,
    groups: (id: string) => void navigate({ to: "/groups", search: { group: id }, state: { groupLanding: Date.now() } }),
    item: (it: { id: string; projectId: string | null }) => {
      if (!it.projectId) return void navigate({ to: "/inbox", search: { item: it.id } });
      // In the current project the view (filters, sort, saved view) stays; the overlay opens on top.
      void goToProject(it.projectId, match && projectId === it.projectId ? { ...match.search, item: it.id, edit: undefined } : { item: it.id });
    },
  };
}
