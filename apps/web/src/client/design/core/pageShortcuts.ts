// The page's shortcuts for "Suggest shortcuts" (DESIGN.md › Shortcut suggestions). Project views show a small set
// on each visit. Longer sets rotate in the hint pill (localStorage td-hint-page keeps each page's place).
// Every key here mirrors SHORTCUTS (shortcuts.ts) and works on the page or its obvious focus (an Item, a row).
import { SHORTCUT_KEYS as K } from "./shortcuts";

/** [keys, label] as the pill shows them; `edit` keys are left out in a read-only view and
 * `back` ones where G then ← has no Project to go back to (AppShell’s onBack). */
export interface PageShortcut {
  keys: string[];
  label: string;
  edit?: boolean;
  back?: boolean;
}
/** What the page offers: read-only, a Project to go back to */
export interface PageContext {
  readOnly?: boolean;
  back?: boolean;
}
export type PageHintId = "board" | "list" | "calendar" | "inbox" | "projects" | "groups" | "archive" | "settings" | "other";

const s = (keys: string[], label: string, flags: { edit?: boolean; back?: boolean } = {}): PageShortcut => ({ keys, label, ...flags });

const NEW_ITEM = s(K.newItem, "new Item", { edit: true });
const PALETTE = s(K.palette, "command palette");
const SEARCH = s(K.search, "search");
const HELP = s(K.help, "all shortcuts");
const SIDEBAR = s(["B"], "sidebar");
const MODE = s(K.mode, "light / dark");
const UNDO = s(["Z"], "undo", { edit: true });
const INBOX = s(K.inbox, "Inbox");
const PROJECTS = s(K.projects, "Projects");
const GROUPS = s(K.groups, "Project groups");
const ARCHIVE = s(K.archive, "Archive");
const SETTINGS = s(K.settings, "Settings");
const BACK = s(K.backToProject, "back to your Project", { back: true });
export const PAGE_SHORTCUTS: Record<PageHintId, PageShortcut[]> = {
  board: [
    NEW_ITEM,
    s(["←", "↑", "↓", "→"], "move focus"),
    s(["↵"], "open"),
  ],
  list: [
    s(["J", "K"], "down / up"),
    s(["↵"], "open"),
    s(["D"], "done", { edit: true }),
  ],
  // T, W, M and Y work page-wide; PageUp / PageDown and the arrows only with focus in the calendar, so they stay out
  calendar: [
    s(["T"], "today"),
    s(["W", "M", "Y"], "week, month, year"),
    NEW_ITEM,
  ],
  inbox: [
    NEW_ITEM,
    s(["↑", "↓"], "move focus"),
    s(["↵"], "open"),
    s(["R"], "read / unread"),
    s(["M"], "move to a Project", { edit: true }),
    s(["D"], "done", { edit: true }),
    s(K.addItem, "add Item here", { edit: true }),
    PALETTE,
    SEARCH,
    UNDO,
    PROJECTS,
    BACK,
    SIDEBAR,
    HELP,
  ],
  projects: [
    s(["↑", "↓"], "move between rows"),
    s(["↵"], "open"),
    NEW_ITEM,
    PALETTE,
    SEARCH,
    GROUPS,
    INBOX,
    BACK,
    ARCHIVE,
    SIDEBAR,
    MODE,
    HELP,
  ],
  groups: [
    s(["↑", "↓"], "move between rows"),
    s(["↵"], "open"),
    s(["alt", "+", "↑", "↓"], "reorder", { edit: true }),
    NEW_ITEM,
    PALETTE,
    SEARCH,
    PROJECTS,
    INBOX,
    BACK,
    SIDEBAR,
    MODE,
    HELP,
  ],
  // The Archive and its Trash tab share one set
  archive: [PALETTE, SEARCH, NEW_ITEM, UNDO, PROJECTS, INBOX, GROUPS, BACK, SIDEBAR, MODE, HELP],
  settings: [BACK, PALETTE, MODE, SIDEBAR, INBOX, PROJECTS, GROUPS, NEW_ITEM, HELP],
  other: [PALETTE, SEARCH, NEW_ITEM, BACK, INBOX, PROJECTS, SETTINGS, SIDEBAR, MODE, HELP],
};

/** How many keys one arrival shows */
export const PAGE_HINT_SIZE = 5;
const STORE = "td-hint-page";

/** The set for a page: a Project view's, or one of the pages outside a Project (by the path's first segment). */
export function pageHintId(projectView: "board" | "list" | "calendar" | null | undefined, pathname: string): PageHintId {
  if (projectView) return projectView;
  const seg = pathname.split("/")[1] ?? "";
  if (seg === "inbox" || seg === "projects" || seg === "groups" || seg === "archive") return seg;
  if (seg === "settings" || seg === "account") return "settings";
  return "other";
}

const readCursors = (): Record<string, number> => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
};

/** The keys a page shows for `ctx` (read-only drops `edit` keys, nowhere to go back `back` ones). */
export function pageShortcuts(id: PageHintId, ctx: PageContext = {}): PageShortcut[] {
  return PAGE_SHORTCUTS[id].filter((x) => !(x.edit && ctx.readOnly) && !(x.back && !ctx.back));
}

/**
 * Show short sets in their defined order. Advance the cursor for longer sets, wrapping around at the end.
 */
export function takePageShortcuts(id: PageHintId, ctx: PageContext = {}): PageShortcut[] {
  const set = pageShortcuts(id, ctx);
  if (set.length <= PAGE_HINT_SIZE) return set;
  const cursors = readCursors();
  const start = Math.abs(Math.trunc(Number(cursors[id]) || 0)) % set.length;
  const out = Array.from({ length: PAGE_HINT_SIZE }, (_, i) => set[(start + i) % set.length]!);
  cursors[id] = (start + PAGE_HINT_SIZE) % set.length;
  try {
    localStorage.setItem(STORE, JSON.stringify(cursors));
  } catch {
    /* ignore */
  }
  return out;
}
