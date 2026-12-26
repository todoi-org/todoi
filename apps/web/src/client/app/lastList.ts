// The List the person last used in each Project (added an Item to, or opened one of its Items), and the Project they
// last used: where N puts a new Item (newItemTarget). Kept in localStorage, so a reload or a
// new tab still knows it; ids of Projects or Lists that are gone, or that this account can't see, are skipped when
// read, never trusted.

const KEY = "td-last-lists";

export interface LastLists {
  /** The Project used last */
  project: string | null;
  /** Per Project, the List used last in it */
  byProject: Record<string, string>;
}

/** How many Projects keep their last List: the oldest drop off */
const KEEP = 50;

const empty = (): LastLists => ({ project: null, byProject: {} });

function read(): LastLists {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<LastLists> | null;
    if (!raw || typeof raw !== "object") return empty();
    const byProject: Record<string, string> = {};
    if (raw.byProject && typeof raw.byProject === "object") for (const [p, l] of Object.entries(raw.byProject)) if (typeof l === "string") byProject[p] = l;
    return { project: typeof raw.project === "string" ? raw.project : null, byProject };
  } catch {
    return empty();
  }
}

let state: LastLists = read();

/** Remember `listId` as the List last used in `projectId`, and that Project as the one last used. */
export function noteListUsed(projectId: string, listId: string) {
  if (state.project === projectId && state.byProject[projectId] === listId) return;
  // Re-inserted last, so the order of the keys is the order of use and the oldest are the first to go.
  const { [projectId]: _old, ...rest } = state.byProject;
  const entries = Object.entries({ ...rest, [projectId]: listId });
  state = { project: projectId, byProject: Object.fromEntries(entries.slice(-KEEP)) };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* private mode or full: this page view only */
  }
}

export const getLastLists = (): LastLists => state;

/** Tests: start from what storage holds now */
export function reloadLastLists() {
  state = read();
}

export interface TargetProject {
  id: string;
  /** Visible Lists in order; undefined while not loaded */
  lists?: ReadonlyArray<{ id: string }>;
}

/**
 * Where a new Item goes: the Project on screen, else the one last open in this tab (lastProject.ts), else the one last
 * used, else the first Project in sidebar order; in it, the List last used there if it is still visible, else its first
 * visible List (`listId` null while the Project's Lists aren't known). Null when the account has no Projects.
 */
export function newItemTarget(opts: { onScreen?: string | null; lastOpen?: string | null; projects: ReadonlyArray<TargetProject>; last?: LastLists }): { projectId: string; listId: string | null } | null {
  const last = opts.last ?? state;
  const has = (id: string | null | undefined): id is string => !!id && opts.projects.some((p) => p.id === id);
  const projectId = [opts.onScreen, opts.lastOpen, last.project].find(has) ?? opts.projects[0]?.id;
  if (!projectId) return null;
  const lists = opts.projects.find((p) => p.id === projectId)?.lists;
  if (!lists) return { projectId, listId: null };
  const used = last.byProject[projectId];
  const listId = (used && lists.some((l) => l.id === used) ? used : lists[0]?.id) ?? null;
  return { projectId, listId };
}
