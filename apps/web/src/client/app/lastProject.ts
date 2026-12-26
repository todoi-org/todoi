// The project the person was last in, in this tab, and how they were looking at it (the route's view search: `v`, `f`,
// `s`, `g`, `view`): what "Current project" means for Create › New item and in Settings › General › Default destination
// ("Current project — <name>") while another page is open, and where the page header's Back returns to (that project in
// that view). Kept in sessionStorage, so a reload of the tab keeps it.
import { useSyncExternalStore } from "react";

import type { ProjectSearch } from "../router";
import { PROJECT_VIEWS, type ProjectView } from "../../shared/enums";

/** The parts of the project route's search that make up the view; an open item or rename is not kept */
export type LastProjectView = Pick<ProjectSearch, "view" | "v" | "f" | "s" | "g">;

const KEY = "td-last-project";
const VIEW_KEY = "td-last-project-view";
const read = (key: string) => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* private mode: this page view only */
  }
};
const viewOf = (search: LastProjectView | undefined): LastProjectView => {
  const out: LastProjectView = {};
  if (search?.view) out.view = search.view;
  if (search?.v) out.v = search.v;
  if (search?.f) out.f = search.f;
  if (search?.s) out.s = search.s;
  if (search?.g) out.g = search.g;
  return out;
};
const readView = (): LastProjectView => {
  try {
    return viewOf(JSON.parse(read(VIEW_KEY) ?? "{}") as LastProjectView);
  } catch {
    return {};
  }
};

let last: string | null = read(KEY);
let lastView: LastProjectView = readView();
const listeners = new Set<() => void>();

export function setLastProject(projectId: string, search?: LastProjectView) {
  const view = viewOf(search);
  const viewJson = JSON.stringify(view);
  if (last === projectId && JSON.stringify(lastView) === viewJson) return;
  last = projectId;
  lastView = view;
  write(KEY, projectId);
  write(VIEW_KEY, viewJson);
  listeners.forEach((l) => l());
}

/** A Project found gone (projectNav.ts › forgetProject): if it was the last one, there is none now. */
export function forgetLastProject(projectId: string) {
  if (last !== projectId) return;
  last = null;
  lastView = {};
  try {
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(VIEW_KEY);
  } catch {
    /* private mode: this page view only */
  }
  listeners.forEach((l) => l());
}

export const getLastProject = () => last;
/** The view the last project was left in (empty: the project's default view) */
export const getLastProjectView = () => lastView;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/**
 * The last project, or null while `wanted` is false: a caller that only reads it in some states (off a project page,
 * with a dialog open) passes that, so a switch of Project, which sets it, doesn't render it once more for nothing.
 */
export const useLastProject = (wanted = true) => useSyncExternalStore(subscribe, () => (wanted ? last : null));

// The view type the person picked themselves in this tab (List / Board / Calendar, by its button, key or command): a
// Project opened from the sidebar opens in it, so stepping through Projects keeps the view they chose. Until they pick one, each Project opens in its own default view. Kept in sessionStorage too.
const PICKED_KEY = "td-picked-view";
let picked: ProjectView | null = PROJECT_VIEWS.find((v) => v === read(PICKED_KEY)) ?? null;

export function setPickedView(view: ProjectView) {
  picked = view;
  write(PICKED_KEY, view);
}
/** The view the person last picked in this tab, or null: then a Project opens in its default view */
export const getPickedView = () => picked;
