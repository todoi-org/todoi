// Canonical keyboard map — the SINGLE SOURCE OF TRUTH for every shortcut todoi owns.
// Display: ShortcutsDialog and Settings › Keyboard render SHORTCUTS.sections.
// Matching: KeyNav, ItemOverlay and the app shell match events through the helpers below.
// Add or change a shortcut HERE, nowhere else. Spec: DESIGN.md › Interaction & keyboard.
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

type KeyEvt = KeyboardEvent | ReactKeyboardEvent;

/** Safari can report the Enter that confirms an IME candidate with keyCode 229. */
export function isComposing(e: KeyEvt): boolean {
  const native = "nativeEvent" in e ? e.nativeEvent : e;
  return native.isComposing || native.keyCode === 229;
}

const noMod = (e: KeyEvt) => !e.ctrlKey && !e.metaKey && !e.altKey;
const mod = (e: KeyEvt) => e.ctrlKey || e.metaKey;
const low = (e: KeyEvt) => (e.key ?? "").toLowerCase();

/** Single-key shortcuts and hints pause in text fields and rich editors. */
export function isTyping(target: Element | null = document.activeElement): boolean {
  const element = target as HTMLElement | null;
  return !!element && (element.tagName === "INPUT" || element.tagName === "TEXTAREA" || element.isContentEditable);
}

/** macOS / iOS show ⌘ where the map says ctrl (matching accepts either). */
export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "");

/** Platform-aware key token: "ctrl" → "⌘" on macOS. */
export const keyLabel = (tok: string) => (IS_MAC && tok === "ctrl" ? "⌘" : tok);

export type ShortcutId =
  | "open"
  | "close"
  | "save-close"
  | "new-item"
  | "add-item"
  | "new-list"
  | "undo"
  | "palette"
  | "find"
  | "search"
  | "chord-g"
  | "filter"
  | "clear-filters"
  | "help"
  | "select"
  | "select-all"
  | "sort"
  | "sidebar"
  | "members"
  | "share"
  | "collapse-groups"
  | "mode"
  | "save-view";

const MATCH: Record<ShortcutId, (e: KeyEvt) => boolean> = {
  open: (e) => noMod(e) && (e.key === "Enter" || e.key === " "),
  close: (e) => e.key === "Escape",
  "save-close": (e) => mod(e) && e.key === "Enter",
  "new-item": (e) => noMod(e) && !e.shiftKey && low(e) === "n",
  // A on a focused Item opens its Assignees (itemQuickEdit); with no Item focused, quick-add in place (onItem tells them apart)
  "add-item": (e) => noMod(e) && !e.shiftKey && low(e) === "a",
  "new-list": (e) => noMod(e) && e.key === "N",
  undo: (e) => !e.altKey && !e.shiftKey && low(e) === "z",
  palette: (e) => mod(e) && low(e) === "k",
  find: (e) => mod(e) && !e.shiftKey && !e.altKey && low(e) === "f",
  search: (e) => noMod(e) && e.key === "/",
  "chord-g": (e) => noMod(e) && !e.shiftKey && low(e) === "g",
  filter: (e) => noMod(e) && low(e) === "f",
  "clear-filters": (e) => noMod(e) && low(e) === "x",
  help: (e) => e.key === "?",
  select: (e) => noMod(e) && !e.shiftKey && low(e) === "s",
  "select-all": (e) => mod(e) && !e.shiftKey && low(e) === "a",
  sort: (e) => noMod(e) && !e.shiftKey && low(e) === "o",
  // "[" as well, for layouts that have it on a plain key
  sidebar: (e) => noMod(e) && ((!e.shiftKey && low(e) === "b") || e.key === "["),
  "collapse-groups": (e) => noMod(e) && e.shiftKey && low(e) === "g",
  mode: (e) => noMod(e) && e.shiftKey && low(e) === "l",
  "save-view": (e) => mod(e) && !e.shiftKey && !e.altKey && low(e) === "s",
  members: (e) => noMod(e) && e.shiftKey && low(e) === "m",
  share: (e) => noMod(e) && e.shiftKey && low(e) === "s",
};

export type ViewId = "board" | "list" | "calendar";
export type NavId = "inbox" | "projects" | "groups" | "archive" | "settings" | "docs";
/** What the second key of the G sequence goes to: a view of the project, a page, or the neighbouring project. */
export interface GoTarget {
  view?: ViewId;
  nav?: NavId;
  project?: "previous" | "next" | "back";
}
const GO: Record<string, GoTarget> = {
  b: { view: "board" },
  l: { view: "list" },
  c: { view: "calendar" },
  i: { nav: "inbox" },
  p: { nav: "projects" },
  g: { nav: "groups" },
  a: { nav: "archive" },
  s: { nav: "settings" },
  d: { nav: "docs" },
  arrowup: { project: "previous" },
  arrowdown: { project: "next" },
  arrowleft: { project: "back" },
};

/** Popups that own the keyboard while open: single keys of the page under them wait. */
const LAYER = '[role="dialog"], [role="menu"], [role="listbox"], .td-popover';
/** The event came from inside a dialog, menu or popover (an open item, a picker, the palette). */
export function inLayer(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest(LAYER);
}

/** Cards, rows and calendar chips: an Item with focus takes its own single keys (A, L, M…) before the page does. */
const ITEM = ".td-card, .td-list-row, .td-calendar-chip, [data-drag-id]";
/** Focus is on an Item (or inside one) */
export function onItem(target: EventTarget | null = document.activeElement): boolean {
  return target instanceof Element && !!target.closest(ITEM);
}

/** [key tokens (with "+", "or", "then", "–" separators), description] */
export type ShortcutRow = [keys: string[], description: string];
export interface ShortcutSection {
  title: string;
  rows: ShortcutRow[];
}

/** Key tokens by action: one spelling for the sections below, the tooltips (ShortcutHint) and the command palette's rows. */
export const SHORTCUT_KEYS = {
  palette: ["ctrl", "+", "K"],
  find: ["ctrl", "+", "F"],
  search: ["/"],
  help: ["?"],
  undo: ["Z", "or", "ctrl", "+", "Z"],
  newItem: ["N"],
  addItem: ["A"],
  newList: ["shift", "+", "N"],
  filter: ["F"],
  clearFilters: ["X"],
  sort: ["O"],
  savedViews: ["V", "or", "shift", "+", "V"],
  sidebar: ["B", "or", "["],
  collapseGroups: ["shift", "+", "G"],
  mode: ["shift", "+", "L"],
  saveView: ["ctrl", "+", "S"],
  backToProject: ["G", "then", "←"],
  members: ["shift", "+", "M"],
  share: ["shift", "+", "S"],
  board: ["G", "then", "B"],
  list: ["G", "then", "L"],
  calendar: ["G", "then", "C"],
  inbox: ["G", "then", "I"],
  projects: ["G", "then", "P"],
  groups: ["G", "then", "G"],
  archive: ["G", "then", "A"],
  settings: ["G", "then", "S"],
  docs: ["G", "then", "D"],
  markAllRead: ["shift", "+", "R"],
} satisfies Record<string, string[]>;
const K = SHORTCUT_KEYS;

export const SHORTCUT_SECTIONS: ReadonlyArray<ShortcutSection> = [
  {
    title: "Focus & open",
    rows: [
      [["←", "↑", "↓", "→"], "Move focus between Items and Lists"],
      [["J", "K"], "Move focus down / up within a List"],
      [["tab", "or", "shift", "+", "tab"], "Step to the next / previous Item in view order, stopping at each Add Item row (Board and List)"],
      [["↵", "or", "space"], "Open the focused Item"],
      [["esc"], "Close the overlay, menu, or palette"],
      [["ctrl", "+", "↵"], "Save and close the open Item"],
    ],
  },
  {
    title: "Create",
    rows: [
      [K.newItem, "New Item, from anywhere — in the focused Item's List, else the one you used last; it opens once added"],
      [K.addItem, "Add Item in place, in the List you're in — opens the quick-add field (on a focused Item, A picks Assignees)"],
      [K.newList, "Add List"],
    ],
  },
  {
    title: "Reorder",
    rows: [
      [["alt", "+", "↑", "↓"], "Move the focused List or Project group earlier or later"],
    ],
  },
  {
    title: "In the New Item window (N)",
    rows: [
      [["alt", "+", "M"], "List"],
      [["alt", "+", "S"], "Status (the List, when the List sets it)"],
      [["alt", "+", "P"], "Priority"],
      [["alt", "+", "D"], "Dates"],
      [["alt", "+", "L"], "Labels"],
      [["alt", "+", "A"], "Assignees"],
      [["ctrl", "+", "↵"], "Add it and open it, from anywhere in the window (↵ in the title too)"],
    ],
  },
  {
    title: "Quick-add syntax (in the A field and the N window)",
    rows: [
      [["#design"], "Label — an unknown name creates a new label"],
      [["@robin"], "Assignee — first name or nickname"],
      [["!high"], "Priority: !urgent !high !medium !low, or !1 – !4"],
      [["due fri"], "Due date: today, tomorrow, a weekday, 12 sep, in 3 days"],
      [[">Doing"], "Destination List"],
      [["↵"], "Add it and keep the field open for the next one"],
    ],
  },
  {
    title: "Select",
    rows: [
      [["S"], "Select / deselect the focused Item"],
      [["shift", "+", "↑", "↓"], "Extend the selection"],
      [["ctrl", "+", "A"], "Select every Item in the List"],
      [["ctrl", "+", "click"], "Toggle an Item; shift + click selects a range"],
      [["D", "⌫", "1", "–", "4"], "Apply to every selected Item"],
      [["esc"], "Clear the selection"],
    ],
  },
  {
    title: "Edit the focused Item",
    rows: [
      [["E"], "Rename — in place on a List row; on a Board card or an Inbox row it opens the Item with the title ready"],
      [["shift", "+", "F10"], "Item menu — rename, move, duplicate, archive (on a board card; the menu key works too)"],
      [["D"], "Mark done / not done"],
      [["1", "–", "4"], "Set priority Urgent / High / Medium / Low"],
      [["0"], "Clear priority"],
      [["I"], "Assign to me, or take me off"],
      [["A"], "Assignees — opens the picker on the card or row"],
      [["L"], "Labels — opens the picker on the card or row"],
      [["shift", "+", "D"], "Dates — opens the picker on the card or row"],
      [["M"], "Move to another List (the whole selection, when the Item is part of one)"],
      [["C"], "Comment — opens the Item with the Comment field ready"],
      [["Y"], "Copy the Item link (ctrl + shift + C too); shift + Y copies its key"],
      [["shift", "+", "C"], "Duplicate"],
      [["shift", "+", "⌫"], "Archive the Item"],
      [["⌫"], "Delete the Item"],
    ],
  },
  {
    title: "In the open Item",
    rows: [
      [["J", "K"], "Next / previous Item of the view underneath"],
      [["E"], "Edit the title; shift + E edits the description"],
      [["S"], "Add a Subitem"],
      [["C"], "Write a Comment"],
      [["D", "0", "–", "4", "I"], "Done, priority and Assign to me, as on a focused Item"],
      [["A", "L", "M", "shift", "+", "D"], "Assignees, Labels, Move to List and Dates pickers"],
      [["Y"], "Copy the Item link; shift + Y copies its key"],
      [["shift", "+", "C"], "Duplicate; shift + ⌫ archives (Delete stays in the ⋯ menu)"],
    ],
  },
  {
    title: "Move the focused Item",
    rows: [
      [["ctrl", "+", "↑", "↓"], "Move within its List"],
      [["ctrl", "+", "←", "→"], "Move to the next List, same position"],
      [["ctrl", "+", "shift", "+", "↑", "↓"], "Move to the previous / next group (grouped List view)"],
      [K.undo, "Undo the last change (up to 10 back, until you leave the page)"],
    ],
  },
  {
    title: "Go to",
    rows: [
      [K.palette, "Command palette — jump to an Item or run a command (> lists every command)"],
      [K.search, "Focus search"],
      [K.find, "Find in a long list (more than 150 rows); press again for the browser's own find"],
      [K.board, "Board view"],
      [K.list, "List view"],
      [K.calendar, "Calendar view"],
      [K.inbox, "Inbox"],
      [K.projects, "Projects"],
      [K.groups, "Project groups"],
      [K.archive, "Archive"],
      [K.settings, "Settings"],
      [K.docs, "Docs"],
      [["G", "then", "↑", "↓"], "Previous / next Project in the sidebar"],
      [["↑", "↓"], "Open the previous / next Project or page in the sidebar, when a sidebar row has focus (home / end: first and last)"],
      [K.backToProject, "Back to the last Project, from a page outside one"],
    ],
  },
  {
    title: "Filter, sort and views",
    rows: [
      [K.filter, "Open the filter menu"],
      [K.clearFilters, "Clear all filters"],
      [K.sort, "Open the sort menu (sorting and Group by)"],
      [K.collapseGroups, "Collapse or expand all groups (grouped List view)"],
      [["V"], "Next saved view; shift + V goes back"],
      [K.saveView, "Save the current filters, sort and grouping as a view"],
      [K.members, "Members"],
      [K.share, "Share"],
    ],
  },
  // How the app looks, apart from any Project's filters and views
  {
    title: "Appearance and panels",
    rows: [
      [K.mode, "Switch between light and dark mode"],
      [K.sidebar, "Show or hide the sidebar"],
      [K.help, "Show these shortcuts"],
    ],
  },
  {
    title: "Inbox",
    rows: [
      [["R"], "Mark the focused Item read or unread"],
      [K.markAllRead, "Mark all read"],
      [["M"], "Move the focused Item to a Project"],
    ],
  },
  {
    title: "Calendar",
    rows: [
      [["shift", "+", "D"], "Due date of the focused Item or “No date” row: pick a day, or Clear to send it to No date"],
      [["←", "↑", "↓", "→"], "Move day focus inside the grid"],
      [["←", "→"], "Previous / next period, when focus is outside the grid"],
      [["PageUp", "PageDown"], "Previous / next period"],
      [["T"], "Today"],
      [["W", "M", "Y"], "Week, month or year"],
      [["↵"], "Open the focused day in the Day view"],
    ],
  },
];

export type FocusDir = "up" | "down" | "left" | "right";
export type ItemAction = "edit" | "done" | "delete" | "archive" | "duplicate" | "assign-me" | "comment" | "copy-link" | "copy-key" | `priority-${0 | 1 | 2 | 3 | 4}`;
/** The pickers a key opens on the focused item: A, L, Shift+D and M (Move to list). */
export type ItemQuickEdit = "assignees" | "labels" | "dates" | "list";
/** The New Item window's fields, each opened by alt + a letter (the open Item's letters, plus S and P) */
export type NewItemField = "list" | "status" | "priority" | "dates" | "labels" | "assignees";
const NEW_ITEM_FIELDS: Record<string, NewItemField> = { KeyM: "list", KeyS: "status", KeyP: "priority", KeyD: "dates", KeyL: "labels", KeyA: "assignees" };

export const SHORTCUTS = {
  sections: SHORTCUT_SECTIONS,
  keys: SHORTCUT_KEYS,
  isMac: IS_MAC,
  modLabel: IS_MAC ? "⌘" : "Ctrl",
  keyLabel,
  /** Match an event against a shortcut id. */
  is: (id: ShortcutId, e: KeyEvt) => MATCH[id](e),
  /** shift+↑↓ (or shift+J/K): extend the selection. */
  selectMove(e: KeyEvt): "up" | "down" | null {
    if (!noMod(e) || !e.shiftKey) return null;
    const k = e.key, kk = low(e);
    return k === "ArrowUp" || kk === "k" ? "up" : k === "ArrowDown" || kk === "j" ? "down" : null;
  },
  /** Single-key action on the focused item. */
  itemAction(e: KeyEvt): ItemAction | null {
    // Ctrl/Cmd+Shift+C also copies the link, where the browser leaves the combination to the page
    if (mod(e) && e.shiftKey && !e.altKey && low(e) === "c") return "copy-link";
    if (!noMod(e)) return null;
    const k = e.key, kk = low(e);
    if (k === "Backspace" || k === "Delete") return e.shiftKey ? "archive" : "delete";
    if (e.shiftKey) return kk === "c" ? "duplicate" : kk === "y" ? "copy-key" : null;
    if (kk === "e") return "edit";
    if (kk === "d") return "done";
    if (kk === "i") return "assign-me";
    if (kk === "c") return "comment";
    if (kk === "y") return "copy-link";
    if (/^[0-4]$/.test(k)) return `priority-${Number(k) as 0 | 1 | 2 | 3 | 4}`;
    return null;
  },
  /** Quick pickers on the focused card or row (and in the open item): A, L, shift+D and M open that field's picker; shift+D also on a calendar chip or "No date" row. The second key of the G sequence never gets here (the app shell takes it first). */
  itemQuickEdit(e: KeyEvt): ItemQuickEdit | null {
    if (!noMod(e)) return null;
    const kk = low(e);
    if (e.shiftKey) return kk === "d" ? "dates" : null;
    return kk === "a" ? "assignees" : kk === "l" ? "labels" : kk === "m" ? "list" : null;
  },
  /** The New Item window's field pickers: alt + M, S, P, D, L or A, so they work while typing in the title. Matched by
   * the physical key: on macOS ⌥ turns the letter into another character (⌥P is π). */
  newItemField(e: KeyEvt): NewItemField | null {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
    return NEW_ITEM_FIELDS[e.code] ?? null;
  },
  /** The open item's own keys: J / K step to the next / previous item, S adds a subitem, shift+E edits the description. */
  overlayKey(e: KeyEvt): "next" | "previous" | "subitem" | "description" | null {
    if (!noMod(e)) return null;
    const kk = low(e);
    if (e.shiftKey) return kk === "e" ? "description" : null;
    return kk === "j" ? "next" : kk === "k" ? "previous" : kk === "s" ? "subitem" : null;
  },
  /** Calendar: T jumps to today; W, M and Y switch to the week, month and year. */
  calendarKey(e: KeyEvt): "today" | "week" | "month" | "year" | null {
    if (!noMod(e) || e.shiftKey) return null;
    const kk = low(e);
    return kk === "t" ? "today" : kk === "w" ? "week" : kk === "m" ? "month" : kk === "y" ? "year" : null;
  },
  /** Saved views: V opens the next one, shift+V the previous one ("All items" included). */
  savedViewStep(e: KeyEvt): 1 | -1 | null {
    return noMod(e) && low(e) === "v" ? (e.shiftKey ? -1 : 1) : null;
  },
  /** Inbox: R marks the focused row read or unread, shift+R marks everything read. */
  inboxKey(e: KeyEvt): "read" | "read-all" | null {
    return noMod(e) && low(e) === "r" ? (e.shiftKey ? "read-all" : "read") : null;
  },
  /** Unmodified focus movement (arrows + J/K). */
  focusMove(e: KeyEvt): FocusDir | null {
    if (!noMod(e) || e.shiftKey) return null;
    const k = e.key, kk = low(e);
    return k === "ArrowUp" || kk === "k" ? "up" : k === "ArrowDown" || kk === "j" ? "down" : k === "ArrowLeft" ? "left" : k === "ArrowRight" ? "right" : null;
  },
  /** Tab / shift+Tab on a focused Item or placeholder: step to the next / previous one in the order the view shows them (KeyNav). */
  tabStep(e: KeyEvt): 1 | -1 | null {
    return e.key === "Tab" && noMod(e) ? (e.shiftKey ? -1 : 1) : null;
  },
  /** Sidebar rows: plain ↑↓ step to the neighbouring Project or link row, Home / End go to the first and last (Alt+↑↓ reorders instead). */
  rowStep(e: KeyEvt): "up" | "down" | "first" | "last" | null {
    if (!noMod(e) || e.shiftKey) return null;
    const k = e.key;
    return k === "ArrowUp" ? "up" : k === "ArrowDown" ? "down" : k === "Home" ? "first" : k === "End" ? "last" : null;
  },
  /** Grouped List view: Ctrl/Cmd+Shift+↑↓ moves the focused item to the previous / next group. Checked before itemMove, which also matches with shift held. */
  groupMove(e: KeyEvt): "up" | "down" | null {
    if (!mod(e) || !e.shiftKey || e.altKey) return null;
    return e.key === "ArrowUp" ? "up" : e.key === "ArrowDown" ? "down" : null;
  },
  /** Ctrl/Cmd+arrow item move. */
  itemMove(e: KeyEvt): FocusDir | null {
    if (!mod(e)) return null;
    const k = e.key;
    return k === "ArrowUp" ? "up" : k === "ArrowDown" ? "down" : k === "ArrowLeft" ? "left" : k === "ArrowRight" ? "right" : null;
  },
  /** Second key of the G sequence. */
  goTarget: (k: string): GoTarget | null => GO[k.toLowerCase()] ?? null,
} as const;
