// Going to a project, and knowing which one is on screen. A project's link is its slug (/epd5vjxy38, see
// shared/projectLinks.ts) while everything else in the app knows it by id, so the two meet here and nowhere else.
import { useQuery } from "@tanstack/react-query";
import { useMatch, useNavigate } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";

import { isProjectSlug } from "../../shared/projectLinks";
import type { GroupWithProjects, ProjectDetail } from "../data/api";
import { groupsQuery, keys, projectLinkQuery, projectsOf, useGroups } from "../data/queries";
import { queryClient } from "../queryClient";
import type { ProjectSearch } from "../router";
import { forgetLastProject } from "./lastProject";

// Slugs the lists on screen may not hold yet: a project made a moment ago.
const learned = new Map<string, string>();
/** A slug never changes, so one seen once is good for the session. */
export const rememberSlug = (project: { id: string; slug: string }) => void learned.set(project.id, project.slug);

// Projects this page found gone (404: deleted forever, or never there), by id and by slug. A device copy of the sidebar
// may still list one until it refreshes; home passes over them meanwhile.
const gone = new Set<string>();
/** A Project the server says isn't there: home passes over it, and it is no longer the one "current" (lastProject.ts). */
export function forgetProject({ id, slug }: { id?: string; slug?: string }) {
  if (id) {
    gone.add(id);
    learned.delete(id);
    forgetLastProject(id);
  }
  if (slug) gone.add(slug);
  void queryClient.invalidateQueries({ queryKey: keys.groups });
}
/** Where home (/) goes: the first Project in the sidebar that is still there; none, the Inbox. */
export const homeProject = (groups: GroupWithProjects[] | undefined) => projectsOf(groups).find((p) => !gone.has(p.id) && !(p.slug && gone.has(p.slug)));

// The address the app sent this tab to by itself, as against a link someone followed or typed: where a log-in continues
// (`next`, the page it was opened from) and home's first Project. A Project there that turns out to be gone (a guest's
// untouched starter, dropped as they log in) passes on to home without a word (ProjectScreen). Kept in
// sessionStorage, as a log-in continues with a page load; going on to any other address ends it (router.tsx).
const LANDING = "td-landing";
/** Mark `href` (an address inside the app) as where the app is sending this tab by itself. */
export function markLanding(href: string) {
  try {
    sessionStorage.setItem(LANDING, new URL(href, location.origin).pathname);
  } catch {
    /* private mode: a gone Project there says so instead */
  }
}
/** Whether the app sent this tab to `pathname` by itself. */
export function isLanding(pathname: string) {
  try {
    return sessionStorage.getItem(LANDING) === pathname;
  } catch {
    return false;
  }
}
/** The tab is at `pathname` now: a landing elsewhere is over. */
export function keepLanding(pathname: string) {
  try {
    const at = sessionStorage.getItem(LANDING);
    if (at && at !== pathname) sessionStorage.removeItem(LANDING);
  } catch {
    /* nothing kept */
  }
}

/** The slug of a project this browser has seen: in the sidebar, opened, or just made. */
export function slugOf(projectId: string): string | undefined {
  return (
    learned.get(projectId) ??
    projectsOf(queryClient.getQueryData(groupsQuery().queryKey)).find((p) => p.id === projectId)?.slug ??
    queryClient.getQueryData<ProjectDetail>(keys.project(projectId))?.slug
  );
}

/** How a page's link names a project in its query (/archive?project=…, /search?project=…): its slug, or its id while the slug isn't known here. */
export const projectQueryRef = (projectId: string, slug?: string | null): string => slug ?? slugOf(projectId) ?? projectId;

/**
 * The project a page's `?project=` names: a slug, as links write it, or an id, as they did before slugs. A slug
 * the sidebar doesn't hold (an archived Project, someone else's) is asked of the server once; `pending` until then.
 */
export function useProjectFromQuery(ref: string | undefined): { projectId: string | undefined; pending: boolean; lookup?: { error: unknown; refetch: () => unknown } } {
  const slug = ref && isProjectSlug(ref) ? ref : undefined;
  const groups = useGroups();
  const known = useMemo(() => (slug ? projectsOf(groups.data).find((p) => p.slug === slug)?.id : undefined), [groups.data, slug]);
  const lookup = useQuery({ ...projectLinkQuery(slug ?? ""), enabled: !!slug && !known });
  if (!slug) return { projectId: ref, pending: false };
  const projectId = known ?? lookup.data?.id;
  return { projectId, pending: !projectId && !lookup.isError, lookup: !projectId && lookup.isError ? lookup : undefined };
}

type Search = ProjectSearch | ((prev: ProjectSearch) => ProjectSearch);

/** Go to a project by id. One whose slug isn't known here yet goes through its id link, which finds it (OldProjectLink). */
export function useProjectNavigate() {
  const navigate = useNavigate();
  return useCallback(
    (projectId: string, search: Search = {}, opts: { replace?: boolean } = {}) => {
      const slug = slugOf(projectId);
      // `search` as a function reads the query of the page being left, whichever route that is.
      const next = search as ProjectSearch;
      return slug ? navigate({ to: "/$projectSlug", params: { projectSlug: slug }, search: next, ...opts }) : navigate({ to: "/p/$projectId", params: { projectId }, search: next, ...opts });
    },
    [navigate],
  );
}

/** Go to a project as it opens by default: no filters, saved view or open item carried over. */
export function useOpenProject() {
  const go = useProjectNavigate();
  return useCallback((projectId: string) => void go(projectId), [go]);
}

/**
 * The project the address names, if any: its id as soon as it is known. The sidebar's projects answer at
 * once; any other link (a public or shared project, a first visit) asks the server once.
 */
export function useRouteProject() {
  // Only the params and search: the whole match also changes while the router loads a navigation (its fetching flags,
  // twice per view or Project switch), and each of those re-rendered every caller, the app frame included, before the
  // new view could render. Structural sharing keeps the same object until one of them changes.
  const match = useMatch({ from: "/app/$projectSlug", shouldThrow: false, select: (m) => ({ params: m.params, search: m.search }), structuralSharing: true });
  // While the router turns an address that is no slug away (router.tsx › projectRoute), it can match here for a moment
  const named = match?.params.projectSlug;
  const slug = named && isProjectSlug(named) ? named : undefined;
  const groups = useGroups();
  const known = useMemo(() => (slug ? projectsOf(groups.data).find((p) => p.slug === slug)?.id : undefined), [groups.data, slug]);
  const lookup = useQuery({ ...projectLinkQuery(slug ?? ""), enabled: !!slug && !known });
  return { match, slug, projectId: slug ? (known ?? lookup.data?.id) : undefined, lookup };
}
