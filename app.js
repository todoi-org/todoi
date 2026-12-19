/* Todoi static GUI. Local workspace (groups, projects, lists, items) saved in localStorage.
   Open index.html. No API and no accounts are used. */
/* oxlint-disable no-shadow, no-new */
"use strict";

const DB_KEY = "td-static-workspace-v1";
const PREF_KEY = "td-static-prefs-v1";
const SIDEBAR_DEFAULTS_VERSION = 2; // keep in sync with index.html
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? "⌘" : "Ctrl";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const PRIO_LABEL = { URGENT: "Urgent", HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
const PRIO_RANK = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const PRIO_COLOR = { URGENT: "var(--label-red)", HIGH: "var(--label-orange)", MEDIUM: "var(--label-yellow)", LOW: "var(--label-blue)" };
const STATUS_LABEL = { NEW: "New", BACKLOG: "Backlog", TODO: "To-do", DOING: "Doing", DONE: "Done" };
const FILTER_TYPES = ["label", "assignee", "priority", "list", "due", "done", "watching", "status", "created", "start", "relation"];
const SORT_KEYS = ["manual", "title", "due", "priority", "created", "updated", "assignee", "status"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEK_START_OPTIONS = [[1, "Monday"], [0, "Sunday"], [6, "Saturday"]];
// Each format is named by the same sample date (10 Jan 2020).
const DATE_FORMAT_OPTIONS = [["mdy-text", "Jan 10, 2020"], ["dmy-text", "10 Jan 2020"], ["iso", "2020-01-10"], ["mdy", "01/10/2020"], ["dmy", "10/01/2020"]];
// Settings › Status on cards and Capture defaults › Default priority.
const STATUS_DISPLAY_OPTIONS = [["informative", "When informative"], ["always", "Always"], ["never", "Never"]];
const DEFAULT_PRIORITY_OPTIONS = [["none", "None"], ["URGENT", "Urgent"], ["HIGH", "High"], ["MEDIUM", "Medium"], ["LOW", "Low"]];
// Minimal's Background swatches per mode; the first is the default. index.html paints the pick
// before load from its own copy of these values: keep both in sync.
const BACKGROUNDS = {
  light: [["#ffffff", "White"], ["#f7f5f0", "Paper", "Paper — warm off-white"]],
  dark: [["#1b1917", "Ink", "Ink — warm near-black, the dark Paper (default)"], ["#121110", "Soot", "Soot — deepest black with a trace of warmth"], ["#15171c", "Slate", "Slate — cool near-black"], ["#141415", "Black"], ["#0e0e0e", "Carbon", "Carbon — pure deep black"]],
};
// Switch-style preferences (Settings and the Style menu flip them with data-act="toggle-pref").
const PREF_SWITCHES = ["sidebarOpen", "sidebarIcons", "showIds", "showLabels", "showCompleted", "smartDates", "rowDividers", "suggestShortcuts", "inboxBadge"];
// What Reset appearance restores: the per-device appearance prefs. Dates, capture defaults and the Inbox count stay.
const APPEARANCE_PREFS = ["mode", "background", "sidebarLeft", "sidebarIcons", "showIds", "showLabels", "statusDisplay", "rowDividers", "suggestShortcuts"];
// The cover palette, in order: the eight label colours, then Neutral and Navy, which follow the theme (--surface-cover, --chrome-topbar)
const COVERS = { green: "var(--label-green)", yellow: "var(--label-yellow)", orange: "var(--label-orange)", red: "var(--label-red)", pink: "var(--label-pink)", blue: "var(--label-blue)", teal: "var(--label-teal)", lime: "var(--label-lime)", neutral: "var(--surface-cover)", navy: "var(--chrome-topbar)" };
const LABEL_COLORS = ["green", "yellow", "orange", "red", "pink", "blue", "teal", "lime"];
// The neutral "Todoi" demo profile.
const DEMO_PROFILE = { id: "todoi", name: "Todoi", email: "user@example.com", initials: "T" };
// Lucide icons (ISC License; some derived from Feather, MIT License): see LICENSES/Lucide.txt.
const ICONS = {
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  x: '<path d="M18 6 6 18"/><path d="M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  ellipsis: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "chevron-up": '<path d="m18 15-6-6-6 6"/>',
  "chevron-left": '<path d="m15 18-6-6 6-6"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  inbox: '<path d="M22 12h-6l-2 3H10l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  folders: '<path d="M20 17a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3.9a2 2 0 0 1-1.69-.9l-.81-1.2a2 2 0 0 0-1.67-.9H8a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2Z"/><path d="M2 8v11a2 2 0 0 0 2 2h14"/>',
  kanban: '<path d="M6 5v11"/><path d="M12 5v6"/><path d="M18 5v14"/>',
  list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  filter: '<path d="M22 3L2 3L10 12.46L10 19L14 21L14 12.46L22 3z"/>',
  sort: '<path d="m3 8 4-4 4 4"/><path d="M7 4v16"/><path d="m21 16-4 4-4-4"/><path d="M17 20V4"/>',
  palette: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98"/><path d="m15.41 6.51-6.82 3.98"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  "align-left": '<path d="M15 12H3"/><path d="M17 18H3"/><path d="M21 6H3"/>',
  checksq: '<path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  paperclip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 17.93 8.8l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  "arrow-right": '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  "arrow-up": '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  "arrow-down": '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  "eye-off": '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="M2 2l20 20"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  "settings-2": '<path d="M14 17H5"/><path d="M19 7h-9"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  package: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 8.7 5 8.7-5"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  tent: '<path d="M3.5 21 14 3"/><path d="M20.5 21 10 3"/><path d="M15.5 21 12 15l-3.5 6"/><path d="M2 21h20"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  link: '<path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><path d="M8 12h8"/>',
  "smile-plus": '<path d="M22 11v1a10 10 0 1 1-9-10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9L9.01 9"/><path d="M15 9L15.01 9"/><path d="M16 5h6"/><path d="M19 2v6"/>',
  "link-diag": '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<path d="M19 4h-9"/><path d="M14 20H5"/><path d="M15 4 9 20"/>',
  strikethrough: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><path d="M4 12h16"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  "list-ordered": '<path d="M10 12h11"/><path d="M10 18h11"/><path d="M10 6h11"/><path d="M4 10h2"/><path d="M4 6h1v4"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  "text-quote": '<path d="M17 6H3"/><path d="M21 12H8"/><path d="M21 18H8"/><path d="M3 12v6"/>',
  heading: '<path d="M6 12h12"/><path d="M6 20V4"/><path d="M18 20V4"/>',
  "external-link": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  "merge": '<path d="m8 6 4-4 4 4"/><path d="M12 2v10.3a4 4 0 0 1-1.172 2.872L4 22"/><path d="m20 22-5-5"/>',
  "list-checks": '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  "arrow-right-to-line": '<path d="M17 12H3"/><path d="m11 18 6-6-6-6"/><path d="M21 5v14"/>',
};

let db = null;
let prefs = null;
let undo = [];
let painting = false;
let autofocus = null;
let toastTimer = null;
let toastDeadline = 0;
let blockDrag = false;
let touchPress = null;
let touchDrag = null;
let lastPointerType = "";
let lastSavedRaw = null;
let localChanges = false;
let storageIssue = null;
let textEdit = null;
const focusReturns = new Map();
let lastRenderedHash = null;
// Press-to-dismiss tooltips: the hinted control a press hid (as a focus selector, so it survives a re-render).
let pressedTip = null;
let tipNav = false;
let tipLeft = false;
const ui = {
  route: { screen: "project", projectId: "p-new", view: "list", itemId: null }, lastView: "list",
  detailsFor: null,
  menu: null, sideClosed: {}, filters: [], sort: { key: "manual", dir: "asc" },
  search: "", searchOn: false, searchIndex: 0, searchRecent: [],
  palette: false, paletteQ: "", paletteIndex: 0,
  help: false, confirm: null, toast: null, live: "",
  composer: null, addingList: false, addingListText: "",
  focusId: null, wantsFocus: false, drawer: false,
  commentDraft: "", subDraft: "", inboxDraft: "", capture: false, captureTop: false,
  labelQ: "", peopleQ: "", form: null, renamingTitle: false, renamingList: null, renamingItem: null,
  renamingGroup: null, editingDesc: false, copied: null,
  renamingSide: null, renamingProjectRow: null, editingPrefix: null,
  dateDraft: null,
  chord: null, suppressClick: false,
  archiveTab: "archive",
  selecting: false, selectedIds: [], selectionAnchor: null,
  viewName: "", viewShared: true, viewEditId: null, projectSettings: null, portableImport: null,
  descBefore: null, editingComment: null, confirmComment: null, relQ: "", attachDraft: null, attachError: null,
  confirmAttachment: null, renamingAttachment: null, repeatDraft: null, lightbox: null,
};

function defaultPrefs() {
  return {
    mode: "light", background: { light: null, dark: null }, sidebarLeft: false, sidebarIcons: true, sidebarOpen: true, sidebarDefaults: SIDEBAR_DEFAULTS_VERSION, showIds: true, showLabels: true, statusDisplay: "informative",
    rowDividers: true, suggestShortcuts: false, showCompleted: true, smartDates: true, defaultPriority: "none", inboxBadge: true, weekStart: 1, dateFormat: "mdy-text", hintsSeen: {},
  };
}
Object.assign(ICONS, {
  "circle-alert": '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  "refresh-cw": '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  "cloud-off": '<path d="m2 2 20 20"/><path d="M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193"/><path d="M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07"/>',
});
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function icon(name, size) {
  const body = ICONS[name] || ICONS.circle;
  const s = size || 16;
  return `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
// Sidebar toggle drawn at 16px on pixel centres: as a scaled 24-unit glyph its frame and divider fall between pixels and antialias to grey. The stroke is the theme's 1.75 on 24 units (1.1667 at 16px) with round caps.
function panelToggleGlyph(left, size = 16) {
  const s = size;
  return `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="stroke-width:${+((1.75 * s) / 24).toFixed(4)}" aria-hidden="true"><rect x="1.5" y="1.5" width="${s - 3}" height="${s - 3}" rx="1"/><path d="M${left ? 5.5 : s - 5.5} 1.5v${s - 3}"/></svg>`;
}
// Minimal's top-bar search glyph, pixel-snapped at the 14px it shows: the ring's diameter a whole number of
// pixels with its edges on pixel centres (centre 6, r 4.5, handle to 12.5), so it renders in full ink. Lucide's ring scaled to 14px split
// its bottom and right edges over two pixels and read grey. Stroke: the theme's 1.75 on 24 units, at 14px.
function searchGlyph() {
  return `<svg class="ico" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-linecap="round" style="stroke-width:1.0208" aria-hidden="true"><circle cx="6" cy="6" r="4.5"/><path d="M9.18 9.18L12.5 12.5"/></svg>`;
}
// A title in a message keeps its first 40 characters, so a toast stays on one line.
function quote(s, max = 40) { s = String(s); return `“${s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s}”`; }
function todayIso() { return fmtDate(nowInZone()); }
function fmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function parseIso(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
  return fmtDate(d);
}
function addDays(iso, n) {
  const [y, m, da] = iso.split("-").map(Number);
  const d = new Date(y, m - 1, da);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}
function day(n) { return addDays(todayIso(), n); }
function at(days, hour) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour == null ? 9 : hour, 0, 0, 0);
  return d.toISOString();
}
function formatDate(iso, withYear) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (prefs?.dateFormat === "iso") return iso;
  if (prefs?.dateFormat === "dmy-text") return `${d} ${MONTHS[m - 1]}${y === new Date().getFullYear() && !withYear ? "" : ` ${y}`}`;
  if (prefs?.dateFormat === "dmy" || prefs?.dateFormat === "mdy") {
    const parts = prefs.dateFormat === "dmy" ? [d, m] : [m, d];
    return `${parts.map((n) => String(n).padStart(2, "0")).join("/")}/${y}`;
  }
  const base = `${MONTHS[m - 1]} ${d}`;
  return y === new Date().getFullYear() && !withYear ? base : `${base}, ${y}`;
}
// ── Due times and the Dates picker ─────────────────────────────────────────────
ICONS["calendar-plus"] = '<path d="M16 19h6"/><path d="M16 2v4"/><path d="M19 16v6"/><path d="M21 12.598V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8.5"/><path d="M3 10h18"/><path d="M8 2v4"/>';
const DATE_EXAMPLES = "Type a date: fri, 12 sep, in 3 days, tomorrow";
const DATE_QUICK_PICKS = [["Today", "today"], ["Tomorrow", "tomorrow"], ["Next week", "next week"]];
/** "2pm" | "14:30" | "14h30" | "2:15 pm" | "noon" | "midnight" → "HH:MM" (24h), or null. */
function parseTimeText(str) {
  const s = String(str || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  if (s === "noon") return "12:00";
  if (s === "midnight") return "00:00";
  const m = /^(\d{1,2})(?:[:h.](\d{2}))?(am|pm|a|p)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ap = m[3] ? m[3][0] : "";
  if (min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap === "p" && h < 12) h += 12;
    if (ap === "a" && h === 12) h = 0;
  } else if (h > 23) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
/** "HH:MM" → "14:30", or "2:30 pm" when the Time format preference is 12-hour (Settings › General); empty for null. */
function formatTime(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || "");
  if (!m) return t || "";
  const h = Number(m[1]);
  return prefs?.timeFormat === "12h" ? `${h % 12 || 12}:${m[2]} ${h < 12 ? "am" : "pm"}` : `${String(h).padStart(2, "0")}:${m[2]}`;
}
/** "Sep 10 – Sep 12 · 14:00" / "Sep 12" / "From Sep 10" / "" — the Dates row's text. */
/** The Item window's Dates field names the year ("Aug 20 – Sep 5, 2026"; a range's start drops it when both fall in one year), where rows and cards drop the current one. */
function dateWithYear(iso, withYear) {
  const base = formatDate(iso);
  if (!iso || !/-text$/.test(prefs?.dateFormat || "")) return base;
  const bare = base.replace(/,? \d{4}$/, "");
  return withYear ? `${bare}${prefs.dateFormat === "dmy-text" ? " " : ", "}${iso.slice(0, 4)}` : bare;
}
function dateRangeText(item) {
  const start = item.start, due = item.due;
  let out = "";
  if (start && due && start !== due) out = `${dateWithYear(start, start.slice(0, 4) !== due.slice(0, 4))} – ${dateWithYear(due, true)}`;
  else if (due) out = dateWithYear(due, true);
  else if (start) out = `From ${dateWithYear(start, true)}`;
  return out && due && item.time ? `${out} · ${formatTime(item.time)}` : out;
}
function realIso(y, m0, d) {
  const dt = new Date(y, m0, d);
  return dt.getFullYear() === y && dt.getMonth() === m0 && dt.getDate() === d ? fmtDate(dt) : null;
}
/** The Dates picker's typed-date grammar: today, tomorrow, fri, next fri, next week, in 3 days, 12 sep, sep 12, 9/12, 2026-09-12. */
function typedDate(str) {
  const t = todayIso();
  const s = String(str || "").trim().toLowerCase().replace(/\s+/g, " ");
  const nextOf = (m0, day) => {
    const y = Number(t.slice(0, 4));
    for (let year = y; year <= y + 4; year++) { const iso = realIso(year, m0, day); if (iso && iso >= t) return iso; }
    return null;
  };
  let m;
  if (s === "today" || s === "tod") return t;
  if (s === "tomorrow" || s === "tmr" || s === "tmrw") return addDays(t, 1);
  if ((m = /^in (\d+) ?(d|day|days|w|wk|week|weeks)$/.exec(s))) return addDays(t, Number(m[1]) * (m[2][0] === "w" ? 7 : 1));
  if ((m = /^(next )?([a-z]{3,})$/.exec(s))) {
    const wi = WEEKDAYS.findIndex((w) => w.toLowerCase().startsWith(m[2]));
    if (wi >= 0) {
      let n = (wi - dateObject(t).getDay() + 7) % 7;
      if (n === 0) n = 7;
      if (m[1] && n < 7) n += 7;
      return addDays(t, n);
    }
    if (m[2] === "week" && m[1]) return addDays(t, 7);
    if (m[2] === "month" && m[1]) {
      const [y, mo, d] = t.split("-").map(Number);
      const dt = new Date(y, mo, d);
      return fmtDate(dt.getMonth() === mo % 12 ? dt : new Date(y, mo + 1, 0));
    }
    return null;
  }
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) return realIso(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const mon = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  if ((m = /^(\d{1,2})[ /-]([a-z]{3,})$/.exec(s)) || (m = /^([a-z]{3,})[ /-](\d{1,2})$/.exec(s))) {
    const dayFirst = !Number.isNaN(Number(m[1]));
    const mi = mon.findIndex((x) => (dayFirst ? m[2] : m[1]).startsWith(x));
    return mi < 0 ? null : nextOf(mi, Number(dayFirst ? m[1] : m[2]));
  }
  if ((m = /^(\d{1,2})\/(\d{1,2})$/.exec(s))) return nextOf(Number(m[1]) - 1, Number(m[2]));
  return null;
}
function relTime(iso) {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (Number.isNaN(s)) return "";
  // Relative times: "just now", "5 min ago", "3 hours ago", "yesterday", then the date.
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) { const h = Math.round(s / 3600); return `${h} hour${h === 1 ? "" : "s"} ago`; }
  if (s < 172800) return "yesterday";
  return formatDate(String(iso).slice(0, 10));
}
function resolveDate(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return null;
  if (s === "today") return todayIso();
  if (s === "tomorrow") return addDays(todayIso(), 1);
  if (s === "yesterday") return addDays(todayIso(), -1);
  if (s === "next week") return addDays(todayIso(), 7);
  const inn = /^in (\d+) days?$/.exec(s);
  if (inn) return addDays(todayIso(), Number(inn[1]));
  const iso = parseIso(s);
  if (iso) return iso;
  const names = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const short = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  let idx = names.indexOf(s);
  if (idx < 0) idx = short.indexOf(s);
  if (idx >= 0) return addDays(todayIso(), (idx - nowInZone().getDay() + 7) % 7);
  const mon = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const a = /^(\d{1,2})\s+([a-z]{3,9})$/.exec(s);
  const b = /^([a-z]{3,9})\s+(\d{1,2})$/.exec(s);
  let dom = 0;
  let mi = -1;
  if (a) { dom = Number(a[1]); mi = mon.findIndex((x) => a[2].startsWith(x)); }
  if (b) { dom = Number(b[2]); mi = mon.findIndex((x) => b[1].startsWith(x)); }
  if (dom && mi >= 0) {
    let y = nowInZone().getFullYear();
    const made = (year) => {
      const dt = new Date(year, mi, dom);
      return dt.getMonth() === mi && dt.getDate() === dom ? fmtDate(dt) : null;
    };
    let out = made(y);
    if (out && out < todayIso()) out = made(y + 1);
    return out;
  }
  return null;
}
function thisMonth() {
  const d = nowInZone();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function shiftMonth(ym, dir) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + dir, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function monthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTH_FULL[m - 1]} ${y}`;
}
function dateObject(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}
function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
}
function calendarDays() { return Array.from({ length: 7 }, (_, i) => WEEKDAYS[(prefs.weekStart + i) % 7]); }
function uid(prefix) {
  const used = (id) => [db.people, db.groups, ...["projects", "lists", "labels", "items", "savedViews"].map(allRows)].some((rows) => rows.some((row) => row.id === id))
    || allRows("items").some((item) => [item.comments, item.activity, item.attachments || []].some((rows) => rows.some((row) => row.id === id)));
  let id;
  do { db.seq = (db.seq || 1000) + 1; id = prefix + db.seq.toString(36); }
  while (used(id));
  return id;
}
function person(id) { return db.people.find((p) => p.id === id) || null; }
function me() { return person(db.me) || db.people[0]; }
function projectById(id) { return db.projects.find((p) => p.id === id) || null; }
function listById(id) { return db.lists.find((l) => l.id === id) || null; }
function itemById(id) { return db.items.find((i) => i.id === id) || null; }
function groupById(id) { return db.groups.find((g) => g.id === id) || null; }
function listsOf(projectId) {
  return db.lists.filter((l) => l.projectId === projectId).sort((a, b) => a.position - b.position);
}
function viewLists(projectId) { return sortListsBy(listsOf(projectId).filter((list) => !list.hidden), projectId); }
function labelsOf(projectId) { return db.labels.filter((l) => l.projectId === projectId); }
function topItems(listId) {
  return db.items.filter((i) => i.listId === listId && !i.parentId && !i.archived && !i.inbox);
}
function subitems(id) {
  return db.items.filter((i) => i.parentId === id && !i.archived).sort((a, b) => a.position - b.position);
}
function groupOfProject(project) { return project ? groupById(project.groupId) : null; }
// ── The sidebar's arrangement ──
// db.sidebarOrder = { top: [group and nav ids], projects: { groupId: [project ids] } }. Ids it lacks keep their default place (a
// new group or project lands after its default predecessor); stale ids are dropped. It lives in the workspace, so Undo covers a move.
const SIDEBAR_NAV = [
  { id: "projects", label: "Projects", icon: "folder", kind: "project", addLabel: "Add a Project to the last-active Project group", addTip: "New Project", tip: "All Projects", tooltip: "All Projects across groups" },
  { id: "groups", label: "Project groups", icon: "folders", kind: "group", addLabel: "Add a Project group", addTip: "New Project group", tip: "Groups and totals", tooltip: "All Project groups with Item totals and completion" },
  { id: "inbox", label: "Inbox", icon: "inbox", kind: "item", addLabel: "Add an Item to the Inbox", addTip: "Add to Inbox", tip: "Items without a Project", tooltip: "Open the Inbox — the account-level List that catches Items without a Project or group yet" },
];
function orderIds(order, base) {
  const known = new Set(base);
  const out = (order || []).filter((id, i, a) => known.has(id) && a.indexOf(id) === i);
  base.forEach((id, i) => {
    if (out.includes(id)) return;
    out.splice(i ? out.indexOf(base[i - 1]) + 1 : 0, 0, id);
  });
  return out;
}
function orderBy(rows, order) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return orderIds(order, rows.map((r) => r.id)).map((id) => byId.get(id));
}
function moveId(ids, id, index) {
  const out = ids.filter((x) => x !== id);
  out.splice(Math.max(0, Math.min(index, out.length)), 0, id);
  return out;
}
function cleanSidebarOrder(value) {
  const out = { top: [], projects: {} };
  if (!value || typeof value !== "object") return out;
  if (Array.isArray(value.top)) out.top = value.top.filter((id) => typeof id === "string").slice(0, 500);
  if (value.projects && typeof value.projects === "object" && !Array.isArray(value.projects)) {
    for (const [gid, ids] of Object.entries(value.projects)) if (Array.isArray(ids)) out.projects[gid] = ids.filter((id) => typeof id === "string").slice(0, 1000);
  }
  return out;
}
/** Groups in the sidebar's order, each with its live projects in order */
function sidebarGroups() {
  const order = db.sidebarOrder || { top: [], projects: {} };
  return orderBy(db.groups, order.top).map((g) => ({ g, projects: orderBy(liveProjects().filter((p) => p.groupId === g.id), order.projects[g.id]) }));
}
/** The top-level order: group ids and nav ids in one list (groups first by default) */
function sidebarTopIds() {
  return orderIds((db.sidebarOrder || {}).top, [...db.groups.map((g) => g.id), ...SIDEBAR_NAV.map((n) => n.id)]);
}
/** Every live project in the order the sidebar shows them (the first is where Back goes without a last project) */
function sidebarProjects() { return sidebarGroups().flatMap((x) => x.projects); }
// ── The project last open in this tab, and how it was being viewed (kept in sessionStorage) ──
// Where the top bar's Back returns to on the pages outside a project, and which group a New Project lands in.
const LAST_PROJECT_KEY = "td-static-last-project";
let lastProjectMemo;
function lastProjectRecord() {
  if (lastProjectMemo === undefined) {
    try { lastProjectMemo = JSON.parse(sessionStorage.getItem(LAST_PROJECT_KEY) || "null"); } catch { lastProjectMemo = null; }
  }
  return lastProjectMemo;
}
function rememberLastProject(route) {
  if (!route || route.screen !== "project" || !route.projectId) return;
  const record = { id: route.projectId, view: route.view || null };
  const current = lastProjectRecord();
  if (current && current.id === record.id && current.view === record.view) return;
  lastProjectMemo = record;
  try { sessionStorage.setItem(LAST_PROJECT_KEY, JSON.stringify(record)); } catch { /* this page view only */ }
}
/** The id of the project last open in this tab, while it is still live */
function lastProjectId() {
  const last = lastProjectRecord(), project = last && projectById(last.id);
  return project && !project.archivedAt ? project.id : null;
}
/** Back on the pages outside a project: the last project of this tab in the view it was left in, else the first project in the sidebar's order; none: no Back. */
function backTarget() {
  const last = lastProjectRecord();
  const project = last && projectById(last.id) && !projectById(last.id).archivedAt ? projectById(last.id) : null;
  if (project) return { project, view: last.view };
  const first = sidebarProjects()[0];
  return first ? { project: first, view: null } : null;
}
/** The view a project opens in: the one picked here for it (List / Board / Calendar), else its default view, else List. */
function projectOpenView(project) {
  const view = boardOpenView(project);
  if (view === "calendar" && project) ui.calPeriod = projectViewChoice(project.id).period;
  return view;
}
function itemKey(item) {
  if (!item) return "";
  if (item.inbox || !item.projectId) return `IN-${item.num}`;
  const g = groupOfProject(projectById(item.projectId));
  return `${g ? g.prefix : "TD"}-${item.num}`;
}
function findPerson(q) {
  const s = String(q || "").toLowerCase();
  return db.people.find((p) => {
    const name = p.name.toLowerCase();
    return name === s || name.split(" ")[0] === s || p.initials.toLowerCase() === s || name.startsWith(s);
  }) || null;
}
function nextNum(groupId, exceptId) {
  const pids = new Set(allRows("projects").filter((p) => p.groupId === groupId).map((p) => p.id));
  let max = 0;
  for (const i of allRows("items")) {
    if (i.id === exceptId) continue;
    if (i.projectId && pids.has(i.projectId)) max = Math.max(max, i.num || 0);
  }
  return max + 1;
}
function takeNums(groupId, count) {
  const start = nextNum(groupId);
  return Array.from({ length: count }, (_, i) => start + i);
}
function nextInboxNum() {
  let max = 0;
  for (const i of allRows("items")) if (!i.projectId) max = Math.max(max, i.num || 0);
  return max + 1;
}
function reindex(listId) {
  db.items.filter((i) => i.listId === listId && !i.parentId && !i.archived)
    .sort((a, b) => a.position - b.position || String(a.created).localeCompare(String(b.created)))
    .forEach((it, n) => { it.position = n; });
}
function defaultList(projectId) {
  const lists = listsOf(projectId);
  return lists.find((l) => l.name === "To-do") || lists.find((l) => l.status === "TODO") || lists[0] || null;
}
function dueState(item) {
  if (!item.due) return "none";
  if (item.done) return "complete";
  const t = todayIso();
  if (item.due < t) return "overdue";
  if (item.due === t) return "today";
  return "soon";
}
function matchOne(item, type, value) {
  if (type === "status") return (item.status || "none") === value;
  if (type === "watching") return !!item.watching;
  if (type === "label") return item.labelIds.includes(value);
  if (type === "assignee") return value === "none" ? item.assigneeIds.length === 0 : item.assigneeIds.includes(value);
  if (type === "priority") return (item.priority || "none") === value;
  if (type === "list") return item.listId === value;
  if (type === "due") {
    const st = dueState(item);
    if (value === "overdue") return st === "overdue";
    if (value === "today") return st === "today";
    if (value === "none") return !item.due;
    if (value === "week") { const [from, to] = weekBounds(todayIso()); return !!item.due && item.due >= from && item.due <= to; }
  }
  if (type === "created") return value === "older" ? (ageDays(item.created) ?? 0) > 30 : inWindow(item.created, Number(value));
  if (type === "start") return value === "none" ? !item.start : inWindow(item.start, Number(value));
  if (type === "done") return value === "done" ? !!item.done : !item.done;
  if (type === "relation") return value === "blocked" && !!blockedHint(item);
  return false;
}
function isVisible(item) {
  if (!item || item.archived || item.parentId) return false;
  if (!prefs.showCompleted && item.done && !ui.filters.some((f) => f.type === "done" && f.value === "done")) return false;
  if (ui.route.screen !== "project") return true;
  const by = {};
  for (const f of ui.filters) (by[f.type] || (by[f.type] = [])).push(f.value);
  for (const type of Object.keys(by)) {
    if (!by[type].some((v) => matchOne(item, type, v))) return false;
  }
  return true;
}
function sortedItems(items) {
  const key = ui.sort.key;
  const sign = ui.sort.dir === "desc" ? -1 : 1;
  const arr = items.slice();
  if (key === "manual") return arr.sort((a, b) => a.position - b.position);
  // Items without a value (no date, priority, assignee or Status) sort last in both directions.
  arr.sort((a, b) => {
    const va = sortValue(a, key), vb = sortValue(b, key);
    if (va == null && vb == null) return a.position - b.position;
    if (va == null) return 1;
    if (vb == null) return -1;
    const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
    return c * sign || a.position - b.position;
  });
  return arr;
}
function visibleIds() {
  if (ui.route.screen !== "project" || !ui.route.projectId) return [];
  const ids = [];
  for (const list of viewLists(ui.route.projectId)) {
    for (const it of sortedItems(topItems(list.id).filter(isVisible))) ids.push(it.id);
  }
  return ids;
}
function escapeReg(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function parseQuick(text, projectId) {
  let rest = ` ${text || ""} `;
  const labelNames = [];
  const assigneeQ = [];
  let priority = null;
  let due = null;
  let listId = null;
  rest = rest.replace(/(^|\s)!([1-4])(?=\s)/g, (_, _sp, n) => {
    priority = ["URGENT", "HIGH", "MEDIUM", "LOW"][Number(n) - 1];
    return " ";
  });
  rest = rest.replace(/(^|\s)!(urgent|high|medium|low)(?=\s)/ig, (_, _sp, p) => {
    priority = p.toUpperCase();
    return " ";
  });
  rest = rest.replace(/(^|\s)#([^\s#]+)(?=\s)/g, (_, _sp, name) => {
    labelNames.push(name);
    return " ";
  });
  rest = rest.replace(/(^|\s)@([^\s@]+)(?=\s)/g, (_, _sp, name) => {
    assigneeQ.push(name);
    return " ";
  });
  // Settings › Smart date recognition off: "due fri" stays in the title as typed.
  if (prefs.smartDates) rest = rest.replace(/(^|\s)(?:due|by)\s+(\d{4}-\d{2}-\d{2}|today|tomorrow|yesterday|next week|in \d+ days?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|\d{1,2}\s+[a-z]{3,9}|[a-z]{3,9}\s+\d{1,2})(?=\s)/i, (full, _sp, raw) => {
    const d = resolveDate(raw);
    if (!d) return full;
    due = d;
    return " ";
  });
  const lists = listsOf(projectId).slice().sort((a, b) => b.name.length - a.name.length);
  for (const list of lists) {
    const re = new RegExp(`(^|\\s)>${escapeReg(list.name)}(?=\\s)`, "i");
    if (re.test(rest)) {
      listId = list.id;
      rest = rest.replace(re, " ");
      break;
    }
  }
  return { title: rest.replace(/\s+/g, " ").trim(), labelNames, assigneeQ, priority, due, listId };
}
function log(item, text) {
  item.activity = item.activity || [];
  item.activity.push({ id: uid("a"), name: me().name, text, at: new Date().toISOString() });
}
function blankItem(row) {
  return Object.assign({
    description: "", done: false, status: null, previousStatus: null, priority: null, due: null, start: null, labelIds: [], assigneeIds: [],
    comments: [], activity: [], cover: null, archived: false, inbox: false, unread: false, parentId: null,
    position: 0, created: new Date().toISOString(),
  }, row);
}
function freshDb() {
  const data = {
    version: 1, seq: 1000, me: DEMO_PROFILE.id,
    people: [
      { ...DEMO_PROFILE, color: "#ff5ca8", ink: "#131f45" },
      { id: "sam", name: "Sam Verhoeven", email: "sam@example.com", initials: "SV", color: "#3d7efc", ink: "#ffffff" },
    ],
    groups: [
      { id: "g-projects", name: "Projects", prefix: "PRO" },
    ],
    projects: [
      { id: "p-new", groupId: "g-projects", name: "New Project", icon: "kanban", color: "blue" },
    ],
    lists: [
      { id: "l-example", projectId: "p-new", name: "Example list", status: "TODO", position: 0 },
    ],
    labels: [
      { id: "lb-example1", projectId: "p-new", name: "Example label 1", color: "teal" },
      { id: "lb-example2", projectId: "p-new", name: "Example label 2", color: "pink" },
      { id: "lb-example3", projectId: "p-new", name: "Example label 3", color: "orange" },
    ],
    items: [],
  };
  const prev = db;
  db = data;
  const counters = {};
  const put = (row) => {
    if (!row.parentId && row.listId) {
      const n = counters[row.listId] || 0;
      counters[row.listId] = n + 1;
      row.position = row.position == null ? n : row.position;
      // A seeded top-level item carries its list's Status role (Done when checked); subitems only Done or none.
      if (row.status === undefined) row.status = row.done ? "DONE" : data.lists.find((l) => l.id === row.listId)?.status || null;
    }
    data.items.push(blankItem(row));
  };
  // One Project, one List, two Items (the second with three Subitems), spread over most Item properties. The Inbox starts empty.
  put({
    id: "i1", projectId: "p-new", listId: "l-example", num: 1, title: "Example item 1",
    description: "Example description with **bold**, *italic* and a list:\n\n- Example point 1\n- Example point 2",
    labelIds: ["lb-example1", "lb-example2"], priority: "HIGH", start: day(-2), due: day(3), assigneeIds: ["todoi"],
    cover: "teal", watching: true,
    comments: [{ id: "c1", authorId: "sam", body: "Example comment from a sample person.", at: at(-1, 10) }],
    created: at(-6),
  });
  put({
    id: "i2", projectId: "p-new", listId: "l-example", num: 2, title: "Example item 2",
    description: "Example description. This Item waits on Example item 1 and has three Subitems.",
    status: "DOING", labelIds: ["lb-example3"], priority: "MEDIUM", due: day(7), time: "14:00",
    assigneeIds: ["sam", "todoi"],
    relations: [{ type: "blocked_by", id: "i1" }],
    attachments: [{ id: "att1", kind: "link", name: "todoi.org", url: "https://todoi.org/", at: at(-3, 11) }],
    comments: [
      { id: "c2", authorId: "sam", body: "Example comment from a sample person.", at: at(-2, 11) },
      { id: "c3", authorId: "todoi", body: "Example comment from you: your own comments can be edited and deleted.", at: at(-2, 12) },
    ],
    activity: [{ id: "a1", name: "Sam Verhoeven", text: "set status to Doing", at: at(-2, 10) }],
    created: at(-5),
  });
  put({ id: "i3", projectId: "p-new", listId: "l-example", parentId: "i2", num: 3, title: "Example subitem 1", done: true, position: 0, created: at(-4) });
  put({ id: "i4", projectId: "p-new", listId: "l-example", parentId: "i2", num: 4, title: "Example subitem 2", due: day(5), assigneeIds: ["sam"], position: 1, created: at(-4) });
  put({ id: "i5", projectId: "p-new", listId: "l-example", parentId: "i2", num: 5, title: "Example subitem 3", position: 2, created: at(-4) });
  db = prev;
  return normalize(data);
}
function normalize(data) {
  data.people = data.people || [];
  data.groups = data.groups || [];
  data.projects = data.projects || [];
  data.lists = data.lists || [];
  data.labels = data.labels || [];
  data.items = data.items || [];
  data.savedViews = data.savedViews || [];
  data.trash = data.trash || [];
  data.seq = data.seq || 1000;
  data.sidebarOrder = cleanSidebarOrder(data.sidebarOrder);
  data.me = data.me || (data.people[0] && data.people[0].id) || DEMO_PROFILE.id;
  for (const item of [...data.items, ...data.trash.flatMap((e) => e.items)]) {
    item.labelIds = item.labelIds || [];
    item.assigneeIds = item.assigneeIds || [];
    item.comments = item.comments || [];
    item.activity = item.activity || [];
    item.description = item.description || "";
    if (item.status == null) {
      const list = data.lists.find((l) => l.id === item.listId);
      const project = data.projects.find((p) => p.id === item.projectId);
      const inheritsListStatus = !Object.hasOwn(item, "status") && !item.parentId && project?.linkStatuses !== false;
      item.status = item.done ? "DONE" : inheritsListStatus ? list?.status || null : null;
    }
    item.done = item.status === "DONE";
    if (item.cover && !COVERS[item.cover]) item.cover = null;
    if (item.priority && !PRIO_LABEL[item.priority]) item.priority = null;
    // "Checked items move to Done" remembers the list a check moved the item from; a deleted list forgets it.
    if (item.priorListId != null && !allRows("lists", data).some((l) => l.id === item.priorListId && l.projectId === item.projectId)) item.priorListId = null;
    // Relations to an item deleted forever are forgotten; a cover image goes with its attachment.
    if (item.relations) {
      item.relations = item.relations.filter((r) => allRows("items", data).some((i) => i.id === r.id));
      if (!item.relations.length) delete item.relations;
    }
    if (item.coverAttachmentId && !(item.attachments || []).some((a) => a.id === item.coverAttachmentId && isPreviewImage(a))) delete item.coverAttachmentId;
  }
  for (const project of [...data.projects, ...data.trash.flatMap((e) => e.project || [])]) {
    if (!ICONS[project.icon]) project.icon = "kanban";
    if (!LABEL_COLORS.includes(project.color)) project.color = "blue";
  }
  return data;
}
function readWorkspace(value) {
  const data = typeof value === "string" ? JSON.parse(value) : structuredClone(value);
  const record = (x) => x && typeof x === "object" && !Array.isArray(x);
  const require = (ok, message) => { if (!ok) throw new Error(message); };
  const text = (x) => typeof x === "string";
  require(record(data) && data.version === 1, "Choose a static Todoi workspace backup (version 1).");
  require(data.trash == null || Array.isArray(data.trash), "The trash must be a list.");
  const trash = data.trash || [];
  for (const e of trash) {
    require(record(e) && ["item", "project"].includes(e.kind) && text(e.id) && text(e.deletedAt) && Number.isFinite(Date.parse(e.deletedAt)), "Invalid trash entry.");
    if (e.kind === "item") require(Array.isArray(e.items) && record(e.items[0]) && e.items[0].id === e.id && e.project == null, "A trashed item is missing its record.");
    else require(record(e.project) && e.project.id === e.id && ["lists", "labels", "items", "savedViews"].every((key) => Array.isArray(e[key]) && e[key].every((row) => record(row) && row.projectId === e.id)), "A trashed project has invalid records.");
  }
  // Trashed rows share each kind's ID space; live rows may only refer to live rows (`live`), trashed rows to either (`ids`).
  const trashed = new Set(["projects", "lists", "labels", "items", "savedViews"].flatMap((key) => trashRows(key, data)));
  const ids = {}, live = {};
  const refs = (row) => trashed.has(row) ? ids : live;
  require(data.savedViews == null || Array.isArray(data.savedViews), "Saved views must be a list.");
  for (const key of ["people", "groups", "projects", "lists", "labels", "items"]) {
    require(Array.isArray(data[key]), `The workspace is missing its ${key} list.`);
    ids[key] = new Set();
    for (const row of allRows(key, data)) {
      require(record(row) && text(row.id) && /^[A-Za-z0-9_-]+$/.test(row.id) && !ids[key].has(row.id), `Invalid or duplicate ID in ${key}.`);
      ids[key].add(row.id);
      if (key !== "items") require(text(row.name) && row.name.trim(), `A record in ${key} is missing its name.`);
    }
    live[key] = new Set(data[key].map((row) => row.id));
  }
  require(data.people.length > 0, "The workspace needs a local profile.");
  require(data.me == null || ids.people.has(data.me), "The local profile is missing.");
  require(data.seq == null || (Number.isSafeInteger(data.seq) && data.seq >= 0 && data.seq < Number.MAX_SAFE_INTEGER), "Invalid workspace sequence.");
  // Avatar colors go into a style attribute: hex colors only.
  const hex = (x) => x == null || (text(x) && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(x));
  for (const p of data.people) require(text(p.initials) && (p.email == null || text(p.email)) && hex(p.color) && hex(p.ink), "Invalid local profile.");
  for (const g of data.groups) require(text(g.prefix) && /^[A-Z0-9]{2,6}$/.test(g.prefix), "A group needs a 2–6 character key prefix.");
  // A project trashed with its group carries the group's record, so restoring it can bring the group back.
  const groupRefOk = (p) => trashed.has(p) && record(p.groupRef) && p.groupRef.id === p.groupId && text(p.groupRef.name) && p.groupRef.name.trim() && text(p.groupRef.prefix) && /^[A-Z0-9]{2,6}$/.test(p.groupRef.prefix);
  for (const p of allRows("projects", data)) require(ids.groups.has(p.groupId) || groupRefOk(p), `Project ${quote(p.name)} has no group.`);
  for (const p of allRows("projects", data)) require(p.linkStatuses == null || typeof p.linkStatuses === "boolean", "Invalid list linking preference.");
  for (const p of allRows("projects", data)) require(p.checkedMove == null || typeof p.checkedMove === "boolean", "Invalid “Checked items move to Done” preference.");
  for (const p of allRows("projects", data)) require(p.description == null || (text(p.description) && p.description.length <= 5000), "Invalid project description.");
  for (const p of allRows("projects", data)) require(p.archivedAt == null || (text(p.archivedAt) && Number.isFinite(Date.parse(p.archivedAt))), `Project ${quote(p.name)} has an invalid archive date.`);
  for (const l of allRows("lists", data)) {
    require(refs(l).projects.has(l.projectId) && Number.isFinite(l.position), `List ${quote(l.name)} has an invalid project or position.`);
    require(l.status == null || Object.hasOwn(STATUS_LABEL, l.status), "Invalid list role.");
    require(l.hidden == null || typeof l.hidden === "boolean", "Invalid list visibility.");
  }
  for (const l of allRows("labels", data)) require(refs(l).projects.has(l.projectId) && LABEL_COLORS.includes(l.color), `Label ${quote(l.name)} has an invalid project or color.`);
  const items = new Map(allRows("items", data).map((i) => [i.id, i]));
  for (const i of allRows("items", data)) {
    const requireItem = (ok, message) => require(ok, `Invalid item ${quote(i.id)}: ${message}`);
    requireItem(text(i.title) && Number.isSafeInteger(i.num) && i.num > 0, "a title and item number are required.");
    requireItem(i.description == null || text(i.description), "description must be text.");
    requireItem(i.position == null || Number.isFinite(i.position), "position must be a number.");
    for (const key of ["done", "archived", "inbox", "unread", "watching"]) requireItem(i[key] == null || typeof i[key] === "boolean", `${key} must be true or false.`);
    for (const key of ["due", "start"]) requireItem(i[key] == null || !!parseIso(i[key]), `${key} must be a valid YYYY-MM-DD date.`);
    requireItem(!i.start || !i.due || i.start <= i.due, "start must not be after due.");
    requireItem(i.time == null || (/^([01]\d|2[0-3]):[0-5]\d$/.test(i.time) && !!i.due), "time must be HH:MM on a dated item.");
    requireItem(!i.priority || Object.hasOwn(PRIO_LABEL, i.priority), "unknown priority.");
    requireItem(i.status == null || Object.hasOwn(STATUS_LABEL, i.status), "unknown status.");
    requireItem(i.previousStatus == null || Object.hasOwn(STATUS_LABEL, i.previousStatus), "unknown previous status.");
    requireItem(i.status == null || i.done == null || i.done === (i.status === "DONE"), "status and completion disagree.");
    requireItem(!i.cover || Object.hasOwn(COVERS, i.cover), "unknown cover.");
    requireItem(i.priorListId == null || text(i.priorListId), "the remembered list must be a list ID.");
    // A trashed subitem is restored into its parent's place, keeping the labels found there; only the parent is required.
    const placedByParent = trashed.has(i) && !!i.parentId;
    if (i.inbox) requireItem(!i.projectId && !i.listId, "Inbox items cannot belong to a project list.");
    else requireItem(placedByParent || (refs(i).projects.has(i.projectId) && (trashed.has(i) ? text(i.listId) : data.lists.some((l) => l.id === i.listId && l.projectId === i.projectId))), "project or list is missing.");
    for (const [key, target] of [["labelIds", "labels"], ["assigneeIds", "people"]]) {
      requireItem(i[key] == null || (Array.isArray(i[key]) && i[key].every((id) => (placedByParent && key === "labelIds" ? text(id) : refs(i)[target].has(id)))), `${key} must contain existing IDs.`);
    }
    for (const key of ["comments", "activity"]) {
      requireItem(i[key] == null || (Array.isArray(i[key]) && i[key].every((r) => record(r) && text(r.id)
        && text(r.at) && Number.isFinite(Date.parse(r.at)) && (key === "comments" ? text(r.body) && ids.people.has(r.authorId) && (r.editedAt == null || (text(r.editedAt) && Number.isFinite(Date.parse(r.editedAt)))) : text(r.name) && text(r.text)))), `${key} has an invalid record.`);
    }
    requireItem(i.comments == null || i.comments.every((r) => r.reactions == null || (Array.isArray(r.reactions) && r.reactions.every((x) => record(x) && text(x.emoji) && Array.isArray(x.by) && x.by.every((id) => ids.people.has(id))))), "a Comment has an invalid reaction.");
    requireItem(i.repeat == null || validRepeat(i.repeat), "invalid repeat rule.");
    requireItem(i.repeatCount == null || (Number.isSafeInteger(i.repeatCount) && i.repeatCount >= 0), "repeat count must be a whole number.");
    requireItem(i.relations == null || (Array.isArray(i.relations) && i.relations.every((r) => record(r) && ["blocked_by", "related"].includes(r.type) && text(r.id) && r.id !== i.id)
      && new Set(i.relations.map((r) => `${r.type}:${r.id}`)).size === i.relations.length), "relations must name other items as blocked by or related.");
    requireItem(i.attachments == null || (Array.isArray(i.attachments) && i.attachments.every((a) => record(a) && text(a.id) && /^[A-Za-z0-9_-]+$/.test(a.id) && text(a.name) && a.name.trim() && a.name.length <= 500
      && text(a.at) && Number.isFinite(Date.parse(a.at)) && (a.kind === "link" ? !!safeLink(a.url) && a.data == null
        : a.kind === "file" && Number.isSafeInteger(a.size) && a.size >= 0 && a.size <= ATTACHMENT_MAX_BYTES && dataUrlBytes(a.data) === a.size && a.url == null))
      && new Set(i.attachments.map((a) => a.id)).size === i.attachments.length), `attachments must be HTTP(S) links or local files up to ${formatBytes(ATTACHMENT_MAX_BYTES)}.`);
    requireItem(i.coverAttachmentId == null || text(i.coverAttachmentId), "the cover image must be an attachment ID.");
    if (i.parentId) {
      const parent = items.get(i.parentId);
      requireItem(parent && parent.id !== i.id && (trashed.has(i) || (!trashed.has(parent) && parent.projectId === i.projectId && parent.listId === i.listId)), "parent is missing or belongs to another list.");
      const ancestors = new Set([i.id]);
      let ancestor = parent;
      while (ancestor) {
        requireItem(!ancestors.has(ancestor.id), "subitems cannot form a cycle.");
        ancestors.add(ancestor.id);
        ancestor = items.get(ancestor.parentId);
      }
    }
  }
  const viewIds = new Set();
  for (const view of allRows("savedViews", data)) {
    require(record(view) && text(view.id) && /^[A-Za-z0-9_-]+$/.test(view.id) && !viewIds.has(view.id), "Invalid or duplicate saved view ID.");
    viewIds.add(view.id);
    require(refs(view).projects.has(view.projectId) && text(view.name) && view.name.trim(), "A saved view needs a project and name.");
    // A saved view stores filters and sort; an older saved workspace may still carry a view type or calendar period, which is ignored.
    require(Array.isArray(view.filters)
      && view.filters.every((f) => record(f) && FILTER_TYPES.includes(f.type) && text(f.value))
      && record(view.sort) && SORT_KEYS.includes(view.sort.key) && ["asc", "desc"].includes(view.sort.dir), "Invalid saved view options.");
    // Lists sorting and grouping are optional: a view saved before they existed carries neither.
    require(view.listSort == null || (record(view.listSort) && ["manual", "name", "count"].includes(view.listSort.key) && ["asc", "desc"].includes(view.listSort.dir)), "Invalid saved Lists sorting.");
    require(view.group == null || GROUP_KEYS.includes(view.group), "Invalid saved view grouping.");
  }
  return normalize(data);
}
function persist() {
  clearTimeout(persistTimer);
  localChanges = true;
  if (storageIssue && storageIssue.kind === "invalid") return false;
  try {
    if (localStorage.getItem(DB_KEY) !== lastSavedRaw) {
      setStorageConflict();
      return false;
    }
    const raw = JSON.stringify(db);
    localStorage.setItem(DB_KEY, raw);
    lastSavedRaw = raw;
    localChanges = false;
    storageIssue = null;
    return true;
  } catch {
    storageIssue = { kind: "unavailable", message: "Changes are only in memory. This browser could not save the workspace. Export a backup before closing this page." };
    return false;
  }
}
function setStorageConflict() {
  storageIssue = { kind: "conflict", message: "Another tab changed this workspace. Export your current copy before reloading the saved changes." };
}
let persistTimer = null;
function persistSoon() {
  localChanges = true;
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const previousKind = storageIssue && storageIssue.kind;
    persist();
    if (previousKind !== (storageIssue && storageIssue.kind)) render();
  }, 120);
}
function load() {
  loadPrefs();
  db = freshDb();
  try {
    lastSavedRaw = localStorage.getItem(DB_KEY);
  } catch {
    storageIssue = { kind: "unavailable", message: "Browser storage is unavailable. You can test this workspace in memory and export a backup." };
    return;
  }
  if (lastSavedRaw) {
    try {
      db = readWorkspace(lastSavedRaw);
      if (purgeExpiredTrash()) persist();
    } catch {
      storageIssue = { kind: "invalid", message: "The saved workspace could not be opened. Its data has been left untouched. Download it for recovery, or reset the demo." };
    }
  } else {
    persist();
  }
}
function loadPrefs() {
  prefs = defaultPrefs();
  try {
    const raw = JSON.parse(localStorage.getItem(PREF_KEY) || "null");
    if (!raw || typeof raw !== "object") return;
    if (raw.mode === "dark" || raw.mode === "light") prefs.mode = raw.mode;
    if (WEEK_START_OPTIONS.some(([value]) => value === raw.weekStart)) prefs.weekStart = raw.weekStart;
    if (DATE_FORMAT_OPTIONS.some(([value]) => value === raw.dateFormat)) prefs.dateFormat = raw.dateFormat;
    ["sidebarLeft", ...PREF_SWITCHES].forEach((k) => {
      if (typeof raw[k] === "boolean") prefs[k] = raw[k];
    });
    // Saved before the sidebar defaults (open, on the right, below the bar) were set: start from them once; later toggles are kept.
    if (raw.sidebarDefaults !== SIDEBAR_DEFAULTS_VERSION) { prefs.sidebarLeft = false; prefs.sidebarOpen = true; }
    // Earlier copies stored "Hide completed items" and an on/off "Show status".
    if (typeof raw.showCompleted !== "boolean" && typeof raw.hideCompleted === "boolean") prefs.showCompleted = !raw.hideCompleted;
    if (STATUS_DISPLAY_OPTIONS.some(([value]) => value === raw.statusDisplay)) prefs.statusDisplay = raw.statusDisplay;
    else if (raw.showStatus === false) prefs.statusDisplay = "never";
    if (DEFAULT_PRIORITY_OPTIONS.some(([value]) => value === raw.defaultPriority)) prefs.defaultPriority = raw.defaultPriority;
    for (const mode of ["light", "dark"]) {
      if (BACKGROUNDS[mode].some(([value]) => value === raw.background?.[mode])) prefs.background[mode] = raw.background[mode];
    }
    if (raw.hintsSeen && typeof raw.hintsSeen === "object") prefs.hintsSeen = raw.hintsSeen;
    loadSettingsPrefs(raw);
    loadBoardPrefs(raw);
  } catch { /* keep defaults */ }
}
function applyPrefs() {
  const root = document.documentElement;
  root.dataset.theme = "minimal";
  root.dataset.mode = prefs.mode;
  root.dataset.sidebarSide = prefs.sidebarLeft ? "left" : "right";
  root.dataset.rowDividers = prefs.rowDividers ? "true" : "false";
  // The Background pick paints the canvas and every surface.
  const canvas = backgroundOf(prefs.mode);
  ["--chrome-canvas", "--surface-list", "--surface-card", "--surface-panel"].forEach((name) => root.style.setProperty(name, canvas));
  try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  // The tab icon follows the mode: index.html carries both Minimal favicons on the link (data-light, data-dark).
  const icon = document.querySelector("link[rel=icon][data-dark]");
  if (icon && icon.getAttribute("href") !== icon.dataset[prefs.mode]) icon.setAttribute("href", icon.dataset[prefs.mode]);
}
function backgroundOf(mode) { return prefs.background[mode] || BACKGROUNDS[mode][0][0]; }
function snapshot() { return structuredClone(db); }
function rememberChange(before, label) {
  if (JSON.stringify(before) === JSON.stringify(db)) return false;
  undo.push({ db: before, label });
  if (undo.length > 10) undo.shift();
  return true;
}
/**
 * Renames and description edits go to the Activity feed. The same person's next edit of the same kind within
 * 5 minutes, with nothing else logged in between, folds into that entry; renaming back drops it.
 */
function logTextEdit(item, field, was) {
  const text = (v) => String(v || "");
  const sign = (v) => field === "title" ? text(v) : `${text(v).length}:${[...text(v)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)}`;
  if (sign(item[field]) === sign(was)) return;
  item.activity = item.activity || [];
  const last = item.activity[item.activity.length - 1], name = me().name, at = new Date().toISOString();
  const fold = !!last && last.edit === field && last.name === name && Date.now() - Date.parse(last.at) < 5 * 60000;
  const from = fold ? last.from : sign(was);
  if (fold && from === sign(item[field])) { item.activity.pop(); return; }
  const line = field === "title" ? `renamed ${quote(from)} to ${quote(item.title)}` : text(item.description).trim() ? "edited the description" : "removed the description";
  if (fold) Object.assign(last, { text: line, at });
  else item.activity.push({ id: uid("a"), name, text: line, at, edit: field, from });
}
function finishTextEdit() {
  if (!textEdit) return;
  const edit = textEdit;
  textEdit = null;
  const item = itemById(edit.id);
  if (item && edit.field === "title") {
    item.title = item.title.trim() || edit.before.items.find((i) => i.id === edit.id).title;
  }
  if (item) logTextEdit(item, edit.field, edit.before.items.find((i) => i.id === edit.id)?.[edit.field]);
  rememberChange(edit.before, edit.field === "title" ? "Edited the title" : "Edited the description");
}
function editItemText(item, field, value) {
  if (!textEdit || textEdit.id !== item.id || textEdit.field !== field) {
    finishTextEdit();
    textEdit = { id: item.id, field, before: snapshot() };
  }
  item[field] = value;
  persistSoon();
}
function showToast(message, withUndo, meta) {
  const id = Date.now() + Math.random();
  ui.toast = { message, undo: !!withUndo, id, meta: meta || "" };
  ui.live = message;
  armToast(5000, id);
}
function armToast(ms, id) {
  clearTimeout(toastTimer);
  toastDeadline = Date.now() + ms;
  toastTimer = setTimeout(() => {
    if (ui.toast && ui.toast.id === id) { ui.toast = null; render(); }
  }, ms);
}
function commit(fn, label, opts) {
  opts = opts || {};
  finishTextEdit();
  const before = snapshot();
  fn();
  if (typeof label === "function") label = label(); // a label that names the result, e.g. where Restore put an item
  if (!rememberChange(before, label || "Changed an item")) {
    if (!opts.silent) render();
    return;
  }
  const saved = persist();
  if (label && !opts.quiet) showToast(saved ? label : `${label} · not saved`, true);
  else if (label && opts.quiet) ui.live = label;
  if (!opts.silent) render();
}
function doUndo() {
  finishTextEdit();
  const entry = undo.pop();
  if (!entry) { showToast("Nothing to undo"); render(); return; }
  db = entry.db;
  const saved = persist();
  const label = String(entry.label || "the change");
  showToast(`Undid: ${label.charAt(0).toLowerCase()}${label.slice(1)}${saved ? "" : " · not saved"}`, undo.length > 0, undo.length ? `${undo.length} more` : "");
  render();
}
function ensureLabel(projectId, name, preferredColor) {
  const found = db.labels.find((l) => l.projectId === projectId && l.name.toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const used = new Set(labelsOf(projectId).map((l) => l.color));
  const color = LABEL_COLORS.includes(preferredColor) ? preferredColor : LABEL_COLORS.find((c) => !used.has(c)) || LABEL_COLORS[db.labels.length % LABEL_COLORS.length];
  const id = uid("lb");
  db.labels.push({ id, projectId, name, color });
  return id;
}
// top: ⋯ › Add an item, the new item lands first; otherwise it is appended.
function addItem(listId, text, top, preset) {
  const list = listById(listId);
  if (!list) return null;
  const parsed = parseQuick(text, list.projectId);
  if (!parsed.title) return null;
  const dest = parsed.listId ? listById(parsed.listId) : list;
  const project = projectById(dest.projectId);
  const item = blankItem({
    id: uid("i"), projectId: dest.projectId, listId: dest.id, num: nextNum(project.groupId),
    title: parsed.title, priority: parsed.priority || (prefs.defaultPriority === "none" ? null : prefs.defaultPriority), due: parsed.due,
    status: project.linkStatuses !== false ? dest.status || null : null, done: project.linkStatuses !== false && dest.status === "DONE",
    labelIds: parsed.labelNames.map((n) => ensureLabel(dest.projectId, n)),
    assigneeIds: parsed.assigneeQ.map((q) => findPerson(q)).filter(Boolean).map((p) => p.id),
    position: top ? -1 : 9999, created: new Date().toISOString(),
  });
  db.items.push(item);
  reindex(dest.id);
  log(item, "added this Item");
  if (preset) applyAddPreset(item, preset, parsed, top);
  return item;
}
/**
 * An item and all its descendants, root first, including subitems waiting in the Trash: they travel with it to another
 * list, project or the Inbox, so a restore or a reload never finds them in a project that is gone.
 */
/** A group's quick add (Group by): the group's one value, what was typed winning for one-value fields (!priority, a date), labels and assignees adding up. */
function applyAddPreset(item, preset, parsed, top) {
  if ("status" in preset) applyStatusPick(item, preset.status, top);
  else if ("priority" in preset) { if (!parsed.priority) item.priority = preset.priority; }
  else if ("due" in preset) { if (!parsed.due && preset.due) applyDue(item, preset.due); }
  else if ("labelIds" in preset) item.labelIds = [...new Set([...preset.labelIds, ...item.labelIds])];
  else if ("assigneeIds" in preset) item.assigneeIds = [...new Set([...preset.assigneeIds, ...item.assigneeIds])];
}
function familyOf(item) {
  const rows = [item], ids = new Set([item.id]), all = allRows("items");
  for (let grew = true; grew;) {
    grew = false;
    for (const row of all) if (ids.has(row.parentId) && !ids.has(row.id)) { ids.add(row.id); rows.push(row); grew = true; }
  }
  return rows;
}
/**
 * Relations stay within one project or the Inbox (relationScope): once a family has moved to another one, relations
 * between it and items left behind are removed in both directions. Returns how many.
 */
function dropCrossingRelations(family) {
  const root = family[0], ids = new Set(family.map((row) => row.id)), rows = new Map(allRows("items").map((i) => [i.id, i]));
  const inboxish = (i) => i.inbox || !i.projectId;
  const together = (id) => { const o = rows.get(id); return !o || ids.has(id) || (inboxish(root) ? inboxish(o) : o.projectId === root.projectId); };
  let gone = 0;
  for (const owner of rows.values()) {
    const kept = (owner.relations || []).filter((r) => !(ids.has(owner.id) || ids.has(r.id)) || (together(owner.id) && together(r.id)));
    if (!owner.relations || kept.length === owner.relations.length) continue;
    gone += owner.relations.length - kept.length;
    if (kept.length) owner.relations = kept;
    else delete owner.relations;
  }
  if (gone) log(root, `removed ${gone === 1 ? "a relation" : `${gone} relations`} with items outside ${inboxish(root) ? "the Inbox" : projectById(root.projectId).name}`);
  return gone;
}
// checked: the "Checked items move to Done" move inside toggleDone, which keeps the completion Status and logs one line itself.
function relocate(item, listId, beforeId, checked) {
  const list = listById(listId);
  if (!list || !item || item.parentId) return false;
  const oldListId = item.listId;
  // Any other move forgets the list a check took the item from.
  if (!checked && oldListId !== listId) item.priorListId = null;
  const oldProject = item.projectId ? projectById(item.projectId) : null;
  const neu = projectById(list.projectId);
  const family = familyOf(item), children = family.slice(1);
  const crossProject = item.projectId !== neu.id;
  const crossGroup = !oldProject || oldProject.groupId !== neu.groupId;
  if (crossGroup || !item.projectId) {
    const nums = takeNums(neu.groupId, family.length);
    family.forEach((row, i) => { row.num = nums[i]; });
  }
  item.projectId = list.projectId;
  item.listId = listId;
  item.inbox = false;
  if (!checked && oldListId !== listId && !item.archived && neu.linkStatuses !== false && list.status) setItemStatus(item, list.status);
  if (oldProject && oldProject.id !== neu.id) {
    for (const row of family) {
      row.labelIds = row.labelIds.map((id) => db.labels.find((l) => l.id === id)).filter(Boolean)
        .map((l) => ensureLabel(neu.id, l.name, l.color));
    }
  }
  for (const child of children) {
    child.projectId = item.projectId;
    child.listId = listId;
    child.inbox = false;
  }
  const sibs = db.items.filter((i) => i.listId === listId && !i.parentId && !i.archived && i.id !== item.id)
    .sort((a, b) => a.position - b.position);
  let idx = sibs.length;
  if (beforeId) {
    const atIndex = sibs.findIndex((s) => s.id === beforeId);
    if (atIndex >= 0) idx = atIndex;
  }
  sibs.splice(idx, 0, item);
  sibs.forEach((s, n) => { s.position = n; });
  if (oldListId && oldListId !== listId) reindex(oldListId);
  const from = oldListId ? listById(oldListId) : null;
  if (!checked && (!from || from.id !== list.id)) log(item, from ? `moved this Item from ${from.name} to ${list.name}` : `filed this Item to ${neu.name}`);
  if (crossProject) dropCrossingRelations(family);
  return !from || from.id !== list.id;
}
/** The project's "Checked items move to Done"; unset, it follows "Link lists with statuses". */
function movesOnCheck(project) { return project.checkedMove ?? project.linkStatuses !== false; }
/**
 * What checking (`done`) or unchecking an item does, read before the change:
 * `next` — a recurring item with a due rolls on to that date and stays open, so it does not move; otherwise `moveTo` —
 * the list "Checked items move to Done" takes a top-level project item to (checked: the first visible Done-role list)
 * or back to (unchecked in a Done-role list: the list the check moved it from), or null when it stays.
 */
function completionPlan(item, done = !item.done) {
  const plan = { next: null, moveTo: null };
  if (done === item.done) return plan;
  if (done && item.repeat && item.due) plan.next = nextOccurrence(item.repeat, item.due, item.repeatCount || 0);
  const project = !plan.next && !item.inbox && !item.parentId && item.projectId ? projectById(item.projectId) : null;
  if (!project || !movesOnCheck(project)) return plan;
  const lists = listsOf(project.id);
  if (done) {
    const dest = lists.find((l) => l.status === "DONE" && !l.hidden);
    plan.moveTo = dest && dest.id !== item.listId ? dest : null;
  } else {
    const back = item.priorListId && item.priorListId !== item.listId && listById(item.listId)?.status === "DONE" ? lists.find((l) => l.id === item.priorListId) : null;
    plan.moveTo = back || null;
  }
  return plan;
}
// ── Item content: repeat rules, relations
// and attachments. Files are kept in this browser, never uploaded.
const REPEAT_UNITS = { daily: ["day", "days"], weekly: ["week", "weeks"], monthly: ["month", "months"], yearly: ["year", "years"] };
const WD_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// [type, group label, picker label]; "blocks" is stored as the other item's "blocked_by" (one row per pair).
// [type, label, short label, glyph] — "link" is drawn as Lucide link-2
const RELATION_TYPES = [["blocked_by", "Blocked by", "Blocked by", "ban"], ["blocks", "Blocks", "Blocks", "arrow-right-to-line"], ["related", "Related to", "Related", "link"]];
const INVERSE_RELATION = { blocked_by: "blocks", blocks: "blocked_by", related: "related" };
const ATTACHMENT_MAX_BYTES = 256 * 1024;
const ATTACHMENT_TOTAL_BYTES = 1024 * 1024;
// The kinds that get a preview (PNG, JPEG, GIF, WebP): an SVG, AVIF or BMP is a file, with its glyph and extension, never a blank image tile.
const PREVIEW_MIME = /^image\/(png|jpeg|gif|webp)$/;
const DATA_URL = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/i;
function dayOfWeek(iso) { return dateObject(iso).getDay(); }
function ordinal(n) { return n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"); }
function validRepeat(rule) {
  if (!rule || typeof rule !== "object" || Array.isArray(rule) || !Object.hasOwn(REPEAT_UNITS, rule.freq)) return false;
  if (rule.interval != null && !(Number.isInteger(rule.interval) && rule.interval >= 1 && rule.interval <= 99)) return false;
  const days = rule.byWeekday;
  if (days != null && !(Array.isArray(days) && days.length && days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) && new Set(days).size === days.length)) return false;
  const e = rule.ends;
  return e == null || (typeof e === "object" && (e.type === "never" || (e.type === "on" && (e.date === null || !!parseIso(e.date)))
    || (e.type === "after" && Number.isInteger(e.count) && e.count >= 1 && e.count <= 999)));
}
/** Rule → sentence: "Weekly on Fri", "Every 2 weeks on Mon, Wed until Dec 31", "Daily · 5 times". `anchor` is the due date. */
function describeRepeat(rule, anchor) {
  if (!rule?.freq) return "";
  const n = rule.interval ?? 1, a = parseIso(anchor) ? dateObject(anchor) : null, days = rule.byWeekday || [];
  let s;
  if (rule.freq === "weekly" && n === 1 && days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) s = "Every weekday";
  else {
    s = n === 1 ? { daily: "Daily", weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" }[rule.freq] : `Every ${n} ${REPEAT_UNITS[rule.freq][1]}`;
    if (rule.freq === "weekly") {
      const list = (days.length ? days : a ? [a.getDay()] : []).slice().sort((x, y) => x - y);
      if (list.length) s += ` on ${list.map((d) => WD_SHORT[d]).join(", ")}`;
    } else if (rule.freq === "monthly" && a) s += ` on the ${ordinal(a.getDate())}`;
    else if (rule.freq === "yearly" && a) s += ` on ${MONTHS[a.getMonth()]} ${a.getDate()}`;
  }
  const e = rule.ends;
  if (e?.type === "on" && e.date) s += ` until ${formatDate(e.date)}`;
  else if (e?.type === "after" && e.count) s += ` · ${e.count} ${e.count === 1 ? "time" : "times"}`;
  return s;
}
function addMonthsIso(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const first = new Date(y, m - 1 + n, 1);
  return fmtDate(new Date(first.getFullYear(), first.getMonth(), Math.min(d, new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate())));
}
/** Next occurrence after `from`, honouring interval and weekdays; null once the rule has ended. `count` = occurrences completed. */
function nextOccurrence(rule, from, count = 0) {
  if (!rule || !parseIso(from)) return null;
  const n = Math.max(1, rule.interval ?? 1);
  let next = null;
  if (rule.freq === "daily") next = addDays(from, n);
  else if (rule.freq === "weekly") {
    const days = rule.byWeekday?.length ? rule.byWeekday : [dayOfWeek(from)];
    const week = (iso) => Math.floor((Date.parse(`${iso}T00:00:00Z`) / 86400000 + 3) / 7);
    for (let i = 1; i <= 7 * n + 7 && !next; i++) {
      const c = addDays(from, i);
      if (days.includes(dayOfWeek(c)) && (week(c) - week(from)) % n === 0) next = c;
    }
    next = next || addDays(from, 7 * n);
  } else next = addMonthsIso(from, rule.freq === "monthly" ? n : 12 * n);
  const e = rule.ends;
  if (e?.type === "on" && e.date && next > e.date) return null;
  if (e?.type === "after" && e.count && count + 1 >= e.count) return null;
  return next;
}
/**
 * The completion toast, read before the change: the label, plus where "Checked items move to Done" takes the item,
 * or "Completed “…” — next due Dec 3 · 3 of 10" when a recurring item rolls on.
 */
function completionLabel(item, label) {
  const { next, moveTo } = completionPlan(item);
  if (!next) return moveTo ? `${label} — ${item.done ? "moved back to" : "moved to"} ${moveTo.name}` : label;
  const e = item.repeat.ends;
  return `Completed ${quote(item.title)} — next due ${formatDate(next)}${e?.type === "after" ? ` · ${Math.min((item.repeatCount || 0) + 1, e.count)} of ${e.count}` : ""}`;
}
function repeatPresets(item) {
  return [{ freq: "daily", interval: 1 }, { freq: "weekly", interval: 1, byWeekday: [item.due ? dayOfWeek(item.due) : 1] }, { freq: "weekly", interval: 1, byWeekday: [1, 2, 3, 4, 5] }, { freq: "monthly", interval: 1 }, { freq: "yearly", interval: 1 }];
}
function repeatSignature(r) { return r ? JSON.stringify([r.freq, r.interval ?? 1, (r.byWeekday || []).slice().sort(), r.ends && r.ends.type !== "never" ? r.ends : null]) : ""; }
/** Relations stay within one project (or the Inbox). */
function relationScope(item) {
  return db.items.filter((i) => i.id !== item.id && !i.archived && (item.inbox || !item.projectId ? i.inbox || !i.projectId : i.projectId === item.projectId));
}
/** Both directions, as the item details endpoint lists them: its own rows, and other items' rows seen from this side. */
function relationsOf(item) {
  const scope = new Map(relationScope(item).map((i) => [i.id, i]));
  const rows = (item.relations || []).filter((r) => scope.has(r.id)).map((r) => ({ type: r.type, item: scope.get(r.id) }));
  for (const other of scope.values()) for (const r of other.relations || []) if (r.id === item.id) rows.push({ type: INVERSE_RELATION[r.type], item: other });
  return rows.filter((r, i) => rows.findIndex((x) => x.type === r.type && x.item === r.item) === i);
}
function setRelation(item, type, target, add) {
  const [owner, row] = type === "blocks" ? [target, { type: "blocked_by", id: item.id }] : [item, { type, id: target.id }];
  const drop = (from, t, id) => {
    from.relations = (from.relations || []).filter((r) => !(r.type === t && r.id === id));
    if (!from.relations.length) delete from.relations;
  };
  if (add) owner.relations = [...(owner.relations || []), row];
  else {
    drop(owner, row.type, row.id);
    if (type === "related") drop(target, "related", item.id);
  }
  const label = RELATION_TYPES.find(([t]) => t === type)[1].toLowerCase();
  log(item, `${add ? "added" : "removed"} “${label}” ${itemKey(target)}`);
}
function formatBytes(n) { return n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`; }
function dataUrlBytes(data) {
  const m = DATA_URL.exec(data || "");
  return m ? Math.floor(m[2].length * 3 / 4) - (m[2].endsWith("==") ? 2 : m[2].endsWith("=") ? 1 : 0) : -1;
}
function isPreviewImage(att) { return att.kind === "file" && PREVIEW_MIME.test(DATA_URL.exec(att.data || "")?.[1] || ""); }
function attachmentExt(att) { return att.kind === "link" ? "link" : (/\.([a-z0-9]{1,4})[a-z0-9]*$/i.exec(att.name)?.[1] || "file").toLowerCase(); }
function attachmentBytes(data = db) { return allRows("items", data).reduce((sum, i) => sum + (i.attachments || []).reduce((s, a) => s + (a.kind === "file" ? a.size : 0), 0), 0); }
/** Only absolute HTTP(S) links, the same rule as Markdown links. */
function safeLink(raw) {
  try { const u = new URL(String(raw || "").trim()); return u.protocol === "http:" || u.protocol === "https:" ? u.href : null; } catch { return null; }
}
function coverImage(item) { return item.coverAttachmentId ? (item.attachments || []).find((a) => a.id === item.coverAttachmentId && isPreviewImage(a)) || null : null; }
/** The Item window's cover: an image keeps its own shape on a band filled with its likeness (blurred), instead of a plain field. */
function modalCoverHtml(item) {
  const img = coverImage(item);
  return img ? `<div class="td-modal-cover is-image" style="background-image:url('${esc(img.data)}')"><img src="${esc(img.data)}" alt=""></div>` : coverHtml(item, "td-modal-cover");
}
function coverHtml(item, cls) {
  const img = coverImage(item);
  return img ? `<img class="${cls} is-image" src="${esc(img.data)}" alt="">` : item.cover ? `<div class="${cls}" style="background:${COVERS[item.cover]}"></div>` : "";
}
/** Adds files that fit the local limits as data URLs; refusals are explained in the Attachments section. */
function addAttachmentFiles(item, files, opts) {
  const errors = [], fits = [];
  let room = ATTACHMENT_TOTAL_BYTES - attachmentBytes();
  for (const f of files) {
    if (f.size > ATTACHMENT_MAX_BYTES) errors.push(`${quote(f.name)} is ${formatBytes(f.size)}. Files are kept in this browser, up to ${formatBytes(ATTACHMENT_MAX_BYTES)} each.`);
    else if (f.size > room) errors.push(`${quote(f.name)} does not fit: local files are limited to ${formatBytes(ATTACHMENT_TOTAL_BYTES)} per workspace, including items in the Trash. Delete a file (or empty the Trash) or add a link instead.`);
    else { fits.push(f); room -= f.size; }
  }
  ui.attachError = errors.length ? { itemId: item.id, text: errors.join(" ") } : null;
  if (!fits.length) { ui.live = errors.join(" "); render(); return; }
  const read = (f) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(DATA_URL.test(String(reader.result)) ? { id: uid("att"), kind: "file", name: f.name || "file", data: String(reader.result), size: f.size, at: new Date().toISOString() } : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(f);
  });
  Promise.all(fits.map(read)).then((rows) => {
    const made = rows.filter(Boolean), live = itemById(item.id);
    if (made.length < rows.length) ui.attachError = { itemId: item.id, text: [ui.attachError?.text, "Some files could not be read. Choose them again."].filter(Boolean).join(" ") };
    if (!live || !made.length) { render(); return; }
    commit(() => {
      live.attachments = [...(live.attachments || []), ...made];
      log(live, `attached ${made.map((a) => quote(a.name)).join(", ")}`);
      // The first image attached to an Item without a cover becomes its cover (the Cover picker's Upload always does).
      const first = made.find(isPreviewImage);
      if (live.projectId && first && ((opts && opts.cover) || (!live.cover && !live.coverAttachmentId))) { live.coverAttachmentId = first.id; live.cover = null; }
    }, made.length === 1 ? `Attached ${quote(made[0].name)}` : `Attached ${made.length} files`);
  });
}
function attachmentBlob(att) {
  const m = DATA_URL.exec(att.data || "");
  const bin = atob(m ? m[2] : "");
  return { bytes: Uint8Array.from(bin, (c) => c.charCodeAt(0)), mime: m ? m[1] : "application/octet-stream" };
}
// Local Archive & Trash: Delete moves an item (with its subitems) or a project (with its
// lists, labels, items and saved views) out of the live workspace into db.trash for TRASH_RETENTION_DAYS.
// Removal is inherited: an entry inside an archived/deleted project or parent waits for that container.
const TRASH_RETENTION_DAYS = 90;
function trashRows(key, data = db) { return (data.trash || []).flatMap((e) => key === "projects" ? (e.project ? [e.project] : []) : e[key] || []); }
function allRows(key, data = db) { return [...(data[key] || []), ...trashRows(key, data)]; }
function liveProjects() { return db.projects.filter((p) => !p.archivedAt); }
function itemContainersLive(item) {
  if (item.parentId) {
    const parent = itemById(item.parentId);
    return !!parent && !parent.archived && itemContainersLive(parent);
  }
  return item.inbox || !item.projectId || liveProjects().some((p) => p.id === item.projectId);
}
function trashDaysLeft(at) { return Math.max(0, TRASH_RETENTION_DAYS - Math.floor((Date.now() - Date.parse(at)) / 86400000)); }
function removeItem(id) {
  const root = itemById(id);
  if (!root) return;
  // Subitems deleted earlier keep their own Trash entries.
  const ids = new Set(familyOf(root).filter((i) => db.items.includes(i)).map((i) => i.id));
  log(root, "deleted this Item");
  db.trash.push({ kind: "item", id, deletedAt: new Date().toISOString(), items: [root, ...db.items.filter((i) => i !== root && ids.has(i.id))] });
  db.items = db.items.filter((i) => !ids.has(i.id));
  if (ui.focusId && ids.has(ui.focusId)) ui.focusId = null;
}
function trashProject(id) {
  const project = projectById(id);
  if (!project) return;
  const take = (key) => { const rows = db[key].filter((row) => row.projectId === id); db[key] = db[key].filter((row) => row.projectId !== id); return rows; };
  db.projects = db.projects.filter((p) => p !== project);
  db.trash.push({ kind: "project", id, deletedAt: new Date().toISOString(), project, lists: take("lists"), labels: take("labels"), items: take("items"), savedViews: take("savedViews") });
}
/** Files a top-level item and its family (subitems in the Trash too) to the Inbox, which has no labels or assignees. */
function moveToInbox(item) {
  const family = familyOf(item);
  for (const row of family) Object.assign(row, { inbox: true, projectId: null, listId: null, labelIds: [], assigneeIds: [], priorListId: null, num: nextInboxNum() });
  dropCrossingRelations(family);
}
/** Restore puts the entry back where it was; a deleted list falls back like Delete list does. Returns the place name. */
function restoreTrashed(entry) {
  db.trash = db.trash.filter((e) => e !== entry);
  if (entry.kind === "project") {
    delete entry.project.archivedAt;
    // A project trashed with its group brings the group back with it.
    const ref = entry.project.groupRef;
    delete entry.project.groupRef;
    if (ref && !groupById(ref.id)) db.groups.push({ id: ref.id, name: ref.name, prefix: ref.prefix });
    db.projects.push(entry.project);
    for (const key of ["lists", "labels", "items", "savedViews"]) db[key].push(...entry[key]);
    return "";
  }
  const root = entry.items[0];
  const parent = root.parentId ? itemById(root.parentId) : null;
  db.items.push(...entry.items);
  for (const row of entry.items) {
    row.archived = false;
    if (parent) Object.assign(row, { projectId: parent.projectId || null, listId: parent.listId || null, inbox: !!parent.inbox });
  }
  const list = listById(root.listId);
  if (!parent && !root.inbox && !(list && list.projectId === root.projectId)) {
    const fallback = listsOf(root.projectId)[0];
    if (fallback) relocate(root, fallback.id, null);
    else moveToInbox(root);
  }
  for (const row of entry.items) {
    row.labelIds = row.labelIds.filter((lid) => db.labels.some((l) => l.id === lid && l.projectId === row.projectId));
    if (db.items.some((other) => other !== row && other.num === row.num && itemKey(other) === itemKey(row))) row.num = row.projectId ? nextNum(projectById(row.projectId).groupId) : nextInboxNum();
  }
  if (!root.parentId && root.listId) reindex(root.listId);
  log(root, "restored this Item");
  return root.inbox ? "Inbox" : (listById(root.listId) || {}).name || "";
}
/** Delete forever cascades: entries inside a project or parent that is gone go too. */
function destroyTrashed(entries, data = db) {
  data.trash = data.trash.filter((e) => !entries.includes(e));
  for (let changed = true; changed;) {
    const projects = new Set(allRows("projects", data).map((p) => p.id)), items = new Set(allRows("items", data).map((i) => i.id));
    const kept = data.trash.filter((e) => e.kind === "project" || (e.items[0].parentId ? items.has(e.items[0].parentId) : e.items[0].inbox || !e.items[0].projectId || projects.has(e.items[0].projectId)));
    changed = kept.length !== data.trash.length;
    data.trash = kept;
  }
}
function purgeExpiredTrash() {
  const expired = (db.trash || []).filter((e) => trashDaysLeft(e.deletedAt) <= 0);
  if (expired.length) destroyTrashed(expired);
  return expired.length > 0;
}
function setArchived(id, value) {
  const item = itemById(id);
  if (!item) return;
  item.archived = value;
  for (const s of db.items) if (s.parentId === id) s.archived = value;
  log(item, value ? "archived this Item" : "restored this Item");
}
function toggleDone(item) {
  // A recurring item with a due rolls on to its next occurrence and stays open.
  const { next, moveTo: to } = completionPlan(item);
  if (next) {
    if (item.start) item.start = addDays(item.start, daysBetween(item.due, next));
    item.due = next;
    item.repeatCount = (item.repeatCount || 0) + 1;
    log(item, `completed this occurrence — next due ${formatDate(next)}`);
    return;
  }
  if (!item.done && item.repeat && item.due) item.repeatCount = (item.repeatCount || 0) + 1;
  const from = listById(item.listId);
  setItemStatus(item, item.done ? (item.previousStatus !== "DONE" ? item.previousStatus || null : null) : "DONE");
  if (to) {
    relocate(item, to.id, null, true);
    item.priorListId = item.done ? from.id : null;
  }
  log(item, (item.done ? "marked this Item done" : "marked this Item open") + (!to ? "" : item.done ? ` — moved from ${from.name} to ${to.name}` : ` — moved back to ${to.name}`));
}
function setItemStatus(item, status) {
  if (status === "DONE" && item.status !== "DONE") item.previousStatus = item.status || null;
  item.status = status;
  item.done = status === "DONE";
}
// A list takes its Status role from its name until a person picks one: whole words,
// strong phrases anywhere in a short title, everyday words only when the rest is filler; the closest of the five Statuses.
const TITLE_PHRASES = [
  ["NEW", "triage, untriaged, needs triage, to triage, intake, unsorted, to sort, to be sorted, uncategorized, uncategorised, proposed, proposals, brainstorm", "new, inbox, incoming, request, requests, idea, ideas, suggestion, suggestions, reported, submitted"],
  ["BACKLOG", "backlog, product backlog, icebox, ice box, someday, some day, someday maybe, parking lot, parked, wishlist, wish list, not now, deferred, postponed, shelved, nice to have", "later, future, maybe, unscheduled, unplanned, long term"],
  ["BACKLOG", "on hold", "hold, paused"],
  ["TODO", "to do, todo, todos, to dos, up next, next up, queued, not started, sprint backlog, ready to start, ready for dev, ready for development, ready for work, selected for development, to be done, must do", "ready, next, queue, planned, scheduled, upcoming, open, pending, assigned, committed, today, tomorrow, this week, this sprint, current sprint, sprint"],
  ["DOING", "doing, in progress, in process, wip, work in progress, ongoing, on going, in development, in dev, in flight, underway, under way, working on, working on it, being worked on, in the works", "progress, active, started, now, current, developing, development, building"],
  ["DOING", "in review, code review, peer review, under review, ready for review, needs review, awaiting review, waiting for review, to review, qa, in qa, ready for qa, in testing, in test, ready for testing, ready for test, to test, to verify, uat, in uat, awaiting approval, needs approval", "review, reviewing, testing, test, verify, verification, validating, validation, approval"],
  ["DOING", "blocked, stuck, impeded", "blockers"],
  ["DOING", "", "waiting, waiting on, waiting for, awaiting"],
  ["DONE", "done, all done, done done, complete, completed, finished, shipped, launched, deployed, delivered, resolved, merged", "closed, released, live, in production, fixed, approved, accepted, finish, completion"],
  ["DONE", "cancelled, canceled, wont do, wont fix, will not do, not doing, dropped, rejected, abandoned, discarded, declined", "archive, archived"],
];
const TITLE_FILLERS = new Set("a an the of for and or in on at to by my our your this that these all list lists item items task tasks ticket tickets issue issues card cards story stories bug bugs column columns stuff things work week month".split(" "));
const TITLE_NEGATORS = new Set("not no non never almost nearly half partly partially un".split(" "));
let titlePhrases = null;
/** The Status a list's name reads as (the role picker's "Suggested", and the role a new or renamed list starts with), or null. */
function suggestedRoleForTitle(title) {
  const t = String(title ?? "");
  if (/^\s*(?:new\s+)?list(?:\s+\d+)?\s*$/i.test(t)) return null;
  if (!titlePhrases) {
    titlePhrases = new Map();
    for (const [role, strong, weak] of TITLE_PHRASES) for (const [text, isStrong] of [[strong, true], [weak, false]]) for (const phrase of text.split(",")) {
      const words = phrase.trim().split(" ");
      if (!words[0]) continue;
      titlePhrases.set(words[0], [...(titlePhrases.get(words[0]) || []), { role, words, strong: isStrong }]);
    }
    for (const list of titlePhrases.values()) list.sort((a, b) => b.words.length - a.words.length);
  }
  const words = t.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/['’]s\b/g, "").replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length || words.length > 6) return null;
  const found = [];
  let onlyFiller = true;
  for (let i = 0; i < words.length;) {
    const phrase = (titlePhrases.get(words[i]) || []).find((p) => p.words.every((w, j) => words[i + j] === w));
    if (phrase) { found.push(phrase); i += phrase.words.length; continue; }
    if (TITLE_NEGATORS.has(words[i])) return null;
    if (!TITLE_FILLERS.has(words[i]) && !/^\d+$/.test(words[i])) onlyFiller = false;
    i++;
  }
  const hit = found.find((p) => onlyFiller || p.strong);
  return hit ? hit.role : null;
}
/** A role asked for a list: with items in it, the same review as a role pick (Apply to existing Items, or future moves only); `rename` is a new name that reads as that role. */
function requestListRole(list, role, rename) {
  const n = topItems(list.id).length;
  const name = rename !== undefined ? rename : list.name;
  const apply = (existing) => commit(() => {
    if (rename !== undefined) list.name = rename;
    list.status = role;
    if (rename === undefined) list.statusPinned = true;
    if (existing) topItems(list.id).forEach((item) => setItemStatus(item, role));
  }, existing ? `Set ${n} item${n === 1 ? "" : "s"} in ${quote(name)} to ${STATUS_LABEL[role] || "None"}` : rename !== undefined ? `Renamed the List to ${quote(rename)}` : `Set ${quote(name)} role to ${STATUS_LABEL[role] || "None"}`, existing ? undefined : { quiet: rename === undefined });
  // Removing a role, or a role on an empty list, rewrites nothing: no review needed.
  if (!role || !n) { apply(false); return; }
  ask({
    title: `Apply ${STATUS_LABEL[role]} to the ${n} item${n === 1 ? "" : "s"} already in “${name}”?`,
    body: `${rename !== undefined ? "A List named like a Status takes it as its Status role, which never rewrites Items on its own." : "Changing a List's Status role never rewrites Items on its own."} Apply it to ${n === 1 ? "this Item" : "these Items"} in one action, or leave ${n === 1 ? "it" : "them"} as they are and use the role for future moves only.`,
    yes: "Apply to existing Items", no: "Future moves only",
    run() { apply(true); }, onNo() { apply(false); },
  });
}
function applyDue(item, due) {
  const start = !due ? null : item.start && item.start > due ? due : item.start;
  setItemDates(item, start, due);
}
function setItemDates(item, start, due) {
  item.start = start || null;
  item.due = due || null;
  if (!item.due) item.time = null; // a due time goes with its date
  log(item, item.due ? `set dates to ${item.start ? `${formatDate(item.start)} – ` : ""}${formatDate(item.due)}` : item.start ? `set the start date to ${formatDate(item.start)}` : "cleared the dates");
}
// The Dates picker writes start, due and the due time together; a time change is its own Log line.
function setItemDatesTime(item, start, due, time) {
  const before = item.time || null;
  if ((item.start || null) !== (start || null) || (item.due || null) !== (due || null)) setItemDates(item, start, due);
  item.time = item.due ? time || null : null;
  if (item.due && (item.time || null) !== before) log(item, item.time ? `set the due time to ${formatTime(item.time)}` : "cleared the due time");
}
// ── New Project / New Project Group ──
const PROJECT_TEMPLATES = [
  { id: "blank", name: "Blank", hint: "One empty list", icon: "file", lists: [["List", null]] },
  { id: "simple", name: "Three steps", hint: "To-do · Doing · Done", icon: "list-checks", lists: [["To-do", "TODO"], ["Doing", "DOING"], ["Done", "DONE"]] },
  { id: "intake", name: "Kanban", hint: "New · To-do · Doing · Done · Backlog", icon: "kanban", lists: [["New", "NEW"], ["To-do", "TODO"], ["Doing", "DOING"], ["Done", "DONE"], ["Backlog", "BACKLOG"]], view: "board" },
];
const DEFAULT_GROUP = { name: "Projects", prefix: "PRO" };
/** "A", "A and B", "A, B and C" */
function joinAnd(parts) { return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`; }
/** "Helicopters Europe" → "HE", "Sales" → "SAL": the key-prefix suggestion for a new group (2–5 letters or digits). */
function suggestKeyPrefix(groupName) {
  const words = String(groupName || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const out = words.length >= 2 ? words.map((w) => w[0]).join("") : words[0].slice(0, 3);
  return out.slice(0, 5).padEnd(2, "X");
}
/** The group a New Project lands in: the one asked for, else the group of the project last open, else the first in the sidebar's order. */
function defaultGroupId(wanted) {
  if (wanted && groupById(wanted)) return wanted;
  const last = lastProjectRecord();
  const lastGroup = last && projectById(last.id) && !projectById(last.id).archivedAt ? projectById(last.id).groupId : null;
  return (lastGroup && groupById(lastGroup) ? lastGroup : (sidebarGroups()[0] || {}).g?.id) || "";
}
function openProjectDialog(groupId, template) {
  ui.menu = null;
  if (isMobile()) ui.drawer = false;
  ui.form = { kind: "project", name: "", groupId: defaultGroupId(groupId), tpl: PROJECT_TEMPLATES.some((t) => t.id === template) ? template : "blank", copyFrom: (liveProjects()[0] || {}).id || "", tried: false, error: "" };
  autofocus = "np";
  render();
}
function openGroupDialog() {
  ui.menu = null;
  if (isMobile()) ui.drawer = false;
  ui.form = { kind: "group", name: "", prefix: "", prefixTouched: false, tried: false, error: "" };
  autofocus = "np";
  render();
}
/** A project with its lists: from a template, or copying another project's lists and settings (never its items). */
function createProject(name, groupId, tpl, copyFromId) {
  const id = uid("p");
  const source = tpl === "copy" ? projectById(copyFromId) : null;
  const template = PROJECT_TEMPLATES.find((t) => t.id === tpl) || PROJECT_TEMPLATES[0];
  const project = { id, groupId, name, icon: source ? source.icon : "kanban", color: source ? source.color : LABEL_COLORS[db.projects.length % LABEL_COLORS.length] };
  if (source) {
    if (source.linkStatuses === false) project.linkStatuses = false;
    if (source.checkedMove != null) project.checkedMove = source.checkedMove;
  }
  const startView = source ? source.defaultView : template.view; // A Kanban Project opens on its Board
  if (startView && Object.hasOwn(VIEW_ICONS, startView)) project.defaultView = startView;
  db.projects.push(project);
  const lists = source ? listsOf(source.id).map((l) => [l.name, l.status || null]) : template.lists;
  lists.forEach(([n, status], i) => {
    const list = { id: uid("l"), projectId: id, name: n, position: i };
    if (status) list.status = status;
    db.lists.push(list);
  });
  return id;
}
// A saved view stores filters, sort and grouping.
// ───── Toolbar model: filters, sorting, Group by and saved views ─────
Object.assign(ICONS, {
  "calendar-check": '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
  "calendar-range": '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M3 10h18"/><path d="M8 2v4"/><path d="M17 14h-6"/><path d="M13 18H7"/><path d="M7 14h.01"/><path d="M17 18h.01"/>',
  "calendar-off": '<path d="M4.18 4.18A2 2 0 0 0 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 1.82-1.18"/><path d="M21 15.5V6a2 2 0 0 0-2-2H9.5"/><path d="M16 2v4"/><path d="M3 10h7"/><path d="M21 10h-5.5"/><path d="m2 2 20 20"/>',
  "flag-off": '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/><path d="m2 2 20 20"/>',
  "user-x": '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m17 8 5 5"/><path d="m22 8-5 5"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  "circle-dot": '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="1"/>',
  "circle-dashed": '<path d="M10.1 2.182a10 10 0 0 1 3.8 0"/><path d="M13.9 21.818a10 10 0 0 1-3.8 0"/><path d="M17.609 3.721a10 10 0 0 1 2.69 2.7"/><path d="M2.182 13.9a10 10 0 0 1 0-3.8"/><path d="M20.279 17.609a10 10 0 0 1-2.69 2.7"/><path d="M21.818 10.1a10 10 0 0 1 0 3.8"/><path d="M3.721 6.391a10 10 0 0 1 2.7-2.69"/><path d="M6.391 20.279a10 10 0 0 1-2.69-2.7"/>',
  "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  "circle-slash-2": '<circle cx="12" cy="12" r="10"/><path d="M22 2 2 22"/>',
  "arrow-down-a-z": '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M20 8h-5"/><path d="M15 10V6.5a2.5 2.5 0 0 1 5 0V10"/><path d="M15 14h5l-5 6h5"/>',
  "arrow-up-narrow-wide": '<path d="m3 8 4-4 4 4"/><path d="M7 4v16"/><path d="M11 12h4"/><path d="M11 16h7"/><path d="M11 20h10"/>',
  "arrow-down-wide-narrow": '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M11 4h10"/><path d="M11 8h7"/><path d="M11 12h4"/>',
  hash: '<path d="M4 9h16"/><path d="M4 15h16"/><path d="M10 3 8 21"/><path d="m16 3-2 18"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  "bookmark-plus": '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/><path d="M12 7v6"/><path d="M15 10H9"/>',
  save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  "file-input": '<path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M2 15h10"/><path d="m9 18 3-3-3-3"/>',
  "file-output": '<path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M2 15h10"/><path d="m5 12-3 3 3 3"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  keyboard: '<path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>',
  "cloud-off": '<path d="m2 2 20 20"/><path d="M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193"/><path d="M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07"/>',
  "type": '<path d="M12 4v16"/><path d="M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2"/><path d="M9 20h6"/>',
  "search-x": '<path d="m13.5 8.5-5 5"/><path d="m8.5 8.5 5 5"/><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  "panel-right": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
});
// Filter sections in order, Relations, then Watching, List and State.
const FILTER_SECTIONS = [["Labels", "label"], ["Assignee", "assignee"], ["Due date", "due"], ["Created date", "created"], ["Start date", "start"], ["Priority", "priority"], ["Status", "status"], ["Relations", "relation"], ["Watching", "watching"], ["List", "list"], ["State", "done"]];
const STATUS_ICON = { NEW: "circle-dashed", BACKLOG: "archive", TODO: "circle", DOING: "circle-dot", DONE: "circle-check" };
// Sort options per dimension (SORT_OPTS): [key, label, glyph, direction words (asc, desc), hint]. "manual" is labelled "None".
const SORT_DIMS = [["Sort Lists", "lists", "Lists"], ["Sort Items", "items", "Items"]];
const SORT_OPTS = {
  lists: [["manual", "None", "circle-slash-2", null, "Manual order"], ["name", "Name", "arrow-down-a-z", ["A–Z", "Z–A"]], ["count", "Item count", "hash", ["Fewest first", "Most first"]]],
  items: [["manual", "None", "circle-slash-2", null, "List order"], ["priority", "Priority", "flag", ["Urgent first", "Low first"]], ["due", "Due date", "clock", ["Soonest first", "Latest first"]],
    ["created", "Created date", "calendar", ["Oldest first", "Newest first"]], ["updated", "Updated date", "history", ["Oldest first", "Newest first"]], ["title", "Title", "arrow-down-a-z", ["A–Z", "Z–A"]],
    ["assignee", "Assignee", "user", ["A–Z", "Z–A"]], ["status", "Status", "circle-dot", ["New first", "Done first"]]],
};
const SORT_DEFAULT_DIR = { name: "asc", count: "desc", priority: "asc", due: "asc", created: "desc", updated: "desc", title: "asc", assignee: "asc", status: "asc" };
const VIEWS_OPEN_KEY = "td-static-views-open";
function readViewsOpen() { try { return localStorage.getItem(VIEWS_OPEN_KEY) === "1"; } catch { return false; } }
Object.assign(ui, {
  listSort: { key: "manual", dir: "asc" }, group: null, groupOpen: false,
  filterQ: "", rowOpen: { filter: false, sort: false }, rowHidden: { filter: false, sort: false },
  viewsOpen: readViewsOpen(), activeViewId: null, renamingView: null, saveViewOpen: false,
});
function setViewsOpen(open) { ui.viewsOpen = open; try { localStorage.setItem(VIEWS_OPEN_KEY, open ? "1" : "0"); } catch { /* ignore */ } }
function weekBounds(today) {
  const back = (dateObject(today).getDay() + 6) % 7;
  return [addDays(today, -back), addDays(today, 6 - back)];
}
function ageDays(iso) { return iso ? Math.floor((Date.parse(todayIso()) - Date.parse(String(iso).slice(0, 10))) / 864e5) : null; }
function inWindow(iso, days) { const age = ageDays(iso); return age != null && age >= 0 && age <= days; }
// When an item last changed: its newest activity line or comment, else when it was created.
function updatedOf(item) {
  return [item.created, item.updated, ...(item.activity || []).map((a) => a.at), ...(item.comments || []).map((c) => c.at)].filter(Boolean).map(String).sort().at(-1) || null;
}
function sortValue(item, key) {
  if (key === "title") return item.title;
  if (key === "priority") return item.priority ? PRIO_RANK[item.priority] : null;
  if (key === "status") { const i = Object.keys(STATUS_LABEL).indexOf(item.status || (item.done ? "DONE" : "")); return i < 0 ? null : i; }
  if (key === "assignee") return item.assigneeIds[0] ? (person(item.assigneeIds[0]) || {}).name || null : null;
  if (key === "updated") return updatedOf(item);
  return (key === "due" ? item.due : key === "created" ? item.created : null) || null;
}
function sortListsBy(lists, projectId) {
  const s = ui.listSort;
  if (!s || s.key === "manual" || ui.route.screen !== "project" || projectId !== ui.route.projectId) return lists;
  const sign = s.dir === "desc" ? -1 : 1;
  const count = (list) => topItems(list.id).filter(isVisible).length;
  return lists.slice().sort((a, b) => sign * (s.key === "name" ? a.name.localeCompare(b.name) : count(a) - count(b)));
}
// "Picking the active key reverses it; none clears; a new key starts in its natural direction" (nextSort).
function pickSort(dim, key) {
  const cur = dim === "lists" ? ui.listSort : ui.sort;
  let next;
  if (key === "manual") next = { key: "manual", dir: "asc" };
  else if (cur.key === key) next = { key, dir: cur.dir === "asc" ? "desc" : "asc" };
  else next = { key, dir: SORT_DEFAULT_DIR[key] || "asc" };
  if (dim === "lists") ui.listSort = next; else ui.sort = next;
  ui.rowHidden.sort = false;
}
function sortIsOn() { return ui.sort.key !== "manual" || ui.listSort.key !== "manual"; }
function sortOption(dim, key) { return SORT_OPTS[dim].find((o) => o[0] === key); }
// Every filter the menu offers for this project: { type, value, label, color | icon (+ iconColor) }.
function filterOptions(pid) {
  const out = [];
  labelsOf(pid).forEach((l) => out.push({ type: "label", value: l.id, label: l.name, color: `var(--label-${l.color})` }));
  db.people.forEach((p) => out.push({ type: "assignee", value: p.id, label: p.name, icon: "user" }));
  out.push({ type: "assignee", value: "none", label: "Unassigned", icon: "user-x" });
  [["overdue", "Overdue", "clock"], ["today", "Today", "calendar-check"], ["week", "This week", "calendar-range"], ["none", "No date", "calendar-off"]].forEach(([value, label, ic]) => out.push({ type: "due", value, label, icon: ic }));
  [["7", "Last 7 days"], ["30", "Last 30 days"], ["older", "Older"]].forEach(([value, label]) => out.push({ type: "created", value, label, icon: "calendar" }));
  [["7", "Last 7 days", "calendar"], ["30", "Last 30 days", "calendar"], ["none", "No start date", "calendar-off"]].forEach(([value, label, ic]) => out.push({ type: "start", value, label, icon: ic }));
  ["URGENT", "HIGH", "MEDIUM", "LOW"].forEach((p) => out.push({ type: "priority", value: p, label: PRIO_LABEL[p], icon: "flag", iconColor: PRIO_COLOR[p] }));
  out.push({ type: "priority", value: "none", label: "None", icon: "flag-off" });
  Object.entries(STATUS_LABEL).forEach(([value, label]) => out.push({ type: "status", value, label, icon: STATUS_ICON[value] }));
  out.push({ type: "status", value: "none", label: "No status", icon: "circle" });
  out.push({ type: "relation", value: "blocked", label: "Blocked", icon: "ban" });
  out.push({ type: "watching", value: "yes", label: "Watching", icon: "eye" });
  listsOf(pid).forEach((l) => out.push({ type: "list", value: l.id, label: l.name, icon: "list" }));
  out.push({ type: "done", value: "open", label: "Open", icon: "circle" }, { type: "done", value: "done", label: "Done", icon: "circle-check" });
  return out;
}
function filterIsOn(type, value) { return ui.filters.some((f) => f.type === type && f.value === value); }
function groupLabel(key) { return (GROUP_OPTIONS.find((o) => o[0] === (key || "none")) || [])[1] || ""; }
// The Group by state itself (GROUP_OPTIONS, groupState, collapsedGroups) lives with the List grouping code further down.
function groupsAllShut() { const groups = currentGroups(), shut = collapsedGroups(); return groups.length > 0 && groups.every((g) => shut.includes(g.id)); }
function setGroup(key) { ui.group = GROUP_KEYS.includes(key) ? key : null; if (ui.composer && ui.composer.groupId) ui.composer = null; ui.rowHidden.sort = false; }
function viewDefinition() {
  return { filters: structuredClone(ui.filters), sort: { ...ui.sort }, listSort: { ...ui.listSort }, group: GROUP_KEYS.includes(ui.group) ? ui.group : null };
}
// Same filters, sort and group.
function defKey(def) {
  const s = def.sort || {}, l = def.listSort || {};
  return JSON.stringify([def.filters || [], s.key || "manual", s.key && s.key !== "manual" ? s.dir : "asc", l.key || "manual", l.key && l.key !== "manual" ? l.dir : "asc", def.group || null]);
}
function sameDefinition(a, b) { return defKey(a) === defKey(b); }
function currentSavedView() {
  return db.savedViews.find((view) => view.projectId === ui.route.projectId && sameDefinition(view, viewDefinition())) || null;
}
// The tab that stays active (with a dot) while the live state drifts from its definition; else the view the state matches.
function activeSavedView() {
  const own = ui.activeViewId && db.savedViews.find((view) => view.id === ui.activeViewId && view.projectId === ui.route.projectId);
  return own || currentSavedView();
}
function viewDrifted(view) { return !sameDefinition(view, viewDefinition()); }
function viewSummary(def) {
  const parts = (def.filters || []).map((f) => filterLabel(f));
  for (const [, dim, prefix] of SORT_DIMS) {
    const s = dim === "lists" ? def.listSort : def.sort;
    if (s && s.key !== "manual") parts.push(`${prefix} by ${(sortOption(dim, s.key) || [])[1] || s.key} ${s.dir === "desc" ? "↓" : "↑"}`);
  }
  if (def.group) parts.push(`Grouped by ${groupLabel(def.group)}`);
  return parts;
}
function saveView() {
  const name = ui.viewName.trim();
  if (!name) return;
  if (db.savedViews.some((view) => view.projectId === ui.route.projectId && view.name.toLowerCase() === name.toLowerCase())) {
    showToast("A view with that name already exists"); render(); return;
  }
  ui.viewName = "";
  ui.menu = null;
  const id = uid("v");
  ui.activeViewId = id;
  commit(() => { db.savedViews.push({ id, projectId: ui.route.projectId, name, shared: ui.viewShared, ...viewDefinition() }); }, `Saved the view ${quote(name)}`);
}
function finishViewRename(id, value, keep) {
  if (ui.renamingView !== id) return;
  ui.renamingView = null;
  const view = db.savedViews.find((row) => row.id === id);
  const name = (value || "").trim();
  if (!keep || !view || !name || name === view.name) { render(); return; }
  if (db.savedViews.some((row) => row.projectId === view.projectId && row.id !== id && row.name.toLowerCase() === name.toLowerCase())) { showToast("A view with that name already exists"); render(); return; }
  commit(() => { view.name = name; }, `Renamed the view ${quote(name)}`);
}
function linkForView(view) {
  const saved = { f: ui.filters, s: ui.sort, l: ui.listSort, g: ui.group };
  ui.filters = view.filters || []; ui.sort = view.sort || { key: "manual", dir: "asc" }; ui.listSort = view.listSort || { key: "manual", dir: "asc" }; ui.group = GROUP_KEYS.includes(view.group) ? view.group : null;
  const hash = hashFor({ screen: "project", projectId: view.projectId, view: ui.route.view || ui.lastView, itemId: null });
  ui.filters = saved.f; ui.sort = saved.s; ui.listSort = saved.l; ui.group = saved.g;
  return location.href.split("#")[0] + hash;
}
// The saved-views menus: the per-tab ⋯ (Copy link, Update with current filters, Rename, Share with the Project, Delete view) and the Save view popover.
function viewTabMenu(id) {
  const view = db.savedViews.find((row) => row.id === id);
  if (!view) return "";
  const active = activeSavedView();
  return menuItem("copy-view-link", "Copy link", "link", { attrs: `data-id="${esc(id)}"` })
    + (active && active.id === id && viewDrifted(view) ? menuItem("update-view", "Update with current filters", "save", { attrs: `data-id="${esc(id)}"` }) : "")
    + menuItem("rename-view", "Rename", "pencil", { attrs: `data-id="${esc(id)}"` })
    + menuItem("share-view", view.shared ? "Make it only mine" : "Share with the Project", view.shared ? "lock" : "users", { attrs: `data-id="${esc(id)}"` })
    + `<div class="menu-sep"></div>` + menuItem("delete-view", "Delete view", "trash", { danger: true, attrs: `data-id="${esc(id)}"` });
}
function saveViewMenu() {
  const summary = viewSummary(viewDefinition());
  return `<form class="menu-view-form" data-save-view><div class="view-save-title">Save as a view</div>
    <input data-keep="view-name" data-focus-target="view-name" value="${esc(ui.viewName)}" required placeholder="Name, e.g. Bugs this sprint" aria-label="View name" autocomplete="off">
    ${summary.length ? `<div class="view-save-summary">${summary.map((s) => `<code>${esc(s)}</code>`).join("")}</div>` : ""}
    <label class="view-save-share"><input type="checkbox" data-keep="view-shared"${ui.viewShared ? " checked" : ""}><span class="view-save-box" aria-hidden="true">${icon("check", 11)}</span>Share with the Project</label>
    <div class="view-save-actions"><button type="button" class="td-btn" data-act="close-menu">Cancel</button><button type="submit" class="td-btn td-btn-primary"${ui.viewName.trim() ? "" : " disabled"}>Save</button></div></form>`;
}
// The "Views" row under the toolbar: All Items plus a tab per saved view, a ⋯ beside each, Save view and Hide views.
function viewsRow() {
  if (!ui.viewsOpen) return "";
  const pid = ui.route.projectId;
  const views = db.savedViews.filter((view) => view.projectId === pid);
  const active = activeSavedView();
  const dirty = !!active && viewDrifted(active);
  const tab = (view) => {
    if (ui.renamingView === view.id) return `<input class="td-view-rename" data-keep="view-rename" data-focus-target="view-rename" data-id="${esc(view.id)}" value="${esc(view.name)}" aria-label="View name">`;
    const on = !!active && active.id === view.id;
    return `<span class="td-view-wrap"><button type="button" class="td-view-tab" data-act="apply-view" data-id="${esc(view.id)}" aria-current="${on}" title="${esc(view.name)} — ${view.shared ? "shared with the Project" : "only you"}">${view.shared ? `<span class="td-view-shared">${icon("users", 13)}</span>` : ""}${esc(view.name)}${on && dirty ? '<span class="td-view-dot" title="Filters changed since this view was saved" aria-hidden="true"></span><span class="sr-only"> (unsaved changes)</span>' : ""}</button><button type="button" class="td-view-more" data-menu-trigger="viewtab" data-id="${esc(view.id)}" aria-label="Actions for ${esc(view.name)}">${icon("ellipsis", 12)}</button></span>`;
  };
  const canSave = (ui.filters.length > 0 || sortIsOn() || !!ui.group) && (!active || dirty);
  const save = canSave
    ? `<button type="button" class="td-view-save" data-menu-trigger="viewsave" data-tip="${active ? "Save these filters as a new view" : "Save the current filters and sort as a view"}">${icon("bookmark-plus", 15)}${active && dirty ? "Save as new" : "Save view"}</button>`
    : views.length ? "" : `<button type="button" class="td-view-save" aria-disabled="true" data-tip="Filter or sort first">${icon("bookmark-plus", 15)}Save view<span class="sr-only"> (Filter or sort first)</span></button>`;
  return `<nav class="td-chiprow td-viewsrow" id="saved-views" aria-label="Saved views"><span class="td-chiprow-label">${icon("bookmark", 14)} Views</span>
    <span class="td-chips-rail"><button type="button" class="td-view-tab" data-act="view-all" aria-current="${!active}">All Items</button>${views.map(tab).join("")}</span>${save}
    <span class="td-chip-actions"><button type="button" class="textbtn" data-act="hide-views">${icon("eye-off", 14)} Hide views</button></span></nav>`;
}
// A chip in the Filter by / Sort by rows: outlined ink, with a faint prefix and an × while selected.
function chipHtml(attrs, label, o) {
  return `<button type="button" class="td-chip ${o.on ? "td-chip-on" : "td-chip-off"}" ${attrs} aria-pressed="${!!o.on}" title="${o.on ? "Remove" : "Add"} ${o.sort ? "sorting" : "filter"}">${o.color ? `<span class="td-chip-dot" style="background:${esc(o.color)}"></span>` : o.ic ? icon(o.ic, 14) : ""}${o.category ? `<span class="td-chip-cat">${esc(o.category)}:</span>` : ""}${esc(label)}${o.on ? `<span class="td-chip-x" aria-hidden="true">${icon("x", 12)}</span>` : ""}</button>`;
}
function filterRowHtml() {
  const menuOpen = ui.menu && ui.menu.id === "filter";
  if (!ui.filters.length || (ui.rowHidden.filter && !menuOpen)) return "";
  const open = menuOpen || ui.rowOpen.filter;
  const opts = filterOptions(ui.route.projectId);
  const same = (a, b) => a.type === b.type && a.value === b.value;
  // The row offers the quick filters (labels, due dates) plus whatever else is on; the active chips lead, so the rail never cuts them.
  const avail = opts.filter((o) => o.type === "label" || o.type === "due");
  for (const f of ui.filters) if (!avail.some((o) => same(o, f))) avail.push(opts.find((o) => same(o, f)) || { ...f, label: f.value, icon: "circle" });
  const chips = [...avail.filter((o) => filterIsOn(o.type, o.value)), ...avail.filter((o) => !filterIsOn(o.type, o.value))].filter((o) => open || filterIsOn(o.type, o.value));
  return `<div class="td-chiprow" role="toolbar" aria-label="Filters"><span class="td-chiprow-label">${icon("filter", 14)} Filter by</span><span class="td-chips-rail">${chips.map((o) => chipHtml(`data-act="toggle-filter" data-type="${esc(o.type)}" data-value="${esc(o.value)}"`, o.label, { on: filterIsOn(o.type, o.value), color: o.color, ic: o.icon, category: o.type === "label" ? "label" : "" })).join("")}</span>
    <span class="td-chip-actions"><button type="button" class="textbtn is-active" data-act="clear-filters">${icon("x", 14)} Reset filters</button><button type="button" class="textbtn" data-act="hide-row" data-row="filter">${icon("eye-off", 14)} Hide filters</button></span></div>`;
}
function sortRowHtml() {
  const menuOpen = ui.menu && ui.menu.id === "sort";
  if (!sortIsOn() || (ui.rowHidden.sort && !menuOpen)) return "";
  const open = menuOpen || ui.rowOpen.sort;
  const chips = SORT_DIMS.flatMap(([, dim, prefix]) => {
    const cur = dim === "lists" ? ui.listSort : ui.sort;
    return SORT_OPTS[dim].filter((o) => o[0] !== "manual" && (open || cur.key === o[0])).map((o) => ({ dim, prefix, o, cur, on: cur.key === o[0] }));
  });
  const html = [...chips.filter((c) => c.on), ...chips.filter((c) => !c.on)].map(({ dim, prefix, o, cur, on }) =>
    chipHtml(`data-act="pick-sort" data-dim="${dim}" data-sort="${on ? "manual" : o[0]}"`, o[1], { on, sort: true, category: prefix, ic: on ? (cur.dir === "asc" ? "arrow-up-narrow-wide" : "arrow-down-wide-narrow") : o[2] })).join("");
  return `<div class="td-chiprow" role="toolbar" aria-label="Sorting"><span class="td-chiprow-label">${icon("arrow-up-narrow-wide", 14)} Sort by</span><span class="td-chips-rail">${html}</span>
    <span class="td-chip-actions"><button type="button" class="textbtn is-active" data-act="reset-sort">${icon("x", 14)} Reset sorting</button><button type="button" class="textbtn" data-act="hide-row" data-row="sort">${icon("eye-off", 14)} Hide sorting</button></span></div>`;
}
function selectedItems() {
  if (!ui.selectedIds.length) return [];
  const visible = new Set(selectionIds());
  return ui.selectedIds.filter((id) => visible.has(id)).map(itemById).filter(Boolean);
}
function selectionButton(item) {
  if (!ui.selecting || item.parentId) return "";
  const selected = ui.selectedIds.includes(item.id);
  return `<button type="button" class="select-box" data-act="select-item" data-id="${esc(item.id)}" aria-label="Select ${esc(item.title)}" aria-pressed="${selected}">${selected ? icon("check", 12) : ""}</button>`;
}
function toggleSelection(id, range) {
  const ids = selectionIds();
  if (!ids.includes(id)) return;
  ui.selecting = true;
  if (range && ids.includes(ui.selectionAnchor)) {
    const a = ids.indexOf(ui.selectionAnchor), b = ids.indexOf(id);
    ui.selectedIds = [...new Set([...ui.selectedIds, ...ids.slice(Math.min(a, b), Math.max(a, b) + 1)])];
  } else {
    ui.selectedIds = ui.selectedIds.includes(id) ? ui.selectedIds.filter((value) => value !== id) : [...ui.selectedIds, id];
    ui.selectionAnchor = id;
  }
  render();
}
function applyBulk(kind, value) {
  const items = selectedItems();
  if (!items.length) return;
  ui.menu = null;
  // "Checked items move to Done": the bulk toast counts the items a completion change also moves (not those that roll on).
  const moved = kind === "done" ? items.map((item) => completionPlan(item, value === "done").moveTo).filter(Boolean) : [];
  const where = !moved.length ? "" : value === "done" ? ` — ${moved.length} moved to ${moved[0].name}` : ` — ${moved.length} moved back`;
  commit(() => {
    const field = { label: "labelIds", person: "assigneeIds" }[kind];
    const allHave = field && items.every((item) => item[field].includes(value));
    for (const item of items) {
      if (kind === "done") { if (item.done !== (value === "done")) toggleDone(item); }
      else if (kind === "status") setItemStatus(item, value || null);
      else if (kind === "priority") item.priority = value || null;
      else if (kind === "move") relocate(item, value, null);
      else if (field) item[field] = allHave ? item[field].filter((id) => id !== value) : [...new Set([...item[field], value])];
      else if (kind === "archive") setArchived(item.id, true);
      else if (kind === "delete") removeItem(item.id);
    }
  }, kind === "delete" ? `Deleted ${items.length === 1 ? quote(items[0].title) : `${items.length} items`}` : `Updated ${items.length} selected item${items.length === 1 ? "" : "s"}${where}`);
}
function bulkBar() {
  if (!ui.selecting || ui.route.screen !== "project" || ui.route.itemId) return "";
  const count = selectedItems().length;
  const disabled = count ? "" : "disabled";
  const menu = (id, label) => `<button type="button" class="td-btn td-btn-quiet" data-menu-trigger="bulk-${id}" ${disabled}>${label}</button>`;
  return `<div class="bulk-bar" role="group" aria-label="Selected item actions"><span>${count} selected</span>
    <button type="button" class="td-btn td-btn-quiet" data-act="select-all">${count === selectionIds().length && count ? "Deselect all" : "Select all"}</button>
    <button type="button" class="td-btn td-btn-quiet" data-act="bulk-action" data-kind="done" data-value="done" ${disabled}>Mark done</button>
    <button type="button" class="td-btn td-btn-quiet" data-act="bulk-action" data-kind="done" data-value="open" ${disabled}>Mark open</button>
    ${menu("status", "Status")}${menu("priority", "Priority")}${menu("labels", "Labels")}${menu("people", "Assignees")}${menu("move", "Move")}
    <button type="button" class="td-btn td-btn-quiet" data-act="bulk-action" data-kind="archive" ${disabled}>Archive</button>
    <button type="button" class="td-btn td-btn-danger" data-act="bulk-action" data-kind="delete" ${disabled}>Delete</button>
    <button type="button" class="td-btn td-btn-quiet" data-act="toggle-select">Done selecting</button></div>`;
}
function bulkMenu(kind) {
  const items = selectedItems();
  const action = (value, label, checked) => `<button type="button" class="menu-item" data-act="bulk-action" data-kind="${kind}" data-value="${esc(value)}" ${checked == null ? "" : `aria-pressed="${checked}"`}>${esc(label)}</button>`;
  if (kind === "status") return action("", "None") + Object.entries(STATUS_LABEL).map(([id, label]) => action(id, label)).join("");
  if (kind === "priority") return action("", "No priority") + Object.entries(PRIO_LABEL).map(([id, label]) => action(id, label)).join("");
  if (kind === "move") return liveProjects().map((project) => `<div class="menu-label">${esc(project.name)}</div>${listsOf(project.id).map((list) => action(list.id, list.name)).join("")}`).join("");
  if (kind === "label") {
    // Reads like the Item's picker: the label's chip, a check when every selected Item has it, a dash when only some do, and Create for a new name.
    const q = (ui.labelQ || "").trim().toLowerCase();
    const all = labelsOf(ui.route.projectId);
    const rows = all.filter((l) => !q || l.name.toLowerCase().includes(q)).map((l) => {
      const n = items.filter((i) => i.labelIds.includes(l.id)).length;
      const mark = n && n === items.length ? icon("check", 16) : n ? '<span class="menu-dash" aria-label="Some selected Items">—</span>' : "";
      return labelPickRow(l, `data-act="bulk-action" data-kind="label" data-value="${esc(l.id)}" aria-pressed="${n === items.length && n > 0 ? "true" : n ? "mixed" : "false"}"`, mark);
    }).join("");
    const create = q && !all.some((l) => l.name.toLowerCase() === q) ? menuItem("bulk-create-label", `Create “${ui.labelQ.trim()}”`, "plus") : "";
    return `${pickerSearch("label-q", ui.labelQ, "Search or create…", "Search labels")}${rows}${create}`;
  }
  if (kind === "person") return db.people.map((person) => action(person.id, person.name, items.every((i) => i.assigneeIds.includes(person.id)))).join("");
  return "";
}
/**
 * A copy of an item in its place, under `parentId`: title, description, Status,
 * priority, dates, repeat (and its count), cover, labels and assignees. Never copied: comments, activity, attachments
 * (and an attachment cover), relations, watching and the list a check moved it from.
 */
function cloneForDuplicate(item, parentId) {
  const project = item.projectId ? projectById(item.projectId) : null;
  const copy = structuredClone(item);
  Object.assign(copy, { id: uid("i"), parentId: parentId || null, num: project ? nextNum(project.groupId) : nextInboxNum(), comments: [], activity: [], priorListId: null, created: new Date().toISOString() });
  for (const key of ["attachments", "coverAttachmentId", "relations", "watching"]) delete copy[key];
  db.items.push(copy);
  return copy;
}
// Project settings (as far as a local workspace goes): one dialog, no tabs — Name, Defaults, Appearance,
// Leave and archive. Rows are a label and hint on the left, one control on the right; a change applies at once, and the
// destructive rows swap their button for "Do it · Cancel" and ask in the hint.
function projectSettingsRow(id, label, hint, control) {
  return `<div class="td-ps-row" data-setting="${id}"><div class="td-ps-rowtext"><span class="td-ps-label">${label}</span>${hint ? `<span class="td-ps-hint">${hint}</span>` : ""}</div><div class="td-ps-control">${control}</div></div>`;
}
function projectSettingsDanger(project, id, label, hint, verb, danger) {
  const on = ui.projectSettings.confirm === id;
  return projectSettingsRow(id, label, on ? `${verb} ${quote(project.name, Infinity)}?` : hint, on
    ? `<button type="button" class="td-btn td-btn-quiet" data-act="ps-confirm" data-value="">Cancel</button><button type="button" class="td-btn${danger ? " td-btn-danger" : ""}" data-act="${id}-project" data-id="${esc(project.id)}" data-leave="true">${verb}</button>`
    : `<button type="button" class="td-btn td-ps-btn${danger ? " td-ps-danger" : ""}" data-act="ps-confirm" data-value="${id}">${icon(id === "archive" ? "archive" : "trash", 14)}${verb}</button>`);
}
function renderProjectSettings() {
  const state = ui.projectSettings;
  const project = state && projectById(state.id);
  if (!project) return "";
  const group = groupById(project.groupId);
  const archivedItems = db.items.filter((i) => i.projectId === project.id && i.archived && !i.parentId).length;
  const dirty = state.desc !== (project.description || "");
  const section = (title, rows) => `<section class="td-ps-section" aria-label="${title || "About"}">${title ? `<h3 class="td-ps-section-title">${title}</h3>` : ""}${rows}</section>`;
  return `<dialog class="td-dialog-viewport" data-dialog-key="project-settings" data-act="close-project-settings" aria-labelledby="project-settings-title"><div class="confirm project-settings td-ps" data-project-settings data-dialog>
    <div class="td-ps-head"><span class="td-ps-title" id="project-settings-title"><span class="td-ps-name">${esc(project.name)}</span>${group ? `<span class="td-ps-crumb">${icon("folders", 12)}${esc(group.name)}</span>` : ""}</span><button type="button" class="td-iconbtn" data-act="close-project-settings" aria-label="Close Project settings">${icon("x", 16)}</button></div>
    <div class="td-ps-body">
    ${section("", projectSettingsRow("name", "Name", "", `<input class="td-ps-namefield" data-keep="project-settings-name" data-focus-target="project-settings-name" data-id="${esc(project.id)}" value="${esc(state.name)}" aria-label="Project name" autocomplete="off">`))}
    ${section("Defaults", boardDefaultViewRow(project)
      + projectSettingsRow("linkStatuses", "Status follows List", "An Item created in or moved to a List with a Status role takes that Status", knob("toggle-project-link", project.id, "Status follows List", project.linkStatuses !== false))
      + projectSettingsRow("checkedMove", "Checked Items move to Done", "Checking an Item also moves it to the List with the Done role; unchecking sends it back", knob("toggle-checked-move", project.id, "Checked Items move to Done", movesOnCheck(project)))
      + (group ? projectSettingsRow("abbr", `<button type="button" class="td-ps-link" data-act="ps-open-groups">Change the Item ID prefix set at Group level</button>`, "", `<span class="td-ps-mono">${esc(group.prefix)}-</span>`) : ""))}
    ${section("Appearance", `<div class="td-ps-field" data-setting="description"><span class="td-ps-label">Description</span><textarea data-keep="ps-desc" rows="2" aria-label="Description" placeholder="Add a short description…">${esc(state.desc)}</textarea>${dirty ? `<div class="td-ps-fieldfoot"><button type="button" class="td-btn td-btn-quiet" data-act="ps-desc-cancel">Cancel</button><button type="button" class="td-btn td-btn-primary" data-act="ps-desc-save">Save</button></div>` : ""}</div>`)}
    ${section("Leave and archive", projectSettingsRow("archived", "Archived Items", archivedItems ? `${archivedItems} archived ${archivedItems === 1 ? "Item" : "Items"} from this Project, ready to restore.` : "Nothing archived from this Project yet.", `<button type="button" class="td-btn td-ps-btn" data-act="ps-open-archive"${archivedItems ? "" : " disabled"}>${icon("archive-restore", 14)}View</button>`)
      + projectSettingsDanger(project, "archive", "Archive Project", "Hidden from the sidebar and search. Items stay; an admin can restore it.", "Archive", false)
      + projectSettingsDanger(project, "delete", "Delete Project", "Removes every Item and every member's access. Undo from the toast right after.", "Delete", true))}
    </div>
  </div></dialog>`;
}
/** The name field commits on Enter or when it loses focus; Esc puts the old name back. A blur commits without redrawing, so the press that caused it still lands. */
function commitSettingsName(value, redraw = true) {
  const state = ui.projectSettings, project = state && projectById(state.id);
  if (!project) return;
  const name = String(value == null ? state.name : value).trim();
  if (name && name !== project.name) {
    state.name = name;
    commit(() => { project.name = name; }, `Renamed the Project to ${quote(name)}`, { quiet: true, silent: !redraw });
    const title = document.querySelector(".td-ps-name");
    if (title) title.textContent = name;
  } else if (state.name !== project.name) { state.name = project.name; if (redraw) render(); }
}
function resolveConfirm(accepted) {
  const confirmation = ui.confirm;
  ui.confirm = null;
  const action = confirmation && (accepted ? confirmation.run : confirmation.onNo);
  if (action) action();
  else render();
}
// The description editor's Markdown subset: headings, bullet/numbered/task lists, quotes,
// bold, italic, strikethrough, inline code and HTTP(S) links. Source text is escaped first; links never carry markup.
function md(src) {
  const lines = esc(src || "").split("\n");
  const out = [];
  let list = null, quoted = false;
  const fmt = (s) => s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/~~([^~]+)~~/g, "<s>$1</s>")
    .replace(/(^|\s)@([\w.-]+)/g, (all, lead, name) => (mentionKnown(name) ? `${lead}<span class="mention">@${name}</span>` : all));
  const inline = (s) => {
    let html = "", last = 0;
    for (const m of s.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) {
      html += `${fmt(s.slice(last, m.index))}<a href="${m[2]}" target="_blank" rel="noopener noreferrer">${fmt(m[1])}</a>`;
      last = m.index + m[0].length;
    }
    return html + fmt(s.slice(last));
  };
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const closeQuote = () => { if (quoted) { out.push("</blockquote>"); quoted = false; } };
  for (const line of lines) {
    const task = /^[-*] \[([ xX])\] (.*)$/.exec(line), bullet = /^[-*] (.*)$/.exec(line), num = /^\d{1,9}\. (.*)$/.exec(line);
    const tag = task || bullet ? "ul" : num ? "ol" : null;
    if (tag) {
      closeQuote();
      if (list !== tag) { closeList(); out.push(`<${tag}>`); list = tag; }
      const on = task && task[1] !== " ";
      out.push(task ? `<li class="md-task"><span class="md-box" data-on="${on}" role="img" aria-label="${on ? "Done" : "Not done"}">${on ? icon("check", 10) : ""}</span><span>${inline(task[2])}</span></li>` : `<li>${inline((bullet || num)[1])}</li>`);
      continue;
    }
    closeList();
    const q = /^&gt; ?(.*)$/.exec(line);
    if (q) {
      if (!quoted) { out.push("<blockquote>"); quoted = true; }
      if (q[1].trim()) out.push(`<p>${inline(q[1])}</p>`);
      continue;
    }
    closeQuote();
    if (/^### /.test(line)) out.push(`<h3>${inline(line.slice(4))}</h3>`);
    else if (/^## /.test(line)) out.push(`<h2>${inline(line.slice(3))}</h2>`);
    else if (/^# /.test(line)) out.push(`<h1>${inline(line.slice(2))}</h1>`);
    else if (line.trim() === "") out.push("");
    else out.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  closeQuote();
  return out.join("");
}
function avatar(p, size) {
  if (!p) return "";
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${esc(p.color)};color:${esc(p.ink || "#131f45")};font-size:${size < 24 ? 9 : 12}px" aria-hidden="true">${esc(p.initials)}</span>`;
}
function labelChip(l) {
  return `<span class="td-label" data-color="${esc(l.color)}">${esc(l.name)}</span>`;
}
function duePill(item, asAction) {
  if (!item.due) return "";
  const st = dueState(item);
  const action = asAction ? ` is-action" role="button" data-menu-trigger="due" data-quick="1" data-badge="1" data-id="${esc(item.id)}" aria-haspopup="dialog" aria-label="Due date: ${esc(formatDate(item.due))}` : "";
  return `<span class="td-due${action}" data-state="${st === "complete" || st === "overdue" ? st : "soon"}">${icon("clock", 14)}<span>${esc(formatDate(item.due))}</span></span>`;
}
// On a card and in the Item window the key is a click-to-copy target only: Tab skips it.
function keyButton(item, inCard) {
  if (!prefs.showIds) return "";
  const copied = ui.copied === item.id;
  return `<button type="button" class="td-card-id${copied ? " is-copied" : ""}"${inCard ? ' tabindex="-1"' : ""} data-act="copy-key" data-id="${esc(item.id)}" aria-label="${copied ? "Copied" : `Copy ${esc(itemKey(item))}`}">${copied ? "Copied" : esc(itemKey(item))}</button>`;
}
// A List row's key is a click-to-copy button: on hover or focus the label gives way to a copy glyph, which turns into a tick once copied. Tab reaches it with the row's other controls.
function rowKeyButton(item) {
  const key = itemKey(item);
  const copied = ui.copied === item.id;
  return `<button type="button" class="key${copied ? " is-copied" : ""}"${rowCheckTab(item)} data-act="copy-key" data-id="${esc(item.id)}" title="Click to copy ${esc(key)}" aria-label="Copy ${esc(key)}"><span class="key-text">${esc(key)}</span><span class="key-icon" aria-hidden="true">${icon(copied ? "check" : "copy", 12)}</span></button>`;
}
function peopleStack(ids) {
  const people = ids.map(person).filter(Boolean);
  if (!people.length) return "";
  // Minimal prints every assignee side by side; there is no "+n" overflow face.
  return `<span class="avatars" role="img" aria-label="${esc(people.map((p) => p.name).join(", "))}">${people.map((p) => avatar(p, 20)).join("")}</span>`;
}
// Settings › Status on cards. "When informative" leaves it out where the item's list already carries that Status as its role;
// an Inbox Item always shows it. The item overlay always offers Status. `card` is a Board card, where the setting applies.
function statusShown(item, card) {
  if (!item.status || prefs.statusDisplay === "never") return false;
  // The List view never hands a Status to its rows: a Project Item's row draws none
  if (item.projectId && !card) return false;
  if (prefs.statusDisplay === "always" || item.inbox) return true;
  return listById(item.listId)?.status !== item.status;
}
function statusChip(item) { return `<span class="item-status">${esc(STATUS_LABEL[item.status])}</span>`; }
Object.assign(ICONS, {
  "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  "circle-dot": '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="1"/>',
  milestone: '<path d="M12 13v8"/><path d="M12 3v3"/><path d="M4 6a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h13a2 2 0 0 0 1.5-.7l2.4-2.8a1 1 0 0 0 0-1.4l-2.4-2.8A2 2 0 0 0 17 6z"/>',
  "link-2": '<path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><path d="M8 12h8"/>',
});
/** The blocked hint: "Blocked by PRO-1 · Title" for one open blocker, "Blocked by 2 items" for more, else null. A done Item waits on nothing. */
function blockedHint(item) {
  if (item.done) return null;
  const open = (item.relations || []).filter((r) => r.type === "blocked_by").map((r) => itemById(r.id)).filter((b) => b && !b.done && !b.archived);
  if (!open.length) return null;
  return open.length === 1 ? `Blocked by ${itemKey(open[0])} · ${open[0].title}` : `Blocked by ${open.length} items`;
}
/** The Blocked badge as Minimal shows it: the word "Blocked" in red, its hint as the name and tooltip. */
function blockedBadge(item, cls) {
  const hint = blockedHint(item);
  return hint ? `<span class="${cls} td-blocked" role="img" aria-label="${esc(hint)}" data-tip="${esc(hint)}">${icon("ban", 14)}<span class="td-blocked-word" aria-hidden="true">Blocked</span></span>` : "";
}
function countLabel(list) {
  const all = topItems(list.id);
  const vis = all.filter(isVisible);
  return vis.length === all.length ? String(all.length) : `${vis.length} of ${all.length}`;
}
function composerHtml(listId) {
  const text = ui.composer && ui.composer.listId === listId ? ui.composer.text : "";
  const projectId = listById(listId).projectId;
  const parsed = parseQuick(text, projectId);
  const bits = [];
  if (parsed.priority) bits.push(`<span class="pv">${esc(PRIO_LABEL[parsed.priority])}</span>`);
  if (parsed.due) bits.push(`<span class="pv">${esc(formatDate(parsed.due))}</span>`);
  for (const n of parsed.labelNames) {
    const known = labelsOf(projectId).some((l) => l.name.toLowerCase() === n.toLowerCase());
    bits.push(`<span class="pv">#${esc(n)}${known ? "" : " · new label"}</span>`);
  }
  for (const n of parsed.assigneeQ) bits.push(`<span class="pv">@${esc(n)}</span>`);
  if (parsed.listId) bits.push(`<span class="pv">${esc(listById(parsed.listId).name)}</span>`);
  const top = !!ui.composer?.top;
  return `<form class="composer${top ? " is-top" : ""}" data-composer="1"><span class="composer-plus" aria-hidden="true">${icon("plus", 16)}</span>
    <textarea data-keep="composer" data-focus-target="composer" data-autosize rows="2" placeholder="${ui.route.view === "board" ? "Item title" : "Add an Item"}" aria-label="${ui.composer && ui.composer.groupId ? `New Item in ${esc(ui.composer.groupLabel)}` : top ? `New first Item in ${esc(listById(listId).name)}` : `New Item in ${esc(listById(listId).name)}`}">${esc(text)}</textarea>
    ${bits.length ? `<div class="composer-preview">${bits.join("")}</div>` : ""}
    <div class="composer-actions"><button type="button" class="td-btn td-btn-quiet" data-act="cancel-composer">Cancel</button><button type="button" class="td-btn td-btn-primary" data-act="submit-composer">Add</button></div>
  </form>`;
}
function listHeaderHtml(list, className) {
  // On the Board the header is the drag handle that reorders the lists, unless a field is open
  const reorderable = className === "td-list-head" && ui.renamingList !== list.id && viewLists(list.projectId).length > 1;
  return `<header class="${className}"${reorderable ? ` draggable="true" data-drag-id="${esc(list.id)}" data-drag-kind="list"` : ""}>
      ${ui.renamingList === list.id
        ? `<input class="td-list-name" data-keep="list-rename" data-focus-target="list-rename" data-id="${esc(list.id)}" value="${esc(list.name)}" aria-label="List name">`
        : `<span class="td-list-namewrap"><button type="button" class="td-list-name" data-act="rename-list" data-id="${esc(list.id)}" aria-label="${esc(list.name)}, rename List">${esc(list.name)}</button><button type="button" class="td-list-name-pencil" tabindex="-1" aria-hidden="true" data-act="rename-list" data-id="${esc(list.id)}">${icon("pencil", 13)}</button></span>`}
      ${className === "list-section-head" ? sectionHeadButtons(list) : `<span class="td-list-count">${esc(countLabel(list))}</span>`}
      <button type="button" class="td-iconbtn" style="color:var(--ink-600)" data-menu-trigger="list" data-list="${esc(list.id)}" aria-label="List actions for ${esc(list.name)}" data-tip="List actions">${icon("ellipsis", 16)}</button>
    </header>`;
}
/** A List view header's + (new Items first; a toggle while its add row is open), count and collapse chevron: they show on hover or while focus is inside the section, always where there is no hover (touch). */
function sectionHeadButtons(list) {
  const open = !!(ui.composer && ui.composer.listId === list.id && ui.composer.top && !ui.composer.groupId);
  const shut = isListCollapsed(list.id);
  return `<button type="button" class="td-list-addbtn" data-act="section-add" data-list="${esc(list.id)}" data-tip="${open ? "Hide add row" : "Add an Item"}" aria-label="Add an Item at the top of ${esc(list.name)}" aria-pressed="${open}">${icon("plus", 14)}</button><span class="td-list-count">${esc(countLabel(list))}</span><button type="button" class="td-list-chevron" data-act="toggle-list" data-list="${esc(list.id)}" aria-expanded="${!shut}" aria-label="${shut ? "Expand" : "Collapse"} ${esc(list.name)}">${icon("chevron-down", 14)}</button>`;
}
/** The quick-add composer where it is open: at the top (⋯ › Add an Item) or at the foot, which otherwise shows "Add an Item". */
function composerSlot(listId, top) {
  const open = ui.composer && ui.composer.listId === listId && !!ui.composer.top === top;
  if (open) return composerHtml(listId);
  return top ? "" : `<button type="button" class="td-list-add" data-act="composer-open" data-list="${esc(listId)}">${icon("plus", 16)} Add Item</button>`;
}
function addListBox() {
  if (ui.addingList) {
    return `<form class="composer" data-add-list style="width:var(--size-list-width);flex:none">
      <input data-keep="add-list" data-focus-target="add-list" value="${esc(ui.addingListText)}" placeholder="List name" aria-label="List name">
      <div class="composer-actions"><button type="button" class="td-btn td-btn-quiet" data-act="cancel-add-list">Cancel</button><button type="button" class="td-btn td-btn-primary" data-act="submit-add-list">Add List</button></div>
    </form>`;
  }
  return `<button type="button" class="td-addlist" data-act="start-add-list">${icon("plus", 16)} Add List</button>`;
}
/** The way back to hidden lists after Add List: a quiet "2 hidden lists" button opening the lists to show again. */
function hiddenListsButton() {
  const hidden = listsOf(ui.route.projectId).filter((l) => l.hidden);
  if (!hidden.length) return "";
  return `<button type="button" class="td-hidden-lists" data-menu-trigger="hidden-lists">${icon("eye-off", 14)}${hidden.length} hidden list${hidden.length === 1 ? "" : "s"}</button>`;
}
function hiddenListsMenu() {
  const hidden = listsOf(ui.route.projectId).filter((l) => l.hidden);
  const count = (l) => topItems(l.id).length;
  return hidden.map((l) => menuItem("toggle-list-hidden", `Show “${l.name}”`, "eye", { attrs: `data-id="${esc(l.id)}"`, trail: count(l) ? `<span class="menu-trail">${count(l)}</span>` : "" })).join("")
    + (hidden.length > 1 ? `<div class="menu-sep"></div>${menuItem("show-all-lists", "Show all", "eye")}` : "")
    + `<div class="menu-note">Hidden Lists and their Items are hidden for everyone in this Project.</div>`;
}
function emptyBlock(title, body, actions, ic, { cls = "", titleTag = "p" } = {}) {
  return `<div class="empty${cls ? ` ${cls}` : ""} td-empty td-empty-chrome${ui.route.screen === "project" ? " is-flow" : ""}">${ic ? `<span class="td-empty-icon">${icon(ic, 22)}</span>` : ""}<${titleTag} class="td-empty-title">${esc(title)}</${titleTag}>${body ? `<p class="td-empty-hint">${esc(body)}</p>` : ""}<div class="td-empty-actions">${actions}</div></div>`;
}
/** What the List view shows when there is no List to draw (none yet, or all hidden) or the filters hide every Item. */
function renderListEmpty() {
  const lists = viewLists(ui.route.projectId);
  if (!lists.length) {
    const hidden = listsOf(ui.route.projectId).filter((l) => l.hidden);
    if (hidden.length) return emptyBlock(hidden.length === 1 ? `“${hidden[0].name}” is hidden` : `All ${hidden.length} lists are hidden`, "Hidden Lists keep their Items and are hidden for everyone in this Project. Show them again, or add a new List.", `<button type="button" class="td-btn td-btn-inverse" data-act="show-all-lists">${icon("eye", 16)} ${hidden.length === 1 ? "Show the List" : "Show all Lists"}</button>${ui.addingList ? addListBox() : `<button type="button" class="td-btn td-btn-quiet" data-act="start-add-list">Add a List</button>`}`, "eye-off");
    return emptyBlock("No Lists yet", "", `${ui.addingList ? addListBox() : `<button type="button" class="td-btn td-btn-inverse" data-act="start-add-list">${icon("plus", 16)} Add a List${prefs.suggestShortcuts ? '<span class="td-empty-kbd">Shift N</span>' : ""}</button>`}<button type="button" class="td-btn td-btn-quiet" data-act="starter-lists">Add To-do, Doing, Done</button>`, "list");
  }
  const ids = visibleIds();
  if (ui.filters.length && !ids.length) {
    const total = db.items.filter((i) => i.projectId === ui.route.projectId && !i.parentId && !i.archived).length;
    return emptyBlock("No Items match these filters", total ? `${total} item${total === 1 ? " is" : "s are"} hidden by the current filters.` : "Nothing in this Project matches.", `<button type="button" class="td-btn td-btn-inverse" data-act="clear-filters">${icon("x", 16)} Reset filters${prefs.suggestShortcuts ? '<span class="td-empty-kbd">X</span>' : ""}</button>`, "filter");
  }
  return "";
}
// List view titles rename in place: a click on the title text (not the rest of the row) turns it into a field.
function rowTitleHtml(item) {
  const done = item.done ? " is-done" : "";
  if (ui.renamingItem?.id === item.id) {
    return `<textarea class="row-title row-title-edit${done}" data-keep="row-rename" data-focus-target="row-rename" data-id="${esc(item.id)}" data-autosize rows="1" aria-label="Item title">${esc(ui.renamingItem.text)}</textarea>`;
  }
  const editable = ui.route.screen === "project" && ui.route.view === "list";
  return `<span class="row-title${done}">${editable ? `<span class="row-title-text" data-act="rename-row" data-id="${esc(item.id)}">${titleHtml(item.title)}</span>` : titleHtml(item.title)}</span>`;
}
// A title for display: `code` as inline code and [text](url) as its text, a link when it leads to a
// web or mail address; long runs (a link, a path) get break hints at their separators. The raw title stays what the
// editor, search, copies and exports use.
const TITLE_MARKS = /`([^`\n]+)`|\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;
let TITLE_BREAK_AT = null;
try { TITLE_BREAK_AT = new RegExp("(?<=[/\\\\_?&=#])(?=[^/\\\\_?&=#])|(?<=[\\p{L}\\p{N}])(?=\\.\\p{L})", "u"); } catch { /* no lookbehind: long runs wrap anywhere */ }
function softBreakHtml(text) {
  if (!TITLE_BREAK_AT || text.length < 24 || !/\S{24}/.test(text)) return esc(text);
  return text.split(/(\s+)/).map((run) => (run.length < 24 || /\s/.test(run) ? esc(run) : run.split(TITLE_BREAK_AT).map(esc).join("<wbr>"))).join("");
}
function titleHtml(title, links = true) {
  if (!title.includes("`") && !title.includes("](")) return softBreakHtml(title);
  let out = "", last = 0;
  for (const m of title.matchAll(TITLE_MARKS)) {
    if (m.index > last) out += softBreakHtml(title.slice(last, m.index));
    if (m[1] != null) out += `<code class="td-title-code">${softBreakHtml(m[1])}</code>`;
    else if (links && /^(https?:\/\/|mailto:)/i.test(m[3])) out += `<a class="td-title-link" href="${esc(m[3])}" target="_blank" rel="noopener noreferrer" draggable="false">${softBreakHtml(m[2])}</a>`;
    else out += softBreakHtml(m[2]);
    last = m.index + m[0].length;
  }
  return out + (last < title.length ? softBreakHtml(title.slice(last)) : "");
}
// List view Subitem rows drag like the checklist's rows (Design: ListScreen): between the Item's Subitems a line marks the slot and the drop
// reorders; over another Item's row the row rings and the drop moves the Subitem under it. Not while grouped, selecting or renaming.
function subRowDragAttrs(item) {
  if (ui.route.screen !== "project" || ui.route.view !== "list" || ui.route.itemId || listGrouped()) return "";
  return `data-sub-id="${esc(item.id)}" data-sub-parent="${esc(item.parentId)}" data-drag-kind="sub" data-drag-id="${esc(item.id)}" draggable="${!ui.selecting && ui.renamingItem?.id !== item.id}"`;
}
function rowHtml(item, sub) {
  const labels = prefs.showLabels ? item.labelIds.map((id) => db.labels.find((l) => l.id === id)).filter(Boolean) : [];
  return `<div class="td-list-row${sub ? " is-sub" : ""}${item.unread ? " is-unread" : ""}${ui.focusId === item.id ? " is-kb" : ""}" data-selected="${ui.selectedIds.includes(item.id)}"${sub && ui.selectedIds.includes(item.parentId) ? ' data-psel="true"' : ""} data-act="open-item" data-id="${esc(item.id)}" data-focus-item="${esc(item.id)}" ${sub ? subRowDragAttrs(item) : `data-drag-kind="item" data-drag-id="${esc(item.id)}" draggable="${!ui.selecting && ui.renamingItem?.id !== item.id}"`}${rowTabAttr(item)}>
    ${selectionButton(item)}
    ${item.inbox && !sub ? `<button type="button" class="td-list-row-read"${item.unread ? ' data-unread="true"' : ""}${rowCheckTab(item)} data-act="toggle-read" data-id="${esc(item.id)}" title="${item.unread ? "Mark as read" : "Mark as unread"}" aria-label="${item.unread ? "Unread: mark as read" : "Mark as unread"}"></button>` : ""}<button type="button" class="check"${rowCheckTab(item)} data-act="toggle-done" data-id="${esc(item.id)}" aria-pressed="${item.done ? "true" : "false"}" aria-label="${item.done ? "Mark open" : "Mark done"}">${item.done ? icon("check", 12) : ""}</button>
    ${item.inbox && !sub ? inboxFrom(item) : ""}<div class="row-main">
      ${rowTitleHtml(item)}
      <span class="row-meta">${!sub && statusShown(item) ? statusChip(item) : ""}${labels.length ? `<span class="row-labels">${labels.map(labelChip).join("")}</span>` : ""}${blockedBadge(item, "row-badge")}${duePill(item)}${item.repeat ? repeatBadge(item, "row-badge") : ""}${item.priority ? `<span class="prio" style="--c:${PRIO_COLOR[item.priority]}">${icon("flag", 14)} ${esc(PRIO_LABEL[item.priority])}</span>` : ""}${peopleStack(item.assigneeIds)}${item.attachments?.length ? attachmentBadge(item, "row-badge") : ""}</span>${prefs.showIds && !item.inbox && ui.route.screen !== "inbox" ? rowKeyButton(item) : ""}
    </div>${item.inbox && !sub ? inboxRowEnd(item) : ""}
  </div>`;
}
/** The item an Inbox notification is about, while it can be opened (not archived, deleted, or inside an archived container). */
function aboutItem(item) {
  const about = item.aboutId ? itemById(item.aboutId) : null;
  return about && !about.archived && itemContainersLive(about) ? about : null;
}
// Inbox rows close with the Created date and, for a notification, the key of the item it is about (it opens that item)
function inboxRowEnd(item) {
  const about = aboutItem(item);
  const day = item.created ? formatDate(fmtDate(new Date(item.created))) : "";
  const created = day ? `<span class="row-created" title="Created ${esc(day)}">${esc(day)}</span>` : "";
  const key = about ? `<button type="button" class="row-about" data-act="open-item" data-id="${esc(about.id)}" title="Open ${esc(itemKey(about))}: ${esc(about.title)}" aria-label="Open ${esc(itemKey(about))}"><span class="row-about-text">${esc(itemKey(about))}</span></button>` : "";
  return created || key ? `<span class="row-end">${created}${key}</span>` : "";
}
/**
 * The about keys share one width, read by the CSS as --td-about-ch: the widest key in ch of the key's tabular face (a digit or
 * hyphen is 1ch; a capital counts 1.6ch, the width of W in Inter; anything else 1.2ch), so the slot is never narrower than the
 * widest key. Rows without a key keep that slot free, so Created dates hold one column; 0 when no row has a key. CSS only: no
 * measuring, and no re-run when the fonts load or the mode changes.
 */
function aboutKeyCh(items) {
  const width = (key) => [...key].reduce((n, c) => n + (/[0-9-]/.test(c) ? 1 : /[A-Z]/.test(c) ? 1.6 : 1.2), 0);
  return Math.ceil(10 * Math.max(0, ...items.map((item) => { const about = aboutItem(item); return about ? width(itemKey(about)) : 0; }))) / 10;
}
function renderList() {
  if (ui.route.view === "board") return renderBoard();
  const lists = viewLists(ui.route.projectId);
  if (!lists.length) return renderListEmpty();
  const ids = visibleIds();
  if (ui.filters.length && !ids.length) return renderListEmpty();
  if (listGrouped()) return renderGroupedList();
  // One Tab stop for the rows: the keyboard's row (or the first shown) and its check; arrows move between rows.
  const shown = lists.filter((l) => !isListCollapsed(l.id)).flatMap((l) => sortedItems(topItems(l.id).filter(isVisible)).map((it) => it.id));
  const kb = ui.focusId && itemById(ui.focusId);
  rowRoving = kb && (shown.includes(kb.id) || shown.includes(kb.parentId)) ? kb.id : shown[0] || null;
  try {
    const sections = lists.map((list) => {
      const items = sortedItems(topItems(list.id).filter(isVisible));
      if (isListCollapsed(list.id)) return `<section class="list-section" data-drop-list="${esc(list.id)}" data-collapsed="true">${listHeaderHtml(list, "list-section-head")}</section>`;
      return `<section class="list-section" data-drop-list="${esc(list.id)}">
      ${listHeaderHtml(list, "list-section-head")}
      ${composerSlot(list.id, true)}
      ${items.map((item) => itemRowsHtml(item)).join("")}
      ${filteredNote(list)}
      ${composerSlot(list.id, false)}
    </section>`;
    }).join("");
    return `<div class="td-list-view" data-scroll="list"><div class="td-list-inner">${sections}<div>${addListBox()}${hiddenListsButton()}</div></div></div>`;
  } finally {
    rowRoving = null;
  }
}
/** Set only while the List view renders: the id of the one row that is a Tab stop. Elsewhere (Inbox) rows keep their old stops. */
var rowRoving = null;
function rowTabAttr(item) { return rowRoving === item.id ? ' tabindex="0"' : ' tabindex="-1"'; }
function rowCheckTab(item) { return rowRoving != null && rowRoving !== item.id ? ' tabindex="-1"' : ""; }
function itemRowsHtml(item) {
  return rowHtml(item, false) + subitems(item.id).map((sub) => rowHtml(sub, true)).join("");
}
// ---- Group by in List view ------------------------------------------------------------
// Sort ends with a "Group Items by" disclosure (List view only): None · Status · Priority · Assignee · Label · Due. A group replaces the
// list sections: one collapsible section per group, rows in the item sort (or list order), no manual order. A row dragged onto another
// group, or moved there with Ctrl/Cmd+Shift+↑↓, changes that one field; a group that stands for one value has a header + that adds an
// Item with the value. Collapsed groups (per project and key) and "Show empty groups" are per device (td-static-groups-v1).
const GROUP_KEYS = ["status", "priority", "assignee", "label", "due"];
const GROUP_STATE_KEY = "td-static-groups-v1";
const GROUP_NONE = "__none";
const GROUP_OPTIONS = [["none", "None", "circle-slash-2", "Lists"], ["status", "Status", "circle-dot"], ["priority", "Priority", "flag"], ["assignee", "Assignee", "user"], ["label", "Label", "tag"], ["due", "Due", "clock"]];
const STATUS_GLYPH = { NEW: "circle-dashed", BACKLOG: "archive", TODO: "circle-todo", DOING: "circle-dot", DONE: "circle-check" };
const NO_STATUS_REFUSAL = "Every Item needs a status. Drop it on a status instead.";
const DUE_GROUPS = [
  { id: "overdue", label: "Overdue", icon: "clock", accepts: false, refuse: "Overdue is not a date. Open the Item to change its date." },
  { id: "today", label: "Today", icon: "calendar-check", accepts: true },
  { id: "week", label: "This week", icon: "calendar-range", accepts: false, refuse: "This week covers several days. Open the Item to pick a date." },
  { id: "later", label: "Later", icon: "calendar", accepts: false, refuse: "Later covers many days. Open the Item to pick a date." },
  { id: "none", label: "No date", icon: "calendar-off", accepts: true },
  { id: "earlier", label: "Earlier", icon: "circle-check", accepts: false, refuse: "Earlier holds done Items. Open the Item to change its date.", onlyWhenFilled: true },
];
Object.assign(ICONS, {
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  "circle-slash-2": '<circle cx="12" cy="12" r="10"/><path d="M22 2 2 22"/>',
  "circle-dot": '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="1"/>',
  "circle-dashed": '<path d="M10.1 2.182a10 10 0 0 1 3.8 0"/><path d="M13.9 21.818a10 10 0 0 1-3.8 0"/><path d="M17.609 3.721a10 10 0 0 1 2.69 2.7"/><path d="M2.182 13.9a10 10 0 0 1 0-3.8"/><path d="M20.279 17.609a10 10 0 0 1-2.7 2.69"/><path d="M21.818 10.1a10 10 0 0 1 0 3.8"/><path d="M3.721 6.391a10 10 0 0 1 2.7-2.69"/><path d="M6.391 20.279a10 10 0 0 1-2.69-2.7"/>',
  "circle-todo": '<circle cx="12" cy="12" r="10"/><path d="M12 12V6.4"/>',
  "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  "user-x": '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="17" x2="22" y1="8" y2="13"/><line x1="22" x2="17" y1="8" y2="13"/>',
  "user-plus": '<path d="M2 21a8 8 0 0 1 13.292-6"/><circle cx="10" cy="8" r="5"/><path d="M19 16v6"/><path d="M22 19h-6"/>',
  "flag-off": '<path d="M16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/><path d="m2 2 20 20"/><path d="M4 22V4"/><path d="M7.656 2H8c3 0 5 2 7.2 2 2 0 3.8-.8 4.8-2v12.343"/>',
  "calendar-check": '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
  "calendar-range": '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M3 10h18"/><path d="M8 2v4"/><path d="M17 14h-6"/><path d="M13 18H7"/><path d="M7 14h.01"/><path d="M17 18h.01"/>',
  "calendar-off": '<path d="M4.18 4.18A2 2 0 0 0 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 1.82-1.18"/><path d="M21 15.5V6a2 2 0 0 0-2-2H9.5"/><path d="M16 2v4"/><path d="M3 10h7"/><path d="M21 10h-5.5"/><path d="m2 2 20 20"/><path d="M8 2v4"/>',
});
function readGroupState() {
  try {
    const v = JSON.parse(localStorage.getItem(GROUP_STATE_KEY) || "{}");
    return { showEmpty: v.showEmpty === true, collapsed: v.collapsed && typeof v.collapsed === "object" && !Array.isArray(v.collapsed) ? v.collapsed : {} };
  } catch { return { showEmpty: false, collapsed: {} }; }
}
let groupState = readGroupState();
function saveGroupState() { try { localStorage.setItem(GROUP_STATE_KEY, JSON.stringify(groupState)); } catch { /* a per-device preference: losing it costs nothing */ } }
function groupSlot() { return `${ui.route.projectId}:${ui.group}`; }
function collapsedGroups() { return Array.isArray(groupState.collapsed[groupSlot()]) ? groupState.collapsed[groupSlot()] : []; }
function setCollapsedGroups(ids) {
  if (ids.length) groupState.collapsed[groupSlot()] = ids; else delete groupState.collapsed[groupSlot()];
  saveGroupState();
}
function isListCollapsed(id) { return (ui.collapsedLists || []).includes(id); }
/** The List view is grouped by a field (the choice is kept for the next List visit). */
function listGrouped() { return ui.route.screen === "project" && ui.route.view === "list" && GROUP_KEYS.includes(ui.group) && viewLists(ui.route.projectId).length > 0; }
/** The grouped view's items: the visible lists' rows in list order, or in the item sort across lists. */
function groupSource() {
  const rows = viewLists(ui.route.projectId).flatMap((list) => topItems(list.id).filter(isVisible).sort((a, b) => a.position - b.position));
  return ui.sort.key === "manual" ? rows : sortedItems(rows);
}
/** One Due bucket per item: overdue (before today, not done) · today · week (after today, up to Sunday) · later · none · earlier (before today, done). */
function dueBucket(due, done, today) {
  if (!due) return "none";
  if (due < today) return done ? "earlier" : "overdue";
  if (due === today) return "today";
  return due <= addDays(today, 6 - ((dateObject(today).getDay() + 6) % 7)) ? "week" : "later";
}
function groupDefs(key) {
  const defs = [];
  const add = (d) => defs.push({ accepts: true, ...d, items: [] });
  if (key === "status") {
    for (const [id, label] of Object.entries(STATUS_LABEL)) add({ id, label, icon: STATUS_GLYPH[id] });
    add({ id: GROUP_NONE, label: "No status", icon: "circle", accepts: false, refuse: NO_STATUS_REFUSAL, onlyWhenFilled: true });
  } else if (key === "priority") {
    for (const id of Object.keys(PRIO_LABEL)) add({ id, label: PRIO_LABEL[id], icon: "flag" });
    add({ id: GROUP_NONE, label: "No priority", icon: "flag-off" });
  } else if (key === "assignee") {
    for (const p of db.people) add({ id: p.id, label: p.name, person: p });
    add({ id: GROUP_NONE, label: "Unassigned", icon: "user-x" });
  } else if (key === "label") {
    for (const l of labelsOf(ui.route.projectId)) add({ id: l.id, label: l.name, color: l.color });
    add({ id: GROUP_NONE, label: "No label", icon: "tag" });
  } else for (const g of DUE_GROUPS) add({ ...g });
  return defs;
}
/** The groups for `key` in display order, each with its items in the order they came in. An Item with two labels or assignees sits in both. Groups without Items show only with `showEmpty`. */
function groupItems(items, key, showEmpty) {
  const defs = groupDefs(key), byId = new Map(defs.map((d) => [d.id, d])), today = todayIso();
  // A value outside the roster (a former member) still gets its group, before the "none" one.
  const at = (id, label) => {
    let g = byId.get(id);
    if (!g) {
      g = { id, label: label(), icon: key === "assignee" ? "user" : key === "label" ? "tag" : "circle", accepts: true, items: [] };
      const none = defs.findIndex((d) => d.id === GROUP_NONE);
      defs.splice(none < 0 ? defs.length : none, 0, g);
      byId.set(id, g);
    }
    return g;
  };
  for (const it of items) {
    if (key === "status") at(it.status || GROUP_NONE, () => String(it.status)).items.push(it);
    else if (key === "priority") at(it.priority || GROUP_NONE, () => String(it.priority)).items.push(it);
    else if (key === "assignee") for (const id of it.assigneeIds.length ? it.assigneeIds : [GROUP_NONE]) at(id, () => "Former member").items.push(it);
    else if (key === "label") for (const id of it.labelIds.length ? it.labelIds : [GROUP_NONE]) at(id, () => "Unknown label").items.push(it);
    else at(dueBucket(it.due, it.done, today), () => "").items.push(it);
  }
  return defs.filter((d) => d.items.length || (showEmpty && !d.onlyWhenFilled));
}
function currentGroups() { return groupItems(groupSource(), ui.group, groupState.showEmpty); }
/** Item ids per shown group, collapsed groups left out: the keyboard's and the selection's columns while grouped. */
function groupColumns() {
  const shut = collapsedGroups();
  return currentGroups().filter((g) => !shut.includes(g.id)).map((g) => g.items.map((i) => i.id));
}
/**
 * What moving `item` from one group to another does: Status sets the Status (No status refuses); Priority sets it, No priority clears
 * it; Assignee and Label swap the source group's value for the target's and keep the others (Unassigned / No label remove the source
 * value); Due: Today sets today, No date clears it, the range groups refuse with their reason.
 */
function groupDrop(key, item, fromId, toId) {
  if (!toId || fromId === toId) return { ok: false, reason: null };
  const none = toId === GROUP_NONE;
  if (key === "status") {
    return none || !STATUS_LABEL[toId] ? { ok: false, reason: NO_STATUS_REFUSAL } : { ok: true, patch: { status: toId }, message: `Status set to ${STATUS_LABEL[toId]}` };
  }
  if (key === "priority") {
    if (none) return { ok: true, patch: { priority: null }, message: "Priority cleared" };
    return PRIO_LABEL[toId] ? { ok: true, patch: { priority: toId }, message: `Priority set to ${PRIO_LABEL[toId]}` } : { ok: false, reason: null };
  }
  if (key === "assignee" || key === "label") {
    const cur = key === "assignee" ? item.assigneeIds : item.labelIds;
    const rest = cur.filter((v) => v !== fromId && v !== toId);
    const next = none ? rest : [...rest, toId];
    const nameOf = (id) => (key === "assignee" ? (person(id) || {}).name : (db.labels.find((l) => l.id === id) || {}).name) || "";
    const message = none ? (next.length ? `Removed ${key === "label" ? "label " : ""}${nameOf(fromId)}` : key === "assignee" ? "Unassigned" : "Labels removed") : key === "assignee" ? `Assigned to ${nameOf(toId)}` : `Label set to ${nameOf(toId)}`;
    return { ok: true, patch: key === "assignee" ? { assigneeIds: next } : { labelIds: next }, message };
  }
  const g = DUE_GROUPS.find((x) => x.id === toId);
  if (!g || !g.accepts) return { ok: false, reason: (g && g.refuse) || "Can't drop here." };
  return toId === "today" ? { ok: true, patch: { due: todayIso() }, message: "Due date set to today" } : { ok: true, patch: { due: null }, message: "Due date cleared" };
}
/** What an Item added in a group starts with: the group's one value. Null when the group can't take a value (the range Due groups, No status, a former member's group). */
function groupPreset(key, groupId) {
  const known = groupId === GROUP_NONE || (key === "assignee" ? !!person(groupId) : key === "label" ? labelsOf(ui.route.projectId).some((l) => l.id === groupId) : true);
  const r = known ? groupDrop(key, { assigneeIds: [], labelIds: [] }, null, groupId) : null;
  return r && r.ok ? r.patch : null;
}
/** Where a Status drop in Group by Status moves an Item: with Status follows List on, to the first visible List with that role, unless its own List already has it. Null: a plain Status edit. */
function statusMoveTarget(item, status) {
  const project = item && !item.inbox && !item.parentId && item.projectId ? projectById(item.projectId) : null;
  if (!project || project.linkStatuses === false || !status) return null;
  const lists = viewLists(project.id), here = lists.find((l) => l.id === item.listId);
  if (!here || here.status === status) return null;
  return lists.find((l) => l.status === status) || null;
}
/** A Status pick from a group drop (the Item window's own Status menu never moves an Item): a Done on a repeating Item completes its occurrence; in a project where every list has its own role it moves the Item to that list (`top`: ahead of that list's first Item). */
function applyStatusPick(item, status, top) {
  if (status === "DONE" && !item.done && item.repeat && item.due) { toggleDone(item); return; }
  const dest = statusMoveTarget(item, status);
  if (dest && dest.id !== item.listId) {
    const first = top ? topItems(dest.id).filter((i) => i.id !== item.id).sort((a, b) => a.position - b.position)[0] : null;
    relocate(item, dest.id, first ? first.id : null);
    return;
  }
  setItemStatus(item, status);
  log(item, `set status to ${STATUS_LABEL[status] || "None"}`);
}
function applyGroupPatch(item, patch, top) {
  if ("status" in patch) applyStatusPick(item, patch.status, top);
  else if ("priority" in patch) { item.priority = patch.priority; log(item, patch.priority ? `set priority to ${PRIO_LABEL[patch.priority]}` : "cleared the priority"); }
  else if ("due" in patch) applyDue(item, patch.due);
  else if ("labelIds" in patch) { item.labelIds = patch.labelIds; log(item, "changed the labels"); }
  else if ("assigneeIds" in patch) { item.assigneeIds = patch.assigneeIds; log(item, "changed the assignees"); }
}
/** The one commit behind a drop or a Ctrl/Cmd+Shift+↑↓ move: "Priority set to High · “title”", one Undo step. */
function moveToGroup(itemId, fromId, toId) {
  const item = itemById(itemId);
  const r = item ? groupDrop(ui.group, item, fromId, toId) : null;
  if (!r || !r.ok) return false;
  const dest = "status" in r.patch && !(r.patch.status === "DONE" && !item.done && item.repeat && item.due) ? statusMoveTarget(item, r.patch.status) : null;
  const message = dest && dest.id !== item.listId ? `Moved to ${dest.name}` : r.message;
  ui.focusId = item.id;
  commit(() => applyGroupPatch(item, r.patch), `${message} · ${quote(item.title)}`);
  return true;
}
/** A refused move says why in the toast slot (a status, so no Undo) and the row shakes once. */
function refuseGroupMove(message, itemId) {
  showToast(message, false);
  render();
  const row = itemId ? document.querySelector(`.td-list-row[data-drag-id="${CSS.escape(itemId)}"]`) : null;
  if (row) { row.classList.remove("is-refused"); void row.offsetWidth; row.classList.add("is-refused"); setTimeout(() => row.classList.remove("is-refused"), 500); }
}
/** The next group in that direction that takes the focused item (refusing ones are skipped; the first refusal is shown when none does). A collapsed target opens, and focus follows. */
function moveFocusedGroup(dir) {
  if (!ui.focusId && document.activeElement && document.activeElement.dataset) ui.focusId = document.activeElement.dataset.focusItem || null;
  const item = itemById(ui.focusId);
  if (!item || item.parentId) return;
  const groups = currentGroups();
  const here = document.activeElement && document.activeElement.closest ? document.activeElement.closest("[data-group-id]") : null;
  const from = (here && here.dataset.groupId) || (groups.find((g) => g.items.some((i) => i.id === item.id)) || {}).id || null;
  let why = "";
  for (let n = groups.findIndex((g) => g.id === from) + dir; n >= 0 && n < groups.length; n += dir) {
    const to = groups[n], r = groupDrop(ui.group, item, from, to.id);
    if (r.ok) {
      if (collapsedGroups().includes(to.id)) setCollapsedGroups(collapsedGroups().filter((id) => id !== to.id));
      ui.wantsFocus = true;
      moveToGroup(item.id, from, to.id);
      ui.live = `Moved to ${to.label}`;
      return;
    }
    why = why || r.reason || "";
  }
  refuseGroupMove(why || "No group to move to", item.id);
}
/** What a quick add says when the view won't show the new Item (decision R3): the reason, or null when nothing hides it. */
function hiddenReasonOf(item) {
  const list = listById(item.listId);
  if (list && list.hidden) return `in ${list.name}, a hidden List`;
  if (!prefs.showCompleted && item.done && !ui.filters.some((f) => f.type === "done" && f.value === "done")) return "completed Items are hidden";
  return isVisible(item) ? null : "hidden by the current filters";
}
/** The line after a quick add: nothing when the Item shows where it was typed; otherwise one toast-worthy line. */
function addNotice(item, groupId) {
  const hidden = hiddenReasonOf(item);
  if (hidden) return `Added · ${hidden}`;
  if (!groupId || !listGrouped()) return null;
  const landed = groupItems([item], ui.group, false);
  if (landed.some((g) => g.id === groupId && !collapsedGroups().includes(g.id))) return null;
  return `Added to ${(landed.find((g) => g.id === groupId) || landed[0] || {}).label || "the Project"}`;
}
function groupLead(g) {
  const lead = g.person ? avatar(g.person, 20) : g.color ? `<span class="td-list-section-swatch" style="background:var(--label-${esc(g.color)})"></span>` : icon(g.icon || "circle", 16);
  return `<span class="td-list-section-lead" aria-hidden="true">${lead}</span>`;
}
function groupSection(g, shut) {
  const open = ui.composer && ui.composer.groupId === g.id;
  const canAdd = !!groupPreset(ui.group, g.id);
  const add = canAdd ? `<button type="button" class="td-list-addbtn" data-act="group-add" data-group="${esc(g.id)}" data-tip="${open ? "Hide add row" : "Add an Item"}" aria-label="Add an Item to ${esc(g.label)}" aria-pressed="${!!open}">${icon("plus", 14)}</button>` : "";
  const body = shut ? "" : `${open ? composerHtml(ui.composer.listId) : ""}${g.items.map((item) => itemRowsHtml(item)).join("")}${g.items.length ? "" : '<div class="td-list-section-empty">No Items</div>'}`;
  return `<section class="list-section is-group" data-group-id="${esc(g.id)}" aria-label="${esc(g.label)}"${shut ? ' data-collapsed="true"' : ""}>
    <header class="list-section-head">${groupLead(g)}<span class="td-list-name">${esc(g.label)}</span>
      <span class="list-section-actions">${add}<span class="td-list-count">${g.items.length}</span><button type="button" class="td-list-chevron" data-act="toggle-group" data-group="${esc(g.id)}" aria-expanded="${!shut}" aria-label="${shut ? "Expand" : "Collapse"} ${esc(g.label)}">${icon("chevron-down", 14)}</button></span>
    </header>${body}
  </section>`;
}
function renderGroupedList() {
  const shut = collapsedGroups();
  return `<div class="td-list-view" data-scroll="list" data-grouped="${esc(ui.group)}"><div class="td-list-inner">${currentGroups().map((g) => groupSection(g, shut.includes(g.id))).join("")}</div></div>`;
}
/** The quiet line in a List the filters emptied: "3 items hidden by the filter". Empty when nothing is hidden. */
function filteredNote(list) {
  if (!ui.filters.length || sortedItems(topItems(list.id).filter(isVisible)).length) return "";
  const n = topItems(list.id).filter((i) => prefs.showCompleted || !i.done).length;
  return n ? `<div class="td-list-section-empty">${n} item${n === 1 ? "" : "s"} hidden by the ${ui.filters.length === 1 ? "filter" : "filters"}</div>` : "";
}
/** The items a keyboard move or a selection can reach: in List view not the ones in a collapsed list or group; while grouped, in group order. */
function focusColumns() {
  if (ui.route.view === "list" && listGrouped()) return groupColumns();
  const shut = ui.route.view === "list" ? ui.collapsedLists || [] : [];
  return viewLists(ui.route.projectId).filter((l) => !shut.includes(l.id)).map((l) => sortedItems(topItems(l.id).filter(isVisible)).map((i) => i.id));
}
function selectionIds() {
  if (ui.route.screen === "project" && ui.route.view === "calendar") return calendarSelectionIds();
  return ui.route.screen === "project" && ui.route.view === "list" ? [...new Set(focusColumns().flat())] : visibleIds();
}
// Inbox: who a notification came from, an unread count, Mark all read, R / Shift+R, and the empty state.
function inboxSender(item) {
  const person = db.people.filter((p) => p.id !== db.me && item.title.startsWith(p.name + " ")).sort((a, b) => b.name.length - a.name.length)[0];
  if (person) return { initials: (person.initials || person.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2)).toUpperCase(), label: person.name };
  if (item.unread && /^Todoi\b/.test(item.title)) return { icon: "megaphone", label: "todoi news" };
  return null;
}
function inboxFrom(item) {
  const from = inboxSender(item);
  if (!from) return "";
  return `<span class="td-list-row-from" title="From ${esc(from.label)}" role="img" aria-label="From ${esc(from.label)}">${from.icon ? icon(from.icon, 14) : `<span class="td-from-initials">${esc(from.initials)}</span>`}</span>`;
}
function inboxRoots() { return db.items.filter((i) => i.inbox && !i.parentId && !i.archived); }
function inboxUnread() { return inboxRoots().filter((i) => i.unread); }
function markAllInboxRead() {
  const n = inboxUnread().length;
  if (!n) return;
  commit(() => { inboxUnread().forEach((i) => { i.unread = false; }); }, "Marked all read");
}
function inboxAction(name, el) {
  if (name === "mark-all-read") { markAllInboxRead(); return true; }
  if (name === "toggle-read") {
    const item = itemById(el?.dataset.id);
    if (item) commit(() => { item.unread = !item.unread; }, item.unread ? "Marked read" : "Marked unread", { quiet: true });
    return true;
  }
  return false;
}
function inboxKey(e) {
  if (ui.route.screen !== "inbox" || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== "r") return false;
  if (isTypingIn(e.target) || ui.menu || ui.help || ui.palette || ui.route.itemId || ui.confirm) return false;
  e.preventDefault();
  if (e.shiftKey) { markAllInboxRead(); return true; }
  const item = ui.focusId ? itemById(ui.focusId) : null;
  if (item && item.inbox && !item.parentId) commit(() => { item.unread = !item.unread; }, item.unread ? "Marked read" : "Marked unread", { quiet: true });
  return true;
}
function renderInbox() {
  const items = inboxRoots().sort((a, b) => String(b.created).localeCompare(String(a.created)));
  const unread = inboxUnread().length;
  // Like a List's foot: the "Add an Item" row, which becomes the field (plus, underlined input, Enter adds) once opened
  const open = ui.capture || !!ui.inboxDraft;
  const top = open && !!ui.captureTop;
  const addRow = `<button type="button" class="td-list-add" data-act="inbox-add-open">${icon("plus", 16)} Add an Item</button>`;
  const composer = open
    ? `<form class="composer" data-composer="inbox" data-inbox-form><span class="composer-plus" aria-hidden="true">${icon("plus", 16)}</span>
    <textarea data-keep="inbox-new" data-focus-target="inbox" data-autosize rows="2" placeholder="Add an Item" aria-label="Add an Item">${esc(ui.inboxDraft)}</textarea>
    <div class="composer-actions"><button type="button" class="td-btn td-btn-quiet" data-act="cancel-inbox">Cancel</button><button type="button" class="td-btn td-btn-primary" data-act="submit-inbox">Add</button></div>
  </form>`
    : addRow;
  const body = items.length ? items.map((item) => itemRowsHtml(item)).join("")
    : emptyState({ surface: "card", compact: true, icon: "inbox", title: "Your Inbox is empty", hint: "Capture anything here. When it has a home, open it and choose Move to Project, or drag it onto a Project in the sidebar." });
  return `<div class="td-inbox" data-scroll="inbox" style="--td-about-ch:${aboutKeyCh(items)}"><div class="td-inbox-inner"><div class="td-table-head"><h1 class="screen-title">Inbox</h1>${unread ? `<button type="button" class="td-btn td-btn-quiet td-inbox-readall" data-act="mark-all-read">Mark all read</button>` : items.length ? `<span class="td-inbox-readall td-inbox-allread" role="status">All read</span>` : ""}<span class="td-inbox-actions"><button type="button" class="td-list-addbtn" data-act="inbox-add-top" data-tip="${top ? "Hide add row" : "Add an Item"}" aria-label="Add an Item at the top of Inbox" aria-pressed="${top}">${icon("plus", 14)}</button></span></div><div class="panel">${top ? composer : ""}${body}${top ? addRow : composer}</div></div></div>`;
}
function projectStats(id) {
  const items = db.items.filter((i) => i.projectId === id && !i.parentId && !i.archived && !i.inbox);
  const done = items.filter((i) => i.done).length;
  return { items: items.length, done, pct: items.length ? Math.round((done / items.length) * 100) : null };
}
// Creating is the table's last row, in the List view's "Add an item" idiom (the plus under the row icons, the label on the name
// column); it opens the New Project / New Project Group dialog.
function tableAddRow(act, label) {
  // The plus is pixel-snapped (bars centred on 12.857 of 24 units: on a pixel row and column at 14px), not Lucide's, which blurs over two rows.
  const plus = '<svg class="ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12.857L19.714 12.857"/><path d="M12.857 6L12.857 19.714"/></svg>';
  return `<button type="button" class="td-list-add td-table-add" data-act="${act}" data-focus-target="table-add">${plus} ${label}</button>`;
}
/** A plain on/off knob; `act` flips it. */
function knob(act, id, label, on) {
  return `<button type="button" class="td-switch${on ? " td-switch-on" : ""}" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-act="${act}" data-id="${esc(id)}"><span class="td-switch-track"><span class="td-switch-thumb"></span></span></button>`;
}
function renderProjects() {
  const rows = liveProjects().map((p) => {
    const g = groupById(p.groupId);
    const st = projectStats(p.id);
    const renaming = ui.renamingProjectRow === p.id;
    const name = renaming
      ? `<input data-keep="prow-name" data-focus-target="prow-name" data-id="${esc(p.id)}" value="${esc(p.name)}" aria-label="Rename ${esc(p.name)}">`
      : `${esc(p.name)}<span class="td-table-sub"><button type="button" class="td-table-sublink" data-act="nav" data-screen="groups" aria-label="${esc(g ? g.name : "")}: open Project Groups">${esc(g ? g.name : "")}</button></span>`;
    return `<tr class="td-table-row" data-act="open-project" data-id="${esc(p.id)}" data-focus-target="row-${esc(p.id)}" tabindex="0" aria-label="Open ${esc(p.name)}">
      <td class="td-table-icon">${icon(p.icon || "kanban", 16)}</td>
      <td class="td-table-name"${renaming ? ' data-act="none"' : ""}>${name}</td>
      <td class="td-table-lead">${esc(me()?.name || "")}</td>
      <td class="td-table-num">${st.items}</td>
      <td class="td-table-num">${st.pct == null ? "—" : `${st.pct}%`}</td>
      <td class="td-table-link" data-act="none">${knob("toggle-project-link", p.id, `Status follows List for ${p.name}`, p.linkStatuses !== false)}</td>
      <td class="td-table-link" data-act="none">${knob("toggle-checked-move", p.id, `Checked Items move to Done for ${p.name}`, movesOnCheck(p))}</td>
      <td class="td-table-set" data-act="none"><span class="td-table-tools"><button type="button" class="td-iconbtn" data-menu-trigger="project" data-where="page" data-id="${esc(p.id)}" aria-label="Settings for ${esc(p.name)}" data-tip="Project settings">${icon("ellipsis", 16)}</button></span></td>
    </tr>`;
  }).join("");
  return `<div class="td-table-page td-table-ledger" data-scroll="projects"><div class="td-table-inner">
    <div class="td-table-head"><h1 class="td-table-title">Projects</h1></div>
    <div class="td-table-card"><table class="td-table"><thead><tr><th class="td-table-icon" colspan="2">Project</th><th class="td-table-lead">Lead</th><th class="td-table-num">Items</th><th class="td-table-num">Completed</th><th class="td-table-link" title="Status follows List: when on, an Item created in or moved to a List with a Status role takes that Status. The Item window then shows the List only; move the Item to change its Status.">Status follows List</th><th class="td-table-link" title="When on, checking an Item also moves it to the List with the Done role, and unchecking sends it back. Follows the Status follows List setting until it is set. Subitems stay with their Item.">Checked Items move to Done</th><th class="td-table-set"><span class="sr-only">Settings</span></th></tr></thead><tbody>${rows}</tbody></table>
    ${tableAddRow("start-project", "New Project")}</div>
  </div></div>`;
}
function renderGroups() {
  const rows = db.groups.map((g) => {
    const projects = liveProjects().filter((p) => p.groupId === g.id);
    const items = db.items.filter((i) => !i.parentId && !i.archived && !i.inbox && projects.some((p) => p.id === i.projectId));
    const done = items.filter((i) => i.done).length;
    const renaming = ui.renamingGroup === g.id;
    const name = renaming
      ? `<input data-keep="gname" data-focus-target="gname" data-id="${esc(g.id)}" value="${esc(g.name)}" aria-label="Rename ${esc(g.name)}">`
      : esc(g.name);
    const prefix = ui.editingPrefix === g.id
      ? `<input class="td-table-idinput" data-keep="gprefix" data-focus-target="gprefix" data-id="${esc(g.id)}" value="${esc(g.prefix)}" maxlength="5" aria-label="Item ID prefix for ${esc(g.name)}">`
      : `<span class="td-table-abbr" role="button" tabindex="0" data-act="edit-prefix" data-id="${esc(g.id)}" aria-label="Edit Item ID prefix ${esc(g.prefix)} for ${esc(g.name)}">${esc(g.prefix)}</span><button type="button" class="td-iconbtn td-table-idedit" data-act="edit-prefix" data-id="${esc(g.id)}" aria-label="Edit Item ID prefix for ${esc(g.name)}" data-tip="Edit Item ID prefix">${icon("pencil", 14)}</button>`;
    return `<tr class="td-table-row" data-act="open-group" data-id="${esc(g.id)}" tabindex="0" aria-label="Open ${esc(g.name)}"><td class="td-table-icon">${icon("folders", 16)}</td><td class="td-table-name"${renaming ? ' data-act="none"' : ""}>${name}</td><td class="td-table-id" data-act="none"><div class="td-table-idcell">${prefix}</div></td><td class="td-table-num">${projects.length}</td><td class="td-table-num">${items.length}</td><td class="td-table-num">${items.length ? `${Math.round((done / items.length) * 100)}%` : "—"}</td><td class="td-table-set" data-act="none"><span class="td-table-tools"><button type="button" class="td-iconbtn" data-act="edit-group" data-id="${esc(g.id)}" data-focus-target="edit-group-${esc(g.id)}" aria-label="Rename ${esc(g.name)}" data-tip="Rename">${icon("pencil", 16)}</button></span></td><td class="td-table-set" data-act="none"><span class="td-table-tools"><button type="button" class="td-iconbtn" data-act="delete-group" data-id="${esc(g.id)}" aria-label="Delete ${esc(g.name)}" data-tip="Delete">${icon("trash", 16)}</button></span></td></tr>`;
  }).join("");
  return `<div class="td-table-page td-table-ledger" data-scroll="groups"><div class="td-table-inner">
    <div class="td-table-head"><h1 class="td-table-title">Project Groups</h1></div>
    <div class="td-table-card"><table class="td-table"><thead><tr><th class="td-table-icon" colspan="2">Project Group</th><th class="td-table-id">Item ID</th><th class="td-table-num">Projects</th><th class="td-table-num">Items</th><th class="td-table-num">Completed</th><th class="td-table-set"><span class="sr-only">Rename</span></th><th class="td-table-set"><span class="sr-only">Delete</span></th></tr></thead><tbody>${rows}</tbody></table>
    ${tableAddRow("start-group", "New Project Group")}</div>
  </div></div>`;
}
// The New Project / New Project Group dialog: the name field, the group as a crumb under it, Start
// from (templates, or copy an existing Project), and for a group its Item ID prefix. Enter creates, Esc cancels.
function renderProjectForm() {
  const f = ui.form;
  if (!f) return "";
  const group = f.kind === "group";
  const prefix = (f.prefixTouched ? f.prefix : suggestKeyPrefix(f.name)).toUpperCase();
  const nameError = f.tried && !f.name.trim() ? (group ? "Give the group a name" : "Give the Project a name") : "";
  const prefixBad = group && !/^[A-Z0-9]{2,5}$/.test(prefix);
  const head = `<div class="td-pd-head"><h2 id="project-form-title">${group ? "New Project Group" : "New Project"}</h2><button type="button" class="td-iconbtn" data-act="cancel-form" aria-label="Close">${icon("x", 16)}</button></div>`;
  const nameField = `<div class="td-pd-name">${group ? `<span class="td-pd-grouptile" aria-hidden="true">${icon("folders", 18)}</span>` : ""}<input data-keep="np-name" data-focus-target="np" value="${esc(f.name)}" placeholder="${group ? "Group name" : "Project name"}" aria-label="${group ? "Group name" : "Project name"}"${nameError ? ' aria-invalid="true" aria-describedby="pd-name-error"' : ""} autocomplete="off">${nameError ? `<p id="pd-name-error" class="td-pd-fielderror" role="alert">${nameError}</p>` : ""}${group || !db.groups.length ? "" : `<span class="td-pd-group settings-select"><span class="td-pd-group-ico">${icon("folders", 14)}</span><select data-keep="np-group" aria-label="Project Group" title="Project Group">${sidebarGroups().map((x) => `<option value="${esc(x.g.id)}" ${f.groupId === x.g.id ? "selected" : ""}>${esc(x.g.name)}</option>`).join("")}</select>${icon("chevron-down", 14)}</span>`}</div>`;
  let body;
  if (group) {
    body = `<div class="td-pd-row"><div class="td-pd-rowtext"><span class="td-pd-label">Item ID prefix</span><span id="pd-prefix-hint" class="td-pd-hint"${prefixBad && f.tried ? ' data-error="true"' : ""}>Items in this group get keys like ${esc(prefix || "ABC")}-1. 2–5 letters or digits.</span></div><input class="td-pd-mono" data-keep="np-prefix" value="${esc(prefix)}" maxlength="5" aria-label="Item ID prefix" aria-describedby="pd-prefix-hint" autocomplete="off"${prefixBad && f.tried ? ' aria-invalid="true"' : ""}></div>
    <div class="td-pd-row"><div class="td-pd-rowtext"><span class="td-pd-label">Projects</span><span class="td-pd-hint">Add Projects to the group afterwards from the sidebar or the <button type="button" class="td-pd-link" data-act="open-projects-page">Projects page</button>.</span></div></div>`;
  } else {
    const rows = [...PROJECT_TEMPLATES.map((t) => ({ id: t.id, name: t.name, hint: t.hint, icon: t.icon })), ...(liveProjects().length ? [{ id: "copy", name: "Copy an existing Project", hint: "Lists and settings, not the Items", icon: "copy" }] : [])];
    body = `<div class="td-pd-template"><div class="td-pd-templatehead">Start from</div><div class="td-pd-templates" role="radiogroup" aria-label="Template">${rows.map((t) => `<div><button type="button" class="td-pd-templaterow" role="radio" aria-checked="${f.tpl === t.id}" tabindex="${f.tpl === t.id ? 0 : -1}" data-act="pick-template" data-value="${t.id}" data-focus-target="tpl-${t.id}">${icon(t.icon, 16)}<span class="td-pd-templatename"><b>${esc(t.name)}</b><span>${esc(t.hint)}</span></span><span class="td-pd-templatecheck">${f.tpl === t.id ? icon("check", 16) : ""}</span></button>${t.id === "copy" && f.tpl === "copy" ? `<div class="td-pd-copyrow"><span class="settings-select"><select data-keep="np-copy" aria-label="Project to copy">${liveProjects().map((p) => `<option value="${esc(p.id)}" ${f.copyFrom === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>${icon("chevron-down", 14)}</span></div>` : ""}</div>`).join("")}</div></div>`;
  }
  return `<dialog class="td-dialog-viewport" data-dialog-key="project-form" data-act="cancel-form" aria-labelledby="project-form-title"><form class="confirm td-pd" data-form data-dialog>
    ${head}<div class="td-pd-body">${nameField}${body}${f.error ? `<p class="form-error td-pd-error" role="alert">${esc(f.error)}</p>` : ""}</div>
    <div class="td-pd-foot"><button type="button" class="td-btn td-btn-quiet" data-act="cancel-form">Cancel</button><button type="submit" class="td-btn td-btn-primary">${group ? "Create Project Group" : "Create Project"}</button></div>
  </form></dialog>`;
}
/** Archive and Trash entries: projects first, newest first; inherited removal hides contents. */
function archiveEntries() {
  const byNewest = (a, b) => String(b.at).localeCompare(String(a.at));
  const archive = [
    ...db.projects.filter((p) => p.archivedAt).map((p) => ({ kind: "project", removed: "archived", id: p.id, title: p.name, at: p.archivedAt, project: p })).sort(byNewest),
    ...db.items.filter((i) => i.archived && !i.parentId && itemContainersLive(i)).sort((a, b) => String(b.created).localeCompare(String(a.created)))
      .map((i) => ({ kind: "item", removed: "archived", id: i.id, title: i.title, item: i })),
  ];
  const trash = db.trash.filter((e) => e.kind === "project" || itemContainersLive(e.items[0]))
    .map((e) => ({ kind: e.kind, removed: "deleted", id: e.id, title: e.kind === "project" ? e.project.name : e.items[0].title, at: e.deletedAt, project: e.project, item: e.items[0], entry: e }))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "project" ? -1 : 1) || byNewest(a, b));
  return { archive, trash };
}
function archiveEntry(removed, id) {
  const all = archiveEntries();
  return (removed === "deleted" ? all.trash : all.archive).find((e) => e.id === id) || null;
}
/** Keyboard focus moves to the next entry's Restore (or the tab) when an entry leaves the list. */
function focusAfterArchiveChange(entry) {
  if (ui.route.screen !== "archive") return;
  const list = archiveEntries()[entry.removed === "deleted" ? "trash" : "archive"];
  const at = list.findIndex((e) => e.id === entry.id);
  const next = list[at + 1] || list[at - 1];
  autofocus = next ? `archive-${next.id}` : "archive-tab";
}
function archiveMeta(e) {
  const parts = [e.removed === "deleted" ? "Deleted" : "Archived", e.at ? relTime(e.at) : ""];
  if (e.kind === "project") {
    const n = (e.removed === "deleted" ? e.entry.items : db.items).filter((i) => i.projectId === e.id && !i.parentId && !i.archived).length;
    parts.push((groupById(e.project.groupId) || {}).name, `${n} item${n === 1 ? "" : "s"}`);
  } else {
    const parent = e.item.parentId ? itemById(e.item.parentId) : null;
    const place = parent || e.item;
    parts.push(place.inbox ? "Inbox" : [(projectById(place.projectId) || {}).name, (listById(place.listId) || {}).name, parent ? parent.title : ""].filter(Boolean).join(" › "));
  }
  const bits = parts.filter(Boolean).map((p) => esc(p));
  if (e.removed === "deleted") {
    const days = trashDaysLeft(e.at);
    bits.push(`<span${days <= 7 ? ' class="td-archive-soon"' : ""}>${days <= 0 ? "gone today" : days === 1 ? "gone tomorrow" : `gone in ${days} days`}</span>`);
  }
  return bits.join(" · ");
}
// Archive and Trash screen: Archive · Trash, search, a Project filter, then rows of Restore and a ⋯ menu (Open, Delete / Delete forever);
// Delete forever and Empty trash ask inline, in the row and in the bar. The tab is the URL's ?tab=trash.
function astate() {
  return ui.archiveUi || (ui.archiveUi = { q: "", project: null, confirm: null, emptyConfirm: false });
}
function emptyState(o) {
  const btn = (a, primary) => (a ? `<button type="button" class="td-btn ${o.surface === "card" ? (primary ? "td-btn-quiet" : "td-btn-quiet") : primary ? "td-btn-inverse" : "td-btn-quiet"}" ${a.attrs || ""}>${a.label}</button>` : "");
  return `<div class="td-empty${o.surface === "card" ? "" : " td-empty-chrome"}${o.tone === "danger" ? " td-empty-danger" : ""}${o.compact ? " td-empty-compact" : ""}${o.className ? ` ${o.className}` : ""}"${o.role ? ` role="${o.role}"` : ""}>${o.icon ? `<span class="td-empty-icon">${icon(o.icon, o.compact ? 18 : 22)}</span>` : ""}${o.title ? `<p class="td-empty-title">${esc(o.title)}</p>` : ""}${o.hint ? `<p class="td-empty-hint">${esc(o.hint)}</p>` : ""}${o.children || ""}${o.action || o.secondary ? `<div class="td-empty-actions">${btn(o.action, true)}${btn(o.secondary, false)}</div>` : ""}${o.footer ? `<p class="td-empty-hint td-empty-foot">${o.footer}</p>` : ""}</div>`;
}
function archiveMenu(id) {
  const entry = archiveEntry(ui.archiveTab === "trash" ? "deleted" : "archived", id);
  if (!entry) return "";
  const attrs = `data-id="${esc(entry.id)}" data-removed="${entry.removed}"`;
  const forever = entry.removed === "deleted";
  return (entry.kind === "project" && !forever ? menuItem("open-project", "Open", "kanban", { attrs: `data-id="${esc(entry.id)}"` }) + `<div class="menu-sep"></div>` : "")
    + (forever ? menuItem("archive-ask-destroy", "Delete forever", "trash", { danger: true, attrs }) : menuItem("trash-entry", "Delete", "trash", { attrs }));
}
function renderArchive() {
  const all = archiveEntries(), a = astate();
  const tab = ui.archiveTab === "trash" ? "trash" : "archive";
  const forever = tab === "trash";
  const inTab = all[tab];
  const needle = a.q.trim().toLowerCase();
  const shown = inTab.filter((e) => (!a.project || (e.kind === "project" ? e.id === a.project : e.item.projectId === a.project))
    && (!needle || e.title.toLowerCase().includes(needle) || (e.kind === "item" && itemKey(e.item).toLowerCase().includes(needle))));
  const projects = shown.filter((e) => e.kind === "project"), items = shown.filter((e) => e.kind === "item");
  const both = projects.length > 0 && items.length > 0;
  const row = (e) => {
    const on = a.confirm === e.id;
    const attrs = `data-id="${esc(e.id)}" data-removed="${e.removed}"`;
    const lead = e.kind === "project"
      ? `<span class="td-archive-lead" data-kind="project">${icon(e.project.icon || "kanban", 16)}</span>`
      : `<span class="td-archive-lead">${icon(e.item.done ? "circle-check" : (STATUS_GLYPH[suggestedRoleForTitle((listById(e.item.listId) || {}).name)] || "circle"), 16)}</span>`; // the list's name decides the glyph
    const asking = `Delete ${esc(quote(e.title))} forever?${e.kind === "project" ? " Everything in it goes too." : ""} Undo works until you leave the page.`;
    return `<div class="td-archive-row" role="listitem" data-archive-entry="${esc(e.id)}" data-kind="${e.kind}"${on ? ' data-confirm="true"' : ""}>${lead}
      <span class="td-archive-text"><span class="td-archive-title${e.kind === "item" && e.item.done ? '" data-done="true' : ""}" title="${esc(e.title)}">${esc(e.title)}</span><span class="td-archive-meta">${on ? asking : archiveMeta(e)}</span></span>
      ${e.kind === "item" && !on ? `<span class="td-archive-key">${esc(itemKey(e.item))}</span>` : ""}
      <span class="td-archive-control">${on
        ? `<button type="button" class="td-btn td-btn-quiet" data-act="archive-cancel-confirm" data-focus-target="archive-${esc(e.id)}">Cancel</button><button type="button" class="td-btn td-btn-danger" data-act="destroy-entry" ${attrs} aria-label="Delete forever: ${esc(e.title)}">Delete forever</button>`
        : `<button type="button" class="td-btn td-btn-quiet" data-act="restore-entry" ${attrs} data-focus-target="archive-${esc(e.id)}" aria-label="Restore ${esc(e.title)}">Restore</button><button type="button" class="td-iconbtn" data-menu-trigger="Archive entry" data-id="${esc(e.id)}" aria-label="More for ${esc(e.title)}" data-tip="More">${icon("ellipsis", 16)}</button>`}</span></div>`;
  };
  const group = (label, n) => `<div class="td-archive-group">${label} · ${n}</div>`;
  const filtered = !!(needle || a.project);
  const empty = filtered
    ? emptyState({ surface: "card", compact: true, icon: "search", title: `No matches${needle ? ` for ${quote(a.q.trim(), Infinity)}` : ""}`, hint: a.project ? "In this Project. Pick All Projects to search everywhere." : "", secondary: { label: "Clear search", attrs: 'data-act="archive-clear-filter"' }, className: "td-archive-empty" })
    : forever
      ? emptyState({ surface: "card", compact: true, icon: "trash", title: "Trash is empty", hint: `Deleted Projects and Items stay here for ${TRASH_RETENTION_DAYS} days, then they're gone.`, className: "td-archive-empty" })
      : emptyState({ surface: "card", compact: true, icon: "archive", title: "Nothing archived", hint: "Archived Projects and Items show up here, ready to restore.", className: "td-archive-empty" });
  const caption = forever
    ? `Deleted Projects and Items are kept for ${TRASH_RETENTION_DAYS} days, then removed for good. Restore puts them back where they were.`
    : "Archived Projects and Items are out of the way but not gone. Restore puts them back where they were.";
  const tabBtn = (id, label) => `<button type="button" class="td-archive-tab" data-act="archive-tab" data-value="${id}" aria-pressed="${tab === id}"${tab === id ? ' data-focus-target="archive-tab"' : ""}>${icon(id === "trash" ? "trash" : "archive", 14)}${label}${all[id].length ? ` ${all[id].length}` : ""}</button>`;
  const projectOptions = [["", "All Projects"], ...db.groups.map((g) => ({ group: g.name, options: liveProjects().filter((p) => p.groupId === g.id).map((p) => [p.id, p.name]) })).filter((g) => g.options.length)];
  const bar = `<div class="td-archive-bar">
      <div class="td-archive-seg" role="group" aria-label="Archive or trash">${tabBtn("archive", "Archive")}${tabBtn("trash", "Trash")}</div>
      ${a.emptyConfirm ? "" : `<span class="td-archive-search">${icon("search", 16)}<input type="search" data-keep="archive-q" value="${esc(a.q)}" placeholder="${forever ? "Search trash" : "Search archive"}" aria-label="${forever ? "Search trash" : "Search archive"}" autocomplete="off"></span>`}
      ${a.emptyConfirm ? "" : `<span class="td-archive-filter">${settingsSelect("archive-project", projectOptions, a.project || "", "Project")}</span>`}
      <span class="td-archive-spacer"></span>
      ${forever && inTab.length ? (a.emptyConfirm
        ? `<span class="td-archive-confirm"><span class="td-archive-caption td-archive-caption-strong">Delete ${inTab.length === 1 ? "1 entry" : `${inTab.length} entries`} forever?</span><button type="button" class="td-btn td-btn-quiet" data-act="empty-trash-cancel" data-focus-target="archive-tab">Cancel</button><button type="button" class="td-btn td-btn-danger" data-act="empty-trash-confirm">Empty trash</button></span>`
        : `<button type="button" class="td-btn td-btn-quiet" data-act="empty-trash">Empty trash</button>`) : ""}
    </div>`;
  return `<div class="td-table-page td-table-ledger" data-scroll="archive"><div class="td-table-inner td-archive">
    <h1 class="sr-only">${forever ? "Trash" : "Archive"}</h1>
    ${bar}
    <p class="td-archive-caption">${caption}</p>
    ${shown.length ? `<div class="td-archive-list" role="list" aria-label="${forever ? "Trash" : "Archive"}">${both ? group("Projects", projects.length) : ""}${projects.map(row).join("")}${both ? group("Items", items.length) : ""}${items.map(row).join("")}</div>` : empty}
  </div></div>`;
}
// Archive screen clicks, inputs and selects; true when handled.
function archiveAction(name, el) {
  const a = astate();
  if (name === "archive-ask-destroy") { ui.menu = null; a.confirm = el.dataset.id; autofocus = `archive-${el.dataset.id}`; render(); return true; }
  if (name === "archive-cancel-confirm") { const id = a.confirm; a.confirm = null; autofocus = `archive-${id}`; render(); return true; }
  if (name === "archive-clear-filter") { a.q = ""; a.project = null; render(); return true; }
  if (name === "empty-trash") { if (archiveEntries().trash.length) { a.emptyConfirm = true; a.confirm = null; autofocus = "archive-tab"; render(); } return true; }
  if (name === "empty-trash-cancel") { a.emptyConfirm = false; autofocus = "archive-tab"; render(); return true; }
  if (name === "empty-trash-confirm") {
    const entries = archiveEntries().trash.map((e) => e.entry);
    a.emptyConfirm = false;
    if (!entries.length) { render(); return true; }
    const n = `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`;
    autofocus = "archive-tab";
    commit(() => destroyTrashed(entries), `Deleted ${n} forever`);
    return true;
  }
  return false;
}
function renderArchivedProject(project) {
  return `<div class="td-table-page"><div class="td-table-inner"><div class="empty">
    <h2>${esc(quote(project.name))} is archived</h2><p>Restore it to see and edit it here again.</p>
    <div class="empty-actions"><button type="button" class="td-btn td-btn-primary" data-act="restore-entry" data-id="${esc(project.id)}" data-removed="archived">${icon("undo", 16)} Restore</button><button type="button" class="td-btn td-btn-inverse" data-act="nav" data-screen="archive">${icon("archive", 16)} Open archive</button></div>
  </div></div></div>`;
}
// Settings in Minimal: General (Language and time, Capture defaults), Appearance (Theme and mode,
// What cards show, Chrome), Keyboard and Notifications › Where they land. Account, sign-in, sync and notification events have no local equivalent;
// Email delivery is a read-only row (nothing is sent).
function prefSwitch(pref, label, on) {
  const pressed = on ?? !!prefs[pref];
  return switchButton(`data-act="toggle-pref" data-pref="${pref}"`, label, pressed);
}
// A switch (role="switch"): its accessible name is the setting.
function switchButton(attrs, label, on) {
  return `<button type="button" class="td-switch${on ? " td-switch-on" : ""}" role="switch" aria-checked="${on}" aria-label="${esc(label)}" ${attrs}><span class="td-switch-track"><span class="td-switch-thumb"></span></span></button>`;
}
// A select reads as a word with a chevron over a hairline (the native control, restyled; the chevron is drawn beside it)
function prefSelect(id, options, value) {
  return `<span class="settings-select"><select id="${id}" data-keep="${id}">${options.map(([v, name]) => `<option value="${v}" ${value === v ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>${icon("chevron-down", 14)}</span>`;
}
function modeChoice() {
  return `<span class="choice-row" role="group" aria-label="Mode"><button type="button" class="choice" data-act="set-mode" data-value="dark" aria-pressed="${prefs.mode === "dark"}">${icon("moon", 14)}Dark</button><button type="button" class="choice" data-act="set-mode" data-value="light" aria-pressed="${prefs.mode === "light"}">${icon("sun", 14)}Light</button></span>`;
}
// sheets: Settings draws the swatches as 40px sheets with a 12px check on the picked one
function backgroundSwatches(sheets) {
  const current = backgroundOf(prefs.mode);
  return `<span class="choice-row swatches${sheets ? " is-sheets" : ""}" role="group" aria-label="Background color">${BACKGROUNDS[prefs.mode].map(([value, name, title]) => `<button type="button" class="swatch" data-act="set-background" data-value="${value}" style="--swatch:${value}" aria-pressed="${value === current}" aria-label="${esc(name)}" title="${esc(title || name)}">${sheets && value === current ? icon("check", 12) : ""}</button>`).join("")}</span>`;
}
// ===== Settings =====
// The Settings page in Minimal: a page nav (search, then the sections under "Settings") beside one column of groups; every row is
// declared in settingsModel() below, so the nav, the search across all rows and the layout follow. Account, sign-in, sync and integration
// pages have no local equivalent. State lives in ui.settings; the section is the route's ?s= (#/settings?s=labels).
const SETTINGS_SECTIONS = [["general", "General"], ["data", "Import & export"], ["labels", "Labels"], ["appearance", "Appearance"], ["keyboard", "Keyboard"], ["help", "Help"], ["notifications", "Notifications"]];
const SETTINGS_PREF_DEFAULTS = { timeZone: null, defaultDestination: "current", notifyMentions: true, notifyAssignments: true, notifyWatched: true };
const LANGUAGE_OPTIONS = [["en", "English"], ["nl", "Nederlands — later", true], ["fr", "Français — later", true], ["de", "Deutsch — later", true], ["es", "Español — later", true]];
// Preferences the rest of the app never reads but Settings stores: read through sp() so an older saved copy still has a value.
function sp(key) { return prefs[key] === undefined ? SETTINGS_PREF_DEFAULTS[key] : prefs[key]; }
function isTimeZone(zone) { try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; } }
function loadSettingsPrefs(raw) {
  if (raw.timeZone === null || (typeof raw.timeZone === "string" && isTimeZone(raw.timeZone))) prefs.timeZone = raw.timeZone;
  if (typeof raw.defaultDestination === "string") prefs.defaultDestination = raw.defaultDestination;
  Object.keys(SETTINGS_PREF_DEFAULTS).filter((k) => typeof SETTINGS_PREF_DEFAULTS[k] === "boolean").forEach((k) => { if (typeof raw[k] === "boolean") prefs[k] = raw[k]; });
}
// "Now" on the wall clock of the chosen time zone (the device's when none is picked): Today, overdue and the calendar follow it.
function nowInZone() {
  const zone = prefs && prefs.timeZone;
  if (!zone) return new Date();
  try { return new Date(new Date().toLocaleString("en-US", { timeZone: zone })); } catch { return new Date(); }
}
function deviceZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } }
function zoneOffset(zone) {
  try {
    const part = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((x) => x.type === "timeZoneName");
    return part ? part.value.replace("GMT", "UTC") : "";
  } catch { return ""; }
}
let zoneOptionList = null;
function timeZoneOptions() {
  if (!zoneOptionList) {
    let zones;
    try { zones = Intl.supportedValuesOf("timeZone"); } catch { zones = [deviceZone(), "Europe/Brussels", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Tokyo", "Australia/Sydney"]; }
    zoneOptionList = zones.map((z) => [z, `${z.replace(/_/g, " ")} (${zoneOffset(z)})`]);
  }
  return [["auto", `Automatic (${deviceZone().replace(/_/g, " ")})`], ...zoneOptionList];
}
function plural(n, noun) { return `${n} ${noun}${n === 1 ? "" : "s"}`; }
function sstate() {
  return ui.settings || (ui.settings = { q: "", labelProject: null, edit: null, merging: null, helpQ: "", expanded: null, hit: null });
}
// A select with disabled options and optgroups ({ group, options }); the pref selects above it keep prefSelect.
function settingsSelect(id, options, value, label) {
  const opt = ([v, name, off]) => `<option value="${esc(v)}"${off ? " disabled" : ""}${String(value) === String(v) ? " selected" : ""}>${esc(name)}</option>`;
  const body = options.map((o) => (o.group ? `<optgroup label="${esc(o.group)}">${o.options.map(opt).join("")}</optgroup>` : opt(o))).join("");
  return `<span class="settings-select"><select id="${id}" data-keep="${id}"${label ? ` aria-label="${esc(label)}"` : ""}>${body}</select>${icon("chevron-down", 14)}</span>`;
}
function settingsSwitch(pref, label) {
  return switchButton(`data-act="toggle-setting" data-pref="${pref}"`, label, !!sp(pref));
}
function settingsKeys(keys) {
  return `<span class="settings-keys">${keys.map((k) => (["+", "or", "then", "–"].includes(k) ? `<span class="settings-sep">${esc(k)}</span>` : `<kbd>${esc(k === "ctrl" ? MOD : k)}</kbd>`)).join("")}</span>`;
}
function srow(id, label, hint, control, extra) { return Object.assign({ id, label, hint, control }, extra); }
function orderedProjects() { return db.groups.flatMap((g) => liveProjects().filter((p) => p.groupId === g.id)); }
function settingsLabelProject() {
  const s = sstate(), projects = orderedProjects();
  return projects.find((p) => p.id === s.labelProject) || projects.find((p) => p.id === lastProjectId()) || projects[0] || null;
}
function nextLabelColor(labels) {
  const used = new Set(labels.map((l) => l.color));
  return LABEL_COLORS.find((c) => !used.has(c)) || LABEL_COLORS[labels.length % LABEL_COLORS.length];
}
function settingsGeneralGroups() {
  const projects = orderedProjects(), here = ui.route.screen === "project" ? projectById(ui.route.projectId) : projectById(lastProjectId());
  const destination = sp("defaultDestination") === "inbox" || projects.some((p) => p.id === sp("defaultDestination")) ? sp("defaultDestination") : "current";
  const destinations = [["current", here ? `Current Project — ${here.name}` : "Current Project"], ["inbox", "Inbox"], ...db.groups.map((g) => ({ group: g.name, options: projects.filter((p) => p.groupId === g.id).map((p) => [p.id, p.name]) })).filter((g) => g.options.length)];
  return [
    { id: "date", title: "Language and time", rows: [
      srow("language", "Language", "Menus, buttons and dates. Smart date recognition reads this language", settingsSelect("pref-language", LANGUAGE_OPTIONS, "en"), { forId: "pref-language" }),
      srow("timeZone", "Time zone", "Due times and “today” follow this zone", settingsSelect("pref-time-zone", timeZoneOptions(), prefs.timeZone || "auto"), { forId: "pref-time-zone", keywords: ["timezone", "utc"] }),
      srow("weekStart", "Week starts on", "First column in Week and Month views", prefSelect("pref-week-start", WEEK_START_OPTIONS, prefs.weekStart), { forId: "pref-week-start" }),
      srow("dateFormat", "Date format", "How dates appear on Items", prefSelect("pref-date-format", DATE_FORMAT_OPTIONS, prefs.dateFormat), { forId: "pref-date-format" }),
      srow("showCompleted", "Show completed Items", "Keep done Items visible instead of hiding them", prefSwitch("showCompleted", "Show completed Items")),
      srow("smartDates", "Smart date recognition", "Read “due fri” or “tomorrow” as a date while you type", prefSwitch("smartDates", "Smart date recognition")),
    ] },
    { id: "capture", title: "Capture defaults", rows: [
      srow("defaultPriority", "Default priority", "New Items start with this unless quick-add sets one", prefSelect("pref-default-priority", DEFAULT_PRIORITY_OPTIONS, prefs.defaultPriority), { forId: "pref-default-priority" }),
      srow("defaultDestination", "Default destination", "Where an Item lands when you don't pick a List", settingsSelect("pref-default-destination", destinations, destination), { forId: "pref-default-destination" }),
    ] },
  ];
}
function settingsDataGroups() {
  const used = db.items.reduce((n, i) => n + (i.attachments || []).reduce((m, a) => m + (a.kind === "file" ? (a.size || 0) : 0), 0), 0);
  const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
  const removed = archiveEntries();
  return [
    { id: "impexp", title: "Your data", heading: "Import & export", rows: [
      srow("attachmentStorage", "Attachments", `${used ? kb(used) : "0 B"} of ${kb(ATTACHMENT_TOTAL_BYTES)} used · files up to ${kb(ATTACHMENT_MAX_BYTES)} each · stored in this browser`),
      srow("importFile", "Import", "Markdown (Embridge), a Trello board, a CSV or a Todoi account JSON export. You review everything before it lands", `<button type="button" class="td-btn td-btn-quiet" data-act="open-import">Import…</button>`),
      srow("archiveTrash", "Archive and Trash", `${removed.archive.length} archived · ${removed.trash.length} in the Trash`, `<button type="button" class="td-btn td-btn-quiet" data-act="nav" data-screen="archive">Open</button>`),
    ] },
    { id: "offline", title: "Storage", heading: "This device", rows: [
      srow("storage", "Workspace", "Saved in this browser's storage, so it survives a reload. Nothing is sent anywhere", `<span class="settings-status">Local</span>`),
      srow("resetData", "Reset demo data", "Replace the workspace in this browser with the sample New Project. Appearance stays as you set it", `<button type="button" class="td-btn td-btn-danger" data-act="reset-data">Reset</button>`),
    ] },
  ];
}
function settingsLabelGroups() {
  const s = sstate(), projects = orderedProjects(), cur = settingsLabelProject();
  if (!cur) return [{ id: "lb-noproject", title: "Labels", rows: [srow("lbNoProject", "No Projects yet", "Labels belong to a Project", `<button type="button" class="td-btn td-btn-quiet" data-act="nav" data-screen="projects">Projects</button>`)] }];
  const labels = labelsOf(cur.id);
  const items = db.items.filter((i) => i.projectId === cur.id && !i.archived);
  const usage = new Map();
  for (const it of items) for (const id of it.labelIds || []) usage.set(id, (usage.get(id) || 0) + 1);
  // Items with at least one of these labels, each counted once: an Item with two labels is one labelled Item
  const known = new Set(labels.map((l) => l.id));
  const labelled = items.filter((it) => (it.labelIds || []).some((id) => known.has(id))).length;
  const editRows = (e) => [
    srow("lb-edit-name", "Name", "", `<span class="settings-control"><input type="text" data-keep="label-name" data-focus-target="label-name" value="${esc(e.name)}" maxlength="40" aria-label="Label name" autocomplete="off"></span>`),
    srow("lb-edit-color", "Label color", "", `<span class="choice-row swatches settings-colors" role="group" aria-label="Label color">${LABEL_COLORS.map((c) => `<button type="button" class="swatch" data-act="settings-label-color" data-value="${c}" style="--swatch:var(--label-${c})" aria-pressed="${e.color === c}" aria-label="${c}" title="${c}">${e.color === c ? icon("check", 11) : ""}</button>`).join("")}</span>`),
    srow("lb-edit-save", e.id ? "Save changes" : "Create label", "", `<span class="settings-control"><button type="button" class="td-btn td-btn-quiet" data-act="settings-label-cancel">Cancel</button><button type="button" class="td-btn td-btn-primary" data-act="settings-label-save" data-label-save ${e.name.trim() ? "" : "disabled"}>${e.id ? "Save" : "Create"}</button></span>`),
  ];
  const rows = [];
  for (const l of labels) {
    const others = labels.filter((x) => x.id !== l.id);
    const control = s.merging === l.id
      ? `<span class="settings-control">${settingsSelect("label-merge", [["", "Merge into…"], ...others.map((o) => [o.id, o.name])], "", `Merge ${l.name} into`)}<button type="button" class="td-btn td-btn-quiet" data-act="settings-label-merge-cancel">Cancel</button></span>`
      : `<button type="button" class="td-iconbtn" data-menu-trigger="Label" data-id="${esc(l.id)}" aria-label="Options for ${esc(l.name)}" data-tip="Options" data-focus-target="lb-menu-${esc(l.id)}">${icon("ellipsis", 16)}</button>`;
    rows.push(srow(`lb-${l.id}`, l.name, plural(usage.get(l.id) || 0, "item"), control, { swatch: `var(--label-${l.color})` }));
    if (s.edit && s.edit.id === l.id) rows.push(...editRows(s.edit));
  }
  if (s.edit && !s.edit.id) rows.push(...editRows(s.edit));
  else rows.push(srow("lb-new", "New label", "Pick a name and one of the eight colors", `<button type="button" class="td-btn td-btn-quiet" data-act="settings-label-new">New label</button>`));
  return [
    { id: "lb-project", title: "Project", rows: [
      srow("lbProject", "Project", "Labels are per Project", settingsSelect("label-project", db.groups.map((g) => ({ group: g.name, options: projects.filter((p) => p.groupId === g.id).map((p) => [p.id, p.name]) })).filter((g) => g.options.length), cur.id), { forId: "label-project" }),
      srow("lbOpen", "Open Project", `Leave settings and go to “${cur.name}”`, `<button type="button" class="td-btn td-btn-quiet" data-act="open-project" data-id="${esc(cur.id)}">Open</button>`),
    ] },
    { id: "labels", title: "Labels", sub: labels.length ? `${plural(labels.length, "label")} · ${plural(labelled, "labeled item")}` : "", empty: labels.length ? "" : `No labels in “${cur.name}” yet — add one below or with #name in quick-add.`, rows },
  ];
}
/** Settings › Appearance › Sidebar order: the sidebar's arrangement as a list with Move up / Move down (the touch twin of dragging) */
function sidebarOrderRows() {
  const groups = sidebarGroups(), top = sidebarTopIds(), rows = [];
  top.forEach((id, i) => {
    const entry = groups.find((x) => x.g.id === id);
    if (!entry) { const n = SIDEBAR_NAV.find((x) => x.id === id); rows.push({ kind: "top", id, name: n ? n.label : id, up: i > 0, down: i < top.length - 1 }); return; }
    rows.push({ kind: "top", id, name: entry.g.name, group: true, up: i > 0, down: i < top.length - 1 });
    const gi = top.filter((x) => groups.some((y) => y.g.id === x)).indexOf(id), gids = top.filter((x) => groups.some((y) => y.g.id === x));
    entry.projects.forEach((p, pi) => rows.push({ kind: "project", id: p.id, gid: id, name: p.name, up: pi > 0 || gi > 0, down: pi < entry.projects.length - 1 || gi < gids.length - 1 }));
  });
  return rows;
}
function renderSidebarOrderList() {
  const rows = sidebarOrderRows();
  return `<div class="td-sbo"><ol class="td-sbo-list" aria-label="Sidebar order">${rows.map((r) => `<li class="td-sbo-row" data-kind="${r.group ? "group" : r.kind === "project" ? "project" : "nav"}" data-sb-id="${esc(r.id)}" data-sb-gid="${esc(r.gid || "")}"><span class="td-sbo-grip" aria-hidden="true">${icon("grip-vertical", 16)}</span><span class="td-sbo-name">${esc(r.name)}</span><span class="td-sbo-moves">${[["up", "arrow-up"], ["down", "arrow-down"]].map(([d, ic]) => `<button type="button" class="td-iconbtn td-sbo-move" data-act="sbo-move" data-dir="${d}" data-sb-kind="${r.kind}" data-sb-id="${esc(r.id)}" data-sb-gid="${esc(r.gid || "")}" data-focus-target="sbo-${d}-${esc(r.id)}" aria-label="Move ${esc(r.name)} ${d}"${r[d] ? "" : ' aria-disabled="true"'}>${icon(ic, 16)}</button>`).join("")}</span></li>`).join("")}</ol><span class="sr-only" role="status"></span></div>`;
}
function settingsAppearanceGroups() {
  return [
    { id: "theme", title: "Theme and colors", rows: [
      srow("apTheme", "Theme", "Minimal is the ledger: type, hairlines and ink. It is the only theme", '<span class="settings-value">Minimal</span>'),
      srow("apMode", "Mode", "Dark or light inside the theme", modeChoice()),
      srow("apBackground", "Background", "The canvas behind Lists and cards", backgroundSwatches(true)),
    ] },
    { id: "display", title: "What cards show", rows: [
      srow("apIds", "Show Item IDs", "The mono key on cards and rows", prefSwitch("showIds", "Show Item IDs")),
      srow("apLabels", "Show labels", "Label chips on cards and rows", prefSwitch("showLabels", "Show labels")),
      srow("apStatus", "Status on cards", "When the Status chip appears on a card", prefSelect("pref-status-display", STATUS_DISPLAY_OPTIONS, prefs.statusDisplay), { forId: "pref-status-display" }),
      srow("apCheckedMove", "Checked Items move to Done", "A Project setting. Set it per Project on the Projects page", `<button type="button" class="td-btn td-btn-quiet" data-act="open-checked-move">Projects</button>`),
    ] },
    { id: "sidebarOrder", title: "Sidebar order", rows: [
      srow("apSidebarOrder", "Groups, Projects and pages", "Drag a row by its handle or use the arrows; the sidebar follows. A Project moved to another group gets its Item keys", '<button type="button" class="td-btn td-btn-quiet" data-act="reset-sidebar-order">Reset</button>', { body: renderSidebarOrderList() }),
    ] },
    { id: "chrome", title: "Chrome", rows: [
      srow("apSidebar", "Sidebar on left side", "The rail docks right by default", switchButton(`data-act="set-side" data-value="${prefs.sidebarLeft ? "right" : "left"}"`, "Sidebar on left side", prefs.sidebarLeft)),
      srow("apHints", "Suggest shortcuts", "A quiet nudge after pointer actions a key could have done", prefSwitch("suggestShortcuts", "Suggest shortcuts")),
      srow("apReset", "Reset appearance", "Minimal theme, light mode, white background, sidebar on the right, Item IDs and labels shown", '<button type="button" class="td-btn td-btn-quiet" data-act="reset-appearance">Reset</button>'),
    ] },
  ];
}
// Settings › Keyboard lists what this page binds, in sections; the ? dialog (renderHelp) lists the same keys flat.
// The same list as the ? dialog (HELP_SECTIONS).
function shortcutSections() { return HELP_SECTIONS; }
function settingsKeyboardGroups() {
  // Minimal hides the page crumb that would say which platform the keys are shown for: no note over the first group.
  return shortcutSections().map(([title, rows], i) => ({ id: `sc${i}`, title, rows: rows.map(([keys, label], j) => srow(`sc${i}-${j}`, label, "", settingsKeys(keys), { keywords: keys })) }));
}
const HELP_TOPICS = [
  ["h-add", "Add Items fast", "Quick-add and its inline syntax", "Press N to open quick-add in the List you're in. Type #label @name !high due fri >List and the properties land on the new Item. Enter adds the Item and keeps the field open for the next one."],
  ["h-move", "Move Items", "Drag, or move with the keyboard", "Drag an Item within or across Lists, or press Ctrl + arrows to move the focused Item. Move to in an Item's options, and Move up and Move down, do the same without dragging. Cross-list moves show a toast with Undo."],
  ["h-status", "Lists and statuses", "How a List can set an Item's Status", "A List can carry a Status role, set in the List's ⋯ menu. With the Project's list link to Status on, Items created in or moved into that List take its Status, and moving the Item is how you change it. Changing a role never rewrites Items silently — you're asked whether to apply it to existing Items."],
  ["h-views", "Saved views", "Keep a filter and sort as a tab", "When a filter or sort is active, Save view keeps it as a tab under the toolbar. A saved view keeps filters, sorting and grouping. The URL mirrors the view, so a copied link reproduces it."],
  ["h-select", "Select several Items", "Bulk actions with one undo", "Press S on the focused Item, ctrl + click Items, shift + click for a range, or Ctrl + A for the whole List. The bar at the bottom applies Move, Priority, Label, Assign, Done or Delete to the selection with one undo."],
  ["h-keys", "Item keys", "Short references like PRO-1", "Every Item has a short key. Hover a key on a card to copy it and paste it into commits or chat. Search and the command palette (Ctrl + K) find Items by key."],
  ["h-undo", "Undo", "Deletions, moves and bulk actions", "Anything undoable shows a toast at the bottom. Press Z or Ctrl + Z to undo it — also after the toast is gone, up to 10 steps back until you leave the page. Each undo confirms with its own toast; there is no redo."],
  ["h-export", "Export to PDF or CSV", "A view or the whole Project", "Share › Export view… writes what you see — filters and sort applied — as a CSV file, or opens Print / Save as PDF. Share › Export Project… does the same for the whole Project, hidden Lists included."],
];
function settingsHelpGroups() {
  const s = sstate(), q = s.helpQ.trim().toLowerCase();
  const topics = q ? HELP_TOPICS.filter((t) => t.slice(1).join(" ").toLowerCase().includes(q)) : HELP_TOPICS;
  return [
    { id: "help-reference", title: "Reference", rows: [
      srow("docs", "Docs", "Guides for every part of todoi, in one place", `<button type="button" class="td-btn td-btn-quiet" data-act="open-docs">Open</button>`),
      srow("howItWorks", "How todoi works", "The basics on one page", `<button type="button" class="td-btn td-btn-quiet" data-act="open-docs" data-doc="how-todoi-works">Open</button>`),
      srow("shortcuts", "Keyboard shortcuts", "The full map, also behind ? anywhere in the app", `<button type="button" class="td-btn td-btn-quiet" data-act="settings-section" data-section="keyboard">Open</button>`),
    ] },
    { id: "help-topics", title: "Topics", rows: [
      srow("helpSearch", "Search help", q ? `${plural(topics.length, "topic")} match` : "Type to filter the topics below", `<span class="td-field-wrap">${icon("search", 16)}<input type="search" data-keep="settings-help-q" value="${esc(s.helpQ)}" placeholder="Search" aria-label="Search help" autocomplete="off"></span>`),
      ...topics.map(([id, label, hint, body]) => srow(id, label, hint, `<button type="button" class="td-iconbtn" data-act="settings-topic" data-id="${id}" aria-expanded="${s.expanded === id}" aria-label="${s.expanded === id ? "Collapse" : "Expand"} ${esc(label)}">${icon("chevron-down", 16)}</button>`, { bodyText: body, body: s.expanded === id ? esc(body) : "" })),
    ] },
  ];
}
function settingsNotificationGroups() {
  return [
    { id: "nt-where", title: "Where they land", rows: [
      srow("ntInbox", "Inbox", "Items you capture without a Project wait here. Nothing is sent or received", '<button type="button" class="td-btn td-btn-quiet" data-act="nav" data-screen="inbox">Open Inbox</button>'),
    ] },
    { id: "nt-events", title: "Events", rows: [
      srow("notifyMentions", "Mentions", "When someone @mentions you in a Comment", settingsSwitch("notifyMentions", "Mentions")),
      srow("notifyAssignments", "Assignments", "When an Item is assigned to you", settingsSwitch("notifyAssignments", "Assignments")),
      srow("notifyWatched", "Watched Items", "New Comments on Items you watch (Watch is in the Item's side panel)", settingsSwitch("notifyWatched", "Watched Items")),
      srow("notifyNews", "todoi news", "todoi doesn't send release news yet", '<span class="settings-value">Not sent yet</span>'),
      srow("notifyEmail", "Email", "No email or notifications are sent", '<span class="settings-value">Not sent</span>'),
    ] },
  ];
}
function settingsModel() {
  const groups = { general: settingsGeneralGroups, data: settingsDataGroups, labels: settingsLabelGroups, appearance: settingsAppearanceGroups, keyboard: settingsKeyboardGroups, help: settingsHelpGroups, notifications: settingsNotificationGroups };
  return SETTINGS_SECTIONS.map(([id, label]) => ({ id, label, groups: groups[id]() }));
}
function settingsRowText(r) { return [r.label, r.hint || "", r.bodyText || "", ...(r.keywords || [])].join(" ").toLowerCase(); }
// The first match of a Settings search, underlined: `q` is the trimmed, lower-cased query.
function markText(text, q) {
  const i = q ? String(text).toLowerCase().indexOf(q) : -1;
  return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<mark class="td-mark">${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
}
function settingsRowHtml(r, hit, q) {
  // A label with a mark is wrapped in one span: the row's text column is a flex box, which would split the text around the mark into items.
  const label = r.forId ? `<label for="${r.forId}">${markText(r.label, q)}</label>` : q ? `<span>${markText(r.label, q)}</span>` : esc(r.label);
  const bar = r.swatch ? `<i class="settings-bar" style="--c:${r.swatch}"></i>` : "";
  const head = bar ? `<span class="settings-label">${bar}${label}</span>` : label;
  return `<div class="settings-row" data-row="${esc(r.id)}"${hit === r.id ? ' data-hit="true"' : ""}><span>${head}${r.hint ? `<small class="settings-hint${bar ? " has-bar" : ""}">${markText(r.hint, q)}</small>` : ""}</span>${r.control || ""}</div>${r.body ? `<div class="td-settings-body">${r.body}</div>` : ""}`;
}
function settingsGroupHtml(g, hit, crumb, q) {
  const tail = crumb ? `<button type="button" class="td-settings-crumbbtn" data-act="settings-open-result" data-section="${esc(crumb.section)}" data-row="${esc(crumb.row)}" aria-label="Open ${esc(crumb.label)}">${esc(crumb.label)} ${icon("arrow-right", 12)}</button>` : g.sub ? `<span class="settings-sub">${esc(g.sub)}</span>` : "";
  return `<section class="settings-block" aria-labelledby="set-g-${esc(g.id)}"><h3 class="settings-group" aria-level="2" id="set-g-${esc(g.id)}"><span>${markText(g.title, q)}</span>${tail}</h3>${g.note ? `<p class="td-settings-note">${esc(g.note)}</p>` : ""}${!g.rows.length || (g.empty && !g.rows.some((r) => r.id !== "lb-new")) ? `<p class="td-settings-note">${esc(g.empty || "")}</p>` : ""}${g.rows.map((r) => settingsRowHtml(r, hit, q)).join("")}</section>`;
}
function renderSettings() {
  const s = sstate(), model = settingsModel();
  const sec = model.find((x) => x.id === ui.route.section) || model[0];
  const query = s.q.trim().toLowerCase();
  const results = query ? model.flatMap((x) => x.groups.map((g) => ({ sec: x, group: { ...g, rows: g.rows.filter((r) => (settingsRowText(r) + " " + g.title.toLowerCase() + " " + (g.heading || "").toLowerCase() + " " + x.label.toLowerCase()).includes(query)) } })).filter((r) => r.group.rows.length)) : null;
  const total = results ? results.reduce((n, r) => n + r.group.rows.length, 0) : 0;
  const matched = results ? `${plural(total, "setting")} match “${s.q.trim()}”` : "";
  const nav = `<nav class="td-settings-nav" aria-label="Settings pages">
      <div class="td-settings-search" role="search">${icon("search", 16)}<input type="search" data-keep="settings-search" aria-label="Search settings" placeholder="Search settings" value="${esc(s.q)}" autocomplete="off">${s.q ? `<button type="button" class="td-settings-clear" data-act="settings-clear-search" aria-label="Clear search">${icon("x", 16)}</button>` : ""}</div>
      <div class="td-settings-navlist"><div class="td-settings-navpage"><div class="td-settings-navhead">Settings</div>${model.map((x) => `<button type="button" class="td-settings-navrow" data-act="settings-section" data-section="${x.id}" aria-current="${!query && x.id === sec.id ? "true" : "false"}"><span>${esc(x.label)}</span></button>`).join("")}</div></div>
    </nav>`;
  let main;
  if (results) {
    // The count line is the status paragraph above (Minimal hides the crumb that repeats it); the cards follow the title.
    main = `<h1 class="td-table-title">Search</h1>`
      + (results.length ? results.map((r) => settingsGroupHtml({ ...r.group, sub: "" }, null, { section: r.sec.id, row: r.group.rows[0].id, label: `Settings › ${r.sec.label}` }, query)).join("") : `<div class="td-settings-empty">No settings match “${esc(s.q.trim())}”</div>`);
  } else {
    main = `<h1 class="td-table-title">${esc(sec.label)}</h1>` + sec.groups.map((g) => `${g.heading ? `<div class="td-settings-subsection"><h2>${esc(g.heading)}</h2>${g.headingNote ? `<p>${esc(g.headingNote)}</p>` : ""}</div>` : ""}${settingsGroupHtml(g, s.hit)}`).join("");
  }
  return `<div class="td-table-page td-table-ledger" data-scroll="settings"><div class="td-table-inner td-settings-inner">${nav}<div class="td-settings-main"><p class="sr-only" role="status">${esc(matched && `${matched}${results.length ? ". Enter opens the first result" : ""}`)}</p>${main}</div></div></div>`;
}
function openSettingsSection(section, rowId) {
  const s = sstate();
  s.q = "";
  s.hit = rowId || null;
  go({ screen: "settings", projectId: null, view: null, itemId: null, section });
  if (rowId) {
    const row = document.querySelector(`[data-row="${CSS.escape(rowId)}"]`);
    if (row) row.scrollIntoView({ block: "center", behavior: "smooth" });
    setTimeout(() => { if (s.hit === rowId) s.hit = null; }, 1700);
  }
}
function saveSettingsLabel() {
  const s = sstate(), e = s.edit, project = settingsLabelProject();
  if (!e || !project || !e.name.trim()) return;
  const name = e.name.trim();
  if (labelsOf(project.id).some((l) => l.id !== e.id && l.name.toLowerCase() === name.toLowerCase())) { showToast(`There is already a label named ${quote(name)} in ${quote(project.name)}`); render(); return; }
  s.edit = null;
  autofocus = e.id ? `lb-menu-${e.id}` : null;
  if (e.id) commit(() => { const l = db.labels.find((x) => x.id === e.id); if (l) { l.name = name; l.color = e.color; } }, `Changed the label ${name}`);
  else commit(() => { db.labels.push({ id: uid("lb"), projectId: project.id, name, color: e.color }); }, `Created the label ${name}`);
}
function removeSettingsLabel(l, n) {
  commit(() => {
    db.labels = db.labels.filter((x) => x.id !== l.id);
    for (const row of allRows("items")) if (row.labelIds) row.labelIds = row.labelIds.filter((id) => id !== l.id);
    for (const e of db.trash) if (e.kind === "project") e.labels = (e.labels || []).filter((x) => x.id !== l.id);
  }, `Deleted the label ${l.name}${n ? ` — removed from ${plural(n, "item")}` : ""}`);
}
function mergeSettingsLabel(from, into) {
  let moved = 0;
  commit(() => {
    for (const row of allRows("items")) {
      if (!row.labelIds || !row.labelIds.includes(from.id)) continue;
      if (!row.labelIds.includes(into.id)) { row.labelIds.push(into.id); moved++; }
      row.labelIds = row.labelIds.filter((id) => id !== from.id);
    }
    db.labels = db.labels.filter((x) => x.id !== from.id);
  }, `Merged the label ${from.name} into ${into.name} — ${plural(moved, "item")} relabeled`);
}
function labelOptionsMenu(id) {
  const l = db.labels.find((x) => x.id === id);
  if (!l) return "";
  const alone = labelsOf(l.projectId).length < 2;
  return menuItem("settings-label-edit", "Name and color", "pencil", { attrs: `data-id="${esc(l.id)}"` })
    + menuItem("settings-label-merge", "Merge into…", "merge", { attrs: `data-id="${esc(l.id)}"${alone ? " disabled" : ""}` })
    + `<div class="menu-sep"></div>`
    + menuItem("settings-label-delete", "Delete", "trash", { danger: true, attrs: `data-id="${esc(l.id)}"` });
}
// Create › Item follows Settings › General › Default destination: the Project on screen (else the last one open), the Inbox, or a chosen Project.
function createItemAtDestination() {
  const dest = sp("defaultDestination");
  const current = ui.route.screen === "project" ? ui.route.projectId : lastProjectId();
  const wanted = dest === "inbox" ? null : dest === "current" ? current : dest;
  const project = wanted && liveProjects().find((p) => p.id === wanted);
  const list = project && listsOf(project.id)[0];
  if (!list) { ui.capture = true; autofocus = "inbox"; go({ screen: "inbox", projectId: null, view: null, itemId: null }); return; }
  if (ui.route.screen !== "project" || ui.route.projectId !== project.id) go({ screen: "project", projectId: project.id, view: ui.lastView, itemId: null });
  ui.composer = { listId: list.id, text: "", top: ui.route.view === "list" };
  autofocus = "composer";
  render();
}
// Settings clicks; true when handled.
function settingsAction(name, el) {
  const s = sstate();
  if (name === "settings-section") { openSettingsSection(el.dataset.section); return true; }
  if (name === "settings-open-result") { openSettingsSection(el.dataset.section, el.dataset.row); return true; }
  if (name === "settings-clear-search") { s.q = ""; autofocus = null; render(); document.querySelector('[data-keep="settings-search"]')?.focus(); return true; }
  if (name === "toggle-setting") { const key = el.dataset.pref; if (key in SETTINGS_PREF_DEFAULTS && typeof SETTINGS_PREF_DEFAULTS[key] === "boolean") prefs[key] = !sp(key); applyPrefs(); render(); return true; }
  if (name === "settings-topic") { s.expanded = s.expanded === el.dataset.id ? null : el.dataset.id; autofocus = null; render(); return true; }
  if (name === "open-docs") { go({ screen: "docs", projectId: null, view: null, itemId: null, doc: el.dataset.doc || null }); return true; }
  if (name === "settings-label-new") { s.edit = { id: null, name: "", color: nextLabelColor(labelsOf((settingsLabelProject() || {}).id)) }; s.merging = null; autofocus = "label-name"; render(); return true; }
  if (name === "settings-label-edit") { const l = db.labels.find((x) => x.id === el.dataset.id); ui.menu = null; if (l) { s.edit = { id: l.id, name: l.name, color: l.color }; s.merging = null; autofocus = "label-name"; } render(); return true; }
  if (name === "settings-label-merge") { ui.menu = null; s.merging = el.dataset.id; s.edit = null; autofocus = "label-merge"; render(); return true; }
  if (name === "settings-label-merge-cancel") { s.merging = null; render(); return true; }
  if (name === "settings-label-cancel") { s.edit = null; render(); return true; }
  if (name === "settings-label-color") { if (s.edit && LABEL_COLORS.includes(el.dataset.value)) s.edit.color = el.dataset.value; render(); return true; }
  if (name === "settings-label-save") { saveSettingsLabel(); return true; }
  if (name === "settings-label-delete") {
    const l = db.labels.find((x) => x.id === el.dataset.id);
    ui.menu = null;
    if (!l) { render(); return true; }
    const n = db.items.filter((i) => (i.labelIds || []).includes(l.id)).length;
    if (!n) removeSettingsLabel(l, 0);
    else ask({ title: `Delete the label ${quote(l.name)}?`, body: `It's on ${plural(n, "item")}, and comes off ${n === 1 ? "it" : "them"}. Undo puts it back.`, yes: "Delete label", danger: true, run() { removeSettingsLabel(l, n); } });
    return true;
  }
  return archiveAction(name, el) || inboxAction(name, el);
}
// Settings selects, from the document's change handler; true when handled.
function settingsChange(el) {
  const key = el.dataset && el.dataset.keep, s = sstate();
  if (key === "pref-language") { return true; }
  if (key === "archive-project") { astate().project = el.value || null; render(); return true; }
  if (key === "pref-time-zone") { prefs.timeZone = el.value === "auto" ? null : el.value; applyPrefs(); render(); return true; }
  if (key === "pref-default-destination") { prefs.defaultDestination = el.value; applyPrefs(); render(); return true; }
  if (key === "label-project") { s.labelProject = el.value; s.edit = null; s.merging = null; render(); return true; }
  if (key === "label-merge" && s.merging) {
    const from = db.labels.find((x) => x.id === s.merging), into = db.labels.find((x) => x.id === el.value);
    s.merging = null;
    if (from && into) mergeSettingsLabel(from, into); else render();
    return true;
  }
  return false;
}
// Settings text fields, from the document's input handler; true when handled.
function settingsInput(el, key) {
  const s = sstate();
  if (key === "settings-search") { s.q = el.value; render(); return true; }
  if (key === "settings-help-q") { s.helpQ = el.value; render(); return true; }
  if (key === "archive-q") { astate().q = el.value; render(); return true; }
  if (key === "label-name" && s.edit) { s.edit.name = el.value; const save = document.querySelector("[data-label-save]"); if (save) save.disabled = !el.value.trim(); return true; }
  return false;
}
// Settings keys, from the document's keydown handler; true when handled: Enter saves and Escape cancels the label editor, Escape clears the search.
function settingsKey(e) {
  const t = e.target, key = t && t.dataset && t.dataset.keep, s = sstate();
  if (e.key === "Escape" && ui.route.screen === "archive" && !ui.menu && (astate().confirm || astate().emptyConfirm)) {
    e.preventDefault();
    const id = astate().confirm;
    astate().confirm = null; astate().emptyConfirm = false;
    autofocus = id ? `archive-${id}` : "archive-tab";
    render();
    return true;
  }
  if (key === "label-name" && s.edit) {
    if (e.isComposing) return false;
    if (e.key === "Enter") { e.preventDefault(); saveSettingsLabel(); return true; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); s.edit = null; autofocus = null; render(); return true; }
  }
  if (key === "settings-search") {
    if (e.key === "Escape" && s.q) { e.preventDefault(); s.q = ""; render(); return true; }
    if (e.key === "Enter" && s.q.trim()) {
      e.preventDefault();
      const query = s.q.trim().toLowerCase();
      const first = settingsModel().flatMap((x) => x.groups.map((g) => ({ x, g, rows: g.rows.filter((r) => (settingsRowText(r) + " " + g.title.toLowerCase() + " " + (g.heading || "").toLowerCase() + " " + x.label.toLowerCase()).includes(query)) }))).find((r) => r.rows.length);
      if (first) openSettingsSection(first.x.id, first.rows[0].id);
      return true;
    }
  }
  if (key === "archive-q" && e.key === "Escape" && astate().q) { e.preventDefault(); astate().q = ""; render(); return true; }
  if (key === "label-merge" && s.merging && e.key === "Escape") { e.preventDefault(); s.merging = null; render(); return true; }
  return false;
}
function readRouteW7(parts, query) {
  const params = new URLSearchParams(query || "");
  if (parts[0] === "settings") { const s = params.get("s"); return { screen: "settings", projectId: null, view: null, itemId: null, section: SETTINGS_SECTIONS.some(([id]) => id === s) ? s : "general" }; }
  if (parts[0] === "archive") { ui.archiveTab = params.get("tab") === "trash" ? "trash" : "archive"; return { screen: "archive", projectId: null, view: null, itemId: null, tab: ui.archiveTab === "trash" ? "trash" : undefined }; }
  if (parts[0] === "docs") return { screen: "docs", projectId: null, view: null, itemId: null, doc: DOC_ARTICLES.some((d) => d.id === parts[1]) ? parts[1] : null };
  return null;
}
function hashForW7(r) {
  if (r.screen === "settings") return r.section && r.section !== "general" ? `#/settings?s=${r.section}` : "#/settings";
  if (r.screen === "archive") return r.tab === "trash" ? "#/archive?tab=trash" : "#/archive";
  if (r.screen === "docs") return r.doc ? `#/docs/${r.doc}` : "#/docs";
  return null;
}
// ===== Docs =====
// Docs, written offline: articles on what this app can do, as one in-app screen
// (#/docs, #/docs/<article>). Static text: nothing is fetched.
const DOC_TOPICS = ["Basics", "Your data"];
const DOC_ARTICLES = [
  { id: "how-todoi-works", topic: "Basics", title: "How todoi works", description: "Projects, views, Items, search and your data.", next: "quick-add", body: `
    <h2>Project groups, Projects, Lists, Items</h2>
    <p>A <strong>Project group</strong> holds Projects. A <strong>Project</strong> holds Lists, and a <strong>List</strong> holds Items. Every Item has a short key such as <code>PRO-1</code>. Items you capture without a Project land in your <a href="#/docs/inbox"><strong>Inbox</strong></a>.</p>
    <h2>Views</h2>
    <p>A Project shows as a <strong>List</strong>, a <strong>Board</strong> or a <strong>Calendar</strong>. Filters and sorts can be kept as a saved view. The URL keeps all of it, so a copied link opens what you see. More in <a href="#/docs/views-and-filters">Views, filters and saved views</a>.</p>
    <h2>Add and edit Items</h2>
    <ul>
      <li>Press <kbd>N</kbd> to add an Item. Type <code>#label @name !high due fri &gt;Doing</code> in the title to set those properties as you add it: see <a href="#/docs/quick-add">Quick add</a>.</li>
      <li>Click an Item, or press <kbd>Enter</kbd>, to open it: description, Subitems, Comments, attachments and dates.</li>
      <li>Attach files and links in the open Item. The first image becomes the Item's cover, unless it has one already: see <a href="#/docs/attachments-and-covers">Attachments and covers</a>.</li>
      <li>Sort Items with <a href="#/docs/labels">Labels</a>, which belong to their Project.</li>
      <li>On the focused Item: <kbd>E</kbd> renames, <kbd>D</kbd> marks done, <kbd>1</kbd>–<kbd>4</kbd> sets the priority, <kbd>⌫</kbd> deletes. Drag Items, or move them with <kbd>Ctrl</kbd> or <kbd>⌘</kbd> + arrows.</li>
      <li><kbd>Z</kbd> undoes the last change, up to 10 steps back. Deleted Items wait in the <a href="#/docs/undo-archive-trash">Trash</a> for 90 days.</li>
    </ul>
    <h2>Find things</h2>
    <p><kbd>/</kbd> searches, <kbd>Ctrl</kbd> or <kbd>⌘</kbd> + <kbd>K</kbd> opens the command palette (it finds Items by key too, and <code>&gt;</code> lists every command), and <kbd>?</kbd> shows <a href="#/docs/keyboard-shortcuts">every shortcut</a>.</p>
    <h2>Your data</h2>
    <p>Export a view or a whole Project as PDF or CSV from the Project's Share menu. Import Markdown, a Trello board or a CSV from the Share menu or Settings. See <a href="#/docs/import-and-export">Import and export</a>.</p>
    <p>There are no accounts: everything is saved in this browser.</p>` },
  { id: "quick-add", topic: "Basics", title: "Quick add", description: "Set an Item’s label, assignee, priority, due date and List while you type its title.", next: "views-and-filters", body: `
    <p>For example:</p>
    <pre>Send the invoice #finance @maya !high due fri &gt;Doing</pre>
    <p>This adds <strong>Send the invoice</strong> with the label finance, assigned to Maya, at High priority, due on Friday, in the Doing List.</p>
    <h2>Add an Item</h2>
    <ol>
      <li>In a Project's List view, or in the Inbox, press <kbd>N</kbd> or click <strong>Add an Item</strong>.</li>
      <li>Type the title, with any of the shorthand below.</li>
      <li>Press <kbd>Enter</kbd>. The field stays open for your next Item. <kbd>Esc</kbd> closes it without adding.</li>
    </ol>
    <h2>Shorthand</h2>
    <table class="docs-table"><thead><tr><th>You type</th><th>It sets</th><th>Example</th></tr></thead><tbody>
      <tr><td><code>#label</code></td><td>Label</td><td><code>#finance</code></td></tr>
      <tr><td><code>@name</code></td><td>Assignee</td><td><code>@maya</code></td></tr>
      <tr><td><code>!priority</code></td><td>Priority</td><td><code>!urgent</code> <code>!high</code> <code>!medium</code> <code>!low</code>, or <code>!1</code> to <code>!4</code></td></tr>
      <tr><td><code>due</code> and a date</td><td>Due date</td><td><code>due fri</code></td></tr>
      <tr><td><code>&gt;List</code></td><td>List</td><td><code>&gt;Doing</code></td></tr>
    </tbody></table>
    <h3>Good to know</h3>
    <ul>
      <li>Put a space before each shorthand, or start the title with it. Any order works.</li>
      <li><code>#label</code> picks a label the Project has. A name it doesn't have yet makes a new <a href="#/docs/labels">label</a>.</li>
      <li>First letters are enough: <code>@ma</code> finds Maya, <code>&gt;doi</code> finds Doing.</li>
      <li>A priority, date or List that todoi can't read stays in the title.</li>
    </ul>
    <h2>Dates</h2>
    <p>Write <code>due</code> or <code>by</code>, then the date: <code>due today</code>, <code>due tomorrow</code>, <code>due fri</code>, <code>due 12 sep</code> or <code>due 2027-03-01</code>. To keep words like <code>due fri</code> in your titles, turn off <strong>Smart date recognition</strong> in Settings › General.</p>
    <h2>Defaults</h2>
    <ul>
      <li>An Item without a typed priority takes the <strong>Default priority</strong> from Settings › General.</li>
      <li>In the <a href="#/docs/inbox">Inbox</a>, quick add reads priority and due date. Labels, assignees and Lists belong to a Project, so set them once the Item is in one.</li>
      <li><strong>New Item</strong> in the top bar's <strong>+</strong> menu opens the field in the <strong>Default destination</strong> from Settings › General: the current Project, the Inbox or a Project you pick.</li>
    </ul>` },
  { id: "views-and-filters", topic: "Basics", title: "Views, filters and saved views", description: "See a Project as a List, a Board or a Calendar, narrow it down, and keep the result for next time.", next: "attachments-and-covers", body: `
    <p>A Project opens as a List (Lists as sections, Items as rows) or as a Board (Lists as columns, Items as cards). The List, Board and Calendar buttons in the toolbar switch between them (the Calendar is described below), and the choice is kept for that Project in this browser; a Project's settings can set which one it opens in. Filters narrow it down, sort puts it in order, and a saved view keeps that setup for next time.</p>
    <p>On a Board, drag a card to another column or press <kbd>G</kbd> then <kbd>B</kbd> for the Board and <kbd>G</kbd> then <kbd>L</kbd> for the List (<kbd>G</kbd> then <kbd>C</kbd> opens the Calendar). A column's header drags to reorder the Lists. Grouping and Row dividers belong to the List view.</p>
    <p>On a phone-sized window, <strong>Appearance</strong>, <strong>Members</strong> and <strong>Share</strong> fold into a <strong>⋯</strong> menu, and Filter and Sort stay in the toolbar.</p>
    <h2>Calendar</h2>
    <p>The Calendar puts Items on their due date. An Item with a start and a due date is a bar across those days. Pick <strong>Day</strong>, <strong>Week</strong>, <strong>Month</strong> or <strong>Year</strong>, step with the arrows (<kbd>PageUp</kbd> and <kbd>PageDown</kbd>), or jump with <strong>Today</strong>. Today, the weekday columns and the dates follow the time zone, Week starts on and Date format in Settings.</p>
    <p>Drag an Item to another day to reschedule it (one Undo step); a bar keeps its length. <strong>No date</strong> lists the open Items without a due date: drag one onto a day to set it, or drag an Item there to clear its date. Double-click a day, or use its <strong>+</strong>, to add an Item on it. Each Project remembers its view and period. Export view writes the dated Items of the period you see.</p>
    <h2>Filter</h2>
    <ol><li>Press <kbd>F</kbd>, or click <strong>Filter</strong>.</li><li>Tick the values you want to see.</li></ol>
    <p>Two values of the same kind widen the result: High or Urgent. Values of different kinds narrow it: High and assigned to Maya. Under <strong>Relations</strong>, <strong>Blocked</strong> shows the Items that wait on another one. To clear the filters, press <kbd>X</kbd>, or click <strong>Clear all</strong> in the menu.</p>
    <p>The <strong>Filter by</strong> row under the toolbar shows the active filters first. <strong>Hide filters</strong> at its end folds the row away and leaves the filters on.</p>
    <p>Missing an Item? A List whose Items are all filtered out says so, such as <strong>3 items hidden by the filter</strong>. Clear the filters, or turn on <strong>Show completed Items</strong> in Settings › General.</p>
    <h2>Sort and group</h2>
    <p>Press <kbd>O</kbd>, or click <strong>Sort</strong>. Pick the active option again to reverse it.</p>
    <table class="docs-table"><thead><tr><th>Section</th><th>Options</th></tr></thead><tbody>
      <tr><td>Sort Lists</td><td>Name, Item count</td></tr>
      <tr><td>Sort Items</td><td>Priority, Due date, Created date, Updated date, Title, Assignee, Status</td></tr>
      <tr><td>Group Items by</td><td>Status, Priority, Assignee, Label, Due</td></tr>
    </tbody></table>
    <p><strong>Reset sorting</strong> in the menu turns every sort off.</p>
    <h2>Save a view</h2>
    <ol><li>Set the filters, sort and grouping you want to keep.</li><li>Press <kbd>Ctrl</kbd>&nbsp;+&nbsp;<kbd>S</kbd> (<kbd>⌘</kbd>&nbsp;+&nbsp;<kbd>S</kbd> on a Mac), or click <strong>Views</strong> above the Project, then <strong>Save view</strong>, and name it.</li></ol>
    <p>Click <strong>Views</strong> to show your saved views as tabs, after <strong>All Items</strong>. Step through them with <kbd>V</kbd> and <kbd>Shift</kbd>&nbsp;+&nbsp;<kbd>V</kbd>. <strong>Hide views</strong> at the end of the row folds it away.</p>
    <p>No saved views yet? The row shows a muted <strong>Save view</strong>, with the hint <strong>Filter or sort first</strong>. Set a filter or a sort, and it saves them.</p>
    <p>Saved views belong to a Project. A tab's <strong>⋯</strong> menu copies the view's link, renames it and deletes it. After you change the filters of the open view, the menu can also update the view. A saved view keeps filters, sort and grouping.</p>
    <h2>Share what you see</h2>
    <p>The page's address (URL) keeps the filters, sort, grouping and the open Item. A copied link opens that state in the same browser.</p>` },
  { id: "attachments-and-covers", topic: "Basics", title: "Attachments and covers", description: "Attach files and links to an Item, look at its images, and give it a cover.", next: "labels", body: `
    <p>An Item can hold files and links: a brief, a screenshot, a contract. Images preview in todoi, and one of them can be the Item's cover. Files are stored in this browser. Nothing is uploaded.</p>
    <h2>Attach a file or a link</h2>
    <ol>
      <li>Open the Item and click <strong>Attachment</strong> in its side panel, or <strong>Add</strong> beside <strong>Attachments</strong>.</li>
      <li>Click <strong>Choose a file…</strong> and choose one or more files. Or type a link that starts with <code>http://</code> or <code>https://</code>, add a title if you like, and click <strong>Add link</strong>.</li>
    </ol>
    <p>A file that is too large is refused, and the Attachments section says why. Rows show a paperclip with the number of attachments.</p>
    <h2>What you can attach</h2>
    <table class="docs-table"><thead><tr><th>Attachment</th><th>What todoi does</th></tr></thead><tbody>
      <tr><td>PNG, JPEG, GIF or WebP image</td><td>Shows a thumbnail, opens in the viewer and can be a cover</td></tr>
      <tr><td>Any other file, such as a PDF, a spreadsheet or an SVG</td><td>Shows as a file, and downloads</td></tr>
      <tr><td>A link</td><td>Opens in a new tab</td></tr>
    </tbody></table>
    <h2>Limits</h2>
    <table class="docs-table"><thead><tr><th></th><th>Limit</th></tr></thead><tbody>
      <tr><td>Each file</td><td>256 KB</td></tr>
      <tr><td>All files in this workspace</td><td>1 MB</td></tr>
    </tbody></table>
    <p>Files on Items that wait in the Trash count too. Settings › Import &amp; export shows how much is used, beside <strong>Attachments</strong>. Out of room? Delete a file, empty the Trash, or add a link instead.</p>
    <h2>Look at, rename or delete</h2>
    <ul>
      <li>Click an image's thumbnail to open the viewer. <kbd>←</kbd> and <kbd>→</kbd> step through the Item's images, and <kbd>Esc</kbd> closes the viewer.</li>
      <li>A file's <strong>⋯</strong> menu has <strong>Download</strong>, <strong>Make cover</strong> or <strong>Remove cover</strong> (images only), <strong>Rename</strong> and <strong>Delete</strong>. A link's has <strong>Open link</strong>, <strong>Rename</strong> and <strong>Delete</strong>.</li>
    </ul>
    <p><strong>Delete</strong> asks first, in the row. A deleted attachment doesn't go to the <a href="#/docs/undo-archive-trash">Trash</a>: click <strong>Undo</strong> in the message that follows to get it back.</p>
    <h2>Covers</h2>
    <p>A cover is the image or color at the top of an open Item.</p>
    <ul>
      <li>The first image you attach to an Item becomes its cover, unless it has one already.</li>
      <li>To choose, click <strong>Cover</strong> in the open Item's side panel. Pick a color, pick one of the Item's images, or click <strong>Upload</strong> to add a new image as the cover.</li>
      <li><strong>Make cover</strong> in an attached image's <strong>⋯</strong> menu does the same for that image.</li>
      <li>To take it off, choose <strong>Remove cover</strong> in either place. The image stays attached.</li>
    </ul>
    <h2>Good to know</h2>
    <ul>
      <li>Inbox Items have no cover. Add one once the Item is in a Project.</li>
      <li>Deleting an Item takes its files along to the Trash. Restoring the Item brings them back.</li>
      <li>A duplicate of an Item doesn't copy its attachments.</li>
      <li>A PDF or CSV export leaves attached files out: see <a href="#/docs/import-and-export">Import and export</a>.</li>
      <li>An import doesn't fetch files. Web links to them in a Markdown file come in as link attachments.</li>
    </ul>` },
  { id: "labels", topic: "Basics", title: "Labels", description: "Tag Items with colored labels, filter and group by them, and rename, merge or delete them per Project.", next: "inbox", body: `
    <p>A label is a colored tag on an Item, such as <code>bug</code> or <code>finance</code>. Labels belong to a Project: each Project has its own set.</p>
    <h2>Label an Item</h2>
    <table class="docs-table"><thead><tr><th>Where</th><th>How</th></tr></thead><tbody>
      <tr><td>On the focused Item</td><td>Press <kbd>L</kbd>, then tick labels</td></tr>
      <tr><td>In the open Item</td><td>Click <strong>Labels</strong> in the side panel</td></tr>
      <tr><td>While adding an Item</td><td>Type <code>#label</code> in the title: see <a href="#/docs/quick-add">Quick add</a></td></tr>
      <tr><td>On several Items</td><td>Select them, then use <strong>Labels</strong> in the bar at the bottom</td></tr>
    </tbody></table>
    <p>In the picker, type to search. A name the Project doesn't have yet shows <strong>Create “name”</strong>. todoi picks the new label's color: change it in Settings › Labels.</p>
    <h2>Label several Items at once</h2>
    <ol>
      <li>Select the Items: press <kbd>S</kbd> on each, or <kbd>Ctrl</kbd> + click them (<kbd>Shift</kbd> + click for a range).</li>
      <li>Click <strong>Labels</strong> in the bar at the bottom.</li>
      <li>Pick a label.</li>
    </ol>
    <p>A label that some of the selected Items have is marked with a dash: picking it adds it to the rest. A label they all have comes off them all. Type a new name and choose <strong>Create “name”</strong> to make a label and put it on every selected Item.</p>
    <p>One <strong>Undo</strong> takes the whole change back.</p>
    <h2>Find Items by label</h2>
    <ul>
      <li><strong>Filter</strong>: press <kbd>F</kbd> and tick labels under <strong>Labels</strong>. Two labels widen the result: Items with either one.</li>
      <li><strong>Group</strong>: press <kbd>O</kbd> and choose <strong>Label</strong> under <strong>Group Items by</strong>. An Item with two labels shows in both groups, and Items without one under <strong>No label</strong>.</li>
    </ul>
    <p>Both can be kept in a saved view: see <a href="#/docs/views-and-filters">Views, filters and saved views</a>.</p>
    <h2>Manage a Project's labels</h2>
    <p>Settings › Labels lists the labels of one Project, with the number of Items each is on. It opens on the Project you were last in. Pick another under <strong>Project</strong>.</p>
    <table class="docs-table"><thead><tr><th>To</th><th>Do this</th></tr></thead><tbody>
      <tr><td>Add a label</td><td>Click <strong>New label</strong>, name it and pick one of the eight colors</td></tr>
      <tr><td>Rename or recolor</td><td>Choose <strong>Name and color</strong> in the label's <strong>⋯</strong> menu. <kbd>Enter</kbd> saves, <kbd>Esc</kbd> cancels</td></tr>
      <tr><td>Merge two labels</td><td>Choose <strong>Merge into…</strong> and pick the label to keep. Its Items take that label, and the merged one is gone</td></tr>
      <tr><td>Delete a label</td><td>Choose <strong>Delete</strong>. A label that is on Items asks first, and comes off them</td></tr>
    </tbody></table>
    <p>Merged or deleted by mistake? Click <strong>Undo</strong> in the message that follows. The label comes back, on the Items it was on.</p>
    <h2>Good to know</h2>
    <ul>
      <li>To hide the label chips on rows, turn off <strong>Show labels</strong> in the toolbar's <strong>Appearance</strong> menu. The labels stay on the Items.</li>
      <li>An Item moved to another Project keeps its labels: it takes that Project's labels of the same names, and todoi makes the ones that are missing.</li>
      <li>Inbox Items have no labels. Add them once the Item is in a Project.</li>
      <li>An import makes the labels a file names: tags in Markdown, the Labels column in a CSV, the labels of Trello cards. See <a href="#/docs/import-and-export">Import and export</a>.</li>
    </ul>` },
  { id: "inbox", topic: "Basics", title: "Inbox", description: "Capture Items before they have a Project, then move them to one.", next: "keyboard-shortcuts", body: `
    <p>Your Inbox is a List of your own. It holds Items you haven't filed in a Project yet. Nothing is sent or received, so the Inbox holds only what you add.</p>
    <p>Press <kbd>G</kbd> then <kbd>I</kbd> to open it. The sidebar's Inbox row counts your unread Items.</p>
    <h2>Capture an Item</h2>
    <ol>
      <li>In the Inbox, press <kbd>N</kbd> or click <strong>Add an Item</strong>. From anywhere else, click the <strong>+</strong> on the sidebar's Inbox row.</li>
      <li>Type the title. <code>!high</code> and <code>due fri</code> set a priority and a due date: see <a href="#/docs/quick-add">Quick add</a>.</li>
      <li>Press <kbd>Enter</kbd>. The field stays open for your next Item. <kbd>Esc</kbd> closes it.</li>
    </ol>
    <p>Labels, assignees and Lists belong to a Project, so an Inbox Item gets them once it is in one. Typed in the Inbox, <code>#label</code>, <code>@name</code> and <code>&gt;List</code> stay in the title.</p>
    <h2>Move an Item to a Project</h2>
    <table class="docs-table"><thead><tr><th>How</th><th>Do this</th></tr></thead><tbody>
      <tr><td>In the open Item</td><td>Click <strong>Move to Project…</strong> in its side panel, then pick the Project and the List</td></tr>
      <tr><td>By dragging</td><td>Drag the Item onto a Project in the sidebar</td></tr>
    </tbody></table>
    <p>To send new Items to the Inbox from anywhere, set <strong>Default destination</strong> to Inbox in Settings › General. <strong>New Item</strong> in the top bar's <strong>+</strong> menu then opens the Inbox.</p>
    <h2>Read and unread</h2>
    <p>An unread Item shows its title in bold. Press <kbd>R</kbd> to mark the focused Item unread or read, for example to come back to it later. Opening an Item marks it read. <kbd>Shift</kbd>&nbsp;+&nbsp;<kbd>R</kbd>, or <strong>Mark all read</strong>, does it for everything.</p>
    <h2>Good to know</h2>
    <ul>
      <li>Settings › Notifications has switches, but no notification or email is sent.</li>
      <li><strong>Watch</strong> in an Item's side panel marks the Item for the <strong>Watching</strong> filter of its Project. It sends nothing.</li>
    </ul>` },
  { id: "keyboard-shortcuts", topic: "Basics", title: "Keyboard shortcuts", description: "Every key todoi answers to.", next: "undo-archive-trash", body: `
    <p>Shortcuts pause while you are typing in a field. <kbd>?</kbd> shows them anywhere in the app, and Settings › Keyboard lists them.</p>
    <h2>Add and edit</h2>
    <table class="docs-table"><tbody>
      <tr><td><kbd>N</kbd></td><td>Add an Item to the List in view, or to the Inbox</td></tr>
      <tr><td><kbd>Shift</kbd> + <kbd>N</kbd></td><td>Add a List</td></tr>
      <tr><td><kbd>E</kbd></td><td>Rename the focused Item</td></tr>
      <tr><td><kbd>D</kbd></td><td>Mark done or open</td></tr>
      <tr><td><kbd>1</kbd>–<kbd>4</kbd> · <kbd>0</kbd></td><td>Set priority Urgent to Low · clear it</td></tr>
      <tr><td><kbd>A</kbd> · <kbd>L</kbd> · <kbd>Shift</kbd> + <kbd>D</kbd></td><td>Pick assignees, <a href="#/docs/labels">labels</a> or dates</td></tr>
      <tr><td><kbd>M</kbd></td><td>Move to another List</td></tr>
      <tr><td><kbd>⌫</kbd></td><td>Delete the focused Item</td></tr>
      <tr><td><kbd>Ctrl</kbd> or <kbd>⌘</kbd> + arrows</td><td>Move the focused Item</td></tr>
      <tr><td><kbd>Z</kbd></td><td>Undo the last change, up to 10 steps back</td></tr>
    </tbody></table>
    <p>In the field that <kbd>N</kbd> opens, <a href="#/docs/quick-add">Quick add</a> sets labels, assignees, priority and dates as you type.</p>
    <h2>Select several</h2>
    <table class="docs-table"><tbody>
      <tr><td><kbd>S</kbd></td><td>Select or deselect the focused Item</td></tr>
      <tr><td><kbd>Ctrl</kbd> or <kbd>⌘</kbd> + <kbd>A</kbd></td><td>Select every Item in the view</td></tr>
      <tr><td><kbd>⌫</kbd></td><td>Delete every selected Item</td></tr>
      <tr><td><kbd>Esc</kbd></td><td>Clear the selection</td></tr>
    </tbody></table>
    <h2>Go to</h2>
    <table class="docs-table"><tbody>
      <tr><td><kbd>Ctrl</kbd> or <kbd>⌘</kbd> + <kbd>K</kbd></td><td>Command palette — jump to an Item or run a command. Type <code>&gt;</code> to list every command</td></tr>
      <tr><td><kbd>/</kbd></td><td>Focus search</td></tr>
      <tr><td><kbd>G</kbd> then <kbd>I</kbd> · <kbd>P</kbd> · <kbd>G</kbd></td><td>Inbox, Projects or Project groups</td></tr>
      <tr><td><kbd>G</kbd> then <kbd>A</kbd> · <kbd>S</kbd></td><td>Archive or Settings</td></tr>
      <tr><td><kbd>G</kbd> then <kbd>↑</kbd> or <kbd>↓</kbd></td><td>Previous or next Project in the sidebar</td></tr>
      <tr><td><kbd>G</kbd> then <kbd>L</kbd> · <kbd>B</kbd> · <kbd>C</kbd></td><td>List, Board or Calendar view</td></tr>
    </tbody></table>
    <p>The <a href="#/docs/undo-archive-trash">Trash</a> is a tab of the Archive page. To open it directly, run <strong>Go to Trash</strong> in the command palette.</p>
    <h2>Filter and move around</h2>
    <table class="docs-table"><tbody>
      <tr><td><kbd>F</kbd></td><td>Open the filter menu</td></tr>
      <tr><td><kbd>X</kbd></td><td>Clear all filters</td></tr>
      <tr><td><kbd>O</kbd></td><td>Open the sort menu, with sorting and Group by</td></tr>
      <tr><td><kbd>V</kbd> or <kbd>Shift</kbd> + <kbd>V</kbd></td><td>Go to the next or previous saved view</td></tr>
      <tr><td><kbd>Ctrl</kbd> or <kbd>⌘</kbd> + <kbd>S</kbd></td><td>Save the current filters, sort and grouping as a view</td></tr>
      <tr><td><kbd>Shift</kbd> + <kbd>M</kbd></td><td>Open Members</td></tr>
      <tr><td><kbd>Shift</kbd> + <kbd>S</kbd></td><td>Open Share</td></tr>
      <tr><td>Arrow keys, or <kbd>J</kbd> and <kbd>K</kbd></td><td>Move focus between Items</td></tr>
      <tr><td><kbd>Enter</kbd></td><td>Open the focused Item</td></tr>
      <tr><td><kbd>Esc</kbd></td><td>Close a menu, dialog or editor</td></tr>
    </tbody></table>
    <p>With nothing focused yet, an arrow key, <kbd>J</kbd> or <kbd>K</kbd> focuses the first Item in view. The first <kbd>Tab</kbd> on a page reaches <strong>Skip to content</strong>: <kbd>Enter</kbd> jumps past the top bar and toolbar.</p>
    <h2>Appearance and panels</h2>
    <table class="docs-table"><tbody>
      <tr><td><kbd>Shift</kbd> + <kbd>L</kbd></td><td>Switch between light and dark mode</td></tr>
      <tr><td><kbd>B</kbd> or <kbd>[</kbd></td><td>Show or hide the sidebar</td></tr>
      <tr><td><kbd>?</kbd></td><td>Show the shortcuts</td></tr>
    </tbody></table>
    <h2>Inbox</h2>
    <table class="docs-table"><tbody>
      <tr><td><kbd>R</kbd></td><td>Mark the focused Item read or unread</td></tr>
      <tr><td><kbd>Shift</kbd> + <kbd>R</kbd></td><td>Mark all read</td></tr>
    </tbody></table>
    <p>More in <a href="#/docs/inbox">Inbox</a>.</p>
    <p>On a Mac, <kbd>⌫</kbd> is the delete key.</p>` },
  { id: "undo-archive-trash", topic: "Basics", title: "Undo, Archive and Trash", description: "Take back a change, set finished work aside, and get deleted Items back.", next: "import-and-export", body: `
    <p>Changed or deleted something by mistake? One of these three brings it back.</p>
    <table class="docs-table"><thead><tr><th>You want to</th><th>Use</th><th>It lasts</th></tr></thead><tbody>
      <tr><td>Take back your last change</td><td>Undo</td><td>Until you leave the page</td></tr>
      <tr><td>Set finished work aside</td><td>Archive</td><td>Until you restore it</td></tr>
      <tr><td>Get back something you deleted</td><td>Trash</td><td>90 days</td></tr>
    </tbody></table>
    <h2>Undo</h2>
    <ol><li>Press <kbd>Z</kbd>, or click <strong>Undo</strong> in the message at the bottom that follows a change.</li><li>Press <kbd>Z</kbd> again to go further back, up to 10 steps.</li></ol>
    <p>A change that shows <strong>Undo</strong> in its message can be undone: deleting, archiving, moving, and changes to dates, status, priority, labels and assignees, including on several Items at once. So can deleting or merging a <a href="#/docs/labels">label</a> in Settings › Labels, from its message. There is no redo, and the history lasts until you leave the page.</p>
    <h2>Archive</h2>
    <p>Archived Items and Projects leave your Lists and sidebar, and are kept until you restore them.</p>
    <ol><li>To archive an Item, choose <strong>Archive</strong> in its options. To archive a Project, choose <strong>Archive</strong> in its <strong>⋯</strong> menu in the sidebar.</li><li>To find them again, press <kbd>G</kbd> then <kbd>A</kbd>, or click <strong>Open</strong> beside <strong>Archive and Trash</strong> in Settings › Import &amp; export.</li><li>Click <strong>Restore</strong>. The message names the List an Item went back to.</li></ol>
    <h2>Trash</h2>
    <p>Deleted Items and Projects wait in the Trash for 90 days, then they are removed for good. Each row shows how many days are left.</p>
    <ol><li>Open <strong>Archive</strong> and switch to <strong>Trash</strong>. Or run <strong>Go to Trash</strong> in the command palette (<kbd>Ctrl</kbd> or <kbd>⌘</kbd>&nbsp;+&nbsp;<kbd>K</kbd>).</li><li>Click <strong>Restore</strong> to put an Item or Project back.</li><li>To remove one now, choose <strong>Delete forever</strong> in its <strong>⋯</strong> menu and confirm. <strong>Empty trash</strong> removes everything in the Trash.</li></ol>
    <p>The Trash has its own address, ending in <code>#/archive?tab=trash</code>, so you can bookmark it.</p>
    <h2>Good to know</h2>
    <ul>
      <li>Lists, Comments and attachments don't go to the Trash. A deleted one comes back only with <strong>Undo</strong>.</li>
      <li>Deleting a List that has Items asks whether to move them to another List or delete them too. Deleted with their List, its Items go to the Trash.</li>
      <li>Deleting a Project takes everything in it to the Trash with it.</li>
      <li>Deleting a Project group sends its Projects to the Trash. <strong>Undo</strong> brings everything back, and restoring one of those Projects from the Trash brings its Project group back too.</li>
      <li>The message after a delete counts the Subitems that went along. <strong>Undo</strong> brings an Item's Subitems back with it.</li>
    </ul>` },
  { id: "import-and-export", topic: "Your data", title: "Import and export", description: "Bring Items in from Markdown, Trello or CSV, and take a view or a Project out as PDF or CSV.", next: null, body: `
    <h2>What you can export</h2>
    <table class="docs-table"><thead><tr><th>Export</th><th>Where</th><th>You get</th></tr></thead><tbody>
      <tr><td>A view of a Project</td><td><strong>Share</strong> › <strong>Export view…</strong></td><td>PDF or CSV</td></tr>
      <tr><td>A whole Project</td><td><strong>Share</strong> › <strong>Export Project…</strong></td><td>PDF or CSV, with hidden Lists included</td></tr>
    </tbody></table>
    <p>An export of a view follows what you see: filters and sort apply, hidden Lists are left out. Choose <strong>Save as PDF</strong> in the print dialog for a PDF. A CSV has one row per Item and Subitem, without Comments or files.</p>
    <h2>Import a file</h2>
    <p>An import always creates a new Project, and nothing is saved until you confirm.</p>
    <ol>
      <li>Click <strong>Share</strong> › <strong>Import…</strong> in a Project, or <strong>Import…</strong> in Settings › Import &amp; export.</li>
      <li>Choose the format: Markdown, Trello, CSV or a Todoi account JSON export.</li>
      <li>Choose the file, or paste its contents, and click <strong>Review import</strong>.</li>
      <li>Check the counts and warnings, and set the Project's name and Project group.</li>
      <li>Click <strong>Create Project</strong>.</li>
    </ol>
    <table class="docs-table"><thead><tr><th>Format</th><th>What comes in</th></tr></thead><tbody>
      <tr><td>Markdown (<code>.md</code> or <code>.txt</code>)</td><td>Headings as Lists, task lines as Items, indented lines as Subitems, with descriptions, status, priority, labels, dates and Comments</td></tr>
      <tr><td>Trello (a board's <code>.json</code> export)</td><td>Lists, cards as Items with their descriptions, labels and due dates, checklist items as Subitems</td></tr>
      <tr><td>CSV (<code>.csv</code>)</td><td>One Item per row, from the columns below</td></tr>
    </tbody></table>
    <h3>Good to know</h3>
    <ul>
      <li>People in a file become sample people here. In todoi, an Item is assigned only to you, where the file names you; the other names are kept for export.</li>
      <li>From Trello, archived lists and cards are left out, and so are card comments.</li>
      <li>A List named like a stage, such as Backlog, Doing or Done, takes that status.</li>
      <li>Changed your mind? Delete the new Project. It waits in the <a href="#/docs/undo-archive-trash">Trash</a> for 90 days.</li>
    </ul>
    <h2>CSV columns</h2>
    <p>The first row names the columns. Only a title column is required, and columns todoi doesn't know are ignored.</p>
    <table class="docs-table"><thead><tr><th>Column</th><th>It holds</th></tr></thead><tbody>
      <tr><td>Title</td><td>The Item's title</td></tr>
      <tr><td>List</td><td>The List it goes to. Without one, Items go to a List named Imported</td></tr>
      <tr><td>Status, beside a List column</td><td>The Item's Status, as todoi's own CSV has it. Done marks it done</td></tr>
      <tr><td>Due</td><td>A date as year-month-day, such as <code>2027-03-01</code></td></tr>
      <tr><td>Labels</td><td>Labels, split by commas or semicolons</td></tr>
      <tr><td>Assignee</td><td>Kept when it names you</td></tr>
      <tr><td>Priority</td><td>Urgent, High, Medium or Low</td></tr>
      <tr><td>Description</td><td>The Item's description</td></tr>
      <tr><td>Done</td><td><code>yes</code>, <code>true</code>, <code>done</code>, <code>1</code> or <code>x</code> for a done Item</td></tr>
    </tbody></table>` },
];
function renderDocs() {
  const article = DOC_ARTICLES.find((d) => d.id === ui.route.doc);
  if (!article) {
    return `<div class="td-table-page td-table-ledger" data-scroll="docs"><div class="td-table-inner td-docs">
      <h1 class="td-table-title">Docs</h1>
      <p class="td-docs-lead">Guides for every part of todoi. Written offline: nothing here is fetched.</p>
      ${DOC_TOPICS.map((topic) => `<section class="settings-block"><h3 class="settings-group" aria-level="2">${esc(topic)}</h3>${DOC_ARTICLES.filter((d) => d.topic === topic).map((d) => `<a class="settings-row td-docs-row" href="#/docs/${d.id}"><span>${esc(d.title)}<small class="settings-hint">${esc(d.description)}</small></span>${icon("arrow-right", 14)}</a>`).join("")}</section>`).join("")}
    </div></div>`;
  }
  const next = article.next && DOC_ARTICLES.find((d) => d.id === article.next);
  return `<div class="td-table-page td-table-ledger" data-scroll="docs"><div class="td-table-inner td-docs">
    <div><a class="td-docs-back" href="#/docs">${icon("chevron-left", 14)} Docs</a><h1 class="td-table-title">${esc(article.title)}</h1><p class="td-docs-lead">${esc(article.description)}</p></div>
    <article class="td-docs-article">${article.body}${next ? `<p class="td-docs-next">Next: <a href="#/docs/${next.id}">${esc(next.title)}</a></p>` : ""}</article>
  </div></div>`;
}
// States: what a link to something that isn't live explains, with Close always working.
function trashedItemEntry(id) { return db.trash.find((e) => e.kind === "item" && e.items.some((i) => i.id === id)) || null; }
function missingItemCheck(route) {
  if (!route || !route.itemId) return;
  const id = route.itemId, it = itemById(id);
  const routeProject = route.screen === "project" ? projectById(route.projectId) : null;
  if (routeProject && routeProject.archivedAt) return; // the archived Project's own page explains itself
  const ownerProject = it && it.projectId ? projectById(it.projectId) : null;
  let dialog = null;
  if (!it) {
    const gone = trashedItemEntry(id);
    if (gone) {
      const entry = gone;
      dialog = { title: `${quote(entry.items[0].title)} is in the Trash`, body: "Restore it to see and edit it here again. Items stay in the Trash for 90 days.", yes: "Restore", no: "Close", run() { commit(() => restoreTrashed(entry), `Restored ${quote(entry.items[0].title)}`); } };
    } else dialog = { title: "This Item doesn't exist", body: "It was deleted forever, or the link is incomplete.", yes: false, no: "Close" };
  } else if (it.archived) {
    dialog = { title: `${quote(it.title)} is archived`, body: "Restore it to see and edit it here again.", yes: "Restore", no: "Close", run() { commit(() => setArchived(it.id, false), `Restored ${quote(it.title)}`); } };
  } else if (ownerProject && ownerProject.archivedAt) {
    dialog = { title: `${quote(it.title)} is inside something archived`, body: "Its Project or parent Item is archived or in the Trash. Restore that to see this Item again.", yes: "Open Archive & Trash", no: "Close", run() { go({ screen: "archive", projectId: null, view: null, itemId: null }); } };
  } else if (route.screen === "project" && it.projectId && it.projectId !== route.projectId) {
    dialog = { title: `${quote(it.title)} is in ${ownerProject ? ownerProject.name : "another Project"}`, body: "It isn't in this Project: it was moved, or the link points elsewhere.", yes: "Open it there", no: "Close", run() { go({ screen: "project", projectId: it.projectId, view: ui.lastView, itemId: it.id }); } };
  }
  if (!dialog) return;
  route.itemId = null;
  const h = hashFor(route);
  if (location.hash !== h) history.replaceState({ td: true }, "", h);
  ui.confirm = dialog;
}
// ───── The Search page: titles, descriptions and Comments, with where each result matched ─────
const SEARCH_PAGE_SIZE = 20, SEARCH_MIN_QUERY = 2;
const SEARCH_FIELDS = { title: "Title", description: "Description", comment: "Comment" };
Object.assign(ui, { sp: { q: "", project: "", status: "", assignee: "", archived: false, shown: SEARCH_PAGE_SIZE } });
function searchPlainText(md) {
  return String(md || "").replace(/^\s*```.*$/gm, "").replace(/^\s{0,3}#{1,6}\s+/gm, "").replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+\[([ xX])\]\s+/gm, (m, x) => (x === " " ? "☐ " : "☑ ")).replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__)(?=\S)([^]*?\S)\1/g, "$2").replace(/~~(?=\S)([^]*?\S)~~/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1").replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1");
}
// Where the whole query sits in the text, else where its earliest word starts a word.
function findMatch(text, query) {
  const low = text.toLowerCase(), q = query.trim().toLowerCase();
  if (!q) return null;
  const whole = low.indexOf(q);
  if (whole >= 0) return { at: whole, length: q.length };
  let best = null;
  for (const w of q.split(/\s+/)) {
    const m = new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").exec(low);
    const at = m ? m.index + m[1].length : -1;
    if (at >= 0 && (!best || at < best.at)) best = { at, length: w.length };
  }
  return best;
}
// One line around the first match, an ellipsis where text was left out, the match marked.
function snippetHtml(text, query, lead = 36, max = 140) {
  const flat = searchPlainText(text).replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const m = findMatch(flat, query);
  if (!m) return esc(flat.slice(0, max)) + (flat.length > max ? "…" : "");
  let start = Math.max(0, m.at - lead);
  if (start > 0) { const sp = flat.indexOf(" ", start); if (sp >= 0 && sp < m.at) start = sp + 1; }
  const end = Math.max(Math.min(flat.length, start + max), m.at + m.length);
  return esc((start > 0 ? "…" : "") + flat.slice(start, m.at)) + `<mark>${esc(flat.slice(m.at, m.at + m.length))}</mark>` + esc(flat.slice(m.at + m.length, end) + (end < flat.length ? "…" : ""));
}
function openSearchPage(q) {
  ui.sp = { ...ui.sp, q: q || "", shown: SEARCH_PAGE_SIZE };
  ui.search = ""; ui.searchOn = false; ui.palette = false;
  autofocus = "sp-q";
  go({ screen: "search", projectId: null, view: null, itemId: null });
}
function searchPageHits() {
  const sp = ui.sp, q = sp.q.trim();
  if (q.length < SEARCH_MIN_QUERY) return [];
  const words = q.toLowerCase().split(/\s+/);
  const hasQ = (text) => { const t = String(text || "").toLowerCase(); return t.includes(q.toLowerCase()) || words.some((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(t)); };
  const out = [];
  for (const item of db.items) {
    if (item.archived ? !sp.archived : false) continue;
    if (!(item.inbox || !item.projectId || liveProjects().some((p) => p.id === item.projectId))) continue;
    if (!item.archived && !itemContainersLive(item)) continue;
    if (sp.project && item.projectId !== sp.project) continue;
    if (sp.status && (item.status || (item.done ? "DONE" : "")) !== sp.status) continue;
    if (sp.assignee && (sp.assignee === "__none" ? item.assigneeIds.length : !item.assigneeIds.includes(sp.assignee))) continue;
    const found = [];
    if (hasQ(item.title) || hasQ(itemKey(item))) found.push({ field: "title" });
    if (hasQ(searchPlainText(item.description))) found.push({ field: "description", text: item.description });
    for (const c of item.comments || []) if (hasQ(searchPlainText(c.body))) found.push({ field: "comment", text: c.body, author: (person(c.authorId) || {}).name || "" });
    if (!found.length) continue;
    out.push({ item, match: found[0], more: found.length - 1 });
  }
  return out;
}
function searchResultHtml(r, q, cur) {
  const { item, match } = r;
  const label = SEARCH_FIELDS[match.field];
  const list = item.listId ? listById(item.listId) : null, project = item.projectId ? projectById(item.projectId) : null;
  const where = item.parentId ? `Subitem of ${(itemById(item.parentId) || {}).title || ""}` : [item.inbox ? "Inbox" : project && project.name, list && list.name].filter(Boolean).join(" › ");
  const title = match.field === "title" ? snippetHtml(item.title, q, 1e4, 1e4) : esc(item.title);
  return `<div role="listitem" class="td-search-item"><button type="button" class="td-search-row" tabindex="${cur ? 0 : -1}" data-act="open-result" data-id="${esc(item.id)}"${item.archived ? ' data-archived="true"' : ""}${item.done ? ' data-done="true"' : ""}>
    <span class="td-search-line">${prefs.showIds && !item.inbox ? `<span class="td-search-key">${esc(itemKey(item))}</span>` : ""}<span class="td-search-title">${title}</span>${item.archived ? '<span class="td-search-badge">Archived</span>' : ""}<span class="td-search-meta">${esc(where)}</span></span>
    <span class="td-search-line td-search-match"><span class="td-search-where">${esc(label)}${match.field === "comment" && match.author ? ` · ${esc(match.author)}` : ""}${r.more ? ` · +${r.more} more` : ""}</span>${match.field !== "title" && match.text ? `<span class="td-search-snippet">${snippetHtml(match.text, q)}</span>` : ""}</span></button></div>`;
}
function searchSelect(key, label, ic, value, options) {
  return `<label class="td-search-select">${icon(ic, 14)}<span class="sr-only">${esc(label)}</span><span class="settings-select"><select data-keep="${key}" aria-label="${esc(label)}">${options.map(([v, name]) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>${icon("chevron-down", 14)}</span></label>`;
}
function renderSearchPage() {
  const sp = ui.sp, q = sp.q.trim();
  const short = q.length > 0 && q.length < SEARCH_MIN_QUERY;
  const hits = searchPageHits();
  const shown = hits.slice(0, sp.shown), more = hits.length - shown.length;
  const active = (sp.project ? 1 : 0) + (sp.status ? 1 : 0) + (sp.assignee ? 1 : 0) + (sp.archived ? 1 : 0);
  const countLine = !q || short ? "" : !hits.length ? "No results" : more > 0 ? `Showing ${shown.length} of ${hits.length} results` : `${hits.length} ${hits.length === 1 ? "result" : "results"}`;
  // The page's empty states (glyph, 500 title, hint, one outlined button), centred like the List view's
  const empty = (title, hint, action, ic) => emptyBlock(title, hint, action || "", ic, { cls: "td-search-empty", titleTag: "h2" });
  let body;
  if (!q || short) body = empty("Search Items", short ? `Type at least ${SEARCH_MIN_QUERY} characters.` : "Finds words in titles, descriptions and Comments, in every Project you can open.", "", "search");
  else if (!hits.length) {
    const onlyArchived = sp.archived && active === 1;
    body = empty(`No results for “${q}”`, active ? (onlyArchived ? "Check the spelling, or try fewer words." : "Filters are on. Clear them to search everything.") : "Archived Items are left out. Check the spelling, or try fewer words.",
      active && !onlyArchived ? '<button type="button" class="td-btn" data-act="sp-clear">Clear filters</button>' : !sp.archived ? '<button type="button" class="td-btn" data-act="sp-archived">Include archived</button>' : "", "search-x");
  } else body = `<div class="td-search-list" role="list" aria-label="Search results">${shown.map((r, i) => searchResultHtml(r, q, i === 0)).join("")}</div>${more > 0 ? `<div class="td-search-more"><button type="button" class="td-btn td-btn-quiet" data-act="sp-more">Show ${Math.min(SEARCH_PAGE_SIZE, more)} more</button></div>` : ""}`;
  const projects = [["", "All Projects"], ...liveProjects().map((p) => [p.id, p.name])];
  const statuses = [["", "Any status"], ...Object.entries(STATUS_LABEL)];
  const people = [["", "Anyone"], ...db.people.map((p) => [p.id, p.name]), ["__none", "Unassigned"]];
  return `<div class="td-searchpage" data-scroll="searchpage"><div class="td-search-inner">
    <div class="td-search-head" role="search"><div class="td-search-field">${icon("search", 16)}<input data-keep="sp-q" data-focus-target="sp-q" type="text" value="${esc(sp.q)}" placeholder="Search titles, descriptions and Comments" aria-label="Search Items" autocomplete="off" spellcheck="false" maxlength="200">${sp.q ? `<button type="button" class="td-search-clear" data-act="sp-clear-query" aria-label="Clear search">${icon("x", 14)}</button>` : ""}</div>
      <div class="td-search-filters" role="group" aria-label="Search filters">${searchSelect("sp-project", "Project", "folder", sp.project, projects)}${searchSelect("sp-status", "Status", "circle-dot", sp.status, statuses)}${searchSelect("sp-assignee", "Assignee", "user", sp.assignee, people)}
        <label class="checkline td-search-archived"><input type="checkbox" class="check" data-keep="sp-archived" ${sp.archived ? "checked" : ""}> Include archived</label>${active ? '<button type="button" class="textbtn" data-act="sp-clear">Clear filters</button>' : ""}</div></div>
    <div class="td-search-count" role="status" aria-live="polite">${esc(countLine)}</div>
    <div class="td-search-body">${body}</div></div></div>`;
}
function syncSearchHash() { history.replaceState({ td: true }, "", ui.sp.q ? `#/search?q=${encodeURIComponent(ui.sp.q)}` : "#/search"); }
// ===== Calendar view: periods Day · Week · Month · Year, items on their due date (start–due ranges as bars), a "No date" tray, dragging to reschedule =====
// The Board and Calendar views in one block: the hooks elsewhere are single lines (renderProjectView,
// subnav, hashFor/readRoute, go, render, onAction, onKey, dragCue/dropDrag, selectionIds, the change listener).
const CALENDAR_PERIODS = ["day", "week", "month", "year"];
const PROJECT_VIEWS_KEY = "td-static-project-views-v1";
Object.assign(ui, { calDate: null, calPeriod: "month", calFocus: null, calTray: null });
// The Calendar period a Project was left in, kept per Project in this browser ({ period }; the view itself is prefs.projectViews).
function readProjectViews() { try { const v = JSON.parse(localStorage.getItem(PROJECT_VIEWS_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } }
function rememberCalendarPeriod(projectId, period) {
  if (!projectId || !CALENDAR_PERIODS.includes(period)) return;
  const all = readProjectViews();
  if (all[projectId]?.period === period && !("view" in all[projectId])) return;
  all[projectId] = { period };
  try { localStorage.setItem(PROJECT_VIEWS_KEY, JSON.stringify(all)); } catch { /* the choice lives for this page */ }
}
function projectViewChoice(projectId) {
  const saved = readProjectViews()[projectId];
  return { view: boardOpenView(projectById(projectId)), period: saved && CALENDAR_PERIODS.includes(saved.period) ? saved.period : "month" };
}
/** A route that asks for the "last view" opens the Project in the view it was left in. */
function routeWithProjectView(next) {
  if (next && next.screen === "project" && next.projectId && !next.itemId && next.view === ui.lastView) {
    const saved = projectViewChoice(next.projectId);
    if (saved.view === "calendar") ui.calPeriod = saved.period;
    return { ...next, view: saved.view };
  }
  return next;
}
function weekStart(iso) { return addDays(iso, -((dateObject(iso).getDay() - prefs.weekStart + 7) % 7)); }
function calendarDate() { return ui.calDate || todayIso(); }
function isDateRange(item) { return !!item.start && !!item.due && item.start < item.due; }
function coversDate(item, date) { return !!item.due && (isDateRange(item) ? item.start <= date && date <= item.due : item.due === date); }
function calMonthCells(ym) {
  const [y, m] = ym.split("-").map(Number);
  const lead = (new Date(y, m - 1, 1).getDay() - prefs.weekStart + 7) % 7;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) cells.push(fmtDate(new Date(y, m - 1, d)));
  while (cells.length % 7) cells.push(null);
  return cells;
}
function shiftCalendar(direction, focus) {
  const date = calendarDate();
  const focusedMonth = document.activeElement?.dataset.act === "cal-month" ? document.activeElement.dataset.date.slice(5, 7) : null;
  if (ui.calPeriod === "day" || ui.calPeriod === "week") ui.calDate = addDays(date, direction * (ui.calPeriod === "week" ? 7 : 1));
  else {
    const targetMonth = shiftMonth(date.slice(0, 7), direction * (ui.calPeriod === "year" ? 12 : 1));
    const [y, m] = targetMonth.split("-").map(Number);
    ui.calDate = `${targetMonth}-${String(Math.min(Number(date.slice(8)), new Date(y, m, 0).getDate())).padStart(2, "0")}`;
  }
  ui.calFocus = focus ? ui.calDate : null;
  if (focus) autofocus = `cal-${ui.calDate}`;
  else if (focusedMonth) autofocus = `cal-month-${ui.calDate.slice(0, 4)}-${focusedMonth}`;
  render();
}
function setCalendarPeriod(period) {
  ui.calPeriod = period;
  ui.calFocus = null;
  rememberCalendarPeriod(ui.route.projectId, period);
  render();
}
/** Dated top-level Items of the Lists in view (the filters apply). */
function calendarItems() {
  if (ui.route.screen !== "project") return [];
  const lists = new Set(viewLists(ui.route.projectId).map((list) => list.id));
  return sortedItems(db.items.filter((item) => lists.has(item.listId) && !item.parentId && !item.archived && !item.inbox && item.due && isVisible(item)));
}
/** What a selection or an export of the Calendar covers: the dated Items that land in the period shown. */
function calendarSelectionIds() {
  const date = calendarDate();
  let start = date, end = date;
  if (ui.calPeriod === "year") { start = `${date.slice(0, 4)}-01-01`; end = `${date.slice(0, 4)}-12-31`; }
  else if (ui.calPeriod !== "day") {
    const weeks = calendarWeeks(date);
    start = weeks[0][0]; end = weeks.at(-1)[6];
  }
  return calendarItems().filter((item) => (isDateRange(item) ? item.start : item.due) <= end && item.due >= start).map((item) => item.id);
}
function calendarWeeks(date) {
  const month = date.slice(0, 7);
  const first = ui.calPeriod === "week" ? date : `${month}-01`;
  const weeks = [];
  let start = weekStart(first);
  do {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
    start = addDays(start, 7);
  } while (ui.calPeriod === "month" && start.slice(0, 7) <= month);
  return weeks;
}
function calendarSpans(items, days) {
  const placements = [];
  const lanes = [];
  const spans = items.filter((item) => isDateRange(item) && item.start <= days[6] && item.due >= days[0])
    .sort((a, b) => daysBetween(b.start, b.due) - daysBetween(a.start, a.due) || a.id.localeCompare(b.id));
  for (const item of spans) {
    const start = item.start < days[0] ? days[0] : item.start;
    const end = item.due > days[6] ? days[6] : item.due;
    let lane = 0;
    while (lanes[lane]?.some((span) => !(end < span.start || start > span.end))) lane++;
    const span = { item, start, end, lane };
    (lanes[lane] || (lanes[lane] = [])).push(span);
    placements.push(span);
  }
  return placements;
}
function calendarChip(item, start, end, style) {
  const span = isDateRange(item);
  const range = span ? `${formatDate(item.start)} – ${formatDate(item.due)}` : formatDate(item.due);
  // A timed Item leads with its time; the key follows the title (it gives way to the title in a narrow day, and stays in the tooltip)
  const time = !span && item.time ? formatTime(item.time) : "";
  const tip = span ? `${item.title} · ${range}` : [time, item.title, itemKey(item)].filter(Boolean).join(" · ");
  const inner = span ? esc(item.title)
    : `${time ? `<span class="cal-chip-time">${esc(time)}</span>` : ""}<span class="cal-chip-title">${esc(item.title)}</span>${prefs.showIds ? `<span class="cal-chip-key">${esc(itemKey(item))}</span>` : ""}`;
  return `<button type="button" class="cal-chip${span ? ` cal-span${item.start < start ? " is-l" : ""}${item.due > end ? " is-r" : ""}` : ""}${item.done ? " is-done" : ""}${!span && !item.done && dueState(item) === "overdue" ? " is-over" : ""}" data-selected="${ui.selectedIds.includes(item.id)}"
    data-act="open-item" data-id="${esc(item.id)}" data-drag-kind="item" data-drag-id="${esc(item.id)}" data-cal-grab-start="${start}" data-cal-grab-end="${end}" draggable="${!ui.selecting}" ${style ? `style="${style}"` : ""} title="${esc(tip)}">${!span && !item.done && dueState(item) === "overdue" ? icon("clock", 11) : ""}${inner}</button>`;
}
// A day lists its chips overdue → open → done, and within each, Items without a time first, then the timed ones in time order.
function calendarRank(item) { return item.done ? 2 : item.due < todayIso() ? 0 : 1; }
function calendarDayOrder(items) {
  return items.map((item, i) => ({ item, i })).sort((a, b) => calendarRank(a.item) - calendarRank(b.item) || (a.item.time || "").localeCompare(b.item.time || "") || a.i - b.i).map((x) => x.item);
}
// The day a range bar was grabbed on (a bar spans several days: the drop moves the whole range by the distance from that day)
function calendarChipDate(el, x) {
  const start = el.dataset.calGrabStart;
  const r = el.getBoundingClientRect();
  const count = daysBetween(start, el.dataset.calGrabEnd) + 1;
  const offset = Math.max(0, Math.min(count - 1, Math.floor((x - r.left) / r.width * count)));
  return addDays(start, offset);
}
function calendarDropDate(target, x) {
  const day = target.closest("[data-drop-day]");
  if (day) return day.dataset.dropDay;
  const chip = target.closest("[data-cal-grab-start]");
  return chip ? calendarChipDate(chip, x) : null;
}
// In the month grid the day cell is the one Tab stop (its number, + and "more" are pointer-only): tab = "-1" there.
function calendarDayButton(iso, className, tab) {
  const label = className === "cal-num" && iso.slice(8) === "01" ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} 1` : Number(iso.slice(8));
  return `<button type="button" class="${className}"${tab ? ` tabindex="${tab}"` : ""} data-act="cal-day" data-date="${iso}" aria-label="Open ${Number(iso.slice(8))} ${MONTH_FULL[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}">${label}</button>`;
}
function calendarWeekHtml(days, items, date, weekCount) {
  const placements = calendarSpans(items, days);
  const lanes = placements.length ? Math.max(...placements.map((span) => span.lane)) + 1 : 0;
  const focus = ui.calFocus || date;
  const cells = days.map((iso, column) => {
    const singles = calendarDayOrder(items.filter((item) => !isDateRange(item) && item.due === iso));
    return `<div class="cal-day${iso === todayIso() ? " is-today" : ""}${ui.calPeriod === "month" && iso.slice(0, 7) !== date.slice(0, 7) ? " is-out" : ""}" role="group" aria-label="${esc(dateObject(iso).toLocaleDateString("en-US", { dateStyle: "full" }))}"
      data-calendar-date="${iso}" data-focus-target="cal-${iso}" data-drop-day="${iso}" data-act="cal-select" data-date="${iso}" tabindex="${iso === focus ? "0" : "-1"}" style="grid-column:${column + 1};grid-row:1 / -1">
      <div class="cal-numline">${ui.calPeriod === "week" ? "" : calendarDayButton(iso, "cal-num", "-1")}<button type="button" class="cal-add-day" tabindex="-1" data-act="cal-add" data-date="${iso}" data-tip="Add Item" aria-label="Add an Item on ${MONTH_FULL[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8))}">${icon("plus", 12)}</button></div>
      <div class="cal-items">${singles.map((item) => calendarChip(item, iso, iso)).join("")}
        <button type="button" class="cal-more" tabindex="-1" data-act="cal-day" data-date="${iso}" hidden>More</button></div>
    </div>`;
  }).join("");
  const spans = placements.map(({ item, start, end, lane }) => calendarChip(item, start, end, `grid-column:${daysBetween(days[0], start) + 1} / ${daysBetween(days[0], end) + 2};grid-row:${lane + 2}`)).join("");
  return `<div class="cal-week" data-lanes="${lanes}" style="--lanes:${lanes};--week-count:${weekCount}">${cells}${spans}</div>`;
}
function calendarYearHtml(items, year) {
  return `<div class="cal-year">${Array.from({ length: 12 }, (_, month) => {
    const ym = `${year}-${String(month + 1).padStart(2, "0")}`;
    const days = calMonthCells(ym).map((date) => date ? `<span class="cal-mini-day${date === todayIso() ? " is-today" : ""}"><span class="cal-mini-num">${Number(date.slice(8))}</span>${items.some((item) => coversDate(item, date)) ? '<span class="cal-mini-dot"></span>' : ""}</span>` : "<span></span>").join("");
    return `<button type="button" class="cal-mini" data-act="cal-month" data-date="${ym}-01" data-focus-target="cal-month-${ym}" aria-label="${monthLabel(ym)}"><span class="cal-mini-name">${MONTH_FULL[month]}</span>
      <span class="cal-mini-grid" aria-hidden="true">${calendarDays().map((day) => `<span class="cal-mini-wd">${day.slice(0, 1)}</span>`).join("")}${days}</span></button>`;
  }).join("")}</div>`;
}
function renderCalendar() {
  const date = calendarDate();
  const items = calendarItems();
  let title = monthLabel(date.slice(0, 7));
  if (ui.calPeriod === "year") title = date.slice(0, 4);
  else if (ui.calPeriod === "day") title = dateObject(date).toLocaleDateString("en-US", { dateStyle: "full" });
  else if (ui.calPeriod === "week") title = calendarWeekTitle(date);
  let body;
  if (ui.calPeriod === "year") body = calendarYearHtml(items, date.slice(0, 4));
  else if (ui.calPeriod === "day") {
    const mine = items.filter((item) => coversDate(item, date));
    const sorted = mine.map((item, i) => ({ item, i })).sort((a, b) => (a.item.done ? 1 : 0) - (b.item.done ? 1 : 0) || a.i - b.i).map((x) => x.item);
    body = `<div class="cal-day-list" data-drop-day="${date}"><div class="cal-day-meta">${mine.length ? `${mine.length} item${mine.length > 1 ? "s" : ""}` : "No items"}</div>${mine.length ? sorted.map((item) => itemRowsHtml(item)).join("") : '<p class="cal-day-empty">Nothing lands on this day.</p>'}
      <button type="button" class="td-list-add" data-act="cal-add" data-date="${date}">${icon("plus", 16)} Add an Item</button></div>`;
  } else {
    const weeks = calendarWeeks(date);
    // Week: the date sits in the weekday header ("Mon 16"), so the day columns have no number row
    const week = ui.calPeriod === "week";
    body = `<div class="cal-weekdays">${calendarDays().map((day, i) => `<div class="cal-dow${week && weeks[0][i] === todayIso() ? " is-today" : ""}">${day.slice(0, 3)}${week ? ` ${calendarDayButton(weeks[0][i], "cal-dow-num")}` : ""}</div>`).join("")}</div><div class="cal-weeks">${weeks.map((days) => calendarWeekHtml(days, items, date, weeks.length)).join("")}</div>`;
  }
  const hasTray = ui.calPeriod === "month" || ui.calPeriod === "week";
  const tray = hasTray && calendarTrayOpen();
  const trayToggle = hasTray ? `<button type="button" class="cal-tray-toggle" data-act="cal-tray" data-focus-target="cal-tray-toggle" aria-expanded="${tray}"${tray ? ' aria-controls="cal-tray"' : ""}>No date <span class="cal-tray-toggle-count">${calendarTrayCount()}</span></button>` : "";
  return `<div class="td-cal" data-scroll="cal">
    <div class="td-cal-head"><h2>${esc(title)}</h2>
      <div class="td-cal-controls">${trayToggle}<button type="button" data-act="cal-today">Today</button><button type="button" data-act="cal-prev" aria-label="Previous ${ui.calPeriod}">${icon("chevron-left", 16)}</button><button type="button" data-act="cal-next" aria-label="Next ${ui.calPeriod}">${icon("chevron-right", 16)}</button>
      <label class="sr-only" for="calendar-period">Calendar period</label><select id="calendar-period" data-keep="calendar-period" data-focus-target="calendar-period">${CALENDAR_PERIODS.map((period) => `<option value="${period}" ${ui.calPeriod === period ? "selected" : ""}>${period[0].toUpperCase() + period.slice(1)}</option>`).join("")}</select></div></div>
    <div class="cal-main"${tray ? ' data-tray="true"' : ""}><div class="cal-body" data-period="${ui.calPeriod}">${body}</div>${tray ? calendarTrayHtml() : ""}</div>
  </div>`;
}
// The week's title: "Sep 7 – 13, 2026", "Aug 31 – Sep 6, 2026", "Dec 28, 2026 – Jan 3, 2027"
function calendarWeekTitle(date) {
  const a = weekStart(date), b = addDays(a, 6);
  const md = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8))}`;
  if (a.slice(0, 7) === b.slice(0, 7)) return `${md(a)} – ${Number(b.slice(8))}, ${b.slice(0, 4)}`;
  if (a.slice(0, 4) === b.slice(0, 4)) return `${md(a)} – ${md(b)}, ${b.slice(0, 4)}`;
  return `${md(a)}, ${a.slice(0, 4)} – ${md(b)}, ${b.slice(0, 4)}`;
}
// The "No date" tray (Month and Week): open Items without a due date, beside the grid. It starts open on desktop and tablet, closed on a
// phone, and the choice is kept per device (localStorage td-calendar-tray, "1" or "0").
function calendarTrayOpen() {
  if (ui.calTray != null) return ui.calTray;
  let stored = null;
  try { stored = localStorage.getItem("td-calendar-tray"); } catch { /* private mode */ }
  return stored == null ? !window.matchMedia("(max-width: 600px)").matches : stored === "1";
}
function setCalendarTray(open) {
  ui.calTray = open;
  try { localStorage.setItem("td-calendar-tray", open ? "1" : "0"); } catch { /* the flag lives for the session */ }
}
// Open top-level Items in the shown Lists without a due date (start-only ones count); the filters apply, and while they hide some the count reads "1 of 5".
function calendarTrayRows() {
  if (ui.route.screen !== "project") return { rows: [], total: 0 };
  const lists = new Set(viewLists(ui.route.projectId).map((list) => list.id));
  const open = db.items.filter((item) => lists.has(item.listId) && !item.parentId && !item.archived && !item.inbox && !item.due && !item.done);
  return { rows: sortedItems(open.filter(isVisible)), total: open.length };
}
function calendarTrayCount() {
  const { rows, total } = calendarTrayRows();
  return ui.filters.length && rows.length !== total ? `${rows.length} of ${total}` : String(rows.length);
}
function calendarTrayHtml() {
  const { rows } = calendarTrayRows();
  const body = rows.length ? `<div class="cal-tray-list" role="list">${rows.map((item) => {
    const list = listById(item.listId);
    const meta = (prefs.showIds || list) ? `<span class="cal-tray-meta">${prefs.showIds ? `<span class="cal-tray-key">${esc(itemKey(item))}</span>` : ""}${list ? `<span>${esc(list.name)}</span>` : ""}</span>` : "";
    return `<div class="cal-tray-row" role="listitem"><button type="button" class="cal-tray-item" data-act="open-item" data-id="${esc(item.id)}" data-focus-target="tray-${esc(item.id)}" data-drag-kind="item" data-drag-id="${esc(item.id)}" draggable="${!ui.selecting}" title="${esc(item.title)}"><span class="cal-tray-name">${esc(item.title)}</span>${meta}</button><button type="button" class="cal-tray-date" data-menu-trigger="due" data-id="${esc(item.id)}" data-tip="Set due date" aria-label="Set due date for ${esc(item.title)}">${icon("calendar-plus", 16)}</button></div>`;
  }).join("")}</div>`
    : `<div class="cal-tray-note"><b>No items without a date</b><span>Drag an Item here to clear its due date.</span></div>`;
  return `<aside class="cal-tray" id="cal-tray" aria-label="Items without a due date" data-drop-tray>
    <div class="cal-tray-head"><h3>No date</h3><span class="cal-tray-count">${calendarTrayCount()}</span><button type="button" class="cal-tray-close" data-act="cal-tray-close" aria-label="Hide Items without a date">${icon("x", 16)}</button></div>
    <div class="cal-tray-hint">Drop to clear the due date</div>${body}</aside>`;
}
// Week heights: the weeks area split into whole pixels (the remainder handed out from the top), never less than the
// bar lanes plus one chip row; a day shows the chips that fit and "+n more" for the rest (Week shows them all and its rows grow).
function fitCalendarItems(root) {
  const area = root.querySelector(".cal-weeks");
  if (!area) return;
  const active = document.activeElement;
  const weeks = [...area.querySelectorAll(".cal-week")];
  const isWeek = ui.calPeriod === "week";
  const lane = Number.parseFloat(getComputedStyle(weeks[0]).getPropertyValue("--cal-lane")) || 20;
  const pitch = Number.parseFloat(getComputedStyle(root).getPropertyValue("--size-cal-chip-pitch")) || 20;
  const whole = Math.floor(area.getBoundingClientRect().height);
  const base = whole > 0 ? Math.floor(whole / weeks.length) : 110;
  const rest = whole > 0 ? whole - base * weeks.length : 0;
  weeks.forEach((week, index) => {
    const lanes = Number(week.dataset.lanes) || 0;
    const h = Math.max(base + (index < rest ? 1 : 0), 30 + lanes * lane + pitch);
    week.style.setProperty("--lanes", String(lanes));
    week.style.gridTemplateRows = `var(--cal-numrow) ${lanes ? `repeat(${lanes}, var(--cal-lane))` : ""} minmax(0, 1fr)`;
    if (isWeek) { week.style.height = ""; week.style.minHeight = `${h}px`; } else { week.style.minHeight = ""; week.style.height = `${h}px`; }
    const slots = Math.max(0, Math.floor((h - 30 - lanes * lane) / pitch));
    week.querySelectorAll(".cal-items").forEach((box) => {
      const chips = [...box.querySelectorAll(".cal-chip")];
      const more = box.querySelector(".cal-more");
      const keep = isWeek || chips.length <= slots ? chips.length : Math.max(0, slots - 1);
      chips.forEach((chip, i) => { chip.hidden = i >= keep; });
      more.hidden = chips.length <= keep;
      more.textContent = `+${chips.length - keep} more`;
    });
  });
  if (active?.matches(".cal-chip") && active.isConnected) {
    if (active.hidden) {
      const more = active.closest(".cal-items")?.querySelector(".cal-more")
        || root.querySelector(`[data-calendar-date="${active.dataset.calGrabStart}"] .cal-more`);
      (more && !more.hidden ? more : root.querySelector("#calendar-period"))?.focus();
    } else if (document.activeElement !== active) active.focus({ preventScroll: true });
  }
}
function selectCalendarDay(cell) {
  ui.calFocus = cell.dataset.date;
  document.querySelectorAll("[data-calendar-date]").forEach((c) => { c.tabIndex = c === cell ? 0 : -1; });
}
// A click on a day selects it; a double-click, "+" or N adds an Item due that day ("New Item" in the default List, one Undo) and opens it with its title selected
function openCalendarAdd(date) {
  const preferred = defaultList(ui.route.projectId);
  const list = preferred && !preferred.hidden ? preferred : viewLists(ui.route.projectId)[0];
  if (!list) {
    const hasLists = listsOf(ui.route.projectId).length > 0;
    ui.addingList = !hasLists;
    if (!hasLists) autofocus = "add-list";
    showToast(hasLists ? "Show a List before creating dated Items" : "Add a List before creating dated Items");
    go({ ...ui.route, view: "list", itemId: null });
    return;
  }
  let made = null;
  ui.calFocus = date;
  commit(() => { made = addItem(list.id, "New Item"); if (made) made.due = date; }, `Added an Item due ${formatDate(date)} to ${list.name}`);
  if (made) openItem(made.id, true);
}
// Dragging a chip, a range bar or a Day row onto a day moves the Item (a range keeps its length); an Item without a date gets that day as its due date.
function rescheduleItem(item, date, grabbedDate) {
  if (!item.due) { applyDue(item, date); return; }
  const shift = daysBetween(grabbedDate || item.due, date);
  if (!shift) return;
  setItemDates(item, item.start ? addDays(item.start, shift) : null, addDays(item.due, shift));
}
// The drop cue and the drop itself: a day (or the Day list) takes the Item; the No date tray clears its due date.
let calPointerX = 0;
document.addEventListener("pointerdown", (e) => { calPointerX = e.clientX; }, true);
document.addEventListener("mousedown", (e) => { calPointerX = e.clientX; }, true);
function calendarGrabbedDate(el) { return el.dataset.calGrabStart ? calendarChipDate(el, calPointerX) : undefined; }
function calendarDragCue(drag, target, x) {
  if (ui.route.view !== "calendar" || drag.kind !== "item") return false;
  const trayEl = drag.grabbedDate ? target.closest("[data-drop-tray]") : null;
  if (trayEl) { trayEl.classList.add("is-drop"); hideLine(); return true; }
  const date = calendarDropDate(target, x);
  if (date) { document.querySelector(`[data-calendar-date="${date}"]`)?.classList.add("is-drop"); document.querySelector(`.cal-day-list[data-drop-day="${date}"]`)?.classList.add("is-drop"); hideLine(); return true; }
  return false;
}
function calendarDrop(drag, target, x) {
  if (ui.route.view !== "calendar" || drag.kind !== "item") return false;
  const item = itemById(drag.id);
  if (drag.grabbedDate && target.closest("[data-drop-tray]")) {
    if (item?.due) commit(() => { item.due = null; item.time = null; log(item, item.start ? "cleared the due date" : "cleared the dates"); }, `Due date cleared · ${quote(item.title)}`);
    return true;
  }
  const date = calendarDropDate(target, x ?? calPointerX);
  if (!date) return false;
  if (!item) return true;
  commit(() => rescheduleItem(item, date, drag.grabbedDate), item.due ? `Rescheduled ${quote(item.title)}` : `Due date set to ${dayWithWeekday(date)} · ${quote(item.title)}`);
  return true;
}
// Keyboard: arrows move the day focus, PageUp / PageDown the period, Enter opens the day, N adds an Item on it.
function onCalendarKey(e) {
  if (ui.route.screen !== "project" || ui.route.view !== "calendar" || ui.route.itemId) return false;
  // A modified key (Ctrl / ⌘ + ← → moves an Item to the next List, Shift + arrows extend a selection) or the second key of a chord (G then ↑ / ↓) is not the Calendar's
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || ui.chord) return false;
  const cell = e.target.closest("[data-calendar-date]");
  if (e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); shiftCalendar(e.key === "PageUp" ? -1 : 1, !!cell); return true; }
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
    if (!cell) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return false;
      e.preventDefault(); shiftCalendar(e.key === "ArrowLeft" ? -1 : 1); return true;
    }
    const date = cell.dataset.calendarDate;
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const next = offset != null ? addDays(date, offset) : addDays(weekStart(date), e.key === "End" ? 6 : 0);
    e.preventDefault(); ui.calDate = next; ui.calFocus = next; autofocus = `cal-${next}`; render(); return true;
  }
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-calendar-date]")) { e.preventDefault(); ui.calDate = e.target.dataset.calendarDate; ui.calPeriod = "day"; ui.calFocus = null; rememberCalendarPeriod(ui.route.projectId, "day"); render(); return true; }
  if (e.key.toLowerCase() === "n") { e.preventDefault(); openCalendarAdd(ui.calFocus || calendarDate()); return true; }
  return false;
}
// The view switcher and the Calendar's own buttons (called first in onAction).
function calendarAction(name, el) {
  if (name === "set-view") { setProjectView(el.dataset.view); return true; }
  if (name === "cal-prev" || name === "cal-next") { shiftCalendar(name === "cal-prev" ? -1 : 1); return true; }
  if (name === "cal-today") { ui.calDate = todayIso(); ui.calFocus = todayIso(); render(); return true; }
  if (name === "cal-day" || name === "cal-month") { ui.calDate = el.dataset.date; ui.calPeriod = name === "cal-day" ? "day" : "month"; ui.calFocus = null; rememberCalendarPeriod(ui.route.projectId, ui.calPeriod); render(); return true; }
  if (name === "cal-add") { openCalendarAdd(el.dataset.date); return true; }
  if (name === "cal-select") { selectCalendarDay(el); return true; }
  if (name === "cal-tray") { setCalendarTray(!calendarTrayOpen()); autofocus = "cal-tray-toggle"; render(); return true; }
  if (name === "cal-tray-close") { setCalendarTray(false); autofocus = "cal-tray-toggle"; render(); return true; }
  return false;
}
function calendarChange(el) {
  const key = el.dataset.keep;
  if (key === "calendar-period" && CALENDAR_PERIODS.includes(el.value)) { setCalendarPeriod(el.value); return true; }
  return false;
}
// G then C / L: Calendar / List view
function calendarChord(k) {
  if (ui.route.screen !== "project" || (k !== "c" && k !== "l")) return false;
  setProjectView(k === "c" ? "calendar" : "list");
  return true;
}
// A double-click on a day's empty space adds an Item there (a click only selects the day)
document.addEventListener("dblclick", (e) => {
  const cell = e.target.closest?.("[data-calendar-date]");
  if (!cell || e.target.closest("button, input, a") || ui.route.screen !== "project" || ui.route.view !== "calendar" || ui.route.itemId) return;
  openCalendarAdd(cell.dataset.calendarDate);
});
function renderProjectView() { return ui.route.view === "calendar" ? renderCalendar() : renderList(); }
function screenBody() {
  if (ui.route.screen === "inbox") return renderInbox();
  if (ui.route.screen === "projects") return renderProjects();
  if (ui.route.screen === "groups") return renderGroups();
  if (ui.route.screen === "archive") return renderArchive();
  if (ui.route.screen === "settings") return renderSettings();
  if (ui.route.screen === "docs") return renderDocs();
  if (ui.route.screen === "search") return renderSearchPage();
  const project = projectById(ui.route.projectId);
  return `<h1 class="sr-only">${esc(screenTitle())}</h1>${project && project.archivedAt ? renderArchivedProject(project) : renderProjectView()}`;
}
function screenTitle() {
  if (ui.route.screen === "project") return (projectById(ui.route.projectId) || {}).name || "Todoi";
  if (ui.route.screen === "inbox") return "Inbox";
  if (ui.route.screen === "projects") return "Projects";
  if (ui.route.screen === "groups") return "Project groups";
  if (ui.route.screen === "archive") return ui.archiveTab === "trash" ? "Trash" : "Archive";
  if (ui.route.screen === "settings") return "Settings";
  if (ui.route.screen === "docs") return "Docs";
  if (ui.route.screen === "search") return "Search";
  return "Todoi";
}
function chipRow() {
  if (ui.route.screen !== "project" || projectById(ui.route.projectId)?.archivedAt) return "";
  const bits = [viewsRow(), filterRowHtml(), sortRowHtml()].filter(Boolean);
  return bits.length ? `<div class="td-chips" role="region" aria-label="Views, filters and sorting">${bits.join("")}</div>` : "";
}
function filterLabel(f) {
  const o = filterOptions(ui.route.projectId).find((x) => x.type === f.type && x.value === f.value);
  if (o) return o.label;
  if (f.type === "assignee") return (person(f.value) || {}).name || "Assignee";
  if (f.type === "label") return "Label";
  return f.value;
}
function subnav() {
  if (ui.route.screen !== "project" || projectById(ui.route.projectId)?.archivedAt) return "";
  const v = ui.route.view || "list";
  const tipKbd = (hint) => prefs.suggestShortcuts && SHORTCUT_HINTS[hint] ? ` data-tip-kbd="${esc(SHORTCUT_HINTS[hint][0][0])}"` : "";
  const segBtn = (id, ic, label) => `<button type="button" class="td-subnav-seg" data-act="set-view" data-view="${id}" aria-pressed="${v === id}" data-tip="${esc(label)}"${tipKbd(`view-${id}`)}>${viewGlyph(ic)}<span class="seg-label">${esc(label)}</span></button>`;
  const act = (id, ic, label, on, hint) => `<button type="button" class="td-subnav-action${on ? " is-on" : ""}" data-menu-trigger="${id}" aria-expanded="${ui.menu && ui.menu.id === id ? "true" : "false"}" data-tip="${esc(label)}"${hint ? tipKbd(hint) : ""}>${icon(ic, 16)}<span class="act-label">${esc(label)}${on ? " (active)" : ""}</span>${on ? '<i class="dot"></i>' : ""}</button>`;
  const openMenu = ui.menu && TOOLBAR_MENUS.includes(ui.menu.id) ? ` data-open-menu="${ui.menu.id}"` : "";
  // The actions lead and the view group follows them: "Views" (a word among the glyphs) after a hairline that sets it apart.
  return `<div class="td-subnav"${openMenu}>
    <div class="td-subnav-actions">
    ${act("filter", "filter", "Filter", ui.filters.length > 0, "filter")}
    ${act("sort", "arrow-up-narrow-wide", "Sort", sortIsOn() || (v === "list" && !!ui.group), "sort")}
    ${act("style", "palette", "Appearance", false)}
    ${act("members", "users", "Members", false)}
    ${act("share", "share", "Share", false)}
    <button type="button" class="td-subnav-action td-subnav-more" data-menu-trigger="more" aria-expanded="${ui.menu && ui.menu.id === "more" ? "true" : "false"}" aria-label="More" data-tip="More">${icon("ellipsis", 16)}</button>
    </div>
    <div class="td-subnav-views" role="group" aria-label="View"><button type="button" class="td-subnav-seg td-subnav-views-toggle" data-act="toggle-views" aria-expanded="${ui.viewsOpen}" aria-controls="saved-views" aria-label="${ui.viewsOpen ? "Hide saved views" : "Show saved views"}">Views</button>${segBtn("list", "list", "List")}
    ${segBtn("board", "kanban", "Board")}
    ${segBtn("calendar", "calendar", "Calendar")}</div>
  </div>`;
}
// The rail: collapsible group sections (role="group", aria-expanded headers),
// project rows with a ⋯ Settings menu, Projects / Project groups / Inbox rows with a trailing +, and
// labels that wrap to two lines. Below the desktop class it is a modal <dialog> sheet: focus moves in
// and stays inside, Escape, the scrim or × closes it, and focus returns to the toggle.
function sidebar() {
  const mobile = isMobile();
  if (mobile && !ui.drawer) return "";
  const unread = prefs.inboxBadge ? db.items.filter((i) => i.inbox && !i.parentId && !i.archived && i.unread).length : 0;
  // Desktop: group headers, nav rows and project rows drag to a new place (Alt+↑ / Alt+↓ on a focused row); not in the sheet.
  const canMove = !mobile;
  const keys = (kind, id, gid) => canMove ? ` data-sb-kind="${kind}" data-sb-id="${esc(id)}"${gid ? ` data-sb-gid="${esc(gid)}"` : ""} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" data-focus-target="sb-${esc(id)}"` : "";
  const source = (kind, id) => canMove ? ` draggable="true" data-drag-kind="${kind}" data-drag-id="${esc(id)}"` : "";
  const navRow = (n) => {
    const label = n.label + (n.id === "inbox" && unread ? ` ${unread} unread` : "");
    return `<div class="td-sidebar-rowwrap" data-sb-top="${n.id}" data-current="${ui.route.screen === n.id}"${source("sb-top", n.id)}><button type="button" class="td-sidebar-row" data-act="nav" data-screen="${n.id}" data-tip="${esc(n.tip)}" aria-label="${esc(`${label} — ${n.tooltip}`)}" aria-current="${ui.route.screen === n.id ? "true" : "false"}"${keys("top", n.id)}>${icon(n.icon, 16)}<span class="grow">${esc(n.label)}</span>${n.id === "inbox" && unread ? ` <span class="badge" aria-hidden="true">${unread > 99 ? "99+" : unread}</span>` : ""}</button><button type="button" class="td-sidebar-add" data-act="create" data-kind="${n.kind}" aria-label="${esc(n.addLabel)}" data-tip="${esc(n.addTip)}">${icon("plus", 14)}</button></div>`;
  };
  const projectRow = (p, g) => {
    if (ui.renamingSide === p.id) {
      return `<div class="td-sidebar-rowwrap" data-sb-gid="${esc(g.id)}"><div class="td-sidebar-row" data-static="true"><span class="proj-ico" style="--c:var(--label-${esc(p.color)})">${icon(p.icon, 16)}</span><input class="td-sidebar-rename" data-keep="side-rename" data-focus-target="side-rename" data-id="${esc(p.id)}" value="${esc(p.name)}" aria-label="Rename ${esc(p.name)}"></div></div>`;
    }
    return `<div class="td-sidebar-rowwrap" data-sb-pid="${esc(p.id)}" data-sb-gid="${esc(g.id)}" data-current="${ui.route.projectId === p.id}"${source("sb-project", p.id)}><button type="button" class="td-sidebar-row" data-act="open-project" data-id="${esc(p.id)}" data-drop-project="${esc(p.id)}" aria-current="${ui.route.projectId === p.id ? "true" : "false"}"${keys("project", p.id, g.id)}><span class="proj-ico" style="--c:var(--label-${esc(p.color)})">${icon(p.icon, 16)}</span><span class="grow">${esc(p.name)}</span></button><button type="button" class="td-sidebar-more" data-menu-trigger="project" data-id="${esc(p.id)}" aria-label="Settings for ${esc(p.name)}" data-tip="Project settings">${icon("ellipsis", 14)}</button></div>`;
  };
  const groupsById = new Map(sidebarGroups().map((x) => [x.g.id, x]));
  const blocks = [];
  for (const id of sidebarTopIds()) {
    if (groupsById.has(id)) { blocks.push({ group: groupsById.get(id) }); continue; }
    const last = blocks[blocks.length - 1];
    if (last && last.nav) last.nav.push(SIDEBAR_NAV.find((n) => n.id === id));
    else blocks.push({ nav: [SIDEBAR_NAV.find((n) => n.id === id)] });
  }
  const html = blocks.map((b) => {
    if (b.nav) return `<nav class="td-sidebar-nav">${b.nav.map(navRow).join("")}</nav>`;
    const { g, projects } = b.group;
    const open = !ui.sideClosed[g.id];
    const rows = open ? projects.map((p) => projectRow(p, g)).join("") : "";
    return `<div class="td-sidebar-group" role="group" aria-labelledby="side-group-${esc(g.id)}" data-sb-top="${esc(g.id)}"><div class="td-sidebar-head" data-sb-gid="${esc(g.id)}" data-sb-head="${esc(g.id)}"${source("sb-top", g.id)}><button type="button" class="td-side-label td-side-head" id="side-group-${esc(g.id)}" data-act="toggle-side-group" data-id="${esc(g.id)}" aria-expanded="${open}"${keys("top", g.id)}><span class="grow">${esc(g.name)}</span>${icon("chevron-down", 14)}</button></div>${rows}</div>`;
  }).join("");
  const body = `<div class="td-sidebar-scroll" data-scroll="side">${html}</div>`;
  if (mobile) return `<dialog class="td-sidebar td-sidebar-sheet" data-dialog-key="drawer" aria-label="Sidebar"><div class="td-sidebar-sheethead"><button type="button" class="td-iconbtn" data-act="close-drawer" aria-label="Hide sidebar">${icon("x", 18)}</button></div>${body}</dialog>`;
  return `<aside class="td-sidebar" aria-label="Sidebar" ${sidebarOpen() ? "" : "inert"}>${body}</aside>`;
}
function topnav() {
  const project = ui.route.screen === "project" ? projectById(ui.route.projectId) : null;
  const back = !project && ["inbox", "projects", "groups", "settings"].includes(ui.route.screen) ? backTarget() : null;
  const title = project
    ? (ui.renamingTitle
      ? `<input class="td-topnav-title" data-keep="ptitle" data-focus-target="ptitle" data-id="${esc(project.id)}" value="${esc(project.name)}" aria-label="Project name">`
      : `<button type="button" class="td-topnav-title" data-act="rename-title" data-focus-target="project-title" title="Click to rename" aria-label="${esc(`Rename Project: ${project.name}`)}"><span class="td-topnav-title-text">${esc(project.name)}</span><span class="td-topnav-title-pen" aria-hidden="true">${icon("pencil", 14)}</span></button>`)
    : back
      // On the pages outside a project the whole title is the Back button: a chevron leading the text, named "<title>: Back to <project>".
      ? `<button type="button" class="td-topnav-title td-topnav-back" data-act="go-back" data-back="true" data-focus-target="back" data-tip="Back to ${esc(back.project.name)}" aria-label="${esc(`${screenTitle()}: Back to ${back.project.name}`)}"><span class="td-topnav-backicon">${icon("chevron-left", 16)}</span><span class="td-topnav-title-text">${esc(screenTitle())}</span></button>`
      : `<h1 class="td-topnav-title">${esc(screenTitle())}</h1>`;
  // Unread Inbox Items while the sidebar is hidden: a dot on its toggle, said in the toggle's description (its name stays "Show sidebar").
  const hiddenUnread = !sidebarOpen() && prefs.inboxBadge ? db.items.filter((i) => i.inbox && !i.parentId && !i.archived && i.unread).length : 0;
  const toggle = `<span class="td-topnav-sbwrap"><button type="button" class="td-iconbtn" data-act="toggle-sidebar" aria-label="${sidebarOpen() ? "Hide sidebar" : "Show sidebar"}"${hiddenUnread ? ' aria-describedby="sbdot-text"' : ""} aria-expanded="${sidebarOpen()}" data-tip="${sidebarOpen() ? "Hide sidebar" : "Show sidebar"}">${panelToggleGlyph(prefs.sidebarLeft)}</button>${hiddenUnread ? `<span class="td-topnav-sbdot"><span aria-hidden="true" class="td-unread-dot"></span><span id="sbdot-text" hidden>${hiddenUnread} unread in the Inbox</span></span>` : ""}</span>`;
  const user = me();
  return `<header class="td-topnav">
    ${prefs.sidebarLeft ? toggle : ""}
    ${title}
    <div class="td-topnav-spacer"></div>
    ${subnav()}
    <div class="td-topnav-search">
      <span class="search-ico">${searchGlyph()}</span>
      <input data-keep="search" data-focus-target="search" type="search" aria-label="Search" placeholder="" value="${esc(ui.search)}" autocomplete="off">
      ${ui.search && ui.searchOn ? "" : `<span class="td-topnav-kbd">${MOD}K</span>`}
      ${ui.searchOn ? searchPop("search") : ""}
    </div>
    <button type="button" class="td-topnav-plus" data-menu-trigger="create" aria-label="Create" data-tip="Create"><svg class="ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.1 12.3L19.5 12.3"/><path d="M12.3 5.1L12.3 19.5"/></svg></button>
    <button type="button" class="td-avatarbtn" data-menu-trigger="user" aria-label="Account: ${esc(user.name)}" data-tip="Account">${icon("user", 16)}</button>
    ${prefs.sidebarLeft ? "" : toggle}
  </header>`;
}
function searchHits(q, mode) {
  const query = q.trim().toLowerCase();
  const hits = [];
  const items = db.items.filter((i) => !i.archived && (query || !i.parentId) && itemContainersLive(i));
  if (mode === "palette") {
    const pool = query
      ? items.filter((i) => i.title.toLowerCase().includes(query) || itemKey(i).toLowerCase().includes(query))
      : items.filter((i) => (ui.route.projectId ? i.projectId === ui.route.projectId && !i.inbox : i.inbox));
    pool.slice(0, 50).forEach((i) => hits.push({ type: "item", id: i.id }));
    return hits;
  }
  if (!query) {
    // No query: what was opened from the dropdown this session (Recent), then the first Projects and the Inbox, four a section.
    const alive = (r) => (r.type === "project" ? liveProjects().some((p) => p.id === r.id) : r.type === "group" ? !!groupById(r.id) : items.some((i) => i.id === r.id));
    ui.searchRecent.filter(alive).slice(0, 4).forEach((r) => hits.push({ type: r.type, id: r.id, section: "Recent" }));
    liveProjects().slice(0, 4).forEach((p) => hits.push({ type: "project", id: p.id }));
    items.filter((i) => i.inbox).slice(0, 4).forEach((i) => hits.push({ type: "item", id: i.id }));
    return hits;
  }
  liveProjects().filter((p) => p.name.toLowerCase().includes(query)).slice(0, 4).forEach((p) => hits.push({ type: "project", id: p.id }));
  db.groups.filter((g) => g.name.toLowerCase().includes(query)).slice(0, 4).forEach((g) => hits.push({ type: "group", id: g.id }));
  // Four rows a section: Items (matching a title, key or List name), then Inbox.
  const listName = (i) => (i.listId ? (listById(i.listId) || {}).name || "" : "").toLowerCase();
  const matched = items.filter((i) => i.title.toLowerCase().includes(query) || itemKey(i).toLowerCase().includes(query) || listName(i).includes(query));
  matched.filter((i) => !i.inbox).slice(0, 4).forEach((i) => hits.push({ type: "item", id: i.id }));
  matched.filter((i) => i.inbox).slice(0, 4).forEach((i) => hits.push({ type: "item", id: i.id }));
  return hits;
}
// The search dropdown's row: the key, then the title, then one meta word, all on the title's
// baseline. Project and group rows lead with the name (Minimal draws no project glyphs).
function searchRowHtml(hit, on) {
  const attrs = `type="button" tabindex="-1" class="hit${on ? " is-on" : ""}" data-act="open-hit" data-type="${hit.type}" data-id="${esc(hit.id)}"`;
  const mq = ui.search.trim().toLowerCase(); // the first match is underlined
  if (hit.type === "project") {
    const p = projectById(hit.id), g = groupById(p.groupId);
    return `<button ${attrs}><span class="hit-title">${markText(p.name, mq)}</span><span class="hit-meta">${esc(g ? g.name : "Project")}</span></button>`;
  }
  if (hit.type === "group") {
    const g = groupById(hit.id), n = liveProjects().filter((p) => p.groupId === g.id).length;
    return `<button ${attrs}><span class="hit-title">${markText(g.name, mq)}</span><span class="hit-meta">${n} ${n === 1 ? "project" : "projects"}</span></button>`;
  }
  const item = itemById(hit.id);
  // An Inbox row leads with the Inbox glyph where a Project's Item has its key
  const lead = item.inbox ? `<span class="hit-icon">${icon("inbox", 14)}</span>` : `<span class="hit-key">${esc(itemKey(item))}</span>`;
  return `<button ${attrs}>${lead}<span class="hit-title"${item.done ? ' data-done="true"' : ""}>${markText(item.title, mq)}</span><span class="hit-meta">${esc(searchMeta(item))}</span></button>`;
}
// Where a hit lives, in words: its parent for a Subitem, the List in the Project being viewed, else "Project · List".
function searchMeta(item) {
  if (item.parentId) { const parent = itemById(item.parentId); return `Subitem of ${parent ? parent.title : ""}`; }
  if (item.inbox || !item.projectId) return "Inbox";
  const list = item.listId ? (listById(item.listId) || {}).name || "" : "", project = projectById(item.projectId);
  return item.projectId === ui.route.projectId || !project ? list : `${project.name} · ${list}`;
}
function searchSection(hit) {
  if (hit.section) return hit.section;
  if (hit.type === "project") return "Projects";
  if (hit.type === "group") return "Project groups";
  return itemById(hit.id).inbox ? "Inbox" : "Items";
}
// A command palette row (the palette lists items only).
function hitHtml(hit, on) {
  const item = itemById(hit.id);
  const list = item.listId ? listById(item.listId) : null;
  const project = item.projectId ? projectById(item.projectId) : null;
  const sub = [project && project.name, list && list.name, item.inbox ? "Inbox" : ""].filter(Boolean).join(" · ");
  return `<button type="button" class="hit${on ? " is-on" : ""}" data-act="open-hit" data-type="item" data-id="${esc(item.id)}"><span class="grow"><span>${esc(item.title)}</span><span class="hit-sub">${esc(sub)}</span></span><span class="hit-key">${esc(itemKey(item))}</span></button>`;
}
// A palette Item row is one line: title, the List it sits in, its key.
function paletteHitHtml(hit, on) {
  const item = itemById(hit.id);
  const list = item.listId ? listById(item.listId) : null;
  return `<button type="button" class="hit${on ? " is-on" : ""}" data-act="open-hit" data-type="item" data-id="${esc(item.id)}"><span class="hit-title">${esc(item.title)}</span><span class="hit-meta">${esc(item.inbox ? "Inbox" : list ? list.name : "")}</span><span class="hit-key">${esc(itemKey(item))}</span></button>`;
}
// The key hints under the search dropdown and the command palette (the dropdown shows them while Suggest shortcuts is on).
const KEY_HINTS = "<span><kbd>↑↓</kbd> navigate</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span>";
function searchPop(mode) {
  const q = mode === "palette" ? ui.paletteQ : ui.search;
  const hits = searchHits(q, mode);
  const idx = mode === "palette" ? ui.paletteIndex : ui.searchIndex;
  if (mode === "palette") return hits.length ? hits.map((h, i) => hitHtml(h, i === idx)).join("") : `<div class="menu-note">No Items</div>`;
  // Section runs under a head each. --key-ch is the longest key shown, in characters: one key column, so every keyed title starts on one edge.
  const runs = [];
  hits.forEach((h, i) => {
    const label = searchSection(h);
    if (!runs.length || runs.at(-1).label !== label) runs.push({ label, rows: [] });
    runs.at(-1).rows.push(searchRowHtml(h, i === idx));
  });
  const keyCh = hits.reduce((n, h) => (h.type === "item" && !itemById(h.id).inbox ? Math.max(n, itemKey(itemById(h.id)).length) : n), 0);
  const body = hits.length
    ? `<div class="search-scroll" data-scroll="search"${keyCh ? ` style="--key-ch:${keyCh}"` : ""}>${runs.map((r, i) => `<div role="group" aria-labelledby="search-sec-${i}"><div class="search-head" id="search-sec-${i}">${r.label}</div>${r.rows.join("")}</div>`).join("")}</div>`
    : `<div class="search-empty" role="status">${q.trim() ? `No Projects or Items match ${esc(quote(q.trim(), Infinity))}` : "No items"}</div>`;
  // Outside the list, so the arrows never land on it: shift+Enter (or Enter when nothing matches) opens the Search page.
  const all = q.trim() ? `<button type="button" tabindex="-1" class="search-all" data-act="see-all">${icon("search", 14)}<span class="grow">See all results, with descriptions and Comments</span>${prefs.suggestShortcuts ? "<kbd>shift ↵</kbd>" : ""}</button>` : "";
  return `<div class="search-pop" data-popover>${body}${all}${prefs.suggestShortcuts ? `<div class="search-foot">${KEY_HINTS}</div>` : ""}</div>`;
}
function menuItem(act, label, ic, extra) {
  return `<button type="button" class="menu-item${extra && extra.danger ? " danger" : ""}${extra && extra.cls ? ` ${extra.cls}` : ""}" data-act="${act}" ${extra && extra.attrs ? extra.attrs : ""}>${ic ? icon(ic, 15) : ""}<span class="grow">${extra && extra.html ? extra.html : esc(label)}</span>${extra && extra.trail ? extra.trail : ""}</button>`;
}
function moveStepItems(item) {
  if (!item.parentId && !item.listId) return "";
  const sibs = siblingsOf(item), at = sibs.findIndex((s) => s.id === item.id);
  if (sibs.length < 2 || at < 0) return "";
  const step = (dir, label, ic, off) => menuItem("move-step", label, ic, { attrs: `data-id="${esc(item.id)}" data-dir="${dir}"${off ? " disabled" : ""}` });
  return step(-1, "Move up", "arrow-up", at === 0) + step(1, "Move down", "arrow-down", at === sibs.length - 1);
}
// The Item window's ⋯ menu and the Subitem rows' ⋯ menu drill inside the same menu: Back or Esc returns to the rows.
function drillHead(title, arrow = 13) {
  return `<div class="menu-drill-head"><button type="button" class="td-iconbtn" data-act="menu-back" aria-label="Back" data-focus-target="drill-back">${icon("arrow-left", arrow)}</button><span>${esc(title)}</span></div>`;
}
/** The Items a Subitem can be filed under: top-level Items of the same Project or Inbox, in board order. */
function pickableParents(item, exclude) {
  const order = new Map(listsOf(item.projectId || "").map((l, i) => [l.id, i]));
  return relationScope(item).filter((i) => !i.parentId && !exclude.includes(i.id)).sort((a, b) => (order.get(a.listId) ?? 1e9) - (order.get(b.listId) ?? 1e9) || a.position - b.position);
}
/** Make Subitem of… / Move to another Item…: a search field over the Items, a note under them. */
function parentPickerMenu(item, title, act, exclude, note) {
  const q = (ui.drillQ || "").trim().toLowerCase();
  const matches = pickableParents(item, exclude).filter((i) => !q || `${itemKey(i)} ${i.title} ${listById(i.listId)?.name || ""}`.toLowerCase().includes(q));
  const shown = matches.slice(0, 30);
  return `${drillHead(title)}${pickerSearch("drill-q", ui.drillQ || "", "Search Items…", "Search Items…")}
    <div class="item-pick-list">${shown.map((i) => itemPickRow(act, `data-id="${esc(item.id)}" data-target="${esc(i.id)}"${i.done ? ' data-done="true"' : ""}`, i)).join("") || `<div class="menu-note">No Items match</div>`}</div>
    ${matches.length > shown.length ? `<div class="menu-note">Showing ${shown.length} of ${matches.length}. Type a key or title to find the rest.</div>` : ""}${note ? `<div class="menu-note">${esc(note)}</div>` : ""}`;
}
/** Move / Copy to Project…: the other Projects in the sidebar's order, then the chosen Project's visible Lists. */
function transferMenu(m, item, copy) {
  const verb = copy ? "Copy" : "Move", title = `${verb} to Project`, file = m.id === "file";
  if (m.step === "list") {
    const project = projectById(m.projectId), lists = listsOf(m.projectId).filter((l) => !l.hidden);
    const note = copy ? "The copy gets its own key and starts without Comments or activity." : "Subitems, attachments and Comments move along. The key changes if the group differs. Labels are matched by name, and relations to Items left behind are removed.";
    return `<div class="menu-drill-head"><button type="button" class="td-iconbtn" data-act="transfer-back" aria-label="Back" data-focus-target="drill-back">${icon("arrow-left", 14)}</button><span>${esc(project ? `${verb} to ${project.name}` : title)}</span></div>`
      + (lists.length ? lists.map((l, n) => menuItem("transfer-list", l.name, STATUS_GLYPH[l.status] || "circle", { attrs: `data-id="${esc(item.id)}" data-list="${esc(l.id)}"${n ? "" : ' data-focus-target="drill-list"'}` })).join("") : `<div class="menu-note">This Project has no Lists yet.</div>`)
      + `<div class="menu-note">${esc(note)}</div>`;
  }
  const q = (ui.drillQ || "").trim().toLowerCase();
  // Not the Item's own Project (an Inbox Item has none, so it lists them all); a Project matches by its name or its group's.
  const rows = sidebarGroups().flatMap(({ g, projects }) => projects.filter((p) => p.id !== item.projectId).map((p) => ({ p, group: g.name })))
    .filter(({ p, group }) => !q || [p.name, group].some((s) => s.toLowerCase().includes(q)));
  // An Inbox Item's picker (its side panel's "Move to Project…") is the same panel in a popover: no Back, the title alone.
  return `${file ? `<div class="menu-drill-head"><span>${title}</span></div>` : drillHead(title, 14)}<div class="menu-search is-picker">${icon("search", 14)}<input data-keep="drill-q" data-focus-target="drill-q" value="${esc(ui.drillQ || "")}" placeholder="Search Projects…" aria-label="Search Projects…" autocomplete="off"></div>
    ${rows.map(({ p, group }, n) => menuItem("transfer-project", p.name, p.icon, { attrs: `data-id="${esc(item.id)}" data-project="${esc(p.id)}"`, cls: ui.drillMoved && n === Math.min(ui.drillIndex || 0, rows.length - 1) ? "is-active" : "", trail: `<span class="hit-sub">${esc(group)}</span>${icon("chevron-right", 13)}` })).join("") || `<div class="menu-note">No projects match</div>`}`;
}
function itemMenuBody(m, item) {
  const view = m.view || "main";
  if (view === "move" || view === "copy") return transferMenu(m, item, view === "copy");
  if (view === "subitem") return parentPickerMenu(item, "Make Subitem of", "make-subitem-of", [item.id], "This Item moves under the picked Item as a Subitem; its key stays.");
  const ids = `data-id="${esc(item.id)}"`, drill = (v, label, ic) => menuItem("drill-menu", label, ic, { attrs: `${ids} data-view="${v}" data-focus-target="drill-${v}"`, trail: icon("chevron-right", 13) });
  const blocked = subitems(item.id).length > 0;
  return (item.parentId ? "" : drill("move", "Move to Project…", "folder-input"))
    + menuItem("duplicate-item", "Duplicate", "copy", { attrs: ids })
    + drill("copy", "Copy to Project…", "folder-output")
    + (blocked ? menuItem("drill-menu", "Make Subitem of…", "corner-down-right", { attrs: `${ids} disabled`, trail: `<span class="hit-sub">has Subitems</span>` }) : drill("subitem", "Make Subitem of…", "corner-down-right"))
    + menuItem("copy-item-link", "Share", "share", { attrs: ids })
    + `<div class="menu-sep"></div>`
    + menuItem("archive-item", "Archive", "archive", { attrs: ids })
    + menuItem("delete-item", "Delete", "trash", { danger: true, attrs: ids });
}
// A list's ⋯ menu: Add an Item, Rename, Status role (drills into the role picker), Select all, Move left / right
// (up / down in List view; none past either end or while the lists are sorted), Hide List, and Delete List under a divider.
function listActionsMenu(list) {
  if (!list) return "";
  const vertical = ui.route.view === "list";
  const ids = viewLists(list.projectId).map((l) => l.id), at = ids.indexOf(list.id);
  const step = (dir, label, ic) => menuItem("reorder-list", label, ic, { attrs: `data-id="${esc(list.id)}" data-dir="${dir}"` });
  return menuItem("composer-open", "Add Item", "plus", { attrs: `data-list="${esc(list.id)}" data-top="true"` })
    + menuItem("rename-list", "Rename", "pencil", { attrs: `data-id="${esc(list.id)}"` })
    + menuItem("open-list-role", "Status role", "milestone", { attrs: `data-id="${esc(list.id)}"`, trail: `<span class="menu-trail">${esc(STATUS_LABEL[list.status] || "None")}</span>${icon("chevron-right", 14)}` })
    + menuItem("select-list", "Select all", "checksq", { attrs: `data-id="${esc(list.id)}"` })
    + (at > 0 ? step(-1, vertical ? "Move up" : "Move left", vertical ? "arrow-up" : "arrow-left") : "")
    + (at >= 0 && at < ids.length - 1 ? step(1, vertical ? "Move down" : "Move right", vertical ? "arrow-down" : "arrow-right") : "")
    + menuItem("toggle-list-hidden", "Hide List", "eye-off", { attrs: `data-id="${esc(list.id)}"` })
    + `<div class="menu-sep"></div>`
    + menuItem("delete-list", "Delete List", "trash", { danger: true, attrs: `data-id="${esc(list.id)}"` });
}
/** Status role: None and the five Statuses with the current one checked, the name's own reading as "Suggested", and the way to the project's link setting. */
function listRoleMenu(list) {
  if (!list) return "";
  const suggestion = list.status == null ? suggestedRoleForTitle(list.name) : null;
  const row = (value, label) => menuItem("set-list-role", label, "", { attrs: `data-id="${esc(list.id)}" data-value="${value}"`, trail: `${suggestion && suggestion === value ? '<span class="menu-trail">Suggested</span>' : ""}${(list.status || "") === value ? icon("check", 14) : ""}` });
  return `<button type="button" class="menu-item" data-act="open-menu" data-menu="list" data-list="${esc(list.id)}">${icon("chevron-left", 15)} Status role</button><div class="menu-sep"></div>`
    + [["", "None"], ...Object.entries(STATUS_LABEL)].map(([value, label]) => row(value, label)).join("")
    + `<div class="menu-note">Identifies the workflow stage this List represents. The Project's “Link Lists to Status” setting decides whether moves update Item Status.</div><div class="menu-sep"></div>`
    + menuItem("project-settings", "Manage List–status links…", "link-2", { attrs: `data-id="${esc(list.projectId)}"` });
}
function menuBody(m) {
  if (m.id === "select") return selectMenuBody(m);
  if (m.id === "more") return MORE_ROWS.map(([target, label, ic]) => menuItem("more-pick", label, ic, { attrs: `data-target="${target}"` })).join("");
  const item = m.itemId ? itemById(m.itemId) : null;
  if (m.id === "item-menu" && item) return itemMenuBody(m, item);
  if (m.id === "hidden-lists") return hiddenListsMenu();
  if (m.id === "card" && item) return boardCardMenu(item);
  if (m.id === "move" && item) return boardMoveMenu(item);
  if (m.id === "make-sub" && item) return makeSubMenu(item);
  if (m.id === "list") return listActionsMenu(listById(m.listId));
  if (m.id === "list-role") return listRoleMenu(listById(m.listId));
  if (m.id === "status" && item && m.quick) return cardStatusMenu(item);
  if (m.id === "status" && item) {
    // "No status" leads, the current one is checked; Status never moves the Item (Status follows List: only a move does).
    const cur = statusKey(item);
    const row = (value, name) => menuItem("set-status", name, STATUS_GLYPH[value] || "circle-off", { attrs: `data-id="${esc(item.id)}" data-value="${value}"`, trail: (cur || "") === value ? icon("check", 14) : "" }); // each row leads with its Status's glyph, No status with the struck circle
    const linked = !item.inbox && !item.parentId && item.projectId && projectById(item.projectId)?.linkStatuses !== false;
    return row("", "No status") + Object.entries(STATUS_LABEL).map(([id, name]) => row(id, name)).join("") + `<div class="menu-sep"></div>`
      + `<div class="menu-note" title="A List can give the Items moved into it a Status. Picking a Status here never moves the Item.">${linked ? "Editing Status never moves the Item. A List with a Status role sets it when the Item moves there." : "Status is set here or by a linked List move. Editing it never moves the Item."}</div>`;
  }
  if (m.id === "Label") return labelOptionsMenu(m.itemId);
  if (m.id === "Archive entry") return archiveMenu(m.itemId);
  if (m.id === "viewtab") return viewTabMenu(m.itemId);
  if (m.id === "viewsave") return saveViewMenu();
  if (m.id.startsWith("bulk-")) return bulkMenu({ labels: "label", people: "person" }[m.id.slice(5)] || m.id.slice(5));
  if (m.id === "filter") return filterMenu();
  if (m.id === "sort") return sortMenu();
  if (m.id === "style") return styleMenu();
  if (m.id === "members") return membersMenu();
  if (m.id === "share") return shareMenu();
  if (m.id === "create") {
    // The Create menu's rows, in order.
    return menuItem("create", "New Item", "checksq", { attrs: 'data-kind="item"' })
      + (ui.route.screen === "project" ? menuItem("create", "New List", "list", { attrs: 'data-kind="list"' }) : "") // a List needs a Project to join
      + menuItem("create", "New Project", "folder", { attrs: 'data-kind="project"' })
      + menuItem("create", "New Project group", "folders", { attrs: 'data-kind="group"' });
  }
  if (m.id === "user") {
    const u = me();
    // The account row: the name over the address. There is no account page, so the row names the local
    // demo profile and is not a button. Archive is reached from Settings › Archive and Trash.
    return `<div class="menu-item menu-account">${icon("user", 15)}<span class="grow">${esc(u.name)}<span class="hit-sub">${esc(u.email)}</span></span></div>`
      + menuItem("nav", "Settings", "settings", { attrs: 'data-screen="settings"' })
      + menuItem("reset-data", "Reset demo data", "undo");
  }
  if (m.id === "project") {
    // The sidebar's ⋯ and the Projects page's ⋯ list the same rows; the page leads with Project settings. Minimal shows no project glyphs, so there is no Change icon.
    const at = { attrs: `data-id="${esc(m.itemId)}"${m.where === "page" ? ' data-where="page"' : ""}` };
    const settings = menuItem("project-settings", "Project settings", "settings", at);
    const rename = menuItem("rename-project", "Rename", "pencil", at);
    const duplicate = menuItem("duplicate-project", "Duplicate", "copy", at);
    return (m.where === "page" ? settings + rename + duplicate : rename + duplicate + settings)
      + `<div class="menu-sep"></div>`
      + menuItem("archive-project", "Archive", "archive", at)
      + menuItem("delete-project", "Delete", "trash", { danger: true, attrs: at.attrs });
  }
  if (m.id === "sub" && item) {
    if (m.view === "move") return parentPickerMenu(item, "Move to another Item", "move-sub-to", [item.id, item.parentId], "");
    return menuItem("open-item", `Open ${itemKey(item)}`, "external-link", { attrs: `data-id="${esc(item.id)}"`, html: `Open <span class="open-key">${esc(itemKey(item))}</span>` })
      + (item.parentId ? menuItem("convert-sub", "Convert to Item", "arrow-up-from-line", { attrs: `data-id="${esc(item.id)}"` })
        + menuItem("drill-menu", "Move to another Item…", "corner-down-right", { attrs: `data-id="${esc(item.id)}" data-view="move" data-focus-target="drill-move"`, trail: icon("chevron-right", 13) }) + moveStepItems(item) : "")
      + `<div class="menu-sep"></div>` + menuItem("delete-item", "Delete", "trash", { danger: true, attrs: `data-id="${esc(item.id)}"` });
  }
  if (m.id === "file" && item) return transferMenu(m, item, false);
  const listRow = (l) => menuItem("move-list", l.name, STATUS_GLYPH[l.status] || "circle", { attrs: `data-id="${esc(item.id)}" data-list="${esc(l.id)}"`, trail: l.id === item.listId ? icon("check", 14) : "" });
  if (m.id === "listpick" && item) {
    const lists = listsOf(item.projectId);
    // The rows wear the List's glyph, and the Item window never offers "Create new List"
    return lists.map(listRow).join("")
      + `<div class="menu-sep"></div>` + menuItem("project-settings", "Status follows List…", "link", { attrs: `data-id="${esc(item.projectId)}" title="Choose which Status each List gives the Items moved into it"` });
  }
  // M on a focused row: a quick picker, a "Move to List…" search over the Lists with their glyphs (no footer, unlike the Item window's List menu)
  if (m.id === "listquick" && item) {
    const q = (ui.listQ || "").trim().toLowerCase();
    return pickerSearch("list-q", ui.listQ || "", "Move to List…", "Move to List")
      + listsOf(item.projectId).filter((l) => !q || l.name.toLowerCase().includes(q)).map(listRow).join("");
  }
  if (m.id === "priority" && item) {
    const rows = ["URGENT", "HIGH", "MEDIUM", "LOW"].map((p) => menuItem("set-priority", PRIO_LABEL[p], "flag", { attrs: `data-id="${esc(item.id)}" data-value="${p}"`, trail: item.priority === p ? icon("check", 16) : "" })).join("");
    return rows + menuItem("set-priority", "No priority", "flag-off", { attrs: `data-id="${esc(item.id)}" data-value=""`, trail: item.priority ? "" : icon("check", 16) });
  }
  if (m.id === "due" && item) return dueMenu(item);
  if (m.id === "labels" && item) return labelMenu(item);
  if (m.id === "people" && item) return peopleMenu(item);
  if (m.id === "cover" && item) return coverMenu(item);
  if (m.id === "repeat" && item) return repeatMenu(item);
  if (m.id === "relations" && item) return relationMenu(item);
  if (m.id === "attach" && item) return attachMenu(item);
  if (m.id === "react" && item) return reactMenu(item, m.att);
  const att = m.id === "attachment" && item ? (item.attachments || []).find((a) => a.id === m.att) : null;
  if (att) return attachmentMenu(item, att);
  return "";
}
// The Dates picker: Due, "Add start date" → Start, Time once a due exists, quick picks, one month grid writing into
// the active field (start auto-advances to due; the span shades between), Clear. Every change applies at once with its Undo toast.
const isDueMenu = () => ui.menu?.id === "due";
const dpItem = () => (ui.dateDraft ? itemById(ui.dateDraft.id) : null);
function datePickerState(item) {
  if (!ui.dateDraft || ui.dateDraft.id !== item.id) {
    ui.dateDraft = { id: item.id, active: "due", showStart: !!item.start, typed: { start: "", due: "", time: item.time ? formatTime(item.time) : "" } };
  }
  return ui.dateDraft;
}
function dayWithWeekday(iso, withYear) { return `${WEEKDAYS[dateObject(iso).getDay()].slice(0, 3)}, ${formatDate(iso, withYear)}`; }
function dueMenu(item) {
  const dueOnly = false;
  const st = datePickerState(item);
  const S = dueOnly ? "" : item.start || "", D = item.due || "", T = item.time || "";
  // The grid opens on the month of the active field (empty: this month)
  const ym = ui.menu.month || ((st.active === "start" ? S : D) || "").slice(0, 7) || thisMonth();
  ui.menu.month = ym;
  const field = (k, label, val, ph) => {
    const typed = st.typed[k];
    const g = typed.trim() ? typedDate(typed) : null;
    const tail = g ? `<span class="td-date-picker-preview">${esc(dayWithWeekday(g))}</span>`
      : typed.trim() ? `<span class="td-date-picker-preview" data-invalid="true">Not a date</span>`
      : val ? `<button type="button" class="td-date-picker-clear" data-act="dp-clear-field" data-field="${k}" aria-label="Clear ${label.toLowerCase()} date">${icon("x", 12)}</button>` : "";
    return `<div class="td-date-picker-field" data-field="${k}"${st.active === k ? ' data-active="true"' : ""}><span class="td-date-picker-label">${label}</span><input class="td-date-picker-input" data-keep="date-${k}" data-field="${k}" data-focus-target="date-${k}" autocomplete="off" placeholder="${esc(val ? formatDate(val) : ph)}" title="${esc(DATE_EXAMPLES)}" aria-label="${label} date" value="${esc(typed)}"${typed.trim() && !g ? ' aria-invalid="true"' : ""}>${tail}</div>`;
  };
  const tGuess = parseTimeText(st.typed.time);
  const timeField = !dueOnly && D ? `<div class="td-date-picker-field" data-field="time"${st.active === "time" ? ' data-active="true"' : ""}><span class="td-date-picker-label">Time</span><input class="td-date-picker-input" data-keep="date-time" data-field="time" data-focus-target="date-time" autocomplete="off" placeholder="Add a time: 14:30, 2pm" aria-label="Due time" value="${esc(st.typed.time)}"${st.typed.time.trim() && !tGuess ? ' aria-invalid="true"' : ""}>${st.typed.time.trim() && !tGuess ? `<span class="td-date-picker-preview" data-invalid="true">Not a time</span>` : T && !st.typed.time ? `<button type="button" class="td-date-picker-clear" data-act="dp-clear-field" data-field="time" aria-label="Clear time">${icon("x", 12)}</button>` : ""}</div>` : "";
  const addStart = !dueOnly && !st.showStart ? `<button type="button" class="td-date-picker-addstart" data-act="dp-add-start">${icon("plus", 12)} Add start date</button>` : "";
  const quick = DATE_QUICK_PICKS.map(([label, phrase]) => `<button type="button" class="td-btn" data-act="dp-quick" data-phrase="${phrase}">${label}</button>`).join("");
  // The month: 6 weeks, the day writing into the active field; the picked day in ink, the span between start and due shaded
  const [vy, vm] = ym.split("-").map(Number);
  const first = new Date(vy, vm - 1, 1);
  const lead = (first.getDay() - (prefs?.weekStart ?? 1) + 7) % 7;
  const gridStart = addDays(`${ym}-01`, -lead);
  const selected = st.active === "start" ? S : D;
  const minDay = st.active === "due" && S ? S : "";
  const tabStop = [selected, todayIso()].find((iso) => iso && iso.slice(0, 7) === ym) || `${ym}-01`;
  const weekdays = calendarDays().map((name) => `<span class="td-date-calendar-weekday" role="columnheader" aria-label="${name}">${name.slice(0, 2)}</span>`).join("");
  const rows = Array.from({ length: 6 }, (_, w) => `<div class="td-date-calendar-row" role="row">${Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(gridStart, w * 7 + i);
    const dis = !!minDay && iso < minDay;
    const inRange = !!S && !!D && iso > S && iso < D;
    const edge = S && D && S !== D ? (iso === S ? "start" : iso === D ? "end" : "") : "";
    return `<div class="td-date-calendar-cell" role="gridcell"><button type="button" class="td-date-calendar-day" data-act="dp-day" data-date="${iso}" data-focus-target="dp-${iso}"${iso.slice(0, 7) !== ym ? ' data-outside="true"' : ""}${iso === todayIso() ? ' data-today="true" aria-current="date"' : ""}${dis ? ' data-disabled="true" aria-disabled="true"' : ""}${inRange ? ' data-in-range="true"' : ""}${edge ? ` data-range-edge="${edge}"` : ""}${iso === selected ? ' aria-pressed="true"' : ""} aria-label="${esc(dayWithWeekday(iso))}" tabindex="${iso === tabStop ? 0 : -1}">${Number(iso.slice(8))}</button></div>`;
  }).join("")}</div>`).join("");
  // The picker's foot always names the year (the fields and the preview leave out this year's)
  const current = D ? dayWithWeekday(D, true) + (T ? ` · ${formatTime(T)}` : "") : S ? "Start only" : "No date";
  return `<div class="td-date-picker" data-date-picker>
    <div class="td-date-picker-fields">${!dueOnly && st.showStart ? field("start", "Start", S, "Add a start date") : ""}${field("due", "Due", D, "Type a date…")}${timeField}${addStart}</div>
    <div class="td-date-picker-quick">${quick}</div>
    <div class="td-date-calendar">
      <div class="td-date-calendar-head"><button type="button" class="td-iconbtn" data-act="due-month" data-dir="-1" aria-label="Previous month">${icon("chevron-left", 16)}</button><span class="td-date-calendar-title" aria-live="polite">${esc(monthLabel(ym))}</span><button type="button" class="td-iconbtn" data-act="due-month" data-dir="1" aria-label="Next month">${icon("chevron-right", 16)}</button></div>
      <div class="td-date-calendar-body" role="grid" aria-label="${esc(monthLabel(ym))}" data-dp-grid><div class="td-date-calendar-week" role="row">${weekdays}</div><div class="td-date-calendar-grid" role="rowgroup">${rows}</div></div>
    </div>
    <div class="td-date-picker-foot"><span class="td-date-picker-current">${esc(current)}</span>${S || D ? `<button type="button" class="td-btn td-btn-quiet" data-act="dp-clear">${icon("x", 16)} Clear</button>` : ""}</div>
  </div>`;
}
// What a picker change says in its toast
function datesMessage(next, prev) {
  if (!next.due && !next.start && prev.due && prev.start) return "Dates cleared";
  if (next.due !== prev.due) return next.due ? `Due date set to ${dayWithWeekday(next.due)}` : "Due date cleared";
  if (next.start !== prev.start) return next.start ? `Start date set to ${dayWithWeekday(next.start)}` : "Start date cleared";
  return next.time ? `Due time set to ${formatTime(next.time)}` : "Due time cleared";
}
// One change from the picker: a start after the due drags the due along (and the other way round), clearing the due drops the time.
function emitPickedDates(item, patch) {
  const prev = { start: item.start || null, due: item.due || null, time: item.time || null };
  const next = { ...prev, ...patch };
  if (next.start && next.due && next.start > next.due) { if (patch.start !== undefined) next.due = next.start; else next.start = next.due; }
  if (!next.due) next.time = null;
  if (next.start === prev.start && next.due === prev.due && next.time === prev.time) return;
  commit(() => setItemDatesTime(item, next.start, next.due, next.time), datesMessage(next, prev));
}
function pickDay(item, iso) {
  if (!iso) return;
  const st = datePickerState(item);
  ui.menu.month = iso.slice(0, 7);
  const field = st.active === "start" ? "start" : "due";
  st.typed[field] = "";
  if (field === "start") { st.active = "due"; autofocus = "date-due"; }
  emitPickedDates(item, { [field]: iso });
}
// Typed text counts on Enter and when focus leaves its field (Tab to the time, a click elsewhere); text that is not a date stays, marked.
function commitTypedDate(item, k, leaving) {
  const st = datePickerState(item);
  const typed = st.typed[k];
  if (k === "time") {
    const guess = parseTimeText(typed);
    if (typed.trim()) {
      st.typed.time = guess ? formatTime(guess) : item.time ? formatTime(item.time) : "";
      if (guess && guess !== item.time) emitPickedDates(item, { time: guess }); else render();
    } else if (item.time) emitPickedDates(item, { time: null });
    return;
  }
  const g = typed.trim() ? typedDate(typed) : null;
  if (!g) return;
  st.typed[k] = "";
  if (k === "start" && !leaving) { st.active = "due"; autofocus = "date-due"; }
  ui.menu.month = g.slice(0, 7);
  if (g !== (item[k] || null)) emitPickedDates(item, { [k]: g }); else render();
}
function onDatePickerKey(e) {
  const el = e.target;
  const item = ui.dateDraft && itemById(ui.dateDraft.id);
  if (!item || !isDueMenu()) return false;
  const k = el.matches?.("input[data-field]") ? el.dataset.field : null;
  if (k) {
    const st = ui.dateDraft;
    if (e.key === "Enter") {
      e.preventDefault();
      const typed = st.typed[k];
      if (k === "time") { commitTypedDate(item, "time"); ui.menu = null; render(); return true; }
      if (typedDate(typed)) commitTypedDate(item, k);
      else if (!typed.trim() && k === "due" && item.due) { ui.menu = null; render(); }
      return true;
    }
    if (e.key === "Backspace" && !st.typed[k] && k !== "time" && (k === "start" ? item.start : item.due)) {
      e.preventDefault();
      pickerClearField(item, k);
      return true;
    }
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) e.stopPropagation();
    return false;
  }
  const dayEl = el.closest?.("[data-dp-grid] .td-date-calendar-day");
  if (!dayEl) return false;
  const cur = dayEl.dataset.date;
  const first = prefs?.weekStart ?? 1;
  const dow = (dateObject(cur).getDay() - first + 7) % 7;
  const target = { ArrowLeft: addDays(cur, -1), ArrowRight: addDays(cur, 1), ArrowUp: addDays(cur, -7), ArrowDown: addDays(cur, 7), Home: addDays(cur, -dow), End: addDays(cur, 6 - dow),
    PageUp: addMonthsIso(cur, -1), PageDown: addMonthsIso(cur, 1) }[e.key];
  if (!target) return false;
  e.preventDefault();
  e.stopPropagation();
  ui.menu.month = target.slice(0, 7);
  autofocus = `dp-${target}`;
  render();
  return true;
}
function pickerClearField(item, k) {
  const st = datePickerState(item);
  st.typed[k] = "";
  if (k === "start") st.showStart = false;
  autofocus = k === "start" ? "date-due" : `date-${k}`;
  emitPickedDates(item, { [k]: null });
}
// The picker search: an underlined field (search glyph, "Search or create…"), then rows on a 32px pitch.
function pickerSearch(key, value, placeholder, aria) {
  return `<div class="menu-search is-picker">${icon("search", 14)}<input data-keep="${key}" data-focus-target="${key}" value="${esc(value)}" placeholder="${esc(placeholder)}" aria-label="${esc(aria)}"></div>`;
}
// A label row: the label's colour as a 6px bar in a 16px column, its name, a check on the right.
function labelPickRow(l, attrs, mark) {
  return `<button type="button" class="menu-item" ${attrs}><span class="label-bar-col" aria-hidden="true"><span class="label-bar" style="background:var(--label-${esc(l.color)})"></span></span><span class="grow">${esc(l.name)}</span>${mark}</button>`;
}
function labelMenu(item) {
  const q = (ui.labelQ || "").trim().toLowerCase();
  const labels = labelsOf(item.projectId).filter((l) => !q || l.name.toLowerCase().includes(q));
  const exact = labelsOf(item.projectId).some((l) => l.name.toLowerCase() === q);
  const rows = labels.map((l) => { const on = item.labelIds.includes(l.id); return labelPickRow(l, `aria-pressed="${on}" data-act="toggle-label" data-id="${esc(item.id)}" data-label="${esc(l.id)}"`, on ? icon("check", 16) : ""); }).join("");
  // At the picker's end: a typed name offers Create “name”, an empty field a standing "New label" row (a hairline between it and the rows)
  const tail = q && !exact ? menuItem("create-label", `Create “${ui.labelQ.trim()}”`, "plus", { attrs: `data-id="${esc(item.id)}"` }) : !q ? menuItem("new-label", "New label", "plus") : "";
  return `${pickerSearch("label-q", ui.labelQ, "Search or create…", "Search labels")}${rows}${tail ? `${labels.length ? '<div class="menu-sep"></div>' : ""}${tail}` : ""}`;
}
function peopleMenu(item) {
  const q = (ui.peopleQ || "").trim().toLowerCase();
  const handle = (p) => `@${p.name.split(/\s+/)[0].toLowerCase()}`;
  const byName = [...db.people].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: "base" }));
  // Assigned people sort first
  const people = [...byName.filter((p) => item.assigneeIds.includes(p.id)), ...byName.filter((p) => !item.assigneeIds.includes(p.id))].filter((p) => !q || p.name.toLowerCase().includes(q) || handle(p).includes(q));
  const rows = people.map((p) => `<button type="button" class="menu-item" data-act="toggle-person" data-id="${esc(item.id)}" data-person="${esc(p.id)}">${avatar(p, 16)}<span class="grow">${esc(p.name)}</span><span class="menu-sub">${esc(handle(p))}</span>${item.assigneeIds.includes(p.id) ? icon("check", 16) : ""}</button>`).join("");
  return pickerSearch("people-q", ui.peopleQ || "", "Search people…", "Search people") + rows + (item.assigneeIds.length ? `<div class="menu-sep"></div>${menuItem("clear-people", "Clear assignees", "user-x", { attrs: `data-id="${esc(item.id)}"` })}` : "");
}
function coverMenu(item) {
  const keys = Object.keys(COVERS), images = (item.attachments || []).filter(isPreviewImage), current = coverImage(item);
  const tiles = images.map((a) => `<button type="button" class="swatch swatch-image" data-act="cover-attachment" data-id="${esc(item.id)}" data-att="${esc(a.id)}" data-only-set="true" aria-label="Use ${esc(a.name)} as the cover" aria-pressed="${current === a}"><img src="${esc(a.data)}" alt=""></button>`).join("");
  return `<div class="cover-picker"><div class="menu-label">Color</div><div class="swatches cover-colors">${keys.map((k) => `<button type="button" class="swatch" style="background:${COVERS[k]}" data-act="set-cover" data-id="${esc(item.id)}" data-cover="${k}" aria-label="${k} cover" aria-pressed="${item.cover === k}"></button>`).join("")}</div>`
    + `<div class="menu-label">Image</div><div class="swatches">${tiles}<button type="button" class="swatch swatch-upload" data-act="pick-cover-upload" data-id="${esc(item.id)}">${icon("upload", 14)}Upload</button></div></div>`
    + (item.cover || current ? `<div class="menu-sep"></div>${menuItem("set-cover", "Remove cover", "x", { attrs: `data-id="${esc(item.id)}" data-cover=""` })}` : "");
}
// The Filter menu: a search field and "Clear all" on top, one section per filter type with checkbox rows
// (a label's colour or the value's glyph, its name, a mono match count), and the keys under it while Suggest shortcuts is on.
function filterMenu() {
  const pid = ui.route.projectId;
  const q = ui.filterQ.trim().toLowerCase();
  const count = (o) => db.items.filter((i) => i.projectId === pid && !i.parentId && !i.archived && matchOne(i, o.type, o.value)).length;
  const opts = filterOptions(pid);
  const groups = FILTER_SECTIONS.map(([label, type]) => ({ label, rows: opts.filter((o) => o.type === type && (!q || o.label.toLowerCase().includes(q) || label.toLowerCase().includes(q))) })).filter((s) => s.rows.length);
  const box = (on) => `<span class="style-box" aria-hidden="true">${on ? icon("check", 10) : ""}</span>`;
  const row = (o) => {
    const on = filterIsOn(o.type, o.value);
    return `<button type="button" class="fm-row" role="checkbox" aria-checked="${on}" data-act="toggle-filter" data-type="${esc(o.type)}" data-value="${esc(o.value)}">${box(on)}${o.color ? `<span class="fm-dot" style="background:${esc(o.color)}"></span>` : icon(o.icon || "clock", 14)}<span class="grow">${esc(o.label)}</span><span class="fm-count">${count(o)}</span></button>`;
  };
  const hidden = listsOf(pid).filter((l) => l.hidden && (!q || l.name.toLowerCase().includes(q) || "hidden lists".includes(q)));
  const hiddenHtml = hidden.length ? `<div role="group" aria-label="Hidden Lists"><div class="fm-section">Hidden Lists</div>${hidden.map((l) => `<button type="button" class="fm-row" data-act="toggle-list-hidden" data-id="${esc(l.id)}">${icon("eye", 14)}<span class="grow">${esc(l.name)}</span><span class="fm-count">Show</span></button>`).join("")}</div>` : "";
  const body = groups.map((s) => `<div role="group" aria-label="${esc(s.label)}"><div class="fm-section">${esc(s.label)}</div>${s.rows.map(row).join("")}</div>`).join("")
    + hiddenHtml + (q && !groups.length && !hidden.length ? `<div class="menu-note">No filters match ${esc(quote(ui.filterQ.trim(), Infinity))}</div>` : "");
  const keys = prefs.suggestShortcuts ? `<div class="fm-foot" aria-hidden="true"><span><kbd>F</kbd> opens this menu</span>${ui.filters.length ? "<span><kbd>X</kbd> clears filters</span>" : ""}<span><kbd>esc</kbd> close</span></div>` : "";
  return `<div class="fm" role="group" aria-label="Filter options"><div class="fm-head">${icon("search", 16)}<input data-keep="filter-q" data-focus-target="filter-q" type="text" value="${esc(ui.filterQ)}" placeholder="Search filters…" aria-label="Search filter options" autocomplete="off">${ui.filters.length ? `<button type="button" class="textbtn" data-act="clear-filters">Clear all</button>` : ""}</div><div class="fm-scroll" data-scroll="filter-menu">${body}</div>${keys}</div>`;
}
// The Sort menu: a radio group per dimension (Lists, Items), Picking the active key reverses it,
// then "Group Items by" (List view) with the current key shown while it is shut.
function sortMenu() {
  const radio = (dim, [key, label, ic, dirs, hint]) => {
    const cur = dim === "lists" ? ui.listSort : ui.sort;
    const on = cur.key === key;
    const word = on && dirs ? `<span class="sm-dir">${esc(dirs[cur.dir === "asc" ? 0 : 1])}${icon(cur.dir === "asc" ? "arrow-up" : "arrow-down", 12)}</span>` : hint ? `<span class="sm-hint">${esc(hint)}</span>` : "";
    return `<button type="button" class="sm-row" role="radio" aria-checked="${on}" data-act="pick-sort" data-dim="${dim}" data-sort="${key}"${on && key !== "manual" ? ' title="Click to reverse order"' : ""}><span class="sm-check">${on ? icon("check", 15) : ""}</span>${icon(ic, 14)}<span class="grow">${esc(label)}</span>${word}</button>`;
  };
  const sections = SORT_DIMS.map(([title, dim]) => `<div class="fm-section">${esc(title)}</div><div role="radiogroup" aria-label="${esc(title)}">${SORT_OPTS[dim].map((o) => radio(dim, o)).join("")}</div>`).join("");
  const box = (on) => `<span class="style-box" aria-hidden="true">${on ? icon("check", 10) : ""}</span>`;
  const groupRows = GROUP_OPTIONS.map(([key, label, ic, hint]) => {
    const on = (ui.group || "none") === key;
    return `<button type="button" class="sm-row" role="radio" aria-checked="${on}" data-act="set-group" data-key="${key}"><span class="sm-check">${on ? icon("check", 15) : ""}</span>${icon(ic, 14)}<span class="grow">${esc(label)}</span>${hint ? `<span class="sm-hint">${esc(hint)}</span>` : ""}</button>`;
  }).join("");
  const grouping = ui.route.view !== "list" ? "" : `<div class="sm-group"><button type="button" class="sm-row sm-group-trigger" data-act="toggle-group-options" aria-expanded="${ui.groupOpen}">${icon("layers", 16)}<span class="grow">Group Items by</span><span class="sm-hint">${esc(groupLabel(ui.group))}</span>${icon(ui.groupOpen ? "chevron-up" : "chevron-down", 14)}</button>${ui.groupOpen ? `<div role="radiogroup" aria-label="Group Items by">${groupRows}</div>${ui.group ? `<button type="button" class="sm-row" role="checkbox" aria-checked="${groupState.showEmpty}" data-act="toggle-empty-groups"><span class="sm-check">${box(groupState.showEmpty)}</span><span class="grow">Show empty groups</span></button><button type="button" class="sm-row" data-act="toggle-all-groups"><span class="sm-check">${icon(groupsAllShut() ? "chevron-down" : "chevron-right", 14)}</span><span class="grow">${groupsAllShut() ? "Expand all groups" : "Collapse all groups"}</span></button>` : ""}` : ""}</div>`;
  return `<div class="fm sm" role="group" aria-label="Sort options"><div class="fm-head">${icon("arrow-up-narrow-wide", 16)}<span class="fm-title">Sort</span>${sortIsOn() ? `<button type="button" class="textbtn" data-act="reset-sort">Reset sorting</button>` : ""}</div><div class="fm-scroll" data-scroll="sort-menu">${sections}</div>${grouping}</div>`;
}
// Glyphs the Export menu rows and the Project picker draw, as the Minimal theme sets them at 16px.
Object.assign(ICONS, {
  "file-text": '<path d="M15 2.25L6 2.25C4.757 2.25 3.75 3.056 3.75 4.05L3.75 19.95C3.75 20.944 4.757 21.75 6 21.75L18 21.75C19.243 21.75 20.25 20.944 20.25 19.95L20.25 6.75L15 2.25Z"/><path d="M14.25 2.25L14.25 5.85C14.25 6.907 14.922 8.25 15.75 8.25L20.25 8.25"/><path d="M9.75 9L8.25 9"/><path d="M15.75 12.75L8.25 12.75"/><path d="M15.75 17.25L8.25 17.25"/>',
  table: '<path d="M12 3L12 21"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9L21 9"/><path d="M3 15L21 15"/>',
  package: '<path d="M11 21.489C11.313 21.657 11.655 21.75 12 21.75C12.345 21.75 12.687 21.657 13 21.489L20.25 17.588C20.909 17.233 21 16.597 21 15.901L21 7.99C21 7.105 20.898 6.473 20.25 6.148L13 2.516C12.681 2.356 12.345 2.25 12 2.25C11.655 2.25 11.319 2.356 11 2.516L3.75 6.148C3.102 6.473 3 7.105 3 7.99L3 15.901C3 16.597 3.091 17.233 3.75 17.588L11 21.489Z"/><path d="M12 21.752L12 12"/><path d="M3 6.75L11.003 11.768C11.296 11.951 11.656 12 12 12C12.344 12 12.704 11.951 12.997 11.768L21 6.75"/><path d="M7.5 4.5L16.5 9.75"/>',
});
// The Share menu: Copy Project URL over the address, then the File group: Import…, Export view… and
// Export Project…, which drill into the formats ("Export this view", "Export Project") with a Back row. Closing returns to the first view.
// This demo exports a view or a Project as PDF (the browser's print dialog, Save as PDF) or CSV only.
const EXPORT_FORMATS = [["print", "PDF", ".pdf", "Laid out as shown, for print and sharing"], ["csv", "CSV", ".csv", "One row per Item, for spreadsheets"]];
// The Export menu rows: the format's glyph, its name, the extension in mono.
const EXPORT_ICON = { print: "file-text", csv: "table" };
function exportRow([format, label, ext, hint], attrs) {
  return `<button type="button" class="menu-item" data-act="export-portable" data-format="${format}" ${attrs} title="${esc(hint)}">${icon(EXPORT_ICON[format], 15)}<span class="grow">${esc(label)}</span><span class="menu-trail">${ext}</span></button>`;
}
function projectUrl() { return location.href.split("#")[0] + `#/p/${ui.route.projectId}`; }
function exportSummary(whole) {
  const items = (n) => `${n} item${n === 1 ? "" : "s"}`;
  if (whole) return ["The whole Project", items(db.items.filter((i) => i.projectId === ui.route.projectId && !i.parentId && !i.archived).length), "hidden Lists and done Items included"].join(" · ");
  return [`This ${ui.route.view === "board" || ui.route.view === "calendar" ? ui.route.view : "list"} view`, items(selectionIds().length), ui.filters.length ? "filters applied" : ""].filter(Boolean).join(" · ");
}
function shareMenu() {
  const step = ui.menu.shareStep || "main";
  if (step === "export" || step === "export-project") {
    const whole = step === "export-project";
    const rows = EXPORT_FORMATS.map((f) => exportRow(f, `data-scope="${whole ? "project" : "view"}"`)).join("");
    return `<div class="menu-drill-head"><button type="button" class="td-iconbtn" data-act="share-step" data-step="main" aria-label="Back">${icon("arrow-left", 14)}</button><span>${whole ? "Export Project" : "Export this view"}</span></div>${rows}<div class="menu-note">${esc(exportSummary(whole))}</div>`;
  }
  const copied = ui.menu.copied;
  return `<button type="button" class="menu-item" data-act="copy-project-url">${icon("link", 15)}<span class="grow">${copied === "copied" ? "Link copied!" : copied === "failed" ? "Couldn't copy. Use the address bar." : "Copy Project URL"}</span></button>
    <div class="share-url" title="${esc(projectUrl())}">${esc(projectUrl())}</div>
    <div class="menu-sep"></div><div class="menu-label">Import & Export</div>
    ${menuItem("open-import", "Import…", "file-input")}
    <button type="button" class="menu-item" data-act="share-step" data-step="export">${icon("file-output", 15)}<span class="grow">Export view…</span>${icon("chevron-right", 14)}</button>
    <button type="button" class="menu-item" data-act="share-step" data-step="export-project">${icon("file-output", 15)}<span class="grow">Export Project…</span>${icon("chevron-right", 14)}</button>`;
}
// The Style dropdown for Minimal, on its rhythm: a 14px edge, 11/16 section names, 13/20 rows on a 32px pitch
// with a box on the left of each switch, a full-bleed hairline with 16px around it, and a flush 40px "More options" footer that opens
// Settings. Show item IDs and Show labels end on their (unboxed) samples, Sidebar on left side on the panel glyph.
function styleMenu() {
  const project = ui.route.screen === "project" ? projectById(ui.route.projectId) : null;
  const box = (on) => `<span class="style-box" aria-hidden="true">${on ? icon("check", 10) : ""}</span>`;
  const tog = (act, label, on, attrs, trail) => `<button type="button" class="style-row" data-act="${act}" ${attrs || ""} aria-pressed="${on}">${box(on)}<span class="grow">${esc(label)}</span>${trail ? `<span class="style-trail" aria-hidden="true">${trail}</span>` : ""}</button>`;
  // "Checked items move to Done" belongs to the project: one row-wide button laid out like the switches (the box shows the project's
  // value) that opens the Projects page, where it is set.
  const moves = project && movesOnCheck(project);
  const goto = project ? `<button type="button" class="style-row style-goto" data-act="open-checked-move" aria-label="Checked Items move to Done: ${moves ? "on" : "off"}. Opens the Projects page" title="A Project setting. Opens the Projects page, where it is set.">${box(moves)}<span class="grow">Checked Items move to Done</span>${icon("chevron-right", 14)}</button>` : "";
  return `<div class="style-menu">
    <div class="style-label">Mode</div>${modeChoice()}
    <div class="style-label style-label-gap">Background</div>${backgroundSwatches(true)}
    <div class="style-divider" aria-hidden="true"></div>
    ${tog("toggle-pref", "Show Item IDs", prefs.showIds, 'data-pref="showIds"', '<span class="style-sample-key">TD-102</span>')}
    ${tog("toggle-pref", "Show labels", prefs.showLabels, 'data-pref="showLabels"', "label")}
    ${ui.route.screen !== "project" || ui.route.view === "list" ? tog("toggle-pref", "Row dividers", prefs.rowDividers, 'data-pref="rowDividers"') : ""}
    ${tog("set-side", "Sidebar on left side", prefs.sidebarLeft, `data-value="${prefs.sidebarLeft ? "right" : "left"}"`, panelToggleGlyph(prefs.sidebarLeft, 14))}
    ${tog("toggle-pref", "Sidebar icons", prefs.sidebarIcons, 'data-pref="sidebarIcons"')}
    ${tog("toggle-pref", "Suggest shortcuts", prefs.suggestShortcuts, 'data-pref="suggestShortcuts"')}
    ${goto}
    <button type="button" class="style-more" data-act="nav" data-screen="settings">${icon("settings-2", 14)}<span>More options</span></button>
  </div>`;
}
function membersMenu() {
  const rows = db.people.map((p) => `<div class="menu-item" style="cursor:default">${avatar(p, 28)}<span class="grow">${esc(p.name)}<span class="hit-sub">${p.id === db.me ? "You · Local profile" : "Sample profile"}</span></span></div>`).join("");
  return rows + `<div class="menu-sep"></div><div class="menu-note">Sample profiles let you try assignments.</div>`;
}
// A <select> opens its own list (rows 32px high, a check on the current one) instead of the system's: the native element keeps
// the value, the keyboard and the change event; the list sets it and fires the same change. Touch screens keep the system picker.
const SELECT_WIDTHS = { "calendar-period": 160, "pref-time-zone": 300, "pref-default-destination": 260 };
function selectOptionsOf(sel) {
  const opt = (o) => ({ value: o.value, label: o.textContent.trim(), selected: o.selected, disabled: o.disabled });
  return [...sel.children].flatMap((n) => n.tagName === "OPTGROUP" ? [{ group: n.label }, ...[...n.children].map(opt)] : [opt(n)]);
}
function openSelectMenu(sel) {
  const key = sel.dataset.keep;
  if (!key) return;
  if (ui.menu && ui.menu.id === "select" && ui.menu.key === key) { ui.menu = null; render(); return; }
  // The Project Group picker in the New Project dialog is one button (folders glyph, name, chevron): its list opens under that whole button, left-aligned, with the glyph on each row.
  const picker = sel.closest(".td-pd-group");
  const r = (picker || sel).getBoundingClientRect();
  const options = selectOptionsOf(sel);
  // The select list: a filter field above 8 options, and a list that stops at 320px and scrolls (rows squeeze from 32 to 30px there).
  const rowCount = options.filter((o) => o.group == null).length, search = rowCount > 8;
  const listNeed = Math.min(320, rowCount * 32 + (options.length - rowCount) * 26);
  const need = 12 + listNeed + (search ? 43 : 0);
  const below = window.innerHeight - r.bottom - 4 - 12;
  const flip = below < need && r.top > below;
  const width = SELECT_WIDTHS[key] || (sel.closest(".settings-select") && !sel.closest(".td-ps") && !sel.closest(".td-search-select") ? 220 : Math.max(160, Math.round(r.width)));
  ui.menu = { id: "select", key, options, width, for: key, itemId: "", listId: "", projectId: "", where: "", rowIcon: picker ? "folders" : "", search, searchPlaceholder: key === "pref-time-zone" ? "Search time zones…" : "Search…", q: "", active: Math.max(0, options.filter((o) => o.group == null && !o.disabled).findIndex((o) => o.selected)), top: flip ? Math.round(r.top - 4) : Math.round(r.bottom + 4), right: picker ? null : Math.max(8, Math.round(window.innerWidth - r.right)), left: picker ? Math.round(r.left) : null, flip, maxHeight: Math.max(120, Math.min(420, (flip ? r.top : window.innerHeight - r.bottom) - 16)) };
  ui.menu.listMax = Math.max(60, Math.min(320, ui.menu.maxHeight - 12 - (search ? 43 : 0)));
  autofocus = search ? "select-q" : "select-current";
  render();
  // The filter field has the focus, so the current row is brought into view by hand (a plain list scrolls to its focused row).
  if (search) document.querySelector("dialog.popover [data-active]")?.scrollIntoView({ block: "center" });
}
// "Nederlands — later" and "Africa/Abidjan (UTC+0)" read as the list's rows: the name, then the hint at the row's end (11px).
function selectRowLabel(label) {
  const hint = /^(.*?)(?: — (later)| \((UTC[^)]*)\))$/i.exec(label);
  if (!hint) return `<span class="grow">${esc(label)}</span>`;
  const trail = hint[2] ? "Later" : hint[3];
  return `<span class="grow">${esc(hint[1])}</span><span class="menu-trail">${esc(trail)}</span>`;
}
// The filter matches a row's name (not its trailing hint), ignoring case and accents.
const foldText = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function selectOptionName(label) { const h = /^(.*?)(?: — later| \(UTC[^)]*\))$/i.exec(label); return h ? h[1] : label; }
function selectShown(m) {
  const q = m.search ? foldText((m.q || "").trim()) : "";
  if (!q) return m.options;
  const rows = m.options.filter((o) => o.group != null || foldText(selectOptionName(o.label)).includes(q));
  return rows.filter((o, i) => o.group == null || (rows[i + 1] && rows[i + 1].group == null));
}
/** The rows ↑↓ and ↵ can reach in a filtered list: shown and not disabled. */
function selectEnabled(m) { return selectShown(m).filter((o) => o.group == null && !o.disabled); }
function selectMenuBody(m) {
  const check = icon("check", 16);
  const shown = selectShown(m), active = m.search ? selectEnabled(m)[m.active] : null;
  const list = `<div class="select-list"${m.search ? ` style="max-height:${m.listMax}px"` : ""}>${shown.map((o) => o.group != null
    ? `<div class="select-group">${esc(o.group)}</div>`
    : `<button type="button" class="menu-item" data-act="select-pick" data-value="${esc(o.value)}"${o.disabled ? " disabled" : ""}${o.selected && !m.search ? ' data-focus-target="select-current"' : ""}${o.selected ? ' aria-current="true"' : ""}${active && active.value === o.value ? " data-active" : ""} tabindex="${m.search ? -1 : 0}">${m.rowIcon ? icon(m.rowIcon, 16) : ""}${selectRowLabel(o.label)}${o.selected ? check : ""}</button>`).join("")}</div>`;
  if (!m.search) return list;
  return `<div class="select-search">${icon("search", 14)}<input type="text" class="select-input" data-keep="select-q" data-focus-target="select-q" value="${esc(m.q)}" placeholder="${esc(m.searchPlaceholder)}" aria-label="${esc(m.searchPlaceholder)}" autocomplete="off" spellcheck="false"></div>${list}${shown.some((o) => o.group == null) ? "" : '<div class="menu-note">No matches</div>'}`;
}
function popover() {
  if (!ui.menu) return "";
  const m = ui.menu;
  const label = { card: "Item", listpick: "List", listquick: "Move to List", file: "Move to project", due: "Dates", caldue: "Due date", people: "Assignees", user: "Local profile", sub: "Subitem", "item-menu": "Item", "hidden-lists": "Hidden Lists", repeat: "Repeat", relations: "Add relation", attach: "Attachment", attachment: "Attachment" }[m.id] || m.id;
  const toolbarLabel = { file: "Move to Project", react: "Reactions", more: "More", filter: "Filter options", sort: "Sort options", style: "Appearance", members: "Project members and sharing", share: "Share Project", viewsave: "Save view", viewtab: "View options" }[m.id];
  return `<dialog class="popover${m.flip ? " flip" : ""}" data-popover data-menu="${esc(m.id)}"${m.view ? ` data-view="${esc(m.view)}"` : ""}${m.fromCard ? " data-from-card" : ""}${m.dense ? " data-dense" : ""} data-dialog-key="menu" style="top:${m.top}px;${m.right != null ? `right:${m.right}px;left:auto` : `left:${m.left}px`};max-height:${m.maxHeight || 420}px${m.width ? `;width:${m.width}px` : ""}" aria-label="${esc(m.id === "viewtab" ? `Actions for ${(db.savedViews.find((v) => v.id === m.itemId) || {}).name || "view"}` : toolbarLabel || `${label} options`)}">${menuBody(m)}</dialog>`;
}
// ── The Item window: Status follows List, "No status", the Activity
// timeline, Subitems with progress, the ⋯ menu's drill views. Local-only: nothing here needs the back end.
Object.assign(ICONS, {
  activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  "corner-down-right": '<path d="m15 10 5 5-5 5"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>',
  "folder-input": '<path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1"/><path d="M2 13h10"/><path d="m9 16 3-3-3-3"/>',
  "folder-output": '<path d="M2 7.5V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-1.5"/><path d="M2 13h10"/><path d="m5 10-3 3 3 3"/>',
  "file-output": '<path d="M4.226 20.925A2 2 0 0 0 6 22h12a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v3.127"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="m5 11-3 3"/><path d="m5 17-3-3h10"/>',
  "arrow-up-from-line": '<path d="m18 9-6-6-6 6"/><path d="M12 3v14"/><path d="M5 21h14"/>',
  "arrow-up-right": '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  "grip-vertical": '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>',
  "circle-off": '<path d="m2 2 20 20"/><path d="M8.35 2.69A10 10 0 0 1 21.3 15.65"/><path d="M19.08 19.08A10 10 0 1 1 4.92 4.92"/>',
});
/**
 * "Status follows List": the list sets the Status, and a Status pick never moves an item.
 * "byList" when the project has it on, the item's list is a visible one with a role and the item's Status is that role: the List
 * field says it all, so the item window shows no Status field. "free" otherwise (off, a list without a role, a hidden list, the
 * Inbox, a Subitem, a Status that differs from the role): Status shows and is editable, the item stays where it is.
 */
function statusLock(item) {
  const project = item && !item.inbox && !item.parentId && item.projectId ? projectById(item.projectId) : null;
  if (!project || project.linkStatuses === false) return "free";
  const list = viewLists(project.id).find((l) => l.id === item.listId);
  return list && list.status && item.status === list.status ? "byList" : "free";
}
/** An item's Status as the window reads it: a done item without a Status reads Done. */
function statusKey(item) { return item.status || (item.done ? "DONE" : null); }
/** An Activity line as the Item's own feed shows it: content types in Title case (these lines never carry the Item's own title). */
function activityText(text) {
  return String(text).replace(/\bthis (item|subitem)\b/g, (m, w) => `this ${w[0].toUpperCase()}${w.slice(1)}`).replace(/\ban item\b/g, "an Item");
}
const ACTIVITY_PREVIEW = 10;
// Aside rows that read a value: nothing set shows the field's name muted (an unset Priority, Status and the rest read as unset).
const ASIDE_VALUE_MENUS = new Set(["priority", "status", "due", "repeat", "labels", "people", "cover"]);
function asideBtn(menu, ic, label, value, item, opts) {
  opts = opts || {};
  const unset = !value && !opts.set && ASIDE_VALUE_MENUS.has(menu);
  return `<button type="button" class="aside-btn${unset ? " is-unset" : ""}${opts.wrap ? " is-wrap" : ""}" data-menu-trigger="${menu}" data-id="${esc(item.id)}" aria-expanded="${ui.menu && ui.menu.id === menu ? "true" : "false"}"${opts.title ? ` title="${esc(opts.title)}"` : ""}${opts.aria ? ` aria-label="${esc(opts.aria)}"` : ""}>${ic.startsWith("<") ? ic : icon(ic, 16)}${opts.wrap && value ? `<span class="grow">${value}</span>` : `<span class="grow">${esc(label)}</span>${value ? `<span class="val"${opts.state ? ` data-state="${opts.state}"` : ""}>${value}</span>` : ""}`}</button>`;
}
/** The overlay's Activity feed: Comments and changes in one timeline, newest first; changes stop at 10 until "See all activity". */
function activityFeedHtml(item) {
  const q = (ui.actQ || "").trim().toLowerCase();
  const hit = (text, name) => !q || `${text} ${name}`.toLowerCase().includes(q);
  const when = (x) => Date.parse(x.at) || 0;
  const changes = (item.activity || []).slice().reverse().map((a) => ({ a, text: activityText(a.text) })).filter((r) => hit(r.text, r.a.name));
  const notes = item.comments.slice().reverse().filter((c) => hit(c.body, person(c.authorId)?.name || ""));
  const rows = [...notes.map((c) => ({ c, at: when(c) })), ...changes.map((r) => ({ a: r.a, text: r.text, at: when(r.a) }))].sort((x, y) => y.at - x.at);
  // Shortened, it stops after the last change it shows: what "See all activity" adds is all older, so it lands below.
  let cut = rows.length;
  if (!q && !ui.actAll && changes.length > ACTIVITY_PREVIEW) {
    let seen = 0;
    cut = rows.findIndex((r) => r.a && ++seen === ACTIVITY_PREVIEW) + 1;
  }
  const feed = rows.slice(0, cut).map((r, i) => r.c ? commentHtml(item, r.c, i) : activityRowHtml(r.a, r.text, i)).join("");
  const more = cut < rows.length ? `<button type="button" class="td-activity-more" data-act="show-all-activity" data-index="${cut}">See all activity <span class="td-activity-more-count">· ${rows.length - cut} more</span></button>` : "";
  return feed + more;
}
function activityRowHtml(a, text, index) {
  const who = db.people.find((p) => p.name === a.name) || me();
  return `<div class="comment is-activity" tabindex="-1" data-focus-target="feed-${index}">${avatar(who, 28)}<div class="body"><div><strong class="who">${esc(a.name)}</strong> ${esc(text)}</div><div class="when">${esc(relTime(a.at))}</div></div></div>`;
}
function activityHeadHtml() {
  const open = !!ui.actSearch;
  return `<div class="section-head activity-head">${icon("activity", 16)} Activity<button type="button" class="td-iconbtn section-add" data-act="open-activity-search" data-focus-target="activity-search-btn" aria-label="Search activity" aria-expanded="${open}" data-tip="Search activity">${icon("search", 16)}</button>${open ? `<div class="activity-search"><input type="search" data-keep="activity-q" data-focus-target="activity-q" value="${esc(ui.actQ || "")}" placeholder="Search activity…" aria-label="Search activity" autocomplete="off"></div>` : ""}</div>`;
}
/** The Subitems block: with Subitems a head (count, progress, hide checked, delete all), rows and the add row; without, only the add row. */
function subitemsHtml(item, subs) {
  const done = subs.filter((s) => s.done).length, pct = subs.length ? (done / subs.length) * 100 : 0;
  const shown = ui.hideChecked ? subs.filter((s) => !s.done) : subs;
  const hideLabel = ui.hideChecked ? "Show checked Items" : "Hide checked Items";
  const head = subs.length ? `<div class="section-head sub-head">${icon("list-checks", 16)} Subitems <span class="key">${done}/${subs.length}</span><span class="sub-bar" role="progressbar" aria-label="${done} of ${subs.length} subitems done" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><span style="width:${pct}%"${pct === 100 ? ' data-done="true"' : ""}></span></span><span class="sub-head-actions">${done ? `<button type="button" class="td-iconbtn" data-act="toggle-hide-checked" data-tip="${hideLabel}" aria-label="${hideLabel}" aria-pressed="${!!ui.hideChecked}">${icon(ui.hideChecked ? "eye" : "eye-off", 14)}</button>` : ""}<button type="button" class="td-iconbtn" data-act="delete-subitems" data-id="${esc(item.id)}" data-tip="Delete Subitems" aria-label="Delete Subitems">${icon("trash", 14)}</button></span></div>` : "";
  const rows = shown.map((s) => `<div class="subrow" data-sub-id="${esc(s.id)}" data-sub-parent="${esc(item.id)}" data-drag-kind="sub" data-drag-id="${esc(s.id)}" draggable="true">
          <button type="button" class="check" data-act="toggle-done" data-id="${esc(s.id)}" aria-pressed="${s.done ? "true" : "false"}" aria-label="${s.done ? "Mark open" : "Mark done"}">${s.done ? icon("check", 12) : ""}</button>
          <button type="button" class="grow${s.done ? " is-done" : ""}" data-act="open-item" data-id="${esc(s.id)}">${esc(s.title)}</button>
          <span class="key">${esc(itemKey(s))}</span>
          <span class="sub-grip" aria-hidden="true">${icon("grip-vertical", 14)}</span>
          <button type="button" class="td-iconbtn sub-more" style="color:var(--ink-400)" data-menu-trigger="sub" data-id="${esc(s.id)}" aria-label="Subitem options">${icon("ellipsis", 14)}</button>
        </div>`).join("");
  const adding = ui.subOpen || !!ui.subDraft;
  const add = adding
    ? `<form class="subrow sub-add is-editing" data-sub-form><button type="submit" class="sub-add-commit" aria-label="Add Subitem" tabindex="-1">${icon("plus", 16)}</button><input data-keep="sub-new" data-focus-target="subitem" value="${esc(ui.subDraft)}" placeholder="Subitem title" aria-label="New Subitem" autocomplete="off"></form>`
    : `<button type="button" class="subrow sub-add" data-act="open-sub-add" data-focus-target="sub-add-btn">${icon("plus", 16)}<span>Add a Subitem</span></button>`;
  return `<div class="subitems" role="group" aria-label="Subitems">${head}${rows}${add}</div>`;
}
function renderOverlay() {
  const item = ui.route.itemId ? itemById(ui.route.itemId) : null;
  if (!item || item.archived) return "";
  const parent = item.parentId ? itemById(item.parentId) : null;
  const list = item.listId ? listById(item.listId) : null;
  const subs = subitems(item.id);
  // Esc leaves the description editor but keeps a changed text as a draft: Save / Discard under the view.
  const parked = !ui.editingDesc && ui.descParked && ui.descParked.id === item.id;
  const desc = ui.editingDesc ? descEditorHtml(item)
    // Pointer: a click anywhere on the view edits, except on its links. Keyboard: the visually hidden Edit button.
    : `<div class="desc-view md${item.description ? "" : " is-empty"}" data-act="edit-desc" title="Click to edit description">${item.description ? md(item.description) : `<span aria-hidden="true">Add a more detailed description…</span>`}<button type="button" class="sr-only desc-edit-btn" data-act="edit-desc" data-focus-target="edit-desc" aria-label="${parked ? "Edit the unsaved description" : item.description ? "Edit description" : "Add a more detailed description…"}"></button></div>`
      + (parked ? `<div class="desc-actions desc-parked" role="group" aria-label="Unsaved description"><button type="button" class="td-btn td-btn-primary" data-act="save-parked-desc">Save</button><button type="button" class="td-btn td-btn-quiet" data-act="discard-parked-desc">Discard</button><span class="desc-hint">Unsaved draft</span></div>` : "");
  const aboutRow = aboutItem(item);
  // A notification leads its aside with the way to the Item it is about.
  const about = aboutRow ? `<button type="button" class="td-btn td-btn-primary aside-about" data-act="open-item" data-id="${esc(aboutRow.id)}">${icon("arrow-up-right", 16)}Open ${esc(itemKey(aboutRow))}</button>` : "";
  const dateText = dateRangeText(item);
  const labels = item.labelIds.map((id) => db.labels.find((l) => l.id === id)).filter(Boolean);
  const people = item.assigneeIds.map(person).filter(Boolean);
  // Status follows List: where the list sets the Status, the List field stands for both and Status is left out.
  const lock = statusLock(item);
  const sKey = statusKey(item), sName = STATUS_LABEL[sKey] || "No status";
  // The Status field reads "Status Doing" (the Priority one only its value) and draws the Status's own glyph; no Status is the struck circle
  const statusBtn = sKey ? asideBtn("status", STATUS_GLYPH[sKey] || "circle", `Status ${sName}`, "", item, { set: true }) : asideBtn("status", "circle-off", "No status", "", item);
  const listBtn = parent ? `<div class="aside-inherited"><span>${esc(list ? list.name : "Inbox")}</span><small>Inherited from parent Item</small></div>`
    : item.inbox || !list ? asideBtn("file", "folder-input", "Move to Project…", "", item)
    : asideBtn("listpick", lock === "byList" ? STATUS_GLYPH[sKey] || "circle" : "circle", `List: ${list.name}`, "", item, lock === "byList" ? { title: "Move to List · sets Status", aria: `List: ${list.name}. Move to List. Sets Status, now ${sName}` } : { title: "Move to List" });
  // On a phone the fields sit behind one line of the Item's main values (the Details line): the chips open their pickers, "+N" opens the rest as a grid.
  // Every candidate chip is drawn, and again at its natural width in a hidden measuring row; fitDetailsLines() then keeps what fits, by order and priority
  const face = (ic, text, state) => `${icon(ic, 14)}<span class="td-details-chip-text"${state ? ` data-state="${state}"` : ""}>${esc(text)}</span>`;
  const chip = (field, menu, inner, hide) => `<button type="button" class="td-details-chip" data-chip="${field}" data-menu-trigger="${menu}" data-id="${esc(item.id)}" aria-expanded="${ui.menu && ui.menu.id === menu ? "true" : "false"}"${hide ? " hidden" : ""}>${inner}</button>`;
  const measure = (field, key, inner) => `<span class="td-details-chip" data-chip="${field}" data-measure="${key}">${inner}</span>`;
  const dueText = item.due ? formatDate(item.due) + (item.time ? ` · ${formatTime(item.time)}` : "") : item.start ? `From ${formatDate(item.start)}` : "";
  const dueShort = item.due ? formatDate(item.due) : dueText;
  const dueState2 = item.due && dueState(item) === "overdue" ? "overdue" : "";
  const faces = {
    list: item.inbox ? face("inbox", "Inbox") : !parent && list ? face(lock === "byList" ? STATUS_GLYPH[sKey] || "circle" : "kanban", list.name) : "",
    status: sKey && lock !== "byList" ? face("circle", `Status ${sName}`) : "",
    priority: item.priority ? face("flag", PRIO_LABEL[item.priority]) : "",
    repeat: item.repeat ? icon("repeat", 14) : "",
    people: people.length ? face("user", people.map((p) => p.name.split(" ")[0]).join(", ")) : "",
  };
  const labelFace = (n) => `${icon("tag", 14)}<span class="td-details-chip-text">${esc(labels.slice(0, n).map((l) => l.name).join(", "))}</span>`;
  const labelMax = Math.min(labels.length, 8);
  const optionalCount = (faces.status ? 1 : 0) + (faces.priority ? 1 : 0) + labels.length + (faces.repeat ? 1 : 0);
  const detailChips = [
    faces.list ? chip("list", item.inbox ? "file" : "listpick", faces.list) : "",
    faces.status ? chip("status", "status", faces.status, true) : "",
    faces.priority ? chip("priority", "priority", faces.priority, true) : "",
    dueText ? chip("dates", "due", face("clock", dueText, dueState2)) : "",
    faces.repeat ? chip("repeat", "repeat", faces.repeat, true) : "",
    labels.length ? chip("labels", "labels", labelFace(labelMax), true) : "",
    faces.people ? chip("assignees", "people", faces.people) : "",
  ].filter(Boolean);
  const measureRow = `<div class="td-details-measure" aria-hidden="true"><div class="td-details-measure-row">${[
    faces.list ? measure("list", "list", faces.list) : "", faces.status ? measure("status", "status", faces.status) : "", faces.priority ? measure("priority", "priority", faces.priority) : "",
    dueText ? measure("dates", "date", face("clock", dueText, dueState2)) + measure("dates", "date-short", face("clock", dueShort, dueState2)) : "",
    faces.repeat ? measure("repeat", "repeat", faces.repeat) : "",
    Array.from({ length: labelMax }, (_, i) => measure("labels", `labels-${i + 1}`, labelFace(i + 1))).join(""),
    faces.people ? measure("assignees", "assignees", faces.people) : "",
    `<span class="td-details-toggle" data-measure="toggle">${icon("chevron-down", 16)}</span>`,
    optionalCount ? `<span class="td-details-toggle" data-measure="toggle-more"><span class="td-details-sep"></span><span class="td-details-more">+${optionalCount}</span>${icon("chevron-down", 16)}</span>` : "",
  ].join("")}</div></div>`;
  const detailsOpen = ui.detailsFor === item.id;
  // Opened, the line reads "Details" over the fields (the chips are the fields themselves then)
  const detailsLine = detailsOpen ? `<div class="td-details-line"><button type="button" class="td-details-toggle td-details-toggle-open" data-act="toggle-details" data-id="${esc(item.id)}" aria-expanded="true" aria-label="Details"><span>Details</span>${icon("chevron-up", 16)}</button></div>` : `<div class="td-details-line" data-optional="${optionalCount}" data-labels="${labels.length}">${detailChips.join("")}<button type="button" class="td-details-toggle" data-act="toggle-details" data-id="${esc(item.id)}" aria-expanded="false" aria-label="Details"><span class="td-details-sep" hidden></span><span class="td-details-more" hidden></span>${icon("chevron-down", 16)}</button>${measureRow}</div>`;
  // With a cover the Item options and Close buttons float over it and the key stays under the title; without one they sit in the head beside the key
  const cover = modalCoverHtml(item);
  // From 768px the title sits in the main column under a cover (the Item options and Close buttons float over the cover in a card-coloured box with the key); a phone keeps the head row
  const titleInMain = !!cover && !window.matchMedia("(max-width: 767px)").matches;
  const titleBlock = `<div class="td-modal-head-title" tabindex="-1"${titleInMain ? " autofocus" : ""}>
        <button type="button" class="check" data-act="toggle-done" data-id="${esc(item.id)}" aria-pressed="${item.done ? "true" : "false"}" aria-label="${item.done ? "Mark open" : "Mark done"}">${item.done ? icon("check", 12) : ""}</button>
        <div class="td-modal-title-wrap">
          <div class="item-title-read" aria-hidden="true">${titleHtml(item.title, false)}</div>
          <textarea id="item-title" class="item-title" data-keep="item-title" data-focus-target="item-title" data-id="${esc(item.id)}" data-autosize rows="1" maxlength="5000" aria-label="Title">${esc(item.title)}</textarea>
          ${cover && !titleInMain && prefs.showIds ? `<div>${keyButton(item, true)}</div>` : ""}
          ${parent ? `<div><button type="button" class="td-btn td-btn-quiet" data-act="open-item" data-id="${esc(parent.id)}">Subitem of ${esc(itemKey(parent))} ${esc(parent.title)}</button></div>` : ""}
        </div>
      </div>`;
  const cornerBlock = `<div class="td-modal-corner${cover ? "" : " is-flush"}">
        ${cover && !titleInMain ? "" : keyButton(item, true)}
        <button type="button" class="corner-btn" data-act="copy-item-link" data-id="${esc(item.id)}" aria-label="Copy Item link" data-tip="Copy Item link">${icon("link-diag", 16)}</button>
        <button type="button" class="corner-btn" data-menu-trigger="item-menu" data-id="${esc(item.id)}" aria-label="Item options">${icon("ellipsis", 20)}</button>
        <button type="button" class="corner-btn" data-act="close-overlay" aria-label="Close">${icon("x", 20)}</button>
      </div>`;
  return `<dialog class="td-modal-viewport" data-dialog-key="item" data-scroll="overlay" data-act="close-overlay" aria-label="${esc(item.title || "Item details")}"><div class="td-modal" data-overlay${titleInMain ? ' data-title="main"' : ""}>
    ${cover}
    ${titleInMain ? cornerBlock : `<div class="td-modal-head">
      ${titleBlock}
      ${cornerBlock}
    </div>`}
    <div class="td-modal-body">
      <div class="td-modal-main">
        ${titleInMain ? titleBlock : ""}
        <div class="td-overlay-description">${desc}</div>
        ${subitemsHtml(item, subs)}
        ${attachmentsSectionHtml(item)}
        ${relationsSectionHtml(item)}
        ${activityHeadHtml()}
        <form class="composer-line" data-comment-form><div class="td-mention-field"><textarea data-keep="comment" data-focus-target="comment" data-autosize rows="1" placeholder="Write a Comment…" aria-label="Comment">${esc(ui.commentDraft)}</textarea></div><div class="composer-foot"${ui.commentDraft.trim() ? "" : " hidden"}><button type="submit" class="td-btn td-btn-primary">Send</button><span class="desc-hint">↵ send · ⇧↵ new line · @ mention</span></div></form>
        <div class="activity-feed">${activityFeedHtml(item)}</div>
      </div>
      <aside class="td-modal-aside"${detailsOpen ? " data-open" : ""}>
        ${detailsLine}
        ${about}
        ${listBtn}
        ${lock === "byList" ? "" : statusBtn}
        ${item.priority ? asideBtn("priority", "flag", "Priority", esc(PRIO_LABEL[item.priority]), item) : asideBtn("priority", "flag-off", "No priority", "", item)}
        <div class="aside-sep"></div>
        ${asideBtn("due", "clock", "Dates", dateText ? esc(dateText) : "", item, dueState(item) === "overdue" ? { state: "overdue" } : undefined)}
        ${asideBtn("repeat", "repeat", "Repeat", item.repeat ? esc(describeRepeat(item.repeat, item.due)) : "", item)}
        ${item.projectId ? asideBtn("labels", "tag", "Labels", labels.length ? labels.map((l, i) => `<span class="aside-lbl">${i ? ", " : ""}${esc(l.name)}</span>`).join("") : "", item, { wrap: true }) : ""}
        ${item.projectId ? asideBtn("people", people.length ? "user" : "user-plus", "Assignees", people.length ? esc(people.map((p) => p.name.split(" ")[0]).join(", ")) : "", item) : ""}
        <div class="aside-sep"></div>
        ${asideBtn("attach", "paperclip", "Attachment", "", item)}
        ${item.projectId ? asideBtn("cover", coverImage(item) ? `<img class="aside-cover-thumb" src="${esc(coverImage(item).data)}" alt="">` : item.cover ? `<span class="aside-cover-dot" style="background:${COVERS[item.cover]}"></span>` : "image", "Cover", coverImage(item) ? "Image cover" : item.cover ? `${esc(item.cover[0].toUpperCase() + item.cover.slice(1))} cover` : "", item) : ""}
        ${asideBtn("relations", "link", "Relations", "", item)}
        <div class="aside-sep"></div>
        <button type="button" class="aside-btn watch" data-act="toggle-watch" data-id="${esc(item.id)}" aria-pressed="${item.watching ? "true" : "false"}" title="${item.watching ? "You get notified about changes to this Item" : "Get notified about changes to this Item"}">${icon(item.watching ? "eye" : "eye-off", 16)}<span class="grow">${item.watching ? "Watching" : "Watch"}</span></button>
      </aside>
    </div>
  </div></dialog>`;
}
// Overlay content: description toolbar, comments, attachments and relations, plus the Repeat, Attachment and Relations aside panels.
const DESC_TOOLS = [["bold", "Bold", "B"], ["italic", "Italic", "I"], ["strikethrough", "Strikethrough"], ["code", "Code"], ["link", "Link", "K"], null,
  ["list", "Bulleted list"], ["list-ordered", "Numbered list"], ["checksq", "Task list"], ["text-quote", "Quote"], ["heading", "Heading"]];
const MD_WRAPS = { bold: "**", italic: "*", strikethrough: "~~", code: "`" };
const MD_PREFIXES = { list: "- ", checksq: "- [ ] ", "text-quote": "> ", heading: "## " };
function descEditorHtml(item) {
  const tools = DESC_TOOLS.map((t) => t
    ? `<button type="button" class="td-iconbtn" data-act="format-desc" data-format="${t[0]}" aria-label="${t[1]}${t[2] ? ` (${MOD}+${t[2]})` : ""}" data-tip="${t[1]}${t[2] ? ` · ${MOD}+${t[2]}` : ""}">${icon(t[0], 15)}</button>`
    : `<span class="desc-bar-sep" aria-hidden="true"></span>`).join("");
  return `<div class="desc-editor" data-desc-editor>
    <div class="desc-bar" role="toolbar" aria-label="Formatting">${tools}</div>
    <textarea class="desc-edit" data-keep="item-desc" data-focus-target="item-desc" data-id="${esc(item.id)}" data-autosize aria-label="Description" placeholder="Add a more detailed description…">${esc(item.description)}</textarea>
    <div class="desc-actions"><button type="button" class="td-btn td-btn-primary" data-act="finish-desc">Save</button><button type="button" class="td-btn td-btn-quiet" data-act="cancel-desc">Cancel</button></div>
  </div>`;
}
/** Toolbar and shortcut formatting: wrap the selection, or prefix the selected lines (again to remove). Dispatches input, so the edit is one coalesced session. */
function formatMarkdown(ta, kind) {
  const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
  let next, a, b;
  if (MD_WRAPS[kind]) {
    const w = MD_WRAPS[kind];
    const wrapped = v.slice(s - w.length, s) === w && v.slice(e, e + w.length) === w && !(kind === "italic" && (v[s - 2] === "*" || v[e + 1] === "*"));
    next = wrapped ? v.slice(0, s - w.length) + v.slice(s, e) + v.slice(e + w.length) : v.slice(0, s) + w + v.slice(s, e) + w + v.slice(e);
    a = wrapped ? s - w.length : s + w.length;
    b = a + (e - s);
  } else if (kind === "link") {
    const text = v.slice(s, e).replace(/[[\]\n]/g, " ") || "link text";
    next = `${v.slice(0, s)}[${text}](https://)${v.slice(e)}`;
    a = s + text.length + 3;
    b = a + 8;
  } else {
    const start = v.lastIndexOf("\n", s - 1) + 1, nl = v.indexOf("\n", Math.max(s, e - (e > s && v[e - 1] === "\n" ? 1 : 0))), end = nl < 0 ? v.length : nl;
    const lines = v.slice(start, end).split("\n");
    const own = kind === "list-ordered" ? /^\d+\. / : new RegExp(`^${escapeReg(MD_PREFIXES[kind])}`);
    const on = lines.every((l) => own.test(l) && !(kind === "list" && /^- \[[ xX]\] /.test(l)));
    const out = lines.map((l, i) => on ? l.replace(own, "") : (kind === "list-ordered" ? `${i + 1}. ` : MD_PREFIXES[kind]) + l.replace(/^(?:[-*] \[[ xX]\] |[-*] |\d+\. |> |#{1,3} )/, "")).join("\n");
    next = v.slice(0, start) + out + v.slice(end);
    b = start + out.length;
    a = s === e ? b : start;
  }
  ta.value = next;
  ta.focus();
  ta.setSelectionRange(a, b);
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
/**
 * Esc leaves the editor but keeps a changed text as a draft (Save / Discard under the view); unchanged, it just closes. The edit
 * session stays open while it is parked: nothing is logged or added to Undo until Save, and Discard leaves no trace.
 */
function leaveDescEdit() {
  const item = itemById(ui.route.itemId);
  if (!item || ui.descBefore == null || item.description === ui.descBefore) { finishDescEdit(true); return; }
  ui.descParked = { id: item.id, before: ui.descBefore };
  ui.editingDesc = false;
  ui.descBefore = null;
  if (localChanges) persist();
  autofocus = "edit-desc";
  render();
}
/** Save keeps the parked draft as the description; Discard puts back the one it started from. */
function resolveParkedDesc(keep) {
  const parked = ui.descParked, item = parked && itemById(parked.id);
  ui.descParked = null;
  if (keep) finishTextEdit();
  else if (item && item.description !== parked.before) {
    if (textEdit && textEdit.id === item.id && textEdit.field === "description") { textEdit = null; item.description = parked.before; persistSoon(); }
    else { editItemText(item, "description", parked.before); finishTextEdit(); }
  } else finishTextEdit();
  if (localChanges) persist();
  autofocus = "edit-desc";
  render();
}
/** Back (or Esc) in a ⋯ menu's drill view: to the Project step of a transfer, else to the menu's rows. */
function menuBack() {
  const m = ui.menu;
  if (!m) return;
  const view = m.view;
  if ((view === "move" || view === "copy") && m.step === "list") { m.step = "project"; autofocus = "drill-q"; render(); return; }
  if (m.fromCard) { m.id = "move"; m.view = undefined; m.fromCard = false; autofocus = "drill-back"; render(); return; }
  m.view = "main";
  m.step = "project";
  ui.drillQ = "";
  autofocus = `drill-${view}`;
  render();
}
/** Done keeps the edit (it is already saved); Cancel and Esc put back the description this edit started from. */
function finishDescEdit(keep) {
  const item = itemById(ui.route.itemId);
  if (!keep && item && ui.descBefore != null && item.description !== ui.descBefore) editItemText(item, "description", ui.descBefore);
  ui.editingDesc = false;
  ui.descBefore = null;
  ui.descParked = null;
  finishTextEdit();
  if (localChanges) persist();
  autofocus = "edit-desc";
  render();
}
function commentHtml(item, c, index) {
  const who = person(c.authorId), editing = ui.editingComment?.id === c.id;
  const ids = `data-id="${esc(item.id)}" data-comment="${esc(c.id)}"`;
  const act = (name, label, extra) => `<button type="button" class="comment-action" data-act="${name}" ${ids} ${extra || ""}>${label}</button>`;
  const body = editing
    ? `<div class="comment-edit"><div class="td-mention-field"><textarea data-keep="comment-edit" data-focus-target="comment-edit" data-autosize rows="1" aria-label="Edit comment">${esc(ui.editingComment.text)}</textarea></div>
      <div class="desc-actions"><button type="button" class="td-btn td-btn-primary" data-act="save-comment" ${ids}>Save</button><button type="button" class="td-btn td-btn-quiet" data-act="cancel-comment-edit" ${ids}>Cancel</button><span class="desc-hint">ctrl ↵ save · esc</span></div></div>`
    : `<div class="md comment-text">${md(c.body)}</div>`;
  // Edit and a two-step Delete belong to the author (the local profile). Every Comment can take a reaction.
  const reactBtn = `<button type="button" class="comment-react" data-menu-trigger="react" data-id="${esc(item.id)}" data-att="${esc(c.id)}" aria-haspopup="dialog" aria-expanded="${ui.menu && ui.menu.id === "react" && ui.menu.att === c.id ? "true" : "false"}" aria-label="Add reaction" data-tip="Add reaction">${icon("smile-plus", 14)}</button>`;
  const reactions = Array.isArray(c.reactions) ? c.reactions.filter((r) => r && r.emoji && Array.isArray(r.by) && r.by.length) : [];
  const chips = editing || !reactions.length ? "" : `<div class="reaction-row">${reactions.map((r) => `<button type="button" class="reaction" data-act="react-comment" ${ids} data-emoji="${esc(r.emoji)}" aria-pressed="${r.by.includes(db.me)}" aria-label="${esc(`${r.emoji} ${r.by.length} — ${r.by.map((id) => person(id)?.name || "Someone").join(", ")}`)}">${r.emoji}<span>${r.by.length}</span></button>`).join("")}</div>`;
  const actions = editing ? "" : c.authorId !== db.me ? `<div class="comment-actions">${reactBtn}</div>` : ui.confirmComment === c.id
    ? `<div class="comment-actions"><span>Delete this Comment?</span>${act("delete-comment", "Delete", 'data-focus-target="comment-confirm" data-danger="true"')}<span aria-hidden="true">•</span>${act("cancel-delete-comment", "Cancel")}</div>`
    : `<div class="comment-actions">${act("edit-comment", "Edit", `data-focus-target="comment-edit-${esc(c.id)}"`)}<span aria-hidden="true">•</span>${act("ask-delete-comment", "Delete", `data-focus-target="comment-delete-${esc(c.id)}"`)}${reactBtn}</div>`;
  return `<div class="comment"${index == null ? "" : ` tabindex="-1" data-focus-target="feed-${index}"`}>${avatar(who, 28)}<div class="body"><div><span class="who">${esc(who ? who.name : "Someone")}</span> <span class="when">${esc(relTime(c.at))}</span>${c.editedAt ? ` <span class="when" title="Edited ${esc(relTime(c.editedAt))}">· edited</span>` : ""}</div>${body}${chips}${actions}</div></div>`;
}
const REACTIONS = ["👍", "👎", "❤️", "🎉", "😄", "😂", "😮", "😢", "🙏", "👏", "🔥", "💯", "👀", "✅", "❌", "🤔", "🚀", "⭐"];
function reactMenu(item, commentId) {
  return `<div class="reaction-grid">${REACTIONS.map((e) => `<button type="button" class="reaction-pick" data-act="react-comment" data-id="${esc(item.id)}" data-comment="${esc(commentId)}" data-emoji="${e}" aria-label="React ${e}">${e}</button>`).join("")}</div>`;
}
function saveCommentEdit() {
  const edit = ui.editingComment, item = edit && itemById(edit.itemId), c = item?.comments.find((x) => x.id === edit.id);
  ui.editingComment = null;
  if (!c) { render(); return; }
  const text = edit.text.trim();
  autofocus = `comment-edit-${c.id}`;
  if (!text || text === c.body) { render(); return; }
  commit(() => { c.body = text; c.editedAt = new Date().toISOString(); }, "Edited a Comment");
}
function repeatBadge(item, cls) {
  const text = `Repeats: ${describeRepeat(item.repeat, item.due)}`;
  return `<span class="${cls} is-glyph" title="${esc(text)}" role="img" aria-label="${esc(text)}">${icon("repeat", 14)}</span>`;
}
// The badge's paperclip as the Minimal theme draws it at 14px (the stock shape snapped to the pixel grid)
const PAPERCLIP_GLYPH = `<svg class="ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 13L13.893 21.243C12.6 22.413 10.909 23 9.216 23C7.523 23 5.936 22.414 4.762 21.243C3.587 20.071 3 18.599 3 17.271C3 15.944 3.679 14.715 4.762 13.605L13.981 4.148C14.786 3.323 15.974 3 17.093 3C18.092 3 19.09 3.381 19.853 4.143C20.618 4.907 21 5.91 21 6.912C21 8.132 20.762 9.509 19.858 10.321L10.764 18.494C10.357 18.859 9.769 19 9.205 19C8.641 19 8.076 18.831 7.646 18.494C7.215 18.156 7 17.714 7 17.271C7 16.829 7.253 16.43 7.646 16.049L17 7"/></svg>`;
function attachmentBadge(item, cls) {
  const n = item.attachments.length;
  return `<span class="${cls} is-glyph" title="Attachments: ${n}" role="img" aria-label="${n} attachment${n === 1 ? "" : "s"}">${PAPERCLIP_GLYPH}<span>${n}</span></span>`;
}
function attachmentsSectionHtml(item) {
  const files = item.attachments || [];
  const error = ui.attachError?.itemId === item.id ? ui.attachError.text : "";
  const input = `<input type="file" id="attachment-file" data-id="${esc(item.id)}" multiple hidden>`;
  if (!files.length && !error) return input;
  return `${input}<div class="section-head">${icon("paperclip", 16)} Attachments <button type="button" class="td-btn td-btn-quiet section-add" data-menu-trigger="attach" data-id="${esc(item.id)}">Add</button></div>
    ${error ? `<p class="form-error" role="alert">${esc(error)}</p>` : ""}
    ${files.length ? `<div class="att-list" role="list" aria-label="Attachments">${files.map((a) => attachmentRowHtml(item, a)).join("")}</div>` : ""}`;
}
function attachmentRowHtml(item, a) {
  const ids = `data-id="${esc(item.id)}" data-att="${esc(a.id)}"`;
  const link = a.kind === "link" ? safeLink(a.url) : null;
  const confirming = ui.confirmAttachment === a.id, renaming = ui.renamingAttachment?.id === a.id;
  const thumb = isPreviewImage(a)
    ? `<button type="button" class="att-thumb is-image" data-act="preview-attachment" ${ids} aria-label="Preview ${esc(a.name)}"><img src="${esc(a.data)}" alt=""></button>`
    : `<span class="att-thumb" data-kind="${esc(attachmentExt(a))}" aria-hidden="true">${icon(link ? "link" : "file", 18)}</span>`;
  const meta = link ? `Link · ${new URL(link).host}` : `Added ${formatDate(fmtDate(new Date(a.at)))} · ${formatBytes(a.size)} · in this browser`;
  const main = renaming
    ? `<input class="att-rename" data-keep="attachment-rename" data-focus-target="attachment-rename" ${ids} value="${esc(ui.renamingAttachment.text)}" aria-label="${link ? "Link title" : "File name"}" maxlength="500">`
    : `<div class="att-name" title="${esc(a.name)}">${esc(a.name)}</div>`;
  const sub = confirming
    ? `<div class="att-confirm">Delete this ${link ? "link" : "file"}?<button type="button" class="td-btn td-btn-quiet" data-act="delete-attachment" ${ids} data-focus-target="attachment-confirm" data-danger="true">Delete</button><button type="button" class="td-btn td-btn-quiet" data-act="cancel-delete-attachment" ${ids}>Cancel</button></div>`
    : `<div class="att-meta">${esc(meta)}${coverImage(item)?.id === a.id ? ` · ${icon("image", 12)} Cover` : ""}</div>`;
  const actions = renaming || confirming ? "" : `<div class="att-actions">${link ? `<a class="td-iconbtn" href="${esc(link)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(a.name)}" data-tip="Open">${icon("external-link", 15)}</a>` : ""}<button type="button" class="td-iconbtn" data-menu-trigger="attachment" ${ids} data-focus-target="attachment-menu-${esc(a.id)}" aria-label="Actions for ${esc(a.name)}">${icon("ellipsis", 15)}</button></div>`;
  return `<div class="att-row" role="listitem">${thumb}<div class="att-main">${main}${sub}</div>${actions}</div>`;
}
function finishAttachmentRename(value, keep) {
  const edit = ui.renamingAttachment, item = edit && itemById(edit.itemId), att = item?.attachments?.find((a) => a.id === edit.id);
  ui.renamingAttachment = null;
  const name = String(value ?? "").trim().slice(0, 500);
  if (att) autofocus = `attachment-menu-${att.id}`;
  if (!att || !keep || !name || name === att.name) { render(); return; }
  commit(() => { log(item, `renamed ${quote(att.name)} to ${quote(name)}`); att.name = name; }, `Renamed to ${quote(name)}`);
}
function relationsSectionHtml(item) {
  const rows = relationsOf(item);
  if (!rows.length) return "";
  const blocked = rows.some((r) => r.type === "blocked_by" && !r.item.done);
  const groups = RELATION_TYPES.map(([type, label, , glyph]) => {
    const group = rows.filter((r) => r.type === type);
    return group.length ? `<div class="rel-group" role="group" aria-label="${label}"><div class="rel-head"${type === "blocked_by" && blocked ? ' data-tone="danger"' : ""}>${icon(glyph, 12)}${label}</div>${group.map((r) => `<div class="rel-row">
      <button type="button" class="rel-open" data-act="open-item" data-id="${esc(r.item.id)}" title="${esc(r.item.title)}">${icon(STATUS_GLYPH[r.item.status] || "circle", 15)}<span class="key">${esc(itemKey(r.item))}</span><span class="rel-title"${r.item.done ? ' data-done="true"' : ""}>${esc(r.item.title)}</span>${listById(r.item.listId) ? `<span class="rel-list">${esc(listById(r.item.listId).name)}</span>` : ""}</button>
      <button type="button" class="td-iconbtn rel-remove" data-act="remove-relation" data-id="${esc(item.id)}" data-type="${type}" data-target="${esc(r.item.id)}" aria-label="Remove relation to ${esc(itemKey(r.item))}" data-tip="Remove">${icon("x", 13)}</button></div>`).join("")}</div>` : "";
  }).join("");
  return `<div class="section-head">${icon("link", 16)} Relations${blocked ? `<span class="rel-blocked">${icon("ban", 13)} Blocked</span>` : ""}<button type="button" class="td-iconbtn section-add" data-menu-trigger="relations" data-id="${esc(item.id)}" aria-label="Add relation" data-tip="Add relation">${icon("plus", 14)}</button></div><div class="rel-groups">${groups}</div>`;
}
// An Item row of the Item picker: its status glyph, key (mono), title and the name of the List it sits in.
function itemPickRow(act, attrs, i) {
  const list = listById(i.listId);
  return `<button type="button" class="menu-item item-pick-row" data-act="${act}" ${attrs}>${icon(STATUS_GLYPH[i.status] || "circle", 16)}<span class="key">${esc(itemKey(i))}</span><span class="grow">${esc(i.title)}</span><span class="menu-sub">${esc(list ? list.name : "")}</span></button>`;
}
function relationMenu(item) {
  const type = ui.menu.relType || "blocked_by", q = (ui.relQ || "").trim().toLowerCase();
  const taken = new Set(relationsOf(item).map((r) => r.item.id));
  const hits = pickableParents(item, [item.id]).filter((i) => !taken.has(i.id) && (!q || `${itemKey(i)} ${i.title}`.toLowerCase().includes(q))).slice(0, 30);
  return `<div class="choice-row rel-types" role="group" aria-label="Relation type">${RELATION_TYPES.map(([id, , short, ic]) => `<button type="button" class="choice" data-act="relation-type" data-value="${id}" aria-pressed="${type === id}">${icon(ic, 14)}${short}</button>`).join("")}</div>
    ${pickerSearch("relation-q", ui.relQ || "", "Search by key or title…", "Search by key or title…")}
    <div class="item-pick-list">${hits.map((i) => itemPickRow("add-relation", `data-id="${esc(item.id)}" data-target="${esc(i.id)}"`, i)).join("") || `<div class="menu-note">No Items match</div>`}</div>`;
}
function attachMenu(item) {
  if (!ui.attachDraft || ui.attachDraft.id !== item.id) ui.attachDraft = { id: item.id, url: "", title: "", error: "" };
  const d = ui.attachDraft;
  return `${menuItem("pick-attachment", "Choose a file…", "upload", { attrs: `data-id="${esc(item.id)}"` })}
    <div class="menu-note">Files stay in this browser's storage: up to ${formatBytes(ATTACHMENT_MAX_BYTES)} each and ${formatBytes(ATTACHMENT_TOTAL_BYTES)} per workspace. Nothing is uploaded.</div>
    <div class="menu-sep"></div>
    <form class="date-form" data-attach-link novalidate>
      <label>Link<input type="url" data-keep="attach-url" data-focus-target="attach-url" value="${esc(d.url)}" placeholder="https://…" autocomplete="off"></label>
      <label>Title (optional)<input data-keep="attach-title" value="${esc(d.title)}" autocomplete="off" maxlength="500"></label>
      ${d.error ? `<p class="form-error" role="alert">${esc(d.error)}</p>` : ""}
      <button type="submit" class="td-btn td-btn-primary">Add link</button>
    </form>`;
}
function submitAttachLink() {
  const d = ui.attachDraft, item = d && itemById(d.id);
  if (!item) return;
  const url = safeLink(d.url);
  if (!url) { d.error = "Enter a full address that starts with http:// or https://."; autofocus = "attach-url"; render(); return; }
  const name = (d.title.trim() || url.replace(/^https?:\/\//, "").replace(/\/$/, "")).slice(0, 500);
  ui.menu = null;
  ui.attachDraft = null;
  commit(() => {
    item.attachments = [...(item.attachments || []), { id: uid("att"), kind: "link", name, url, at: new Date().toISOString() }];
    log(item, `attached the link ${quote(name)}`);
  }, `Attached ${quote(name)}`);
}
function attachmentMenu(item, a) {
  const ids = `data-id="${esc(item.id)}" data-att="${esc(a.id)}"`, link = a.kind === "link" ? safeLink(a.url) : null;
  return (link ? `<a class="menu-item" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${icon("external-link", 15)}<span class="grow">Open link</span></a>` : menuItem("download-attachment", "Download", "download", { attrs: ids }))
    + (isPreviewImage(a) && item.projectId ? menuItem("cover-attachment", coverImage(item)?.id === a.id ? "Remove cover" : "Make cover", "image", { attrs: ids }) : "")
    + menuItem("rename-attachment", "Rename", "pencil", { attrs: ids })
    + `<div class="menu-sep"></div>${menuItem("ask-delete-attachment", "Delete", "trash", { danger: true, attrs: ids })}`;
}
function repeatMenu(item) {
  if (ui.menu.step === "custom" && ui.repeatDraft?.id === item.id) return repeatCustomForm(item);
  const check = icon("check", 16), cur = repeatSignature(item.repeat), presets = repeatPresets(item);
  const custom = !!item.repeat && !presets.some((p) => repeatSignature(p) === cur);
  return menuItem("set-repeat", "Doesn't repeat", "", { attrs: `data-id="${esc(item.id)}" data-value=""`, trail: item.repeat ? "" : check })
    + `<div class="menu-sep"></div>`
    + presets.map((p, i) => menuItem("set-repeat", describeRepeat(p, item.due), "", { attrs: `data-id="${esc(item.id)}" data-value="${i}"`, trail: repeatSignature(p) === cur ? check : "" })).join("")
    + `<div class="menu-sep"></div>`
    + menuItem("repeat-custom", "Custom…", "", { attrs: `data-id="${esc(item.id)}"`, trail: `${custom ? check : ""}${icon("chevron-right", 13)}` })
    + (item.due ? "" : `<div class="menu-note">Set a due date first; the repeat counts from it.</div>`);
}
function repeatDraftRule(d) {
  const rule = { freq: d.freq, interval: d.interval, ends: d.ends };
  if (d.freq === "weekly") rule.byWeekday = d.byWeekday.slice();
  return rule;
}
function repeatCustomForm(item) {
  const d = ui.repeatDraft;
  const radio = (type, label, extra) => `<label class="repeat-end"><input type="radio" name="repeat-ends" data-keep="repeat-ends" data-value="${type}" value="${type}"${d.ends.type === type ? " checked" : ""}> ${label}${extra || ""}</label>`;
  return `<form class="repeat-form" data-repeat-form novalidate>
    <div class="repeat-head"><button type="button" class="td-iconbtn" data-act="repeat-back" aria-label="Back">${icon("chevron-left", 14)}</button>Custom repeat</div>
    <label class="repeat-row">Every <input type="number" min="1" max="99" data-keep="repeat-interval" value="${d.interval}" aria-label="Interval"> <span>${REPEAT_UNITS[d.freq][d.interval === 1 ? 0 : 1]}</span></label>
    <div class="choice-row" role="group" aria-label="Unit">${Object.keys(REPEAT_UNITS).map((f) => `<button type="button" class="choice" data-act="repeat-unit" data-value="${f}" aria-pressed="${d.freq === f}">${REPEAT_UNITS[f][0][0].toUpperCase()}${REPEAT_UNITS[f][0].slice(1)}</button>`).join("")}</div>
    ${d.freq === "weekly" ? `<div class="choice-row repeat-days" role="group" aria-label="Weekdays">${[1, 2, 3, 4, 5, 6, 0].map((n) => `<button type="button" class="choice" data-act="repeat-day" data-value="${n}" aria-pressed="${d.byWeekday.includes(n)}" title="${WEEKDAYS[n]}">${WD_SHORT[n]}</button>`).join("")}</div>` : ""}
    <fieldset class="repeat-ends"><legend>Ends</legend>
      ${radio("never", "Never ends")}
      ${radio("on", "Until", d.ends.type === "on" ? ` <input type="date" data-keep="repeat-until" data-focus-target="repeat-until" value="${esc(d.ends.date || "")}" aria-label="Until date">` : "")}
      ${radio("after", "After", d.ends.type === "after" ? ` <input type="number" min="1" max="999" data-keep="repeat-count" data-focus-target="repeat-count" value="${d.ends.count}" aria-label="Number of times"> times` : " a number of times")}
    </fieldset>
    ${d.error ? `<p class="form-error" role="alert">${esc(d.error)}</p>` : ""}
    <div class="repeat-foot"><span class="repeat-summary" aria-live="polite">${esc(describeRepeat(repeatDraftRule(d), item.due))}</span><button type="submit" class="td-btn td-btn-primary">Done</button></div>
  </form>`;
}
function submitRepeatForm() {
  const d = ui.repeatDraft, item = d && itemById(d.id);
  if (!item) return;
  if (d.ends.type === "on" && !parseIso(d.ends.date)) { d.error = "Choose the date the repeat ends."; render(); return; }
  const rule = repeatDraftRule(d);
  ui.menu = null;
  ui.repeatDraft = null;
  commit(() => { item.repeat = rule; log(item, `set the repeat to ${describeRepeat(rule, item.due)}`); }, `Repeats ${describeRepeat(rule, item.due).toLowerCase()}`);
}
function renderLightbox() {
  const lb = ui.lightbox, item = lb && itemById(lb.itemId);
  const images = item ? (item.attachments || []).filter(isPreviewImage) : [];
  const index = images.findIndex((a) => a.id === lb?.id);
  if (index < 0) return "";
  const a = images[index], many = images.length > 1;
  const nav = (dir, ic, label) => `<button type="button" class="td-iconbtn lightbox-nav" data-act="step-lightbox" data-dir="${dir}" aria-label="${label}">${icon(ic, 22)}</button>`;
  return `<dialog class="lightbox" data-dialog-key="lightbox" data-act="close-lightbox" aria-label="${esc(a.name)}">
    <div class="lightbox-bar"><span class="grow">${esc(a.name)}</span>${many ? `<span>${index + 1} / ${images.length}</span>` : ""}<button type="button" class="td-iconbtn" data-act="close-lightbox" aria-label="Close preview">${icon("x", 16)}</button></div>
    <div class="lightbox-stage">${many ? nav(-1, "chevron-left", "Previous image") : ""}<img src="${esc(a.data)}" alt="${esc(a.name)}">${many ? nav(1, "chevron-right", "Next image") : ""}</div>
  </dialog>`;
}
function stepLightbox(dir) {
  const item = ui.lightbox && itemById(ui.lightbox.itemId);
  const images = item ? (item.attachments || []).filter(isPreviewImage) : [];
  const i = images.findIndex((a) => a.id === ui.lightbox.id);
  if (images.length < 2 || i < 0) return;
  ui.lightbox.id = images[(i + dir + images.length) % images.length].id;
  render();
}
// ───── Command palette commands and the key map ─────
const GO_KEYS = (k) => ["G", "then", k];
function openToolbarMenu(id) {
  if (ui.route.screen !== "project") return;
  ui.palette = false;
  ui.menu = null;
  render();
  const btn = document.querySelector(`[data-menu-trigger="${id}"]`);
  if (btn) toggleMenu(btn);
}
function goHome(screen, tab) {
  ui.palette = false;
  if (tab) ui.archiveTab = tab;
  go(screen === "archive" ? { screen, projectId: null, view: null, itemId: null, tab: ui.archiveTab === "trash" ? "trash" : undefined } : { screen, projectId: null, view: null, itemId: null });
}
function stepSavedView(dir) {
  const views = db.savedViews.filter((v) => v.projectId === ui.route.projectId);
  if (!views.length) return;
  const active = activeSavedView();
  const at = active ? views.findIndex((v) => v.id === active.id) : -1;
  const next = at + dir;
  if (next < 0 && at < 0) return onAction("apply-view", { dataset: { id: views.at(-1).id } }, null);
  if (next < 0 || next >= views.length) return onAction("view-all", { dataset: {} }, null);
  onAction("apply-view", { dataset: { id: views[next].id } }, null);
}
// Collapse all groups / Expand all groups (Sort menu, palette, Shift+G): folds every shown group, or opens them when all are folded.
function toggleAllGroups() {
  if (!listGrouped()) return;
  const all = currentGroups().map((g) => g.id), shut = collapsedGroups();
  setCollapsedGroups(groupsAllShut() ? shut.filter((id) => !all.includes(id)) : [...new Set([...shut, ...all])]);
  if (ui.composer && ui.composer.groupId) ui.composer = null;
  render();
}
function toggleModePref() { prefs.mode = prefs.mode === "dark" ? "light" : "dark"; applyPrefs(); render(); }
function toggleSidebarKey() { onAction("toggle-sidebar", { dataset: {} }, null); }
function openSaveView() {
  if (ui.route.screen !== "project") return;
  if (!(ui.filters.length > 0 || sortIsOn() || ui.group)) { showToast("Filter or sort first, then save the view"); render(); return; }
  setViewsOpen(true);
  ui.palette = false; ui.menu = null;
  render();
  const btn = document.querySelector('[data-menu-trigger="viewsave"]');
  if (btn) toggleMenu(btn);
}
// What the palette can run besides opening an item: every page-level action, with its key where it has one.
function paletteCommands() {
  const out = [];
  const add = (c) => { if (c) out.push(c); };
  const inProject = ui.route.screen === "project" && !!projectById(ui.route.projectId);
  const v = ui.route.view;
  const pid = ui.route.projectId;
  const close = (fn) => () => { ui.palette = false; fn(); if (!ui.palette && document.querySelector(".palette")) render(); };
  add({ id: "new-item", title: "New Item", icon: "plus", keys: inProject ? ["N"] : undefined, keywords: "add create", run: close(() => (inProject ? onKey({ key: "n", target: document.body, preventDefault() {} }) : onAction("create", { dataset: { kind: "item" } }))) });
  boardPaletteViews(add, inProject, v);
  add(inProject && { id: "new-list", title: "Add List", icon: "plus", keys: ["shift", "+", "N"], keywords: "new create column", run: close(() => onAction("start-add-list", { dataset: {} })) });
  add({ id: "new-project", title: "New Project", icon: "plus", keywords: "add create", run: close(() => onAction("create", { dataset: { kind: "project" } })) });
  add({ id: "new-group", title: "New Project group", icon: "plus", keywords: "add create", run: close(() => onAction("create", { dataset: { kind: "group" } })) });
  if (inProject) {
    add({ id: "filter", title: "Filter Items…", icon: "filter", keys: ["F"], run: () => openToolbarMenu("filter") });
    add(ui.filters.length > 0 && { id: "clear-filters", title: "Clear all filters", icon: "x", keys: ["X"], keywords: "reset", run: close(() => { ui.filters = []; render(); }) });
    add({ id: "sort", title: "Sort and group Items…", icon: "arrow-up-narrow-wide", keys: ["O"], keywords: "order", run: () => openToolbarMenu("sort") });
    add(sortIsOn() && { id: "reset-sort", title: "Reset sorting", icon: "x", keywords: "clear order", run: close(() => onAction("reset-sort", { dataset: {} })) });
    if (v === "list") {
      for (const [key, label, ic] of GROUP_OPTIONS) add(key !== (ui.group || "none") && { id: `group-${key}`, title: key === "none" ? "Stop grouping Items" : `Group Items by ${label}`, icon: ic, keywords: "group by", run: close(() => { setGroup(key); render(); }) });
      add(ui.group && { id: "collapse-groups", title: groupsAllShut() ? "Expand all groups" : "Collapse all groups", icon: "layers", keys: ["shift", "+", "G"], run: close(toggleAllGroups) });
    }
    add({ id: "saved-views", title: ui.viewsOpen ? "Hide saved views" : "Show saved views", icon: "bookmark", run: close(() => { setViewsOpen(!ui.viewsOpen); render(); }) });
    add({ id: "save-view", title: "Save view…", icon: "bookmark", keys: ["ctrl", "+", "S"], keywords: "saved filters", run: openSaveView });
    const views = db.savedViews.filter((sv) => sv.projectId === pid), active = activeSavedView();
    add(!!active && { id: "saved-view-all", title: "Open saved view: All Items", icon: "bookmark", keys: ["V", "or", "shift", "+", "V"], run: close(() => { setViewsOpen(true); onAction("view-all", { dataset: {} }, null); }) });
    for (const sv of views) add((!active || sv.id !== active.id) && { id: `saved-view-${sv.id}`, title: `Open saved view: ${sv.name}`, icon: "bookmark", keys: ["V", "or", "shift", "+", "V"], run: close(() => { setViewsOpen(true); onAction("apply-view", { dataset: { id: sv.id } }, null); }) });
    add({ id: "members", title: "Members…", icon: "users", keys: ["shift", "+", "M"], keywords: "people invite access", run: () => openToolbarMenu("members") });
    add({ id: "share", title: "Share…", icon: "share", keys: ["shift", "+", "S"], run: () => openToolbarMenu("share") });
    add({ id: "copy-project-link", title: "Copy Project link", icon: "link", keywords: "url share", run: close(() => copyText(projectUrl()).then((ok) => { showToast(ok ? "Copied the Project link" : "Couldn't copy. Use the address bar."); render(); })) });
    for (const [format, label, ext] of EXPORT_FORMATS) add({ id: `export-${format}`, title: `Export this view as ${label}`, icon: "file-output", keywords: `download file ${ext}`, run: close(() => exportPortable(format)) });
  }
  add({ id: "import", title: "Import…", icon: "file-input", keywords: "file markdown trello csv new project", run: close(() => onAction("open-import", { dataset: {} })) });
  const goTo = (id, label, ic, key, screen) => add(ui.route.screen !== screen && { id, title: label, icon: ic, keys: GO_KEYS(key), keywords: "open page", run: () => goHome(screen) });
  goTo("go-inbox", "Go to Inbox", "inbox", "I", "inbox");
  goTo("go-projects", "Go to Projects", "folder", "P", "projects");
  goTo("go-groups", "Go to Project groups", "layers", "G", "groups");
  goTo("go-archive", "Go to Archive", "archive", "A", "archive");
  // The Trash is the Archive page's second tab: its own command, found by "trash", "deleted", "restore".
  add((ui.route.screen !== "archive" || ui.archiveTab !== "trash") && { id: "go-trash", title: "Go to Trash", icon: "trash", keywords: "deleted restore bin recover open page", run: () => goHome("archive", "trash") });
  goTo("go-settings", "Go to Settings", "settings", "S", "settings");
  for (const p of liveProjects()) add(p.id !== pid && { id: `project-${p.id}`, title: `Go to ${p.name}`, icon: "kanban", keywords: "project open", run: close(() => onAction("open-project", { dataset: { id: p.id } }, null)) });
  add({ id: "sidebar", title: sidebarOpen() ? "Hide sidebar" : "Show sidebar", icon: "panel-right", keys: ["B", "or", "["], keywords: "toggle", run: close(toggleSidebarKey) });
  const back = ui.route.screen !== "project" ? backTarget() : null;
  add(back && { id: "back", title: `Back to ${back.project.name}`, icon: "kanban", keys: GO_KEYS("←"), keywords: "last project return", run: close(() => go({ screen: "project", projectId: back.project.id, view: back.view || projectOpenView(back.project), itemId: null })) });
  add({ id: "mode", title: prefs.mode === "dark" ? "Switch to light mode" : "Switch to dark mode", icon: prefs.mode === "dark" ? "sun" : "moon", keys: ["shift", "+", "L"], keywords: "theme appearance", run: close(toggleModePref) });
  add({ id: "undo", title: "Undo the last change", icon: "undo", keys: ["Z", "or", "ctrl", "+", "Z"], run: close(doUndo) });
  add({ id: "help", title: "Keyboard shortcuts", icon: "keyboard", keys: ["?"], keywords: "help keys", run: close(() => { ui.help = true; render(); }) });
  return out;
}
// The palette's rows: with a query, up to 5 matching commands above the Items ("Commands" heading); ">" lists every command and no Items.
const PALETTE_COMMANDS_WITH_ITEMS = 5;
function paletteRows() {
  const raw = ui.paletteQ.trimStart();
  const onlyCommands = raw.startsWith(">");
  const q = (onlyCommands ? raw.slice(1) : raw).trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const matches = (c) => words.every((w) => `${c.title} ${c.keywords || ""}`.toLowerCase().includes(w));
  const rows = [];
  if (onlyCommands) paletteCommands().filter(matches).forEach((cmd) => rows.push({ kind: "cmd", cmd }));
  else {
    if (q) paletteCommands().filter(matches).slice(0, PALETTE_COMMANDS_WITH_ITEMS).forEach((cmd) => rows.push({ kind: "cmd", cmd }));
    searchHits(ui.paletteQ, "palette").forEach((hit) => rows.push({ kind: "item", hit }));
  }
  return rows;
}
function keysHtml(keys) {
  return `<span class="td-keys">${keys.map((k) => ["+", "or", "then", "–"].includes(k) ? `<span class="td-keys-sep">${esc(k)}</span>` : `<kbd class="td-kbd">${esc(k === "ctrl" ? MOD : k)}</kbd>`).join("")}</span>`;
}
function paletteListHtml() {
  const rows = paletteRows();
  if (!rows.length) {
    const q = ui.paletteQ.trim(), needle = q.replace(/^>\s*/, "");
    return `<div class="menu-note">${esc(q.startsWith(">") ? (needle ? `No commands match “${needle}”` : "No commands") : q ? `No Items match “${q}”` : "Type to find any Item in your Projects or Inbox, or > for commands")}</div>`;
  }
  const hasBoth = rows.some((r) => r.kind === "cmd") && rows.some((r) => r.kind === "item");
  return rows.map((r, i) => {
    const on = i === ui.paletteIndex;
    const head = hasBoth && i === 0 ? '<div class="palette-heading" role="presentation">Commands</div>' : hasBoth && r.kind === "item" && rows[i - 1].kind === "cmd" ? '<div class="palette-heading" role="presentation">Items</div>' : "";
    if (r.kind === "item") return head + paletteHitHtml(r.hit, on);
    const c = r.cmd;
    return `${head}<button type="button" class="hit palette-cmd${on ? " is-on" : ""}" data-act="run-command" data-id="${esc(c.id)}">${c.icon ? icon(c.icon, 14) : ""}<span class="grow"><span>${esc(c.title)}</span></span>${c.keys ? keysHtml(c.keys) : ""}</button>`;
  }).join("");
}
function runPaletteRow(index) {
  const row = paletteRows()[index];
  if (!row) return;
  if (row.kind === "cmd") { row.cmd.run(); return; }
  ui.palette = false; ui.searchOn = false; ui.search = "";
  openItem(row.hit.id);
}
// The key map outside text fields: returns true when the key was taken.
function onMapKey(e, k, meta) {
  if (meta && k === "s" && !e.shiftKey && !e.altKey) { if (ui.route.screen !== "project") return false; e.preventDefault(); openSaveView(); return true; }
  if (meta || e.altKey) return false;
  const project = ui.route.screen === "project" && !!projectById(ui.route.projectId);
  if (k === "b" && !e.shiftKey || e.key === "[") { e.preventDefault(); toggleSidebarKey(); return true; }
  if (k === "l" && e.shiftKey) { e.preventDefault(); toggleModePref(); return true; }
  if (!project) return false;
  if (k === "o" && !e.shiftKey) { e.preventDefault(); openToolbarMenu("sort"); return true; }
  if (k === "m" && e.shiftKey) { e.preventDefault(); openToolbarMenu("members"); return true; }
  if (k === "s" && e.shiftKey) { e.preventDefault(); openToolbarMenu("share"); return true; }
  if (k === "g" && e.shiftKey) { e.preventDefault(); toggleAllGroups(); return true; }
  if (k === "v") { e.preventDefault(); setViewsOpen(true); stepSavedView(e.shiftKey ? -1 : 1); return true; }
  if (k === "s" && !e.shiftKey) {
    e.preventDefault();
    const target = ui.focusId && itemById(ui.focusId);
    if (ui.route.itemId) return false;
    if (target) { ui.selecting = true; toggleSelection(target.id, false); } else { ui.selecting = !ui.selecting; ui.selectedIds = []; render(); }
    return true;
  }
  return false;
}
// The Keyboard shortcuts dialog: only the keys bound here.
const HELP_SECTIONS = [
  ["Focus & open", [[["←", "↑", "↓", "→"], "Move focus between Items and Lists"], [["J", "K"], "Move focus down / up within a List"], [["↵", "or", "space"], "Open the focused Item"], [["esc"], "Close the overlay, menu, or palette"]]],
  ["Create", [[["N"], "Add an Item to the current List — opens the quick-add field"], [["shift", "+", "N"], "Add List"]]],
  ["Quick-add syntax (inside the N field)", [[["#design"], "Label — an unknown name creates a new label"], [["@sam"], "Assignee — first name or its first letters"], [["!high"], "Priority: !urgent !high !medium !low, or !1 – !4"], [["due fri"], "Due date: today, tomorrow, a weekday, 12 sep, in 3 days"], [[">Doing"], "Destination List"], [["↵"], "Add it and keep the field open for the next one"]]],
  ["Select", [[["S"], "Select / deselect the focused Item"], [["ctrl", "+", "A"], "Select every Item in the view"], [["ctrl", "+", "click"], "Toggle an Item; shift + click selects a range"], [["⌫"], "Delete every selected Item"], [["esc"], "Clear the selection"]]],
  ["Edit the focused Item", [[["E"], "Rename — in place on a List row"], [["D"], "Mark done / not done"], [["1", "–", "4"], "Set priority Urgent / High / Medium / Low"], [["0"], "Clear priority"], [["A"], "Assignees — opens the picker on the row"], [["L"], "Labels — opens the picker on the row"], [["shift", "+", "D"], "Dates — opens the picker on the row"], [["M"], "Move to another List"], [["⌫"], "Delete the Item"]]],
  ["In the open Item", [[["E"], "Edit the title"], [["N"], "Add a Subitem"], [["D", "0", "–", "4"], "Done and priority, as on a focused Item"]]],
  ["Move the focused Item", [[["ctrl", "+", "↑", "↓"], "Move within its List"], [["ctrl", "+", "←", "→"], "Move to the next List, same position"], [["ctrl", "+", "shift", "+", "↑", "↓"], "Move to the previous / next group (grouped List view)"], [["Z", "or", "ctrl", "+", "Z"], "Undo the last change (up to 10 back)"]]],
  ["Go to", [[["ctrl", "+", "K"], "Command palette — jump to an Item or run a command (> lists every command)"], [["/"], "Focus search; shift + ↵ opens the Search page"], [["G", "then", "I"], "Inbox"], [["G", "then", "P"], "Projects"], [["G", "then", "G"], "Project groups"], [["G", "then", "A"], "Archive"], [["G", "then", "S"], "Settings"], [["G", "then", "↑", "↓"], "Previous / next Project in the sidebar"], [["G", "then", "←"], "Back to the last Project, from a page outside one"]]],
  ["Calendar", [[["←", "↑", "↓", "→"], "Move the day focus inside the grid"], [["PageUp", "PageDown"], "Previous / next period"], [["Home", "End"], "First / last day of the week"], [["↵"], "Open the focused day"], [["N"], "Add an Item on the focused day"]]],
  ["Filter, sort and views", [[["F"], "Open the filter menu"], [["X"], "Clear all filters"], [["O"], "Open the sort menu (sorting and Group by)"], [["shift", "+", "G"], "Collapse or expand all groups (grouped List view)"], [["V"], "Next saved view; shift + V goes back"], [["ctrl", "+", "S"], "Save the current filters, sort and grouping as a view"], [["shift", "+", "M"], "Members"], [["shift", "+", "S"], "Share"]]],
  ["Appearance and panels", [[["shift", "+", "L"], "Switch between light and dark mode"], [["B", "or", "["], "Show or hide the sidebar"], [["?"], "Show these shortcuts"]]],
  ["Inbox", [[["R"], "Mark the focused Item read or unread"], [["shift", "+", "R"], "Mark all read"]]],
];
// The ? dialog's search: every term must start a word of the row's text, its section title or its keys (spoken too: esc = escape, ↵ = enter).
const HELP_KEY_WORDS = { ctrl: ["control", "cmd", "command", "⌘"], esc: ["escape"], "↵": ["enter", "return"], "⌫": ["backspace", "delete"], space: ["spacebar"], "←": ["left", "arrow"], "→": ["right", "arrow"], "↑": ["up", "arrow"], "↓": ["down", "arrow"] };
function helpRowMatches(title, keys, label, terms) {
  const split = (t) => t.toLowerCase().split(/[^\p{L}\p{N}?/[\]#@!>]+/u).filter(Boolean);
  const words = [...split(title.replace(/\s*\(.*\)\s*/g, " ")), ...split(label), ...keys.filter((k) => k !== "+" && k !== "–").flatMap((k) => [k.toLowerCase(), ...(HELP_KEY_WORDS[k.toLowerCase()] || [])])];
  return terms.every((t) => words.some((w) => w.startsWith(t)));
}
function renderHelp() {
  if (!ui.help) { ui.helpQ = ""; return ""; }
  const terms = (ui.helpQ || "").toLowerCase().split(/[\s+]+/).filter(Boolean);
  const sections = HELP_SECTIONS.map(([title, allRows]) => [title, terms.length ? allRows.filter(([keys, label]) => helpRowMatches(title, keys, label, terms)) : allRows]).filter(([, rows]) => rows.length).map(([title, rows]) => `<section class="help-section" aria-label="${esc(title)}"><h3>${esc(title)}</h3><div class="help-rows">${rows.map(([keys, label]) => `<div class="help-row">${keysHtml(keys)}<span class="help-desc">${esc(label)}</span></div>`).join("")}</div></section>`).join("");
  const note = (IS_MAC ? "⌘ is Ctrl on Windows and Linux. " : "Cmd substitutes for Ctrl on macOS. ") + "Shortcuts pause while you’re typing in a field.";
  return `<dialog class="td-dialog-viewport" data-dialog-key="help" data-act="close-help" aria-labelledby="help-title"><div class="help" data-dialog>
    <div class="help-head"><h2 id="help-title">Keyboard shortcuts</h2><div class="help-search">${icon("search", 14)}<input data-keep="helpq" type="text" placeholder="Search" aria-label="Search shortcuts" autocomplete="off" value="${esc(ui.helpQ || "")}"></div><button type="button" class="td-iconbtn" data-act="close-help" aria-label="Close">${icon("x", 16)}</button></div>
    <div class="help-body"><div class="help-grid">${sections}</div>${sections ? "" : `<div class="help-empty">No shortcuts match</div>`}<div class="help-note">${esc(note)}</div></div>
  </div></dialog>`;
}
function renderConfirm() {
  if (!ui.confirm) return "";
  const c = ui.confirm;
  return `<dialog class="td-dialog-viewport" data-dialog-key="confirm" data-act="confirm-no" aria-labelledby="confirm-title"><div class="confirm confirm-sheet" data-dialog>
    <div class="confirm-head"><h2 id="confirm-title">${esc(c.title)}</h2><button type="button" class="td-iconbtn" data-act="confirm-no" aria-label="Close">${icon("x", 16)}</button></div>
    <div class="confirm-body"><p>${esc(c.body || "")}</p>${c.extra ? c.extra() : ""}</div>
    <div class="confirm-actions"><button type="button" class="td-btn td-btn-quiet" data-act="confirm-no">${esc(c.no || "Cancel")}</button>${c.yes === false ? "" : `<button type="button" class="td-btn ${c.danger ? "td-btn-danger" : "td-btn-primary"}" data-act="confirm-yes">${esc(c.yes || "Confirm")}</button>`}</div>
  </div></dialog>`;
}
function renderPalette() {
  if (!ui.palette) return "";
  return `<dialog class="td-dialog-viewport" data-dialog-key="palette" data-act="close-palette" aria-label="Command palette"><div class="palette" data-dialog>
    <div class="palette-input">${icon("search", 16)}<input data-keep="palette" data-focus-target="palette" placeholder="Jump to an Item or run a command…" aria-label="Jump to an Item or run a command" value="${esc(ui.paletteQ)}"></div>
    <div class="palette-list">${paletteListHtml()}</div>
    <div class="palette-foot">${KEY_HINTS}<span class="palette-foot-end"><kbd>&gt;</kbd> commands</span></div>
  </div></dialog>`;
}
// The content area's horizontal centre, for the toast and other bars pinned to the bottom: they centre between the sidebar and the window's edge.
function publishContentCenter() {
  const el = document.querySelector(".td-content");
  if (!el) return;
  const r = el.getBoundingClientRect();
  document.documentElement.style.setProperty("--td-content-center-x", `${Math.round(r.left + r.width / 2)}px`);
}
window.addEventListener("resize", () => publishContentCenter());
function renderToast() {
  if (!ui.toast) return "";
  // The key beside Undo is a shortcut suggestion: shown only while Suggest shortcuts is on (the binding always works, and the button
  // names it in aria-keyshortcuts either way).
  const key = prefs.suggestShortcuts ? `<kbd class="td-toast-kbd" aria-hidden="true">${MOD} Z</kbd>` : "";
  const undo = ui.toast.undo ? `<button type="button" class="td-toast-action" data-act="undo" aria-keyshortcuts="${IS_MAC ? "Meta+Z" : "Control+Z"}">Undo${key}</button>` : "";
  return `<div class="td-toast" role="status"><span class="td-toast-message">${esc(ui.toast.message)}</span>${ui.toast.meta ? `<span class="td-toast-meta">${esc(ui.toast.meta)}</span>` : ""}${undo}<button type="button" class="td-toast-close" data-act="dismiss-toast" aria-label="Dismiss">${icon("x", 16)}</button></div>`;
}
function renderStorageNotice() {
  if (!storageIssue) return "";
  const kind = storageIssue.kind;
  let actions;
  if (kind === "invalid") actions = `<button type="button" class="td-btn td-btn-quiet" data-act="export-recovery">Download saved data</button><button type="button" class="td-btn td-btn-quiet" data-act="reset-data">Reset demo</button>`;
  else if (kind === "conflict") actions = `<button type="button" class="td-btn td-btn-quiet" data-act="reload-workspace">Reload saved changes</button>`;
  else actions = `<button type="button" class="td-btn td-btn-quiet" data-act="retry-save">Retry saving</button>`;
  return `<section class="storage-notice" role="status" aria-label="Workspace storage">
    <p>${esc(storageIssue.message)}</p><div class="choice-row">
      <button type="button" class="td-btn td-btn-quiet" data-act="export-json">Export current copy</button>
      ${actions}
    </div></section>`;
}
function sidebarOpen() {
  return isMobile() ? ui.drawer : prefs.sidebarOpen;
}
function isMobile() { return window.matchMedia("(max-width: 1023px)").matches; }
function shell() {
  const mobile = isMobile();
  const open = sidebarOpen();
  return `<div class="td-app" data-storage-issue="${!!storageIssue}" data-side="${prefs.sidebarLeft ? "left" : "right"}" data-sidebar-icons="${prefs.sidebarIcons}" data-collapsed="${!mobile && !open ? "true" : "false"}" data-drawer="${mobile && !ui.drawer ? "closed" : "open"}">
    <div class="sr-only" aria-live="polite">${esc(ui.live || "")}</div>
    ${topnav()}
    <div class="td-app-body">
      ${prefs.sidebarLeft ? sidebar() : ""}
      <div class="td-frame">${chipRow()}<main class="td-content" id="content">${bulkBar()}${screenBody()}</main></div>
      ${prefs.sidebarLeft ? "" : sidebar()}
    </div>
    ${renderOverlay()}${renderPortableImport()}${renderProjectSettings()}${renderProjectForm()}${popover()}${renderLightbox()}${renderPalette()}${renderHelp()}${renderConfirm()}${renderToast()}${renderStorageNotice()}
  </div>`;
}
function focusSelector(el) {
  if (!el || !el.matches("button, input, textarea, select, a, [data-focus-item]")) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const attrs = [...el.attributes].filter((a) => a.name.startsWith("data-") && !a.name.startsWith("data-tip"));
  return attrs.length ? el.tagName.toLowerCase() + attrs.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join("") : null;
}
function render() {
  const root = document.getElementById("app");
  if (!root) return;
  if (lastRenderedHash == null || location.hash !== lastRenderedHash) { if (lastRenderedHash != null) ui.route = readRoute(); missingItemCheck(ui.route); }
  ensureRoute();
  rememberLastProject(ui.route);
  const visible = new Set(selectionIds());
  ui.selectedIds = ui.selectedIds.filter((id) => visible.has(id));
  if (ui.route.screen === "project" && location.hash !== hashFor(ui.route)) history.replaceState({ td: true }, "", hashFor(ui.route));
  lastRenderedHash = location.hash;
  const active = document.activeElement;
  const activeSelector = focusSelector(active);
  const oldDialogKeys = [...root.querySelectorAll("dialog")].map((d) => d.dataset.dialogKey);
  const keep = active && active.dataset ? active.dataset.keep || "" : "";
  const ss = keep && typeof active.selectionStart === "number" ? active.selectionStart : null;
  const se = keep && typeof active.selectionEnd === "number" ? active.selectionEnd : null;
  const scrolls = [...root.querySelectorAll("[data-scroll]")].map((el) => ({ id: el.dataset.scroll, top: el.scrollTop, left: el.scrollLeft }));
  const pendingFocus = autofocus;
  autofocus = null;
  const live = ui.live;
  let html = "";
  try { html = shell(); } catch (err) {
    console.error(err);
    painting = false;
    root.innerHTML = `<div class="boot-error">${emptyState({ tone: "danger", icon: "circle-alert", title: "This page couldn't be shown", hint: "Something failed while loading it. Try again, or go to your Inbox.", action: { label: `${icon("refresh-cw", 16)} Try again`, attrs: 'data-act="reload"' }, secondary: { label: "Go to Inbox", attrs: 'data-act="nav" data-screen="inbox"' }, children: `<p class="td-empty-hint td-route-error-detail">${esc(err && err.message || err)}</p>` })}</div>`;
    return;
  }
  ui.live = "";
  painting = true;
  root.innerHTML = html;
  publishContentCenter();
  if (pressedTip) root.querySelector(pressedTip)?.setAttribute("data-tip-pressed", "");
  root.querySelectorAll("[data-menu-trigger]").forEach((button) => {
    // The ⋯ More button stays expanded while a menu folded into it is open
    const trigger = button.dataset.menuTrigger === "more" && ui.menu && MORE_MENUS.includes(ui.menu.id) ? ui.menu.id : button.dataset.menuTrigger;
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", String(!!ui.menu && ui.menu.id === trigger
      && ui.menu.for === (button.dataset.att || button.dataset.id || button.dataset.list || "") + (button.dataset.quick === "1" && button.dataset.field ? `:${button.dataset.field}` : "")));
  });
  const dialogs = [...root.querySelectorAll("dialog")];
  const topDialog = dialogs.at(-1);
  let restoreSelector = null;
  for (const key of oldDialogKeys) {
    if (!dialogs.some((d) => d.dataset.dialogKey === key)) {
      restoreSelector = focusReturns.get(key) || restoreSelector;
      focusReturns.delete(key);
    }
  }
  for (const dialog of dialogs) {
    if (!oldDialogKeys.includes(dialog.dataset.dialogKey)) {
      focusReturns.set(dialog.dataset.dialogKey, activeSelector);
      // A menu opened by a pointer starts with no row highlighted; the first arrow key lands on a row and clears the mark
      if (document.documentElement.dataset.pointer && dialog.classList.contains("popover")) dialog.dataset.pointer = "1";
    }
    dialog.showModal();
  }
  if (topDialog) {
    root.querySelectorAll(".td-toast, .storage-notice").forEach((notice) => topDialog.append(notice));
  }
  for (const s of scrolls) {
    const el = root.querySelector(`[data-scroll="${CSS.escape(s.id)}"]`);
    if (el) { el.scrollTop = s.top; el.scrollLeft = s.left; }
  }
  root.querySelectorAll("textarea[data-autosize]").forEach(autosizeTextarea);
  fitCalendarItems(root);
  fitDetailsLines(root);
  const candidates = [
    pendingFocus && `[data-focus-target="${CSS.escape(pendingFocus)}"]`,
    restoreSelector,
    ui.wantsFocus && ui.focusId && `[data-focus-item="${CSS.escape(ui.focusId)}"]`,
    activeSelector,
  ];
  placeCardPicker(root);
  settleMenuSide(root);
  let nextFocus = null;
  for (const selector of candidates) {
    if (!selector) continue;
    const el = root.querySelector(selector);
    if (el && !el.closest("[hidden]") && el.getClientRects().length && (!topDialog || topDialog.contains(el))) { nextFocus = el; break; }
  }
  if (!nextFocus && topDialog && !oldDialogKeys.includes(topDialog.dataset.dialogKey)) {
    // The Item window starts on its title row, so no control wears a ring until Tab
    nextFocus = topDialog.querySelector('.td-modal-head-title') || topDialog.querySelector('input, textarea, select, button:not([disabled])');
  }
  if (!nextFocus && !topDialog && restoreSelector) {
    if (ui.focusId) nextFocus = root.querySelector(`[data-focus-item="${CSS.escape(ui.focusId)}"]`);
    if (!nextFocus && ui.route.view === "calendar") nextFocus = root.querySelector(`[data-calendar-date="${calendarDate()}"]`) || root.querySelector("#calendar-period");
  }
  if (nextFocus) {
    nextFocus.focus({ preventScroll: true });
    if (keep && nextFocus.dataset.keep === keep && ss != null && nextFocus.setSelectionRange) {
      try { nextFocus.setSelectionRange(ss, se); } catch { /* checkbox */ }
    } else if ((pendingFocus === "item-title" || pendingFocus === "ptitle" || pendingFocus === "list-rename" || pendingFocus === "view-rename") && nextFocus.select) {
      nextFocus.select();
      if (pendingFocus === "ptitle") sizeTitleLine(nextFocus);
      // A new List can open half off the board's edge: bring the whole column or section into view
      if (pendingFocus === "list-rename") nextFocus.closest(".td-list-column, .list-section")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
    else if (pendingFocus === "row-rename") nextFocus.setSelectionRange(nextFocus.value.length, nextFocus.value.length);
    if (ui.wantsFocus) nextFocus.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  ui.wantsFocus = false;
  painting = false;
  syncRailPagers();
  document.title = `${screenTitle()} · Todoi`;
  window.__todoi.db = db;
  window.__todoi.ui = ui;
  window.__todoi.prefs = prefs;
  window.__todoi.live = live;
}
// The Item sheet's Details line fits what it can: List, the date and the assignees always stay (the date's time only when there is room, the List's
// name gives way last); then Status, Priority, the Labels (the first ones first) and Repeat each stay if they fit whole, in that order. "+n" counts what was left out (each label one).
function fitDetailsLines(root) {
  root.querySelectorAll(".td-details-line[data-optional]").forEach((line) => {
    const row = line.querySelector(".td-details-measure-row");
    if (!row || !line.offsetWidth) return;
    const has = (k) => !!row.querySelector(`[data-measure="${k}"]`);
    const w = (k) => row.querySelector(`[data-measure="${k}"]`)?.getBoundingClientRect().width ?? 0;
    const optional = Number(line.dataset.optional), labelCount = Math.min(Number(line.dataset.labels), 8);
    const hasStatus = has("status"), hasPriority = has("priority"), hasRepeat = has("repeat"), hasTime = has("date") && w("date") !== w("date-short");
    const avail = line.clientWidth - (parseFloat(getComputedStyle(line).paddingLeft) || 0);
    const need = (sh) => {
      const kept = (hasStatus && sh.status ? 1 : 0) + (hasPriority && sh.priority ? 1 : 0) + sh.labels + (hasRepeat && sh.repeat ? 1 : 0);
      return w("list") + w(sh.time ? "date" : "date-short") + w("assignees") + (hasStatus && sh.status ? w("status") : 0) + (hasPriority && sh.priority ? w("priority") : 0) + (sh.labels ? w(`labels-${sh.labels}`) : 0) + (hasRepeat && sh.repeat ? w("repeat") : 0) + w(kept < optional ? "toggle-more" : "toggle");
    };
    const fits = (sh) => need(sh) <= avail + 0.5;
    const next = { time: hasTime, status: false, priority: false, labels: 0, repeat: false, squeeze: false };
    if (!fits(next)) next.time = false;
    if (!fits(next)) next.squeeze = true;
    else {
      for (let grew = true; grew;) {
        const was = JSON.stringify(next);
        if (hasTime && !next.time && fits({ ...next, time: true })) next.time = true;
        for (const k of ["status", "priority"]) if (!next[k] && fits({ ...next, [k]: true })) next[k] = true;
        while (next.labels < labelCount && fits({ ...next, labels: next.labels + 1 })) next.labels++;
        if (!next.repeat && fits({ ...next, repeat: true })) next.repeat = true;
        grew = JSON.stringify(next) !== was;
      }
    }
    const chipOf = (f) => line.querySelector(`:scope > .td-details-chip[data-chip="${f}"]`);
    const shown = { status: hasStatus && next.status, priority: hasPriority && next.priority, repeat: hasRepeat && next.repeat };
    for (const f of ["status", "priority", "repeat"]) { const c = chipOf(f); if (c) c.hidden = !shown[f]; }
    const lc = chipOf("labels");
    if (lc) {
      lc.hidden = !next.labels;
      const text = row.querySelector(`[data-measure="labels-${Math.max(1, next.labels)}"] .td-details-chip-text`)?.textContent;
      if (text != null) lc.querySelector(".td-details-chip-text").textContent = text;
    }
    const dc = chipOf("dates");
    if (dc && hasTime) dc.querySelector(".td-details-chip-text").textContent = row.querySelector(`[data-measure="${next.time ? "date" : "date-short"}"] .td-details-chip-text`).textContent;
    const list = chipOf("list");
    if (list) list.toggleAttribute("data-squeeze", next.squeeze);
    const more = optional - ((shown.status ? 1 : 0) + (shown.priority ? 1 : 0) + (lc && next.labels ? Math.min(next.labels, Number(line.dataset.labels)) : 0) + (shown.repeat ? 1 : 0));
    const sep = line.querySelector(".td-details-sep"), moreEl = line.querySelector(".td-details-more");
    if (sep && moreEl) { sep.hidden = moreEl.hidden = more <= 0; moreEl.textContent = `+${more}`; }
  });
}
/**
 * The Views / Filter by / Sort by rows keep their chips on one line; what runs past an edge fades out under a
 * "…" button that pages the rail by 60% (a "…" with a left chevron brings the earlier chips back). Measured after each paint, on scroll and on resize.
 */
function syncRailPagers() {
  if (window.innerWidth <= 720) return;
  for (const rail of document.querySelectorAll(".td-chiprow > .td-chips-rail")) {
    const row = rail.parentElement;
    for (let pass = 0; pass < 2; pass++) {
      const l = rail.scrollLeft > 1;
      const r = Math.ceil(rail.scrollLeft + rail.clientWidth) < rail.scrollWidth - 1;
      rail.dataset.overflowLeft = l ? "true" : "false";
      rail.dataset.overflowRight = r ? "true" : "false";
      const back = row.querySelector(":scope > .td-chip-rail-page[data-dir='-1']"), more = row.querySelector(":scope > .td-chip-rail-page[data-dir='1']");
      const label = { Filters: "filters", Sorting: "sort options", "Saved views": "views" }[row.getAttribute("aria-label")] || "options";
      if (l === !!back && r === !!more) break;
      if (l !== !!back) { if (back) back.remove(); else rail.insertAdjacentHTML("beforebegin", `<button type="button" class="td-chip-rail-page" data-act="chip-page" data-dir="-1" aria-label="Previous ${label}" title="Previous ${label}">${icon("chevron-left", 16)}…</button>`); }
      if (r !== !!more) { if (more) more.remove(); else rail.insertAdjacentHTML("afterend", `<button type="button" class="td-chip-rail-page" data-act="chip-page" data-dir="1" aria-label="More ${label}" title="More ${label}">…${icon("chevron-right", 16)}</button>`); }
    }
  }
}
function ensureRoute() {
  if (ui.route.screen === "project" && !projectById(ui.route.projectId)) {
    ui.route = { screen: "projects", projectId: null, view: null, itemId: null };
    history.replaceState({ td: true }, "", hashFor(ui.route));
  }
  if (ui.route.itemId && (!itemById(ui.route.itemId) || projectById(ui.route.projectId)?.archivedAt)) {
    ui.route.itemId = null;
    const h = hashFor(ui.route);
    if (location.hash !== h) history.replaceState({ td: true }, "", h);
  }
}
function hashFor(r) {
  if (r.screen === "project") {
    let h = `#/p/${r.projectId}/${r.view || ui.lastView}`;
    if (r.itemId) h += `/${r.itemId}`;
    const params = new URLSearchParams();
    if (ui.filters.length) params.set("f", JSON.stringify(ui.filters));
    if (ui.sort.key !== "manual") params.set("s", `${ui.sort.key}.${ui.sort.dir}`);
    if (ui.listSort.key !== "manual") params.set("ls", `${ui.listSort.key}.${ui.listSort.dir}`);
    if (GROUP_KEYS.includes(ui.group)) params.set("g", ui.group);
    if (r.view === "calendar") {
      if (ui.calPeriod !== "month") params.set("cp", ui.calPeriod);
      if (calendarDate() !== todayIso()) params.set("d", calendarDate());
    }
    if (params.size) h += `?${params}`;
    return h;
  }
  const w7 = hashForW7(r);
  if (w7 != null) return w7;
  let h = `#/${r.screen || "inbox"}`;
  if (r.itemId) h += `/${r.itemId}`;
  if (r.screen === "search" && ui.sp.q) h += `?q=${encodeURIComponent(ui.sp.q)}`;
  return h;
}
function readRoute() {
  const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "p") {
    if (!projectById(parts[1]) && (db.trash || []).some((e) => e.kind === "project" && e.id === parts[1])) {
      ui.archiveTab = "trash";
      history.replaceState({ td: true }, "", "#/archive?tab=trash");
      return { screen: "archive", projectId: null, view: null, itemId: null };
    }
    const projectId = projectById(parts[1]) ? parts[1] : ((liveProjects()[0] || db.projects[0] || {}).id || "p-new");
    const view = boardRouteView(parts[2], projectId);
    ui.lastView = view;
    const params = new URLSearchParams(query);
    if (view === "calendar") {
      ui.calPeriod = CALENDAR_PERIODS.includes(params.get("cp")) ? params.get("cp") : (parts[2] === "calendar" ? "month" : projectViewChoice(projectId).period);
      ui.calDate = parseIso(params.get("d")) || todayIso();
      ui.calFocus = null;
    }
    if (view === "calendar") rememberCalendarPeriod(projectId, ui.calPeriod);
    ui.filters = [];
    try {
      const filters = JSON.parse(params.get("f") || "[]");
      if (Array.isArray(filters)) ui.filters = filters.filter((f) => f && FILTER_TYPES.includes(f.type) && typeof f.value === "string");
    } catch { /* Ignore invalid copied view options. */ }
    const [key, dir] = (params.get("s") || "manual.asc").split(".");
    ui.sort = { key: SORT_KEYS.includes(key) ? key : "manual", dir: dir === "desc" ? "desc" : "asc" };
    const [lkey, ldir] = (params.get("ls") || "manual.asc").split(".");
    ui.listSort = { key: ["name", "count"].includes(lkey) ? lkey : "manual", dir: ldir === "desc" ? "desc" : "asc" };
    ui.group = GROUP_KEYS.includes(params.get("g")) ? params.get("g") : null;
    return { screen: "project", projectId, view, itemId: parts[3] || null };
  }
  const w7 = readRouteW7(parts, query);
  if (w7) return w7;
  const known = ["inbox", "projects", "groups", "archive", "settings", "search"];
  const screen = known.includes(parts[0]) ? parts[0] : "inbox";
  if (screen === "search") ui.sp.q = new URLSearchParams(query).get("q") || "";
  return { screen, projectId: null, view: null, itemId: parts[1] || null };
}
/** An address typed, copied or stepped to (Back / Forward) that names a view is the pick for that Project, so leaving and returning keeps it. go() writes addresses too and must not pin the default view:
 * an address naming the view the Project opens in anyway (a reload, or Back to an address go() wrote) pins nothing, so a later change of the Project's Default view still applies. */
function pinAddressView() {
  const parts = location.hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean), r = ui.route;
  if (parts[0] !== "p" || r.screen !== "project" || parts[1] !== r.projectId || parts[2] !== r.view || boardOpenView(projectById(r.projectId)) === r.view) return;
  prefs.projectViews = { ...prefs.projectViews, [r.projectId]: r.view };
  applyPrefs();
}
function go(next, replace) {
  finishTextEdit();
  if (next.screen !== "inbox") { ui.capture = false; ui.captureTop = false; }
  if (localChanges) persist();
  ui.menu = null;
  ui.searchOn = false;
  if (next.projectId !== ui.route.projectId) {
    next = routeWithProjectView(next);
    ui.calDate = null;
    ui.calFocus = null;
    ui.selectedIds = [];
    ui.selecting = false;
    ui.selectionAnchor = null;
    ui.viewName = "";
    ui.viewEditId = null;
    ui.filters = [];
    ui.sort = { key: "manual", dir: "asc" };
    ui.listSort = { key: "manual", dir: "asc" };
    ui.group = null;
    ui.collapsedLists = [];
    ui.activeViewId = null;
    ui.renamingView = null;
    ui.rowOpen = { filter: false, sort: false };
    ui.rowHidden = { filter: false, sort: false };
    ui.composer = null;
    ui.addingList = false;
  }
  if (next.screen === "project" && next.projectId && (ui.route.screen !== "project" || next.projectId !== ui.route.projectId)) next = { ...next, view: boardOpenView(projectById(next.projectId)) };
  const h = hashFor(next);
  if (location.hash !== h) {
    if (replace) history.replaceState({ td: true }, "", h);
    else history.pushState({ td: true }, "", h);
  }
  ui.route = readRoute();
  render();
}
function openItem(id, edit) {
  const item = itemById(id);
  if (!item) return;
  if (ui.route.itemId !== id) { ui.commentDraft = ""; ui.editingDesc = false; ui.subDraft = ""; resetContentUi(); }
  if (item.unread) { item.unread = false; persistSoon(); }
  ui.focusId = id;
  // Rename, E and a fresh Item start in the title field; every other way in starts on the title heading
  autofocus = edit ? "item-title" : null;
  const next = item.inbox || !item.projectId
    ? { screen: "inbox", projectId: null, view: null, itemId: id }
    : { screen: "project", projectId: item.projectId, view: ui.lastView, itemId: id };
  go(next);
}
function resetContentUi() {
  Object.assign(ui, { descBefore: null, editingComment: null, confirmComment: null, attachError: null, confirmAttachment: null, renamingAttachment: null, repeatDraft: null, lightbox: null, actSearch: false, actQ: "", actAll: false, subOpen: false, hideChecked: false, descParked: null });
}
function closeItem() {
  ui.editingDesc = false;
  resetContentUi();
  go(Object.assign({}, ui.route, { itemId: null }), true);
}
/** A card's Status quick picker (a select with glyphs): locked to the card's own Status while its list sets it, with the note that says why. */
function cardStatusMenu(item) {
  const locked = statusLock(item) !== "free", cur = statusKey(item) || "";
  const row = (value, name, glyph) => `<button type="button" class="menu-item" data-act="set-status" data-id="${esc(item.id)}" data-value="${value}"${locked && cur !== value ? " disabled" : ""}><span class="status-glyph">${icon(glyph, 16)}</span><span class="grow">${esc(name)}</span>${cur === value ? icon("check", 16) : ""}</button>`;
  return row("", "No status", "circle-off") + Object.entries(STATUS_LABEL).map(([value, name]) => row(value, name, STATUS_GLYPH[value])).join("")
    + (locked ? `<div class="menu-sep"></div><div class="menu-note">Move the card to another List to change its Status.</div>` : "");
}
/** A popover opens below its anchor and flips above it only when its real height does not fit below (8px from the window's edge) and does fit above;
 *  with neither it takes the side with more room. toggleMenu guesses from the room alone, so the menu, once drawn, is placed by its own height. */
function settleMenuSide(root) {
  const a = ui.menu?.anchor;
  const dlg = a && root.querySelector("dialog.popover[data-menu]");
  if (!dlg) return;
  const vh = window.innerHeight, h = dlg.scrollHeight + a.extra, w = dlg.offsetWidth; // extra: a height adjustment for choosing the side the menu opens on (List's Icon row, Subitem's Move up / Move down)
  const below = vh - 8 - (a.bottom + a.gap), above = a.top - a.gap - 8;
  // the Item window's pickers, with no room above or below, go beside their row (left of the side panel, top on the row, pushed up to fit)
  if (a.aside && h > below && h > above && a.left - a.gap - w >= 8) {
    dlg.classList.remove("flip");
    // start-aligned with the row, else end-aligned with it when only that fits, else pushed up inside the window
    const y = a.top + h <= vh - 8 ? a.top : a.bottom - h >= 8 ? a.bottom - h : Math.max(8, Math.min(a.top, vh - 8 - h));
    Object.assign(dlg.style, { right: "auto", left: `${Math.round(a.left - a.gap - w)}px`, top: `${Math.round(y)}px`, maxHeight: `${vh - 16}px` });
    return;
  }
  const flip = h > below && (h <= above || above > below);
  dlg.classList.toggle("flip", flip);
  dlg.style.top = `${Math.round(flip ? a.top - a.gap : a.bottom + a.gap)}px`;
  dlg.style.maxHeight = `${Math.max(80, Math.min(a.limit, (flip ? a.top : vh - a.bottom) - a.gap - 8))}px`;
}
// The project toolbar's dropdowns: they hang from the top bar's hairline (the menu's outer ring lies on it, clear of the glyphs and the
// current-view underline), and while one is open the toolbar's own hover hints stay hidden.
const TOOLBAR_MENUS = ["filter", "sort", "style", "members", "share", "more"];
// A narrow window folds these toolbar buttons into the ⋯ More menu (styles.css, max-width: 420px)
const MORE_ROWS = [["style", "Appearance", "palette"], ["members", "Members", "users"], ["share", "Share", "share"]];
const MORE_MENUS = ["more", ...MORE_ROWS.map(([id]) => id)];
/** Opens or closes the menu `id` under `btn`: its own menu, unless a folded toolbar button's menu opens from the ⋯ More button. */
function toggleMenu(btn, id = btn.dataset.menuTrigger) {
  // A details-row icon names its field too: Due date and Start date share the dates menu, each toggling on its own icon.
  const forId = (btn.dataset.att || btn.dataset.id || btn.dataset.list || "") + (btn.dataset.quick === "1" && btn.dataset.field ? `:${btn.dataset.field}` : "");
  // The ⋯ More button closes a menu folded into it, as it reads as expanded while one is open
  if (ui.menu && (ui.menu.id === id || (id === "more" && MORE_MENUS.includes(ui.menu.id))) && ui.menu.for === forId) { ui.menu = null; render(); return; }
  const r = btn.getBoundingClientRect();
  const width = { status: 200, listpick: 200, listquick: 220, file: 280, priority: 184, labels: 248, people: 248, cover: 232, due: 252, repeat: 248, react: 202 }[id] || 300; // the menu's own width, so a narrow window only moves it when it truly overflows
  let left = Math.min(r.left, window.innerWidth - width - 8);
  left = Math.round(Math.max(8, left)); // whole pixels: the Views word before the actions has a fractional width
  // A toolbar menu opens on its glyph's left edge (the button's box is 8px wider each side), the Create menu ends on the + glyph's right edge and the account menu on the bar's right padding
  const glyph = btn.querySelector?.("svg")?.getBoundingClientRect();
  const fixedWidth = { create: 200, user: 196, share: 296 }[id]; // Share is the last action, so its menu ends on its glyph like the Create menu
  if (glyph && fixedWidth) left = Math.round(Math.max(8, (id === "user" ? window.innerWidth - 24 : glyph.right) - fixedWidth));
  else if (id === "item-menu" && btn.closest?.(".td-modal-corner")) left = Math.round(Math.max(8, r.right - 252)); // the Item window's ⋯ menu ends on the button's right edge
  else if (glyph && TOOLBAR_MENUS.includes(id)) {
    // Starts on the glyph; where that would run past the right edge it flips to end on the glyph
    const w = { filter: 296, sort: 296, style: 264, members: 320 }[id] || width;
    left = Math.round(Math.max(8, glyph.left + w > window.innerWidth - 8 ? glyph.right - w : glyph.left));
  }
  // The Item window's side panel: a picker opens on its row's left edge, and ends on the row's right edge when it would overflow the window; every picker sits 4px under its row
  const asideGap = btn.classList?.contains("aside-btn") || id === "react" ? 4 : null;
  if (asideGap != null && r.left + width > window.innerWidth - 8) left = Math.round(Math.max(8, r.right - width));
  // A ⋯ menu ends on its button's right edge, whatever its width (the List's, a Subitem's, an attachment's, a Project's)
  const endAnchored = ["list", "sub", "attachment", "project", "Label"].includes(id) && btn.dataset.board !== "1" && !!btn.closest;
  // A board card's ⋯ menu opens beside the card (right of the trigger, else left of it), so the details row it expands stays in view.
  const board = btn.dataset.board === "1";
  // (the card menu is 190px wide and starts 4px from the ⋯; with no room on the right it ends 4px left of it)
  const boardLeft = board && r.right + 4 + 190 > window.innerWidth;
  if (board) left = boardLeft ? Math.max(8, Math.round(r.left - 4 - 190)) : Math.round(r.right + 4);
  const gap = asideGap ?? (id === "user" ? 10 : id === "item-menu" || id === "viewtab" || id === "sub" || endAnchored ? 4 : 6); // the popover's distance from its anchor, whichever side it opens on
  const bar = TOOLBAR_MENUS.includes(id) ? btn.closest(".td-topnav") : null;
  const hairline = bar ? bar.getBoundingClientRect().bottom : null;
  const spaceBelow = window.innerHeight - (hairline ?? r.bottom);
  const dueLike = id === "due";
  const limit = dueLike ? 620 : id === "style" ? 560 : id === "sort" ? 640 : id === "filter" ? 440 : 420;
  const flip = !bar && spaceBelow < (dueLike ? limit : 280) && r.top > spaceBelow;
  const maxHeight = Math.max(80, Math.min(limit, (flip ? r.top : spaceBelow) - gap - 8)); // 8px from the window's edge
  // The Item window's Dates picker is taller than the room under its row: it opens beside the row (left of the side panel, top on the row, pushed up to fit) instead of scrolling inside a short box
  const side = dueLike && !bar && !flip && !!btn.classList?.contains("aside-btn") && spaceBelow < 465 && r.left - 4 - 252 >= 8; // the Dates picker is 453px tall: it goes beside the row when 4px + 453px + 8px do not fit under it
  ui.menu = { id, for: forId, itemId: btn.dataset.id || "", listId: btn.dataset.list || "", projectId: btn.dataset.project || "", where: btn.dataset.where || "", right: side || boardLeft ? Math.round(window.innerWidth - r.left + 4) : endAnchored ? Math.max(8, Math.round(window.innerWidth - (id === "Label" && glyph ? glyph.right : r.right))) : null, top: side ? Math.round(Math.max(8, Math.min(r.top, window.innerHeight - 461))) : hairline ?? (flip ? r.top - gap : (board ? r.top : r.bottom + gap)), left, flip, maxHeight: side ? Math.min(limit, window.innerHeight - 16) : maxHeight, step: "project", att: btn.dataset.att || "" };
  // On touch the toolbar's buttons are 40px boxes: its menus end on the button's right edge and hang 12px under the bar
  if (bar && glyph && matchMedia("(hover: none) and (pointer: coarse)").matches) Object.assign(ui.menu, { right: Math.max(8, Math.round(window.innerWidth - r.right)), top: Math.round(hairline + 12) });
  // Anchored menus pick their side after they are drawn, from their real height (settleMenuSide)
  if (!bar && !board && !dueLike && btn.dataset.quick !== "1") ui.menu.anchor = { top: r.top, bottom: r.bottom, left: r.left, gap, limit, aside: asideGap != null, extra: id === "list" ? 32 : id === "sub" ? -64 : 0 };
  // Quick pickers (A, L, Shift+D, M on a focused row) keep the row's ring.
  if (btn.dataset.quick === "1") {
    const field = btn.dataset.field || (id === "due" ? "due" : id === "people" ? "assignees" : id);
    Object.assign(ui.menu, { quick: true, field, badge: true, row: false });
  }
  // Board cards: the ⋯ menu (board) and the quick pickers (quick, from a details-row icon or the due pill) keep the card's row and ring.
  if (board || btn.dataset.quick === "1") boardCardMenuState(btn, id, board);
  if (id === "labels" || id === "bulk-labels") ui.labelQ = "";
  if (id === "people") ui.peopleQ = "";
  if (id === "listquick") ui.listQ = "";
  if (id === "filter") { ui.filterQ = ""; ui.rowHidden.filter = false; }
  if (id === "sort") ui.rowHidden.sort = false;
  if (id === "viewsave") { ui.viewName = ""; ui.viewShared = true; }
  if (id === "relations") ui.relQ = "";
  if (id === "attach") ui.attachDraft = null;
  if (id === "item-menu" || id === "sub") ui.drillQ = "";
  if (id === "file") { ui.drillQ = ""; ui.drillIndex = 0; ui.drillMoved = false; autofocus = "drill-q"; }
  if (dueLike) { ui.dateDraft = null; autofocus = "date-due"; }
  // A board card's Start date icon opens the dates picker on its Start field
  if (dueLike && ui.menu.quick && ui.menu.card && ui.menu.field === "start") { const target = itemById(btn.dataset.id); if (target) { const st = datePickerState(target); st.showStart = true; st.active = "start"; autofocus = "date-start"; } }
  render();
}
function ask(opts) { ui.confirm = opts; ui.menu = null; render(); }
function workspaceStartRoute() {
  const first = liveProjects()[0];
  return first ? { screen: "project", projectId: first.id, view: "list", itemId: null }
    : { screen: "inbox", projectId: null, view: null, itemId: null };
}
function clearWorkspaceDrafts() {
  ui.portableImport = null;
  ui.dateDraft = null;
  ui.selectedIds = [];
  ui.selecting = false;
  ui.selectionAnchor = null;
  ui.projectSettings = null;
  ui.viewName = "";
  ui.viewEditId = null;
  ui.composer = null;
  ui.addingList = false;
  ui.form = null;
  ui.renamingTitle = false;
  ui.renamingList = null;
  ui.renamingGroup = null;
  ui.renamingItem = null;
  ui.commentDraft = "";
  ui.subDraft = "";
  ui.inboxDraft = "";
  ui.capture = false;
  ui.captureTop = false;
  ui.filters = [];
  ui.focusId = null;
  ui.editingDesc = false;
}
function replaceWorkspace(candidate, message) {
  finishTextEdit();
  clearWorkspaceDrafts();
  if (storageIssue && storageIssue.kind === "invalid") storageIssue = null;
  localChanges = true;
  commit(() => { db = candidate; purgeExpiredTrash(); }, message, { silent: true });
  go(workspaceStartRoute(), true);
}
// Local portable formats.
// Markdown additionally accepts the supported Embridge marker/metadata subset.
const IMPORT_FORMATS = [["markdown", "Markdown"], ["csv", "CSV"], ["trello", "Trello JSON"], ["account", "Todoi account JSON"]];
function downloadText(raw, filename, mime = "text/plain") {
  const a = document.createElement("a");
  const url = URL.createObjectURL(new Blob([raw], { type: `${mime};charset=utf-8` }));
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function importRole(name) {
  const value = String(name || "").toUpperCase().replace(/[\s_-]/g, "");
  return {NEW:"NEW",BACKLOG:"BACKLOG",TODO:"TODO",DOING:"DOING",INPROGRESS:"DOING",DONE:"DONE",COMPLETED:"DONE"}[value] || null;
}
function importDate(value, warnings, context) {
  if (!value) return null;
  const date = String(value).slice(0, 10);
  if (parseIso(date)) return date;
  warnings.push(`Ignored date “${value}” on ${context}; use YYYY-MM-DD.`);
  return null;
}
function normalizeImportText(text) { return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"); }
function parseCsvRows(text) {
  const rows = []; let row = [], cell = "", quoted = false;
  const src = normalizeImportText(text);
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === "," || ch === "\n") {
      row.push(cell); cell = "";
      if (ch === "\n") { rows.push(row); row = []; }
    } else cell += ch;
  }
  if (quoted) throw new Error("A CSV quoted cell is not closed. Check the file and try again.");
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
function blankImport(name) { return { kind: "project", name, lists: [], warnings: [] }; }
function planList(plan, name) {
  let list = plan.lists.find((l) => l.name === name);
  if (!list) { list = { name, status: importRole(name), items: [] }; plan.lists.push(list); }
  return list;
}
function planItem(title, done = false) {
  return { title, description: "", done, status: done ? "DONE" : null, labels: [], people: [], comments: [], subitems: [] };
}
function parseCsvImport(text, name) {
  const plan = blankImport(name), rows = parseCsvRows(text);
  const header = (rows.shift() || []).map((h) => h.trim().toLowerCase());
  const aliases = {title:["title","name","item","card","summary"],list:["list","column","stage"],due:["due","due date","deadline"],start:["start","start date"],labels:["labels","label","tags"],people:["assignee","assignees","assigned","owner","member"],priority:["priority","prio"],description:["description","notes","body"],done:["done","completed","complete"],status:["status"],id:["id"],parent:["parent","parent id"]};
  const cols = Object.fromEntries(Object.entries(aliases).map(([k, names]) => [k, header.findIndex((h) => names.includes(h))]));
  if (cols.title < 0) throw new Error("The first CSV row must include a Title column.");
  const supportedColumns = Object.values(cols);
  const ignored = header.filter((h, i) => h && !supportedColumns.includes(i) && h !== "key");
  if (ignored.length) plan.warnings.push(`Unsupported columns retained in the original file: ${ignored.join(", ")}.`);
  const records = [], ids = new Map();
  for (const row of rows) {
    const get = (key) => (row[cols[key]] || "").trim();
    if (!get("title")) continue;
    const item = planItem(get("title"), /^(yes|true|1|x|done)$/i.test(get("done")));
    item.description = row[cols.description] || "";
    item.due = importDate(get("due"), plan.warnings, item.title);
    item.start = importDate(get("start"), plan.warnings, item.title);
    item.labels = get("labels").split(/[;,]/).map((s) => s.trim()).filter(Boolean);
    item.people = get("people").split(";").map((s) => s.trim()).filter(Boolean);
    item.priority = Object.hasOwn(PRIO_LABEL, get("priority").toUpperCase()) ? get("priority").toUpperCase() : null;
    if (get("priority") && !item.priority) plan.warnings.push(`Unknown priority on “${item.title}” was left unset.`);
    if (get("status")) {
      item.status = importRole(get("status"));
      if (!item.status && get("status").toLowerCase() !== "none") plan.warnings.push(`Unknown status on “${item.title}” was left unset.`);
      if (get("done") && item.done !== (item.status === "DONE")) plan.warnings.push(`Status takes precedence over Done on “${item.title}”.`);
      item.done = item.status === "DONE";
    }
    const list = planList(plan, get("list") || "Imported");
    const record = { item, list, parent: get("parent") };
    if (get("id")) {
      if (ids.has(get("id"))) throw new Error(`Duplicate CSV ID “${get("id")}”.`);
      ids.set(get("id"), record);
    }
    records.push(record);
  }
  for (const record of records) {
    const parent = ids.get(record.parent);
    if (record.parent && (!parent || parent === record || parent.parent || parent.list !== record.list)) throw new Error(`“${record.item.title}” needs a top-level parent in the same list.`);
    if (parent) parent.item.subitems.push(record.item); else record.list.items.push(record.item);
  }
  return plan;
}
// Metadata quoting uses doubled quotes, including multiline descriptions.
function parseMarkdownFields(source) {
  const fields = {}; let pos = 0;
  while (pos < source.length) {
    const rest = source.slice(pos), sep = /^[\s,]+/.exec(rest);
    if (sep) { pos += sep[0].length; continue; }
    const match = /^([a-z][a-z0-9-]*)\s*:\s*/i.exec(rest);
    let key;
    if (match) { key = match[1].toLowerCase(); pos += match[0].length; }
    else if (source[pos] === '"') key = "description";
    else return null;
    let value = "";
    if (source[pos] === '"') {
      pos++; let closed = false;
      while (pos < source.length) {
        const ch = source[pos++];
        if (ch !== '"') value += ch;
        else if (source[pos] === '"') { value += '"'; pos++; }
        else { closed = true; break; }
      }
      if (!closed) return { incomplete: true };
    } else {
      const end = source.indexOf(",", pos);
      value = source.slice(pos, end < 0 ? source.length : end).trim();
      pos = end < 0 ? source.length : end;
    }
    fields[key] = value;
  }
  return { fields };
}
function applyMarkdownFields(item, fields, plan) {
  item.importMeta = { ...item.importMeta, ...fields };
  for (const [key, value] of Object.entries(fields)) {
    if (["description","desc","descr"].includes(key)) item.description = value;
    else if (key === "title") item.title = value;
    else if (key === "status") {
      item.status = importRole(value); item.done = item.status === "DONE";
      if (value && !item.status && value.toLowerCase() !== "none") plan.warnings.push(`Unknown status “${value}” on “${item.title}” was left unset; its original metadata is retained.`);
    }
    else if (["prio","priority"].includes(key)) {
      item.priority = Object.hasOwn(PRIO_LABEL, value.toUpperCase()) ? value.toUpperCase() : null;
      if (value && !item.priority) plan.warnings.push(`Unknown priority “${value}” on “${item.title}” was left unset; its original metadata is retained.`);
    }
    else if (["tags","keywords"].includes(key)) item.labels = value.split(",").map((x) => x.trim()).filter(Boolean);
    else if (["assignee","owner","assigned"].includes(key)) item.people = value.split(";").map((x) => x.trim()).filter(Boolean);
    else if (["due","duedate"].includes(key)) item.due = importDate(value, plan.warnings, item.title);
    else if (["on","ondate","on-date","scheduled","start"].includes(key)) item.start = importDate(value, plan.warnings, item.title);
    else if (["created","date","createddate"].includes(key) && Number.isFinite(Date.parse(value))) item.created = new Date(value).toISOString();
  }
}
function parseMarkdownImport(text, name) {
  const plan = blankImport(name);
  let body = normalizeImportText(text);
  // Only boundary comments are document metadata. Never interpret embedded file content.
  const doc = /(?:^|\n)<!--\s*\n([\s\S]*?)\n-->\s*$/.exec(body) || /^<!--\s*\n([\s\S]*?)\n-->\s*(?:\n|$)/.exec(body);
  const inline = !doc && (/\n<!--\s*(?:format:\s*)?(Embridge\s+v[^\n]*?)\s*-->\s*$/i.exec(body) || /^<!--\s*(?:format:\s*)?(Embridge\s+v[^\n]*?)\s*-->[ \t]*(?:\n|$)/i.exec(body));
  if (inline) { plan.documentMeta = `format: ${inline[1]}`; body = body.slice(0,inline.index) + body.slice(inline.index + inline[0].length); }
  if (doc) {
    const title = /^title:\s*(.*)$/im.exec(doc[1]); if (title) plan.name = title[1].trim();
    if (/syntax:.*blank-lines/i.test(doc[1])) plan.warnings.push("Blank-lines mode is unsupported. Only marked items are imported; the complete original file stays downloadable.");
    plan.documentMeta = doc[1]; body = body.slice(0, doc.index) + body.slice(doc.index + doc[0].length);
  }
  const version = /format:\s*Embridge\s+v(\d+)\.(\d+)\.(\d+)/i.exec(plan.documentMeta || "");
  if (version && +version[1] > 0) throw new Error("This Embridge major version is newer than this importer supports. Use a marker-mode v0.2 file or CSV.");
  if (version && (+version[2] > 2 || (+version[2] === 2 && +version[3] > 2))) plan.warnings.push("This Embridge version is newer than v0.2.2. Supported fields are read best-effort; the original source remains downloadable.");
  if (/^# [^\n]+\n\s*\nList: /m.test(body)) throw new Error("This is a single-item reading export. Use a Todoi account JSON export or task-list Markdown to preserve the item structure.");
  const legacy = !doc && !inline && /^##\s+/m.test(body), lines = body.split("\n");
  let list = null, item = null, stack = [], comment = null, metadataOpen = false;
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n], heading = /^(#{1,2})\s+(.+)$/.exec(raw);
    if (heading) {
      if (legacy && heading[1] === "#") plan.name = heading[2].trim();
      else { list = { name: heading[2].trim(), status: importRole(heading[2]), items: [] }; plan.lists.push(list); }
      item = null; stack = []; comment = null; metadataOpen = false; continue;
    }
    const marker = /^( *)(?:- |(?:0|[1-9]\d*)\. )(?:\[([ xX])\] )?(.*\S)\s*$/.exec(raw);
    if (marker) {
      const indent = marker[1].length;
      while (stack.length && stack.at(-1).indent >= indent) stack.pop();
      let title = marker[3], meta = "";
      if (legacy) {
        const parts = title.split(/\s+—\s+/); title = parts.shift(); meta = parts.join(" — ");
        title = title.replace(/^[A-Z][A-Z0-9]{1,5}-\d+\s+/, "");
      }
      item = planItem(title, !!marker[2] && marker[2] !== " ");
      if (!list) list = planList(plan, "Imported");
      // Embridge attachment: a subitem whose title is exactly one HTTP(S) link. Its own metadata is read and dropped.
      const attachment = stack.length && /^\[((?:\\.|[^\]\\])*)\]\((https?:\/\/[^\s)]+)\)$/i.exec(title);
      if (attachment && safeLink(attachment[2])) {
        const owner = stack.at(-1).item;
        owner.attachments = [...(owner.attachments || []), { name: attachment[1].replace(/\\(.)/g, "$1").trim() || attachment[2], url: safeLink(attachment[2]) }];
        comment = null; metadataOpen = true;
        continue;
      }
      if (stack.length) {
        if (stack.length > 1) plan.warnings.push(`Nested “${title}” was flattened to a direct subitem.`);
        stack[0].item.subitems.push(item);
        if (/^!?\[.*\]\(.*\)$/.test(title)) plan.warnings.push(`Attachment “${title}” is not an HTTP(S) link, so it is kept as a subitem; no file is fetched.`);
      } else list.items.push(item);
      stack.push({ indent, item }); comment = null; metadataOpen = true;
      if (legacy) for (const part of meta.split(/\s+·\s+/)) {
        if (part.startsWith("#")) item.labels.push(part.slice(1));
        else if (/^due\s+/i.test(part)) item.due = importDate(part.replace(/^due\s+/i, ""), plan.warnings, title);
        else if (Object.hasOwn(PRIO_LABEL, part.toUpperCase())) item.priority = part.toUpperCase();
        else if (part.startsWith("@")) item.people.push(part.slice(1));
        else if (part) plan.warnings.push(`Unsupported inline metadata “${part}” on “${title}”.`);
      }
      continue;
    }
    if (!item) continue;
    const quote = /^(\s*)>\s?(.*)$/.exec(raw);
    if (quote) {
      const c = /^(?:@(.+?)(?: \[([^\]]+)\])?|\[([^\]]+)\]):\s?(.*)$/.exec(quote[2]);
      const owner = stack.findLast((s) => s.indent <= quote[1].length)?.item || item;
      const commentDate = c?.[2] || c?.[3];
      if (c || !comment) { comment = { author: c?.[1] || "Imported comment", at: commentDate && Number.isFinite(Date.parse(commentDate)) ? new Date(commentDate).toISOString() : null, body: c ? c[4] : quote[2] }; owner.comments.push(comment); }
      else comment.body += `\n${quote[2]}`;
      metadataOpen = false; continue;
    }
    comment = null;
    if (raw.trim() && metadataOpen) {
      let fields = parseMarkdownFields(raw.trim());
      const start = n; let combined = raw.trim();
      while (fields?.incomplete && n + 1 < lines.length) { combined += `\n${lines[++n]}`; fields = parseMarkdownFields(combined); }
      if (fields?.incomplete) throw new Error(`Unclosed Markdown metadata quote near line ${start + 1}.`);
      if (fields?.fields) { applyMarkdownFields(item, fields.fields, plan); continue; }
    }
    metadataOpen = false;
    if (raw.trim()) item.description += `${item.description ? "\n" : ""}${raw.trim()}`;
  }
  return plan;
}
function parseTrelloImport(text) {
  const board = JSON.parse(text), plan = blankImport(board?.name || "Trello import");
  if (!Array.isArray(board?.lists) || !Array.isArray(board?.cards)) throw new Error("Choose a Trello board JSON export with lists and cards.");
  const members = new Map((board.members || []).map((m) => [m.id, m.fullName || m.username || "Imported member"]));
  const checks = new Map((board.checklists || []).map((c) => [c.id, c]));
  const lists = new Map();
  for (const l of [...board.lists].sort((a,b) => (a.pos || 0) - (b.pos || 0))) if (!l.closed) { const list = {name:l.name,status:importRole(l.name),items:[]}; lists.set(l.id, list); plan.lists.push(list); }
  let skipped = 0;
  for (const c of [...board.cards].sort((a,b) => (a.pos || 0) - (b.pos || 0))) {
    const list = lists.get(c.idList);
    if (!list || c.closed) { skipped++; continue; }
    const item = planItem(c.name, !!c.dueComplete); item.description = c.desc || "";
    item.due = importDate(c.due, plan.warnings, c.name); item.start = importDate(c.start, plan.warnings, c.name);
    item.labels = (c.labels || []).map((l) => l.name?.trim() || l.color || "label");
    item.people = (c.idMembers || []).map((id) => members.get(id)).filter(Boolean);
    item.subitems = (c.idChecklists || []).flatMap((id) => [...(checks.get(id)?.checkItems || [])].sort((a,b) => (a.pos || 0) - (b.pos || 0)).map((ci) => planItem(ci.name, ci.state === "complete")));
    list.items.push(item);
  }
  if (skipped) plan.warnings.push(`${skipped} archived cards or cards in closed lists are excluded.`);
  plan.warnings.push("Trello comments, attachments, automation and permissions are not imported. The original JSON stays downloadable. Members become local sample people.");
  return plan;
}
function convertAccountWorkspace(text) {
  const src = JSON.parse(text);
  if (!src?.user || typeof src.user.name !== "string" || !["groups","projects","lists","labels","items"].every((key) => Array.isArray(src[key]))) throw new Error("Choose a Todoi account JSON export with user, groups, projects, lists, labels and items.");
  let seq = 1000;
  const ids = Object.fromEntries(["groups","projects","lists","labels","items"].map((key) => {
    const map = new Map();
    for (const row of src[key]) {
      if (!row || typeof row.id !== "string" || map.has(row.id)) throw new Error(`Invalid or duplicate ID in ${key}.`);
      map.set(row.id, `converted${++seq}`);
    }
    return [key, map];
  }));
  const meId = "convertedme", candidate = {version:1,seq,me:meId,people:[{id:meId,name:src.user.name || "Local profile",email:src.user.email || "",initials:initialsFor(src.user.name || "Me"),color:"#eef2ff"}],groups:[],projects:[],lists:[],labels:[],items:[],savedViews:[],trash:[]};
  const warnings = ["This account export does not include comments, attachments, relations, activity, saved views or item label/assignee assignments. Those cannot be recovered here. Repeat rules are converted; due times and notifications are preserved only in the original JSON. All people and settings are local."];
  let invalidRepeats = 0;
  const repeatOf = (i) => {
    if (i.repeatRule == null) return {};
    if (!validRepeat(i.repeatRule)) { invalidRepeats++; return {}; }
    const {freq,interval,byWeekday,ends} = i.repeatRule;
    return {repeat:{freq,...(interval != null ? {interval} : {}),...(byWeekday ? {byWeekday:[...byWeekday]} : {}),...(ends ? {ends:{...ends}} : {})},repeatCount:Number.isSafeInteger(i.repeatCount) && i.repeatCount >= 0 ? i.repeatCount : 0};
  };
  // Archived projects stay archived; deleted projects and items (with what is inside them) go to the local Trash.
  const liveGroups = new Set(src.groups.filter((g) => !g.deletedAt).map((g) => g.id));
  const liveProjects = new Set(src.projects.filter((p) => liveGroups.has(p.groupId)).map((p) => p.id));
  const deletedProjects = new Map();
  for (const g of src.groups) if (liveGroups.has(g.id)) candidate.groups.push({id:ids.groups.get(g.id),name:g.name,prefix:g.keyPrefix});
  for (const p of src.projects) if (liveProjects.has(p.id)) {
    const row = {id:ids.projects.get(p.id),groupId:ids.groups.get(p.groupId),name:p.name,icon:p.icon,color:p.color,linkStatuses:p.linkStatuses !== false,...(typeof p.checkedMove === "boolean" ? {checkedMove:p.checkedMove} : {}),...(p.archivedAt ? {archivedAt:p.archivedAt} : {})};
    if (!p.deletedAt) { candidate.projects.push(row); continue; }
    const entry = {kind:"project",id:row.id,deletedAt:p.deletedAt,project:row,lists:[],labels:[],items:[],savedViews:[]};
    deletedProjects.set(p.id, entry); candidate.trash.push(entry);
  }
  const home = (projectId) => deletedProjects.get(projectId) || candidate;
  const liveLists = new Set(); const inboxLists = new Set();
  for (const l of src.lists) {
    if (l.kind === "inbox" || !l.projectId) { inboxLists.add(l.id); continue; }
    if (!liveProjects.has(l.projectId)) continue;
    liveLists.add(l.id); home(l.projectId).lists.push({id:ids.lists.get(l.id),projectId:ids.projects.get(l.projectId),name:l.name,status:l.statusRole || null,position:l.position || 0,hidden:!!l.hidden});
  }
  for (const l of src.labels) if (liveProjects.has(l.projectId)) home(l.projectId).labels.push({id:ids.labels.get(l.id),projectId:ids.projects.get(l.projectId),name:l.name,color:LABEL_COLORS.includes(l.color) ? l.color : "blue"});
  const sourceItems = new Map(src.items.map((i) => [i.id,i]));
  const eligible = (i) => i.projectId ? liveProjects.has(i.projectId) : inboxLists.has(i.listId);
  const deletedFamily = (i) => { for (let x = i, seen = new Set(); x && !seen.has(x); seen.add(x), x = x.parentItemId ? sourceItems.get(x.parentItemId) : null) if (x.deletedAt) return x; return null; };
  const itemEntries = new Map();
  let skipped = 0, fallbackNum = src.items.reduce((max,i) => Number.isSafeInteger(i.keyNumber) ? Math.max(max,i.keyNumber) : max,0);
  for (const i of src.items) {
    if (!eligible(i)) { skipped++; continue; }
    if (i.parentItemId && !sourceItems.has(i.parentItemId)) throw new Error(`“${i.title}” refers to a missing parent item.`);
    if (i.projectId && !liveLists.has(i.listId)) throw new Error(`“${i.title}” refers to a missing project list.`);
    const inbox = !i.projectId;
    const deleted = deletedFamily(i);
    if (deleted && !itemEntries.has(deleted.id)) { itemEntries.set(deleted.id, {kind:"item",id:ids.items.get(deleted.id),deletedAt:deleted.deletedAt,items:[]}); candidate.trash.push(itemEntries.get(deleted.id)); }
    (deleted ? itemEntries.get(deleted.id) : home(i.projectId)).items.push(blankItem({id:ids.items.get(i.id),projectId:inbox ? undefined : ids.projects.get(i.projectId),listId:inbox ? undefined : ids.lists.get(i.listId),inbox,parentId:i.parentItemId ? ids.items.get(i.parentItemId) : null,num:Number.isSafeInteger(i.keyNumber) && i.keyNumber > 0 ? i.keyNumber : ++fallbackNum,title:i.title,description:i.description || "",status:i.status || (i.done ? "DONE" : null),previousStatus:i.priorStatus || null,done:i.status ? i.status === "DONE" : !!i.done,priority:i.priority || null,start:i.startDate || null,due:i.dueDate || null,archived:!!i.archivedAt,unread:!!i.unread,position:i.position || 0,priorListId:i.priorListId && liveLists.has(i.priorListId) ? ids.lists.get(i.priorListId) : null,created:i.createdAt || new Date().toISOString(),cover:i.cover?.color && Object.hasOwn(COVERS,i.cover.color) ? i.cover.color : null,...repeatOf(i)}));
  }
  for (const entry of itemEntries.values()) entry.items.sort((a,b) => (b.id === entry.id) - (a.id === entry.id));
  const groupless = src.projects.length - liveProjects.size;
  if (groupless) warnings.push(`${groupless} project${groupless === 1 ? " in a deleted group is" : "s in deleted groups are"} excluded.`);
  if (skipped) warnings.push(`${skipped} items outside retained projects are excluded.`);
  if (invalidRepeats) warnings.push(`${invalidRepeats} unreadable repeat rule${invalidRepeats === 1 ? " was" : "s were"} left out; the original JSON keeps ${invalidRepeats === 1 ? "it" : "them"}.`);
  const expired = candidate.trash.filter((e) => trashDaysLeft(e.deletedAt) <= 0);
  if (expired.length) { destroyTrashed(expired, candidate); warnings.push(`${expired.length} deleted ${expired.length === 1 ? "entry is" : "entries are"} older than ${TRASH_RETENTION_DAYS} days and excluded.`); }
  if (candidate.trash.length) warnings.push(`${candidate.trash.length} deleted ${candidate.trash.length === 1 ? "project or item goes" : "projects or items go"} to the local Trash, kept ${TRASH_RETENTION_DAYS} days from when they were deleted.`);
  return {kind:"workspace",workspace:readWorkspace(candidate),warnings};
}
function validateImportPlan(plan) {
  let count = 0;
  const sourceIds = new Set();
  for (const list of plan.lists) {
    if (typeof list.name !== "string" || !list.name.trim()) throw new Error("Every imported list needs a name.");
    for (const item of list.items.flatMap((i) => [i,...i.subitems])) {
      count++;
      if (item.importMeta?.id) {
        if (sourceIds.has(item.importMeta.id)) { plan.warnings.push(`Duplicate item ID on “${item.title}” will receive a new local ID.`); delete item.importMeta.id; }
        else sourceIds.add(item.importMeta.id);
      }
      if (typeof item.title !== "string" || !item.title.trim()) throw new Error("Every imported item needs a title.");
      if (item.start && item.due && item.start > item.due) throw new Error(`“${item.title}” starts after its due date. Correct the source and review again.`);
    }
  }
  if (!count) throw new Error("No supported items were found. Check the format and source text.");
  if (count > 20000) throw new Error("Import up to 20,000 items at a time.");
  plan.warnings = [...new Set(plan.warnings)];
  return plan;
}
function reviewImport() {
  const draft = ui.portableImport;
  if (!draft) return;
  try {
    const text = draft.text, name = draft.filename.replace(/\.[^.]+$/, "") || "Imported project";
    const builders = {markdown:parseMarkdownImport,csv:parseCsvImport,trello:parseTrelloImport,account:convertAccountWorkspace};
    if (!text.trim()) throw new Error("Choose a file or paste its contents first.");
    const plan = builders[draft.format](text,name);
    if (plan.kind === "project") { validateImportPlan(plan); draft.name = plan.name; }
    draft.plan = plan; draft.error = "";
    autofocus = "import-review";
  } catch (e) { draft.error = e.message || "Could not read this format."; draft.plan = null; }
  render();
}
function initialsFor(name) { return name.split(/\s+/).map((s) => s[0]).join("").slice(0,2).toUpperCase(); }
function localPerson(name) {
  const existing = db.people.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const id = uid("person");
  db.people.push({id,name,email:"",initials:initialsFor(name),color:"#eef2ff"});
  return id;
}
function addImportProject(draft) {
  const plan = draft.plan;
  let projectId;
  commit(() => {
    let groupId = db.groups.some((g) => g.id === draft.groupId) ? draft.groupId : db.groups[0]?.id;
    if (!groupId) { groupId = uid("g"); db.groups.push({id:groupId,name:"Imported",prefix:"IM"}); }
    projectId = uid("p");
    db.projects.push({id:projectId,groupId,name:draft.name.trim() || plan.name,icon:"kanban",color:"blue",linkStatuses:true});
    let num = nextNum(groupId);
    for (const [position,l] of plan.lists.entries()) {
      const listId = uid("l"); db.lists.push({id:listId,projectId,name:l.name,status:l.status,position});
      const add = (row,parentId,position) => {
        const item = blankItem({id:uid("i"),projectId,listId,parentId,num:num++,title:row.title,description:row.description,status:row.status,done:row.status === "DONE",priority:row.priority || null,start:row.start || null,due:row.due || null,labelIds:row.labels.map((name) => ensureLabel(projectId,name)),assigneeIds:row.people.map(localPerson),position,created:row.created || new Date().toISOString(),importMeta:row.importMeta || null});
        item.comments = row.comments.map((c) => ({id:uid("c"),authorId:localPerson(c.author),body:c.body,at:c.at || new Date().toISOString()}));
        if (row.attachments?.length) item.attachments = row.attachments.map((a) => ({id:uid("att"),kind:"link",name:a.name.slice(0,500),url:a.url,at:new Date().toISOString()}));
        db.items.push(item); return item.id;
      };
      for (const [i,row] of l.items.entries()) { const id = add(row,null,i); row.subitems.forEach((sub,j) => add(sub,id,j)); }
    }
    ui.portableImport = null;
  },() => { const n = plan.lists.length, m = plan.lists.reduce((a, l) => a + l.items.length, 0); return `Imported ${quote(draft.name.trim() || plan.name)}: ${n} list${n === 1 ? "" : "s"}, ${m} item${m === 1 ? "" : "s"}`; },{silent:true});
  go({screen:"project",projectId,view:"list",itemId:null});
}
function applyPortableImport() {
  const draft = ui.portableImport;
  if (!draft?.plan) return;
  if (draft.plan.kind === "workspace") {
    const plan = draft.plan;
    ask({title:"Replace this workspace?",body:`${plan.workspace.projects.length} projects and ${plan.workspace.items.length} items will replace this tab's workspace. You can undo until closing this page.`,yes:"Replace workspace",run(){ui.portableImport = null;replaceWorkspace(plan.workspace,"Converted the account export");}});
  } else addImportProject(draft);
}
function renderPortableImport() {
  const d = ui.portableImport;
  if (!d) return "";
  const plan = d.plan;
  let content;
  if (!plan) content = `<label for="import-format">Format</label><span class="settings-select"><select id="import-format" data-focus-target="import-format" data-keep="portable-format">${IMPORT_FORMATS.map(([value,label]) => `<option value="${value}" ${value === d.format ? "selected" : ""}>${label}</option>`).join("")}</select>${icon("chevron-down", 14)}</span><label for="portable-file">Choose a local file</label><input id="portable-file" type="file" accept=".md,.txt,.csv,.json"><label for="import-text">Or paste file contents</label><textarea id="import-text" data-keep="portable-text" rows="8" spellcheck="false">${esc(d.text)}</textarea><p class="menu-note">Files stay in this browser. Markdown supports task markers, descriptions and common Embridge metadata. CSV requires a Title header. People become local samples.</p>`;
  else {
    const lists = plan.kind === "workspace" ? plan.workspace.lists : plan.lists;
    const count = plan.kind === "workspace" ? plan.workspace.items.length : plan.lists.reduce((n,l) => n + l.items.reduce((m,i) => m + 1 + i.subitems.length,0),0);
    content = `<div tabindex="-1" data-focus-target="import-review"><p>${lists.length} list${lists.length === 1 ? "" : "s"} · ${count} item${count === 1 ? "" : "s"}${plan.kind === "workspace" ? ` · ${plan.workspace.projects.length} projects` : ", including subitems"}.</p></div>${plan.kind === "project" ? `<label for="import-name">Project name</label><input id="import-name" data-keep="portable-name" value="${esc(d.name)}" required><label for="import-group">Project group</label><span class="settings-select"><select id="import-group" data-keep="portable-group">${db.groups.map((g) => `<option value="${esc(g.id)}" ${g.id === d.groupId ? "selected" : ""}>${esc(g.name)}</option>`).join("") || '<option value="">Create Imported group</option>'}</select>${icon("chevron-down", 14)}</span>` : '<p>This conversion replaces the workspace. Your appearance preferences stay as set.</p>'}${plan.kind === "project" ? '<h3 class="import-head">Lists that will be created</h3>' : ""}<div class="import-preview">${lists.map((l) => `<div><strong>${esc(l.name)}</strong>${plan.kind === "project" ? `<span> · ${l.items.length} item${l.items.length === 1 ? "" : "s"}</span><ul>${l.items.slice(0,4).map((i) => `<li>${esc(i.title)}</li>`).join("")}${l.items.length > 4 ? `<li>…and ${l.items.length - 4} more</li>` : ""}</ul>` : ""}</div>`).join("")}</div>${plan.warnings.length ? `<div class="import-warnings"><h3>Check before creating</h3><ul>${plan.warnings.slice(0,30).map((w) => `<li>${esc(w)}</li>`).join("")}</ul>${plan.warnings.length > 30 ? `<p>${plan.warnings.length - 30} more warnings. Correct the source for a smaller review.</p>` : ""}</div>` : ""}<p class="menu-note">${plan.kind === "project" ? "Nothing is saved until you create it. " : ""}Imports add a copy; they do not synchronize with the source.</p>`;
  }
  return `<dialog class="td-dialog-viewport" data-dialog-key="portable-import" data-act="close-import" aria-labelledby="portable-title"><form class="confirm portable-import" data-portable-import data-dialog><h2 id="portable-title">${plan ? "Review import" : "Import a Project"}</h2>${content}${d.error ? `<p class="form-error" role="alert">${esc(d.error)}</p>` : ""}<div class="confirm-actions">${plan ? '<button type="button" class="td-btn td-btn-quiet" data-act="import-back">Back</button>' : ""}<button type="button" class="td-btn td-btn-quiet" data-act="close-import">Cancel</button><button type="submit" class="td-btn td-btn-primary">${plan ? plan.kind === "workspace" ? "Continue to replace" : "Create Project" : "Review import"}</button></div></form></dialog>`;
}
function exportScope(whole) {
  const ids = whole ? null : new Set(selectionIds()), name = projectById(ui.route.projectId)?.name || "Todoi";
  // "Export Project" is the whole Project: every List (hidden ones too), every Item, whatever the filters.
  const lists = whole ? listsOf(ui.route.projectId).map((l) => ({id:l.id,name:l.name,items:topItems(l.id).slice().sort((a, b) => a.position - b.position)})) : viewLists(ui.route.projectId).map((l) => ({id:l.id,name:l.name,items:sortedItems(topItems(l.id).filter((i) => ids.has(i.id)))}));
  return {title:whole ? name : `${name} — ${ui.route.view || "list"}`,lists};
}
const labelNames = (item) => item.labelIds.map((id) => db.labels.find((l) => l.id === id)?.name).filter(Boolean);
const assigneeNames = (item) => item.assigneeIds.map((id) => person(id)?.name).filter(Boolean);
function scopeItems(scope) { return scope.lists.flatMap((l) => l.items.flatMap((i) => [i,...subitems(i.id)])); }
function scopeToCsv(scope) {
  const rows = [["Title","List","Status","Priority","Start","Due","Labels","Assignee","Description","Done","Key","Id","Parent"]];
  const items = scopeItems(scope), included = new Set(items.map((i) => i.id));
  for (const item of items) rows.push([item.title,listById(item.listId)?.name || "Inbox",STATUS_LABEL[item.status] || "None",PRIO_LABEL[item.priority] || "",item.start || "",item.due || "",labelNames(item).join("; "),assigneeNames(item).join("; "),item.description,item.done ? "true" : "false",itemKey(item),item.id,included.has(item.parentId) ? item.parentId : ""]);
  const cell = (v) => /[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g,'""')}"` : String(v);
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
function printScope(scope) {
  document.getElementById("print-export")?.remove();
  const region = document.createElement("article"); region.id = "print-export";
  region.innerHTML = `<h1>${esc(scope.title)}</h1>${scope.lists.map((l) => `<section><h2>${esc(l.name)}</h2>${l.items.map((i) => `<div class="print-item"><h3>${i.done ? "[x]" : "[ ]"} ${esc(itemKey(i))} ${esc(i.title)}</h3><p>${esc([STATUS_LABEL[i.status],PRIO_LABEL[i.priority],i.start && `Start ${i.start}`,i.due && `Due ${i.due}`].filter(Boolean).join(" · "))}</p>${md(i.description)}${subitems(i.id).map((s) => `<p>${s.done ? "[x]" : "[ ]"} ${esc(s.title)}</p>`).join("")}${i.comments.map((c) => `<blockquote><strong>${esc(person(c.authorId)?.name || "Local person")}</strong><p>${esc(c.body).replace(/\n/g,"<br>")}</p></blockquote>`).join("")}</div>`).join("")}</section>`).join("")}`;
  document.body.appendChild(region);
  window.print();
}
function exportPortable(format,whole) {
  finishTextEdit(); ui.menu = null; render();
  const scope = exportScope(whole), slug = scope.title.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60) || "todoi-export";
  if (format === "print") { printScope(scope); return; }
  downloadText(scopeToCsv(scope),`${slug}.csv`,"text/csv");
  // The toast names a view or the Project with its Item count.
  const top = scope.lists.reduce((n, l) => n + l.items.length, 0), project = projectById(ui.route.projectId);
  const what = whole ? `${quote(project?.name || "Todoi")} as CSV — ${top} item${top === 1 ? "" : "s"}` : `${quote(project?.name || "Todoi")} ${ui.route.view || "list"} view as CSV — ${top} item${top === 1 ? "" : "s"}`;
  showToast(`Exported ${what}`); render();
}

function downloadJson(raw, filename) { downloadText(raw, filename, "application/json"); }
function autosizeTextarea(el) {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}
function targetItem() {
  if (ui.route.itemId && itemById(ui.route.itemId)) return itemById(ui.route.itemId);
  if (ui.focusId && itemById(ui.focusId)) return itemById(ui.focusId);
  return null;
}
function submitComposer() {
  if (!ui.composer) return;
  const text = ui.composer.text || "";
  const listId = ui.composer.listId;
  const parsed = parseQuick(text, listById(listId).projectId);
  if (!parsed.title) return;
  const top = !!ui.composer.top;
  const { groupId, groupLabel } = ui.composer;
  const preset = groupId && listGrouped() ? groupPreset(ui.group, groupId) : null;
  ui.composer = { listId, text: "", top, groupId, groupLabel };
  autofocus = "composer";
  // No toast when the new Item shows where it was typed (decision R3: Notion, Asana, Linear); one with Undo when it won't show there.
  const opts = { quiet: true };
  commit(() => {
    const made = addItem(listId, text, top, preset);
    if (made) ui.focusId = made.id;
    const notice = made ? addNotice(made, groupId) : null;
    if (notice) { opts.quiet = false; opts.label = `${notice} · ${quote(parsed.title)}`; }
  }, () => opts.label || `Added ${quote(parsed.title)}`, opts);
}
/** Deletes `list`; `choice` says where its Items go: {itemsTo: listId} (archived ones too) or {withItems: true} (to the Trash). */
function deleteListNow(list, choice) {
  const rows = db.items.filter((i) => i.listId === list.id && !i.parentId);
  const live = rows.filter((i) => !i.archived).length;
  const dest = choice.itemsTo ? listById(choice.itemsTo) : null;
  const name = quote(list.name);
  const its = rows.length === 0 ? "" : rows.length === (rows.length - live) ? `${rows.length} archived item${rows.length === 1 ? "" : "s"}` : `${rows.length} item${rows.length === 1 ? "" : "s"}${rows.length > live ? ` (${rows.length - live} archived)` : ""}`;
  commit(() => {
    for (const it of rows) if (dest) relocate(it, dest.id, null); else removeItem(it.id);
    db.lists = db.lists.filter((l) => l.id !== list.id);
    listsOf(list.projectId).forEach((l, i) => { l.position = i; });
  }, !rows.length ? `Deleted the List ${name}` : dest ? `Deleted the List ${name} and moved its ${its} to ${quote(dest.name)}` : `Deleted the List ${name} and its ${its}`);
}
/** The visible lists in a new order (⋯ › Move up / down): hidden lists keep their places between them. */
function reorderVisibleLists(projectId, visible, label) {
  const shown = new Set(visible);
  let next = 0;
  commit(() => {
    const all = listsOf(projectId);
    const order = all.map((l) => (shown.has(l.id) ? visible[next++] : l.id)).map((lid) => all.find((l) => l.id === lid));
    order.forEach((l, i) => { l.position = i; });
  }, label);
}
function submitAddList() {
  const name = (ui.addingListText || "").trim();
  if (!name || ui.route.screen !== "project") return;
  const projectId = ui.route.projectId;
  ui.addingList = false;
  ui.addingListText = "";
  commit(() => {
    const position = listsOf(projectId).length;
    db.lists.push({ id: uid("l"), projectId, name, status: suggestedRoleForTitle(name), position });
  }, `Added the List ${quote(name)}`);
}
/** Add List: the list is there at once as "List N", its name field open and selected, scrolled fully into view. */
function addListNow(projectId) {
  const id = uid("l"), name = `List ${listsOf(projectId).length + 1}`;
  ui.renamingList = id;
  autofocus = "list-rename";
  commit(() => { db.lists.push({ id, projectId, name, status: suggestedRoleForTitle(name), position: listsOf(projectId).length }); }, `Added the List ${quote(name)}`, { quiet: true });
}
function submitInbox() {
  const raw = (ui.inboxDraft || "").trim();
  if (!raw) return;
  const mask = "\u2063"; // keeps #label, @name and >List as text: an Inbox Item has no labels, people or List
  const parsed = parseQuick(raw.replace(/(^|\s)([#@>])/g, `$1${mask}$2`), null);
  const title = parsed.title.split(mask).join("") || raw;
  const priority = parsed.priority || (prefs.defaultPriority === "none" ? null : prefs.defaultPriority);
  ui.inboxDraft = "";
  ui.capture = true;
  autofocus = "inbox";
  commit(() => {
    db.items.push(blankItem({ id: uid("i"), inbox: true, num: nextInboxNum(), title, priority, due: parsed.due, unread: false, created: new Date().toISOString() }));
  }, `Added ${quote(title)} to Inbox`);
}
function submitSub() {
  const item = ui.route.itemId ? itemById(ui.route.itemId) : null;
  const title = (ui.subDraft || "").trim();
  if (!item || !title) return;
  ui.subDraft = "";
  ui.subOpen = true;
  autofocus = "subitem";
  // The field stays where it is on screen and the list grows above it, as a chat's composer does: pushed down a row per Subitem it soon
  // left the view.
  const field = document.querySelector('[data-keep="sub-new"]'), scroller = document.querySelector('[data-scroll="overlay"]');
  const top = field ? field.getBoundingClientRect().top : null;
  commit(() => {
    const project = item.projectId ? projectById(item.projectId) : null;
    db.items.push(blankItem({
      id: uid("i"), projectId: item.projectId, listId: item.listId, parentId: item.id, inbox: !!item.inbox,
      num: project ? nextNum(project.groupId) : nextInboxNum(), title, position: subitems(item.id).length, created: new Date().toISOString(),
    }));
  }, `Added subitem ${quote(title)}`);
  const next = document.querySelector('[data-keep="sub-new"]');
  if (next && scroller && top != null) scroller.scrollTop += next.getBoundingClientRect().top - top;
}
function submitComment() {
  const item = ui.route.itemId ? itemById(ui.route.itemId) : null;
  const body = (ui.commentDraft || "").trim();
  if (!item || !body) return;
  ui.commentDraft = "";
  commit(() => {
    item.comments.push({ id: uid("c"), authorId: db.me, body, at: new Date().toISOString() });
  }, "Added a Comment", { quiet: true });
}
// ── @mention list: typing "@" in a Comment field offers the workspace's people ──
// The handle is the first name in lower case (what the Assignees picker shows). The list sits over the field: the first row is lit, ↑↓ move, ↵ or Tab insert "@handle ",
// Esc closes the list and nothing else. A Comment shows @handle underlined when it names someone here; there is no other account to notify.
let mention = null; // { ta, start, items, cur, hover }
const mentionHandle = (p) => p.name.split(/\s+/)[0].toLowerCase();
function mentionKnown(name) { const n = name.toLowerCase(); return db.people.some((p) => mentionHandle(p) === n || p.name.toLowerCase() === n); }
function mentionClose() {
  if (!mention) return;
  const ta = mention.ta;
  mention = null;
  ta.closest(".td-mention-field")?.querySelector(".td-mention-field-list")?.remove();
  ["aria-controls", "aria-activedescendant"].forEach((a) => ta.removeAttribute(a));
}
function mentionPaint() {
  const m = mention, field = m.ta.closest(".td-mention-field");
  if (!field) return;
  const sel = Math.min(m.hover ?? m.cur, m.items.length - 1);
  let list = field.querySelector(".td-mention-field-list");
  if (!list) {
    field.insertAdjacentHTML("afterbegin", `<div class="td-mention-field-list" id="td-mention-list" role="listbox" aria-label="People">${m.items.map((p, i) => `<button type="button" class="td-mention-field-option" id="td-mention-opt-${i}" role="option" tabindex="-1" data-mention-i="${i}">${esc(p.name)}<span class="td-mention-field-sub">@${esc(mentionHandle(p))}</span></button>`).join("")}</div>`);
    list = field.querySelector(".td-mention-field-list");
    m.ta.setAttribute("aria-controls", "td-mention-list");
  }
  list.querySelectorAll(".td-mention-field-option").forEach((o, i) => o.setAttribute("aria-selected", String(i === sel)));
  m.ta.setAttribute("aria-activedescendant", `td-mention-opt-${sel}`);
}
function mentionScan(ta) {
  const caret = ta.selectionStart, hit = /(^|\s)@([\w.-]*)$/.exec(ta.value.slice(0, caret));
  if (!hit) { mentionClose(); return; }
  const t = hit[2].toLowerCase();
  const items = [...db.people].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: "base" }))
    .filter((p) => !t || mentionHandle(p).startsWith(t) || p.name.toLowerCase().startsWith(t) || p.name.toLowerCase().includes(t)).slice(0, 6);
  if (!items.length) { mentionClose(); return; }
  mentionClose();
  mention = { ta, start: caret - hit[2].length - 1, items, cur: 0, hover: null };
  mentionPaint();
}
function mentionInsert(person) {
  const m = mention;
  if (!m || !person) return;
  const ta = m.ta, caret = ta.selectionStart, text = `@${mentionHandle(person)} `;
  ta.value = ta.value.slice(0, m.start) + text + ta.value.slice(caret);
  ta.setSelectionRange(m.start + text.length, m.start + text.length);
  mentionClose();
  ta.focus();
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
const mentionField = (el) => !!el && el.matches?.('textarea[data-keep="comment"], textarea[data-keep="comment-edit"]');
document.addEventListener("input", (e) => { if (mentionField(e.target)) mentionScan(e.target); });
document.addEventListener("click", (e) => {
  if (mentionField(e.target)) { mentionScan(e.target); return; }
  const o = mention && e.target.closest?.(".td-mention-field-option");
  if (o) { e.stopPropagation(); mentionInsert(mention.items[Number(o.dataset.mentionI)]); }
}, true);
document.addEventListener("mousedown", (e) => { if (e.target.closest?.(".td-mention-field-option")) e.preventDefault(); }, true);
document.addEventListener("mouseover", (e) => {
  if (!mention) return;
  const o = e.target.closest?.(".td-mention-field-option"), hover = o ? Number(o.dataset.mentionI) : null;
  if (hover !== mention.hover && (o || e.target.closest?.(".td-mention-field-list") == null)) { mention.hover = hover; mentionPaint(); }
});
document.addEventListener("focusout", (e) => { if (mention && e.target === mention.ta) setTimeout(() => { if (mention && document.activeElement !== mention.ta) mentionClose(); }, 0); });
document.addEventListener("keydown", (e) => {
  const m = mention;
  if (!m || e.target !== m.ta) return;
  if (!m.ta.isConnected) { mentionClose(); return; }
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); mentionClose(); return; }
  const last = m.items.length - 1, sel = Math.min(m.hover ?? m.cur, last);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopImmediatePropagation(); m.hover = null; m.cur = Math.max(0, Math.min(last, sel + (e.key === "ArrowDown" ? 1 : -1))); mentionPaint(); return; }
  if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopImmediatePropagation(); mentionInsert(m.items[sel]); }
}, true);
function saveForm() {
  const f = ui.form;
  if (!f) return;
  const name = f.name.trim();
  if (f.kind === "project") {
    // Create stays pressable: pressed before the form is ready, it marks what is missing and goes there.
    if (!name) { f.tried = true; autofocus = "np"; render(); return; }
    let groupId = f.groupId, id = "";
    ui.form = null;
    // An account with no Project Group yet gets "Projects" first, as the starter workspace has.
    commit(() => {
      if (!groupId || !groupById(groupId)) { groupId = uid("g"); db.groups.push({ id: groupId, name: DEFAULT_GROUP.name, prefix: DEFAULT_GROUP.prefix }); }
      id = createProject(name, groupId, f.tpl, f.copyFrom);
    }, () => {
      const lists = listsOf(id).map((l) => l.name);
      return `Created ${quote(name)} in ${groupById(groupId).name}${lists.length ? ` with ${lists.join(" · ")}` : ""}`;
    });
    // The new project opens with the cursor in its first list's add row, ready for the first item.
    const first = listsOf(id)[0];
    if (first) { ui.composer = { listId: first.id, text: "" }; autofocus = "composer"; }
    go({ screen: "project", projectId: id, view: projectOpenView(projectById(id)), itemId: null });
    return;
  }
  const prefix = (f.prefixTouched ? f.prefix : suggestKeyPrefix(f.name)).toUpperCase();
  const bad = !/^[A-Z0-9]{2,5}$/.test(prefix);
  if (!name || bad) { f.tried = true; autofocus = !name ? "np" : "np-prefix"; render(); return; }
  ui.form = null;
  commit(() => { db.groups.push({ id: uid("g"), name, prefix }); }, `Created the Project Group ${quote(name)} — keys start with ${prefix}-`);
}
function finishProjectRename(value) {
  if (!ui.renamingTitle) return;
  const project = ui.route.projectId ? projectById(ui.route.projectId) : null;
  ui.renamingTitle = false;
  const name = String(value || "").trim();
  if (project && name && name !== project.name) commit(() => { project.name = name; }, `Renamed the Project to ${quote(name)}`);
  else render();
}
function finishListRename(id, value) {
  if (ui.renamingList !== id) return;
  const list = listById(id);
  ui.renamingList = null;
  const name = String(value || "").trim();
  // A name that reads as a Status links the list to it, until a person has picked a role (listRoleForName); with items in the list, the role review first.
  const role = list && name && !list.statusPinned ? suggestedRoleForTitle(name) : null;
  if (list && name && name !== list.name && role && role !== (list.status || null)) requestListRole(list, role, name);
  else if (list && name && name !== list.name) commit(() => { list.name = name; }, `Renamed the List to ${quote(name)}`, { quiet: true });
  else render();
}
/** Enter or blur saves a changed, non-empty title (one Undo step); Escape cancels. refocus returns focus to the row. */
function finishItemRename(id, value, refocus) {
  if (ui.renamingItem?.id !== id) return;
  ui.renamingItem = null;
  const item = itemById(id);
  const title = value == null ? "" : String(value).replace(/\s+/g, " ").trim();
  if (refocus) { ui.focusId = id; ui.wantsFocus = true; }
  if (item && title && title !== item.title) commit(() => { item.title = title; }, `Renamed the Item to ${quote(title)}`);
  else render();
}
/** Rename in the sidebar's own row (Enter or leaving the field saves, Esc cancels); focus returns to the row on Enter and Esc. */
function finishSideRename(id, value, refocus) {
  if (ui.renamingSide !== id) return;
  const project = projectById(id);
  ui.renamingSide = null;
  if (refocus) autofocus = `sb-${id}`;
  const name = value == null ? "" : String(value).trim();
  if (project && name && name !== project.name) commit(() => { project.name = name; }, `Renamed the Project to ${quote(name)}`);
  else render();
}
/** Rename in the Projects page's row */
function finishRowRename(id, value, refocus) {
  if (ui.renamingProjectRow !== id) return;
  const project = projectById(id);
  ui.renamingProjectRow = null;
  if (refocus) autofocus = `row-${id}`;
  const name = value == null ? "" : String(value).trim();
  if (project && name && name !== project.name) commit(() => { project.name = name; }, `Renamed the Project to ${quote(name)}`);
  else render();
}
/** The Item ID prefix on the Project Groups page: 2–5 letters or digits; anything else leaves it as it was */
function finishPrefixEdit(id, value) {
  if (ui.editingPrefix !== id) return;
  const g = groupById(id);
  ui.editingPrefix = null;
  const prefix = value == null ? "" : String(value).trim().toUpperCase();
  if (g && /^[A-Z0-9]{2,5}$/.test(prefix) && prefix !== g.prefix) commit(() => { g.prefix = prefix; }, `Saved ${quote(g.name)} — keys now start with ${prefix}-`);
  else render();
}
function finishGroupRename(id, value) {
  if (ui.renamingGroup !== id) return;
  const g = groupById(id);
  ui.renamingGroup = null;
  const name = String(value || "").trim();
  if (g && name && name !== g.name) commit(() => { g.name = name; }, `Renamed the group to ${quote(name)}`);
  else render();
}
function onAction(name, el, event) {
  if (settingsAction(name, el, event)) return;
  if (calendarAction(name, el)) return;
  if (name === "open-import") { finishTextEdit(); ui.menu = null; ui.portableImport = {format:"markdown",text:"",filename:"",name:"",groupId:ui.route.projectId ? projectById(ui.route.projectId)?.groupId : db.groups[0]?.id,plan:null,error:""}; autofocus = "import-format"; render(); return; }
  if (name === "close-import") { ui.portableImport = null; render(); return; }
  if (name === "import-back") { ui.portableImport.plan = null; render(); return; }
  if (name === "export-portable") { exportPortable(el.dataset.format, el.dataset.scope === "project"); return; }
  const id = el.dataset.id || "";
  const item = id ? itemById(id) : null;
  if (name === "reload") { location.reload(); return; }
  if (name === "retry-save") { finishTextEdit(); if (persist()) showToast("Saved the workspace"); render(); return; }
  if (name === "export-recovery") { downloadJson(lastSavedRaw || "{}", "todoi-recovery.json"); return; }
  if (name === "reload-workspace") {
    ask({ title: "Reload the saved workspace?", body: "This replaces this tab's copy and drafts with the saved changes. Export your current copy first if you want to keep it.", yes: "Reload saved changes", run() {
      try {
        const raw = localStorage.getItem(DB_KEY);
        const candidate = raw ? readWorkspace(raw) : freshDb();
        clearTimeout(persistTimer);
        textEdit = null;
        db = candidate;
        lastSavedRaw = raw;
        localChanges = false;
        storageIssue = null;
        undo = [];
        clearWorkspaceDrafts();
        showToast("Loaded the saved workspace");
        go(workspaceStartRoute(), true);
      } catch (e) { showToast(`Couldn't reload: ${e.message}`); render(); }
    } });
    return;
  }
  if (name === "nav") {
    if (isMobile()) ui.drawer = false;
    const screen = el.dataset.screen;
    go({ screen, projectId: null, view: null, itemId: null });
    return;
  }
  if (name === "open-project") {
    if (isMobile()) ui.drawer = false;
    go({ screen: "project", projectId: id, view: projectOpenView(projectById(id)), itemId: null });
    return;
  }
  if (name === "reset-sidebar-order") {
    commit(() => { db.sidebarOrder = cleanSidebarOrder(null); }, "Put the sidebar back in its default order", { quiet: true });
    return;
  }
  if (name === "sbo-move") {
    if (el.getAttribute("aria-disabled") === "true") return;
    moveSidebarRow(el, el.dataset.dir === "up", `sbo-${el.dataset.dir}-${el.dataset.sbId}`);
    sboMoved(el.dataset.sbId, el.dataset.dir, el.dataset.sbGid);
    return;
  }
  if (name === "close-drawer") { ui.drawer = false; render(); return; }
  // Back to the last project in the view it was left in; focus lands on its title's rename trigger.
  if (name === "go-back") {
    const back = backTarget();
    if (back) { autofocus = "project-title"; go({ screen: "project", projectId: back.project.id, view: back.view || projectOpenView(back.project), itemId: null }); }
    return;
  }
  if (name === "toggle-side-group") { ui.sideClosed[id] = !ui.sideClosed[id]; render(); return; }
  if (name === "toggle-sidebar") {
    if (isMobile()) ui.drawer = !ui.drawer;
    else { prefs.sidebarOpen = !prefs.sidebarOpen; applyPrefs(); }
    render();
    return;
  }
  if (name === "open-item") {
    // A Shift-click with no anchor (nothing selected before) opens the Item instead of selecting it
    const shiftOnly = event?.shiftKey && !event.metaKey && !event.ctrlKey && !ui.selecting && !selectionIds().includes(ui.selectionAnchor);
    if (!ui.route.itemId && ui.route.screen === "project" && !shiftOnly && (ui.selecting || event?.shiftKey || event?.metaKey || event?.ctrlKey)) toggleSelection(id, event?.shiftKey);
    else openItem(id);
    return;
  }
  if (name === "rename-row" && item) {
    // Modifier clicks and selection mode keep the row's own click (select or open); so does a tap on a touch screen,
    // which opens the item (its title is editable there, and the item's options offer Rename).
    if (ui.selecting || event?.shiftKey || event?.metaKey || event?.ctrlKey || lastPointerType === "touch") { onAction("open-item", el.closest('[data-act="open-item"]'), event); return; }
    finishTextEdit();
    if (ui.renamingItem && ui.renamingItem.id !== item.id) finishItemRename(ui.renamingItem.id, ui.renamingItem.text, false);
    ui.renamingItem = { id: item.id, text: item.title };
    autofocus = "row-rename";
    render();
    return;
  }
  if (name === "select-item") { toggleSelection(id, event?.shiftKey); return; }
  if (name === "more-pick") {
    // The folded toolbar buttons (a narrow phone): a row opens the hidden button's menu, hanging from the ⋯ button
    const more = document.querySelector('.td-subnav [data-menu-trigger="more"]');
    ui.menu = null;
    if (more) toggleMenu(more, el.dataset.target); else render();
    return;
  }
  if (name === "toggle-select") { ui.selecting = !ui.selecting; ui.selectedIds = []; ui.selectionAnchor = null; render(); return; }
  if (name === "select-all") { ui.selectedIds = selectedItems().length === selectionIds().length ? [] : selectionIds(); render(); return; }
  if (name === "bulk-action") { applyBulk(el.dataset.kind, el.dataset.value); return; }
  if (name === "project-settings") {
    const project = projectById(id || ui.route.projectId);
    if (!project) return;
    ui.menu = null;
    ui.projectSettings = { id: project.id, name: project.name, desc: project.description || "", confirm: null };
    autofocus = "project-settings-name";
    render(); return;
  }
  if (name === "ps-confirm") { if (ui.projectSettings) { ui.projectSettings.confirm = el.dataset.value || null; render(); } return; }
  if (name === "ps-open-groups") { ui.projectSettings = null; go({ screen: "groups", projectId: null, view: null, itemId: null }); return; }
  if (name === "ps-open-archive") { ui.projectSettings = null; ui.archiveTab = "archive"; go({ screen: "archive", projectId: null, view: null, itemId: null }); return; }
  if (name === "ps-desc-cancel") { const p = ui.projectSettings && projectById(ui.projectSettings.id); if (p) { ui.projectSettings.desc = p.description || ""; render(); } return; }
  if (name === "ps-desc-save") {
    const state = ui.projectSettings, project = state && projectById(state.id);
    if (!project) return;
    const desc = state.desc.trim();
    commit(() => { if (desc) project.description = desc; else delete project.description; }, "Saved the Project description", { quiet: true });
    state.desc = desc;
    render();
    return;
  }
  if (name === "close-project-settings") { if (ui.projectSettings && ui.projectSettings.name.trim() !== (projectById(ui.projectSettings.id) || {}).name) commitSettingsName(ui.projectSettings.name); ui.projectSettings = null; render(); return; }
  if (name === "toggle-project-link" || name === "toggle-checked-move") {
    const project = projectById(id);
    if (!project) return;
    const link = name === "toggle-project-link";
    const on = link ? project.linkStatuses === false : !movesOnCheck(project);
    commit(() => { if (link) project.linkStatuses = on; else project.checkedMove = on; }, `Turned ${on ? "on" : "off"} ${link ? "Status follows List" : "Checked Items move to Done"} for ${quote(project.name)}`);
    return;
  }
  if (name === "open-checked-move") {
    ui.menu = null;
    go({ screen: "projects", projectId: null, view: null, itemId: null });
    return;
  }
  if (name === "open-list-role") { ui.menu.id = "list-role"; ui.menu.listId = id; render(); return; }
  if (name === "set-list-role") {
    const list = listById(id);
    const role = el.dataset.value || null;
    ui.menu = null;
    if (!list || (list.status || null) === role) { render(); return; }
    requestListRole(list, role);
    return;
  }
  if (name === "set-status" && item) {
    ui.menu = null;
    const status = el.dataset.value || null;
    // Done on a recurring item completes its occurrence, as checking it does.
    if (status === "DONE" && !item.done && item.repeat && item.due) { commit(() => toggleDone(item), completionLabel(item, `Completed ${quote(item.title)}`)); return; }
    // Status follows List: a Status pick never moves the item; only moving it to a list with a role sets the Status.
    commit(() => { setItemStatus(item, status); log(item, status ? `set status to ${STATUS_LABEL[status]}` : "cleared the status"); }, status ? `Status set to ${STATUS_LABEL[status]}` : "Status cleared");
    return;
  }
  if (name === "reorder-list") {
    // Swaps with the visible neighbour (⋯ › Move left / right); hidden lists keep their places between the shown ones.
    const list = listById(id);
    if (!list) return;
    const shown = viewLists(list.projectId).map((l) => l.id), current = shown.indexOf(list.id), target = current + Number(el.dataset.dir);
    if (current < 0 || target < 0 || target >= shown.length) return;
    ui.menu = null;
    [shown[current], shown[target]] = [shown[target], shown[current]];
    reorderVisibleLists(list.projectId, shown, `Moved ${quote(list.name)}`);
    return;
  }
  if (name === "select-list") {
    const list = listById(id);
    ui.menu = null;
    if (!list) return;
    ui.selecting = true;
    ui.selectedIds = sortedItems(topItems(list.id).filter(isVisible)).map((i) => i.id);
    ui.selectionAnchor = null;
    render();
    return;
  }
  if (name === "toggle-list-hidden") {
    const list = listById(id);
    if (!list) return;
    if (ui.menu?.id !== "filter") ui.menu = null;
    commit(() => { list.hidden = !list.hidden; }, list.hidden ? `Showed ${quote(list.name)}` : `Hid ${quote(list.name)} for everyone in this Project`);
    return;
  }
  if (name === "show-all-lists") { if (ui.menu?.id === "hidden-lists") ui.menu = null; commit(() => listsOf(ui.route.projectId).forEach((list) => { list.hidden = false; }), "Showed all lists"); return; }
  if (name === "apply-view" || name === "view-all") {
    const view = name === "apply-view" ? db.savedViews.find((row) => row.id === id && row.projectId === ui.route.projectId) : null;
    if (name === "apply-view" && !view) return;
    ui.filters = view ? structuredClone(view.filters) : [];
    ui.sort = view ? { ...view.sort } : { key: "manual", dir: "asc" };
    ui.listSort = view && view.listSort ? { ...view.listSort } : { key: "manual", dir: "asc" };
    ui.group = view && GROUP_KEYS.includes(view.group) ? view.group : null;
    ui.activeViewId = view ? view.id : null;
    ui.rowHidden = { filter: false, sort: false };
    go({ ...ui.route, itemId: null }, true);
    return;
  }
  if (name === "rename-view") {
    const view = db.savedViews.find((row) => row.id === id);
    if (view) { ui.menu = null; ui.renamingView = id; autofocus = "view-rename"; render(); }
    return;
  }
  if (name === "share-view") {
    const view = db.savedViews.find((row) => row.id === id);
    if (!view) return;
    ui.menu = null;
    commit(() => { view.shared = !view.shared; }, view.shared ? `${quote(view.name)} is now only yours` : `${quote(view.name)} is now shared with the Project`);
    return;
  }
  if (name === "update-view") {
    const view = db.savedViews.find((row) => row.id === id);
    if (!view) return;
    ui.menu = null;
    commit(() => { delete view.view; delete view.calendarPeriod; Object.assign(view, viewDefinition()); }, `Updated ${quote(view.name)} with the current filters, sort and grouping`);
    return;
  }
  if (name === "delete-view") {
    const view = db.savedViews.find((row) => row.id === id);
    if (!view) return;
    ui.menu = null;
    if (ui.activeViewId === id) ui.activeViewId = null;
    commit(() => { db.savedViews = db.savedViews.filter((row) => row.id !== id); }, `Deleted the view ${quote(view.name)}`);
    return;
  }
  if (name === "copy-view-link") {
    const view = db.savedViews.find((row) => row.id === id);
    ui.menu = null;
    if (view) copyText(linkForView(view)).then((ok) => { showToast(ok ? `Copied the link to ${quote(view.name)}` : "Couldn't copy. Use the address bar."); render(); });
    return;
  }
  if (name === "close-overlay") { closeItem(); return; }
  if (name === "toggle-done" && item) {
    commit(() => toggleDone(item), completionLabel(item, `Marked ${quote(item.title)} ${item.done ? "open" : "done"}`));
    return;
  }
  if (name === "composer-open") {
    ui.menu = null;
    ui.composer = { listId: el.dataset.list, text: "", top: el.dataset.top === "true" };
    autofocus = "composer";
    render();
    return;
  }
  if (name === "cancel-composer") { ui.composer = null; render(); return; }
  if (name === "inbox-add-open") { ui.menu = null; ui.capture = true; ui.captureTop = false; autofocus = "inbox"; render(); return; }
  if (name === "inbox-add-top") {
    ui.menu = null;
    if (ui.capture && ui.captureTop) { ui.capture = false; ui.captureTop = false; ui.inboxDraft = ""; render(); return; }
    ui.capture = true; ui.captureTop = true; autofocus = "inbox"; render();
    return;
  }
  if (name === "cancel-inbox") { ui.capture = false; ui.captureTop = false; ui.inboxDraft = ""; render(); return; }
  // List view headers: + toggles the add row at the top of the list (new Items first), the chevron folds the list.
  if (name === "section-add") {
    const same = ui.composer && ui.composer.listId === el.dataset.list && ui.composer.top && !ui.composer.groupId;
    ui.menu = null;
    if (same) { ui.composer = null; render(); return; }
    ui.composer = { listId: el.dataset.list, text: "", top: true };
    autofocus = "composer";
    render();
    return;
  }
  if (name === "toggle-list") {
    const shut = ui.collapsedLists || [];
    ui.collapsedLists = shut.includes(el.dataset.list) ? shut.filter((x) => x !== el.dataset.list) : [...shut, el.dataset.list];
    if (ui.composer && ui.composer.listId === el.dataset.list && !ui.composer.groupId) ui.composer = null;
    ui.wantsFocus = false;
    render();
    return;
  }
  // Group by: a group's + opens the usual add field at its top (the Item goes to the first list with the group's value); the chevron folds it.
  if (name === "group-add") {
    const gid = el.dataset.group;
    const same = ui.composer && ui.composer.groupId === gid;
    if (same) { ui.composer = null; render(); return; }
    const first = viewLists(ui.route.projectId)[0];
    if (!first || !listGrouped()) return;
    const g = currentGroups().find((x) => x.id === gid);
    if (collapsedGroups().includes(gid)) setCollapsedGroups(collapsedGroups().filter((x) => x !== gid));
    ui.composer = { listId: first.id, groupId: gid, groupLabel: g ? g.label : "", text: "", top: true };
    autofocus = "composer";
    render();
    return;
  }
  if (name === "toggle-group") {
    const gid = el.dataset.group, shut = collapsedGroups();
    setCollapsedGroups(shut.includes(gid) ? shut.filter((x) => x !== gid) : [...shut, gid]);
    if (ui.composer && ui.composer.groupId === gid) ui.composer = null;
    render();
    return;
  }
  if (name === "toggle-group-options") { ui.groupOpen = !ui.groupOpen; render(); return; }
  if (name === "set-group") { setGroup(el.dataset.key); render(); return; }
  if (name === "toggle-empty-groups") { groupState.showEmpty = !groupState.showEmpty; saveGroupState(); render(); return; }
  if (name === "toggle-all-groups") { toggleAllGroups(); return; }
  if (name === "submit-composer") { submitComposer(); return; }
  if (name === "start-add-list") {
    ui.menu = null; ui.route.itemId = null;
    // Add List makes a list at once, named "List N", with its name field open and selected; a project with no
    // list at all keeps the inline name form, which the creation routes without a list (N) lead to.
    if (ui.route.screen === "project" && listsOf(ui.route.projectId).length) { addListNow(ui.route.projectId); return; }
    ui.addingList = true; ui.addingListText = ""; autofocus = "add-list"; render(); return;
  }
  if (name === "cancel-add-list") { ui.addingList = false; ui.addingListText = ""; render(); return; }
  if (name === "submit-add-list") { submitAddList(); return; }
  if (name === "rename-list") { ui.menu = null; ui.renamingList = id; autofocus = "list-rename"; render(); return; }
  if (name === "starter-lists") {
    const projectId = ui.route.projectId;
    commit(() => {
      [["To-do", "TODO"], ["Doing", "DOING"], ["Done", "DONE"]].forEach(([n, status], i) => db.lists.push({ id: uid("l"), projectId, name: n, status, position: i }));
    }, "Added To-do, Doing and Done");
    return;
  }
  if (name === "toggle-filter") {
    const f = { type: el.dataset.type, value: el.dataset.value };
    const has = ui.filters.some((a) => a.type === f.type && a.value === f.value);
    ui.filters = has ? ui.filters.filter((a) => !(a.type === f.type && a.value === f.value)) : ui.filters.concat([f]);
    ui.rowHidden.filter = false;
    render();
    return;
  }
  if (name === "clear-filters") { ui.filters = []; ui.menu = null; ui.filterQ = ""; render(); return; }
  if (name === "pick-sort") { pickSort(el.dataset.dim || "items", el.dataset.sort); render(); return; }
  if (name === "flip-sort") { ui.sort.dir = ui.sort.dir === "asc" ? "desc" : "asc"; render(); return; }
  if (name === "reset-sort") { ui.sort = { key: "manual", dir: "asc" }; ui.listSort = { key: "manual", dir: "asc" }; ui.menu = null; render(); return; }
  if (name === "hide-row") { const row = el.dataset.row; ui.rowOpen[row] = false; ui.rowHidden[row] = true; if (ui.menu && ui.menu.id === row) ui.menu = null; render(); return; }
  if (name === "chip-page") {
    const rail = el.parentElement.querySelector(":scope > .td-chips-rail");
    if (rail) rail.scrollBy({ left: Number(el.dataset.dir) * Math.max(120, rail.clientWidth * 0.6), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    return;
  }
  if (name === "toggle-views") { setViewsOpen(!ui.viewsOpen); render(); return; }
  if (name === "hide-views") { setViewsOpen(false); autofocus = null; render(); document.querySelector('[data-act="toggle-views"]')?.focus(); return; }
  if (name === "see-all") { openSearchPage(ui.search.trim()); return; }
  if (name === "open-result") { const hit = itemById(id); if (hit) openItem(hit.parentId || hit.id); return; }
  if (name === "sp-more") { ui.sp.shown += SEARCH_PAGE_SIZE; render(); return; }
  if (name === "sp-clear") { Object.assign(ui.sp, { project: "", status: "", assignee: "", archived: false, shown: SEARCH_PAGE_SIZE }); render(); return; }
  if (name === "sp-archived") { ui.sp.archived = true; render(); return; }
  if (name === "sp-clear-query") { ui.sp.q = ""; ui.sp.shown = SEARCH_PAGE_SIZE; syncSearchHash(); autofocus = "sp-q"; render(); return; }
  if (name === "close-menu") { ui.menu = null; render(); return; }
  if (name === "share-step") { ui.menu.shareStep = el.dataset.step; render(); return; }
  if (name === "copy-project-url") {
    copyText(projectUrl()).then((ok) => { if (ui.menu) { ui.menu.copied = ok ? "copied" : "failed"; render(); } });
    return;
  }
  if (name === "set-mode") { prefs.mode = el.dataset.value === "dark" ? "dark" : "light"; applyPrefs(); render(); return; }
  if (name === "toggle-pref") {
    const key = el.dataset.pref;
    if (PREF_SWITCHES.includes(key)) prefs[key] = !prefs[key];
    // Turning Suggest shortcuts back on starts each nudge's three showings over.
    if (key === "suggestShortcuts" && prefs.suggestShortcuts) prefs.hintsSeen = {};
    applyPrefs();
    render();
    return;
  }
  if (name === "set-background" && BACKGROUNDS[prefs.mode].some(([value]) => value === el.dataset.value)) {
    prefs.background = { ...prefs.background, [prefs.mode]: el.dataset.value };
    applyPrefs();
    render();
    return;
  }
  if (name === "set-side") { prefs.sidebarLeft = el.dataset.value === "left"; applyPrefs(); render(); return; }
  if (name === "copy-key" && item) {
    copyText(itemKey(item)).then((ok) => {
      if (!ok) { showToast("Couldn't copy"); render(); return; }
      ui.copied = item.id;
      render();
      setTimeout(() => { if (ui.copied === item.id) { ui.copied = null; render(); } }, 1200);
    });
    return;
  }
  if (name === "copy-link") {
    ui.menu = null;
    copyText(location.href).then((ok) => { showToast(ok ? "Copied the link" : "Couldn't copy. Use the address bar."); render(); });
    return;
  }
  if (name === "open-menu") {
    ui.menu.id = el.dataset.menu;
    ui.menu.itemId = id || ui.menu.itemId;
    if (el.dataset.menu === "make-sub") { ui.subQ = ""; autofocus = "sub-q"; }
    render();
    return;
  }
  // The Item window: Activity, Subitems and the ⋯ menu's drill views (see the Item window block above renderOverlay).
  if (name === "open-activity-search") { ui.actSearch = true; autofocus = "activity-q"; render(); return; }
  if (name === "show-all-activity") { ui.actAll = true; autofocus = `feed-${el.dataset.index}`; render(); return; }
  if (name === "open-sub-add") { ui.subOpen = true; autofocus = "subitem"; render(); return; }
  if (name === "toggle-hide-checked") { ui.hideChecked = !ui.hideChecked; render(); return; }
  if (name === "delete-subitems" && item) {
    const subs = subitems(item.id);
    if (!subs.length) return;
    commit(() => subs.forEach((s) => removeItem(s.id)), `Deleted ${subs.length} ${subs.length === 1 ? "subitem" : "subitems"}`);
    return;
  }
  if (name === "save-parked-desc" || name === "discard-parked-desc") { resolveParkedDesc(name === "save-parked-desc"); return; }
  if (name === "drill-menu" && ui.menu) {
    ui.menu.view = el.dataset.view;
    ui.menu.step = "project";
    ui.drillQ = ""; ui.drillIndex = 0; ui.drillMoved = false;
    autofocus = "drill-q";
    render();
    return;
  }
  // A card's Move to panel hands over to the Project picker (the item menu's own drill) and comes back to the panel on Back
  if (name === "card-transfer" && ui.menu) { Object.assign(ui.menu, { id: "item-menu", fromCard: true, view: el.dataset.view, step: "project" }); ui.drillQ = ""; ui.drillIndex = 0; ui.drillMoved = false; autofocus = "drill-q"; render(); return; }
  if (name === "menu-back" && ui.menu) { menuBack(); return; }
  if (name === "transfer-back" && ui.menu) { ui.menu.step = "project"; ui.drillIndex = 0; ui.drillMoved = false; autofocus = "drill-q"; render(); return; }
  if (name === "transfer-project" && ui.menu) { ui.menu.step = "list"; ui.menu.projectId = el.dataset.project; autofocus = listsOf(el.dataset.project).some((l) => !l.hidden) ? "drill-list" : "drill-back"; render(); return; }
  if (name === "transfer-list" && item) {
    const list = listById(el.dataset.list), copy = ui.menu?.view === "copy";
    ui.menu = null;
    if (!list) { render(); return; }
    const dest = `${projectById(list.projectId).name} › ${list.name}`;
    // The toast says what the other Project changed: the new key, Labels made by name, relations dropped; a copy says what stayed with the original.
    const num = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const family = familyOf(item), ids = new Set(family.map((row) => row.id)), labelsBefore = new Set(db.labels.map((l) => l.id)), oldKey = itemKey(item);
    const crossing = () => allRows("items").reduce((n, o) => n + (o.relations || []).filter((r) => ids.has(o.id) !== ids.has(r.id)).length, 0);
    const added = () => db.labels.filter((l) => !labelsBefore.has(l.id)).map((l) => l.name);
    const labelsNote = () => { const names = added(); return names.length === 1 ? `label ${quote(names[0])} added` : names.length ? `${num(names.length, "label")} added` : ""; };
    const subs = family.length - 1;
    if (copy) {
      const left = [["comment", family.reduce((n, row) => n + (row.comments || []).length, 0)], ["file", family.reduce((n, row) => n + (row.attachments || []).length, 0)], ["link", crossing()]].filter(([, n]) => n).map(([word, n]) => num(n, word));
      const stays = left.length ? `${joinAnd(left)} stay${left.length === 1 && left[0].startsWith("1 ") ? "s" : ""} with the original` : "";
      commit(() => {
        const made = cloneForDuplicate(item, null);
        for (const s of subitems(item.id)) cloneForDuplicate(s, made.id);
        relocate(made, list.id, null);
        log(made, "copied this Item");
      }, () => `Copied ${quote(item.title)}${subs ? ` with ${num(subs, "subitem")}` : ""} to ${dest}${[labelsNote(), stays].filter(Boolean).length ? ` — ${[labelsNote(), stays].filter(Boolean).join("; ")}` : ""}`);
    } else {
      const gone = crossing();
      commit(() => relocate(item, list.id, null), () => {
        const details = [itemKey(item) !== oldKey ? `now ${itemKey(item)}` : "", labelsNote(), gone ? `${num(gone, "relation")} to Items left behind removed` : ""].filter(Boolean).join(", ");
        return `Moved ${quote(item.title)}${subs ? ` and ${num(subs, "subitem")}` : ""} to ${dest}${details ? ` — ${details}` : ""}`;
      });
      closeItem();
    }
    return;
  }
  if (name === "make-subitem-of" && item) {
    const target = itemById(el.dataset.target);
    ui.menu = null;
    if (!target || target.id === item.id || target.parentId || subitems(item.id).length) { render(); return; }
    const oldList = item.listId, moved = target.listId !== oldList;
    commit(() => {
      const position = subitems(target.id).length;
      Object.assign(item, { parentId: target.id, listId: target.listId, inbox: !!target.inbox, position, priorListId: null });
      if (oldList) reindex(oldList);
      log(item, `made this a Subitem of ${itemKey(target)}`);
    }, `${quote(item.title)} is now a Subitem of ${quote(target.title)}${moved && target.listId ? ` in ${listById(target.listId).name}` : ""}`);
    closeItem();
    return;
  }
  if (name === "move-sub-to" && item && item.parentId) {
    const target = itemById(el.dataset.target);
    ui.menu = null;
    if (!target || target.id === item.id || target.id === item.parentId || target.parentId) { render(); return; }
    commit(() => {
      const position = subitems(target.id).length;
      Object.assign(item, { parentId: target.id, listId: target.listId, inbox: !!target.inbox, position });
      log(item, `moved under ${itemKey(target)}`);
    }, `Moved ${quote(item.title)} under ${itemKey(target)}`);
    return;
  }
  if (name === "copy-item-link" && item) {
    ui.menu = null;
    copyText(location.href).then((ok) => { showToast(ok ? "Copied the Item link" : "Couldn't copy. Use the address bar."); render(); });
    return;
  }
  if (name === "rename-item" && item) { ui.menu = null; openItem(item.id, true); return; }
  if (name === "duplicate-item" && item) {
    ui.menu = null;
    let copyId = "";
    commit(() => {
      const copy = cloneForDuplicate(item, item.parentId);
      copyId = copy.id;
      log(copy, "duplicated this Item");
      // Live subitems only.
      for (const s of subitems(item.id)) cloneForDuplicate(s, copy.id);
      if (!copy.parentId && copy.listId) {
        const sibs = db.items.filter((i) => i.listId === copy.listId && !i.parentId && !i.archived).sort((a, b) => a.position - b.position);
        const from = sibs.findIndex((i) => i.id === item.id);
        const cur = sibs.findIndex((i) => i.id === copy.id);
        if (cur >= 0) sibs.splice(cur, 1);
        sibs.splice(Math.max(0, from + 1), 0, copy);
        sibs.forEach((s, n) => { s.position = n; });
      }
    }, `Duplicated ${quote(item.title)}`);
    if (copyId) ui.focusId = copyId;
    return;
  }
  if (name === "archive-item" && item) {
    ui.menu = null;
    const title = item.title;
    commit(() => setArchived(item.id, true), `Archived ${quote(title)}`);
    if (ui.route.itemId === item.id) closeItem();
    return;
  }
  if (name === "delete-item" && item) {
    ui.menu = null;
    const title = item.title;
    const open = ui.route.itemId === item.id || (itemById(ui.route.itemId) && itemById(ui.route.itemId).parentId === item.id);
    // The toast names what went along with it ("Deleted “X” with its 2 subitems").
    const along = subitems(item.id).length;
    commit(() => removeItem(item.id), `Deleted ${quote(title)}${along ? ` with its ${along} ${along === 1 ? "subitem" : "subitems"}` : ""}`);
    if (open) closeItem();
    return;
  }
  if (name === "move-step" && item) {
    ui.menu = null;
    if (!item.parentId && ui.sort.key !== "manual") ui.sort = { key: "manual", dir: "asc" };
    moveItemBy(item, 0, Number(el.dataset.dir));
    return;
  }
  if (name === "move-list" && item) {
    const list = listById(el.dataset.list);
    if (!list) return;
    ui.menu = null;
    if (item.parentId) { showToast("Subitems inherit their parent item's list"); render(); return; }
    const same = item.listId === list.id && !item.inbox;
    commit(() => relocate(item, list.id, null), same ? null : `Moved ${quote(item.title)} to ${list.name}`, { quiet: same });
    return;
  }
  if (name === "set-priority" && item) {
    const value = el.dataset.value || null;
    ui.menu = null;
    commit(() => { item.priority = value || null; log(item, value ? `set priority to ${PRIO_LABEL[value]}` : "cleared the priority"); }, value ? `Set priority to ${PRIO_LABEL[value]}` : "Cleared priority");
    return;
  }
  if (name === "dp-day" && dpItem()) { pickDay(dpItem(), el.dataset.date); return; }
  if (name === "dp-quick" && dpItem()) { pickDay(dpItem(), typedDate(el.dataset.phrase)); return; }
  if (name === "dp-add-start" && dpItem()) { const st = datePickerState(dpItem()); st.showStart = true; st.active = "start"; autofocus = "date-start"; render(); return; }
  if (name === "dp-clear-field" && dpItem()) { pickerClearField(dpItem(), el.dataset.field); return; }
  if (name === "dp-clear" && dpItem()) {
    const target = dpItem();
    ui.dateDraft = null;
    ui.menu = null;
    commit(() => setItemDatesTime(target, null, null, null), "Dates cleared");
    return;
  }
  if (name === "due-month") {
    ui.menu.month = shiftMonth(ui.menu.month || thisMonth(), Number(el.dataset.dir) || 0);
    render();
    return;
  }
  if (name === "toggle-label" && item) {
    const lid = el.dataset.label;
    commit(() => {
      item.labelIds = item.labelIds.includes(lid) ? item.labelIds.filter((x) => x !== lid) : item.labelIds.concat([lid]);
    }, null, { quiet: true, silent: false });
    return;
  }
  if (name === "bulk-create-label") {
    const nameLabel = (ui.labelQ || "").trim(), items = selectedItems();
    if (!nameLabel || !items.length) return;
    ui.labelQ = ""; ui.menu = null;
    commit(() => { const lid = ensureLabel(ui.route.projectId, nameLabel); for (const it of items) if (!it.labelIds.includes(lid)) it.labelIds.push(lid); }, `Added label ${quote(nameLabel)} to ${items.length} selected item${items.length === 1 ? "" : "s"}`);
    return;
  }
  if (name === "create-label" && item) {
    const nameLabel = (ui.labelQ || "").trim();
    if (!nameLabel) return;
    ui.labelQ = "";
    commit(() => {
      const lid = ensureLabel(item.projectId, nameLabel);
      if (!item.labelIds.includes(lid)) item.labelIds.push(lid);
    }, `Added label ${quote(nameLabel)}`);
    return;
  }
  if (name === "delete-label") {
    const lid = el.dataset.label;
    const label = db.labels.find((l) => l.id === lid);
    if (!label) return;
    commit(() => {
      db.labels = db.labels.filter((l) => l.id !== lid);
      for (const it of allRows("items")) it.labelIds = (it.labelIds || []).filter((x) => x !== lid);
    }, `Deleted label ${quote(label.name)}`);
    return;
  }
  if (name === "new-label") { autofocus = "label-q"; render(); return; }
  if (name === "clear-labels" && item) { commit(() => { item.labelIds = []; }, "Cleared labels"); return; }
  if (name === "toggle-person" && item) {
    const pid = el.dataset.person;
    commit(() => {
      item.assigneeIds = item.assigneeIds.includes(pid) ? item.assigneeIds.filter((x) => x !== pid) : item.assigneeIds.concat([pid]);
    }, null, { quiet: true });
    return;
  }
  if (name === "clear-people" && item) { commit(() => { item.assigneeIds = []; }, "Cleared assignees"); return; }
  if (name === "set-cover" && item) {
    const cover = el.dataset.cover || null;
    ui.menu = null;
    commit(() => { item.cover = cover || null; delete item.coverAttachmentId; }, cover ? "Updated the cover" : "Removed the cover");
    return;
  }
  if (name === "toggle-details" && item) { ui.detailsFor = ui.detailsFor === item.id ? null : item.id; render(); return; }
  if (name === "toggle-watch" && item) {
    commit(() => { item.watching = !item.watching; }, item.watching ? "Stopped watching" : "Watching this Item");
    return;
  }
  if (name === "edit-desc") { ui.editingDesc = true; ui.descBefore = ui.descParked && ui.descParked.id === ui.route.itemId ? ui.descParked.before : itemById(ui.route.itemId)?.description ?? ""; autofocus = "item-desc"; render(); return; }
  if (name === "finish-desc" || name === "cancel-desc") { finishDescEdit(name === "finish-desc"); return; }
  if (name === "format-desc") { const ta = document.querySelector('[data-keep="item-desc"]'); if (ta) formatMarkdown(ta, el.dataset.format); return; }
  const comment = item && el.dataset.comment ? item.comments.find((c) => c.id === el.dataset.comment && c.authorId === db.me) : null;
  if (name === "react-comment" && item) {
    const target = item.comments.find((c) => c.id === el.dataset.comment), emoji = el.dataset.emoji;
    if (!target || !emoji) return;
    ui.menu = null;
    commit(() => {
      const list = Array.isArray(target.reactions) ? target.reactions : (target.reactions = []);
      const mine = list.find((r) => r.emoji === emoji);
      if (!mine) list.push({ emoji, by: [db.me] });
      else if (mine.by.includes(db.me)) { mine.by = mine.by.filter((id) => id !== db.me); if (!mine.by.length) list.splice(list.indexOf(mine), 1); }
      else mine.by.push(db.me);
    }, null, { quiet: true });
    return;
  }
  if (name === "edit-comment" && comment) { ui.editingComment = { itemId: item.id, id: comment.id, text: comment.body }; ui.confirmComment = null; autofocus = "comment-edit"; render(); return; }
  if (name === "cancel-comment-edit") { autofocus = `comment-edit-${ui.editingComment?.id}`; ui.editingComment = null; render(); return; }
  if (name === "save-comment") { saveCommentEdit(); return; }
  if (name === "ask-delete-comment" && comment) { ui.confirmComment = comment.id; autofocus = "comment-confirm"; render(); return; }
  if (name === "cancel-delete-comment") { autofocus = `comment-delete-${ui.confirmComment}`; ui.confirmComment = null; render(); return; }
  if (name === "delete-comment" && comment) {
    ui.confirmComment = null;
    autofocus = "comment";
    commit(() => { item.comments = item.comments.filter((c) => c !== comment); }, "Deleted a Comment");
    return;
  }
  const att = item && el.dataset.att ? (item.attachments || []).find((a) => a.id === el.dataset.att) : null;
  if (name === "pick-cover-upload" && item) { ui.menu = null; ui.coverUpload = item.id; render(); const input = document.getElementById("attachment-file"); if (input) { input.setAttribute("accept", "image/*"); input.click(); } return; }
  if (name === "pick-attachment" && item) { ui.menu = null; render(); document.getElementById("attachment-file")?.click(); return; }
  if (name === "preview-attachment" && att) { ui.lightbox = { itemId: item.id, id: att.id }; render(); return; }
  if (name === "close-lightbox") { ui.lightbox = null; render(); return; }
  if (name === "step-lightbox") { stepLightbox(Number(el.dataset.dir)); return; }
  if (name === "download-attachment" && att) {
    ui.menu = null;
    const file = attachmentBlob(att);
    downloadText(file.bytes, att.name, file.mime);
    render();
    return;
  }
  if (name === "cover-attachment" && att) {
    const remove = coverImage(item)?.id === att.id && !el.dataset.onlySet;
    ui.menu = null;
    commit(() => { if (remove) delete item.coverAttachmentId; else { item.coverAttachmentId = att.id; item.cover = null; } }, remove ? "Removed the cover" : "Updated the cover");
    return;
  }
  if (name === "rename-attachment" && att) { ui.menu = null; ui.renamingAttachment = { itemId: item.id, id: att.id, text: att.name }; autofocus = "attachment-rename"; render(); return; }
  if (name === "ask-delete-attachment" && att) { ui.menu = null; ui.confirmAttachment = att.id; autofocus = "attachment-confirm"; render(); return; }
  if (name === "cancel-delete-attachment") { autofocus = `attachment-menu-${ui.confirmAttachment}`; ui.confirmAttachment = null; render(); return; }
  if (name === "delete-attachment" && att) {
    ui.confirmAttachment = null;
    commit(() => {
      item.attachments = item.attachments.filter((a) => a !== att);
      if (!item.attachments.length) delete item.attachments;
      if (item.coverAttachmentId === att.id) delete item.coverAttachmentId;
      log(item, `deleted the attachment ${quote(att.name)}`);
    }, `Deleted ${quote(att.name)}`);
    return;
  }
  if (name === "set-repeat" && item) {
    const rule = el.dataset.value === "" ? null : repeatPresets(item)[Number(el.dataset.value)];
    ui.menu = null;
    commit(() => {
      if (rule) item.repeat = rule; else delete item.repeat;
      log(item, rule ? `set the repeat to ${describeRepeat(rule, item.due)}` : "removed the repeat");
    }, rule ? `Repeats ${describeRepeat(rule, item.due).toLowerCase()}` : "Removed the repeat");
    return;
  }
  if (name === "repeat-custom" && item) {
    const r = item.repeat;
    ui.repeatDraft = { id: item.id, freq: r?.freq || "weekly", interval: r?.interval || 1, byWeekday: r?.byWeekday?.slice() || [item.due ? dayOfWeek(item.due) : 1], ends: r?.ends ? { ...r.ends } : { type: "never" }, error: "" };
    ui.menu.step = "custom";
    render();
    return;
  }
  if (name === "repeat-back" && ui.menu) { ui.menu.step = null; render(); return; }
  if (name === "repeat-unit" && ui.repeatDraft) { ui.repeatDraft.freq = el.dataset.value; render(); return; }
  if (name === "repeat-day" && ui.repeatDraft) {
    const d = Number(el.dataset.value), days = ui.repeatDraft.byWeekday;
    if (!days.includes(d)) days.push(d);
    else if (days.length > 1) days.splice(days.indexOf(d), 1);
    render();
    return;
  }
  if (name === "relation-type" && ui.menu) { ui.menu.relType = el.dataset.value; render(); return; }
  if ((name === "add-relation" || name === "remove-relation") && item) {
    const target = itemById(el.dataset.target), type = name === "add-relation" ? ui.menu?.relType || "blocked_by" : el.dataset.type;
    if (!target || !Object.hasOwn(INVERSE_RELATION, type)) return;
    const add = name === "add-relation";
    if (add) ui.menu = null;
    commit(() => setRelation(item, type, target, add), `${add ? "Added" : "Removed"} relation: ${RELATION_TYPES.find(([t]) => t === type)[1].toLowerCase()} ${itemKey(target)}`);
    return;
  }
  if (name === "make-sub" && item && !item.parentId) {
    const parent = itemById(el.dataset.parent);
    ui.menu = null;
    if (!parent || parent.parentId || parent.id === item.id || db.items.some((i) => i.parentId === item.id)) { render(); return; }
    const from = item.listId;
    commit(() => {
      Object.assign(item, { parentId: parent.id, listId: parent.listId, position: subitems(parent.id).length, priorListId: null });
      if (from) reindex(from);
      log(item, `made this a subitem of ${itemKey(parent)}`);
    }, `Made ${quote(item.title)} a Subitem of ${quote(parent.title)}`);
    if (ui.focusId === item.id) ui.focusId = parent.id;
    return;
  }
  if (name === "convert-sub" && item && item.parentId) {
    ui.menu = null;
    commit(() => {
      item.parentId = null;
      item.position = 9999;
      if (item.listId) reindex(item.listId);
      log(item, "converted this Subitem into an Item");
    }, `Converted ${quote(item.title)} into an Item`);
    return;
  }
  if (name === "create") {
    const kind = el.dataset.kind;
    ui.menu = null;
    if (isMobile()) ui.drawer = false;
    if (kind === "item" && !el.closest(".td-sidebar")) { createItemAtDestination(); return; }
    if (kind === "item") { ui.capture = true; autofocus = "inbox"; go({ screen: "inbox", projectId: null, view: null, itemId: null }); return; }
    // New List is offered only inside a project, where there is a project to add it to.
    if (kind === "list") { if (ui.route.screen === "project") onAction("start-add-list", el); return; }
    // New Project follows the project on screen (its group), else the last-active group.
    if (kind === "project") { openProjectDialog(ui.route.screen === "project" ? (projectById(ui.route.projectId) || {}).groupId : undefined); return; }
    if (kind === "group") { openGroupDialog(); return; }
  }
  if (name === "start-project") { openProjectDialog(); return; }
  if (name === "start-group") { openGroupDialog(); return; }
  if (name === "cancel-form") { ui.form = null; render(); return; }
  if (name === "pick-template") { if (ui.form) { ui.form.tpl = el.dataset.value; autofocus = `tpl-${el.dataset.value}`; render(); } return; }
  if (name === "open-projects-page") { ui.form = null; go({ screen: "projects", projectId: null, view: null, itemId: null }); return; }
  if (name === "none") return;
  if (name === "open-group") {
    const first = sidebarGroups().find((x) => x.g.id === id)?.projects[0];
    if (first) go({ screen: "project", projectId: first.id, view: projectOpenView(first), itemId: null });
    return;
  }
  if (name === "edit-prefix") { ui.editingPrefix = id; autofocus = "gprefix"; render(); return; }
  if (name === "rename-title") { ui.renamingTitle = true; autofocus = "ptitle"; render(); return; }
  // Rename happens where the menu was opened: in the sidebar's row, or in the Projects page's row.
  if (name === "rename-project") {
    ui.menu = null;
    if (el.dataset.where === "page") { ui.renamingProjectRow = id; autofocus = "prow-name"; }
    else { ui.renamingSide = id; autofocus = "side-rename"; }
    render();
    return;
  }
  if (name === "duplicate-project") {
    const source = projectById(id);
    ui.menu = null;
    if (!source) return;
    commit(() => {
      const copy = { ...source, id: uid("p"), name: `${source.name} (copy)` };
      delete copy.archivedAt;
      db.projects.push(copy);
      listsOf(source.id).forEach((l, i) => db.lists.push({ id: uid("l"), projectId: copy.id, name: l.name, position: i, ...(l.status ? { status: l.status } : {}) }));
    }, `Duplicated ${quote(source.name)} — Lists and settings, not the Items`);
    return;
  }
  if (name === "delete-project" || name === "archive-project") {
    const project = projectById(id);
    if (!project) return;
    ui.menu = null;
    // No confirmation; the project waits in Archive or Trash, and the toast offers Undo.
    if (name === "archive-project") commit(() => { project.archivedAt = new Date().toISOString(); }, `Archived ${quote(project.name)}`);
    else commit(() => trashProject(id), `Deleted ${quote(project.name)}`);
    if (el.dataset.leave) ui.projectSettings = null;
    if (ui.route.projectId === id || el.dataset.leave) go({ screen: "projects", projectId: null, view: null, itemId: null });
    return;
  }
  if (name === "delete-list") {
    // Delete List: an empty list goes at once; one with Items asks whether they move to another
    // List of the project (the first by default) or go to the Trash with it. One Undo brings the List and its Items back.
    const list = listById(id);
    if (!list) return;
    ui.menu = null;
    const others = listsOf(list.projectId).filter((l) => l.id !== list.id);
    const live = topItems(list.id).length, archived = db.items.filter((i) => i.listId === list.id && !i.parentId && i.archived).length;
    if (!live) { deleteListNow(list, others.length && archived ? { itemsTo: others[0].id } : { withItems: !!archived }); return; }
    const state = { move: others.length > 0, to: others[0] ? others[0].id : "" };
    const them = live + archived === 1 ? "it" : "them";
    ask({
      title: `Delete the List ${quote(list.name)}?`,
      body: `It has ${live} item${live === 1 ? "" : "s"}${archived ? ` (and ${archived} archived)` : ""}.`,
      yes: "Delete List", danger: true,
      state,
      extra: () => `<fieldset class="td-choices"><legend class="sr-only">Its Items</legend>
        <div class="td-choice${state.move ? " is-on" : ""}"${state.move ? ' data-checked="true"' : ""}${others.length ? "" : ' data-disabled="true"'}><label class="td-choice-head"><input type="radio" name="dl-choice" data-act="dl-choice" data-move="1"${state.move ? " checked" : ""}${others.length ? "" : " disabled"}>${icon("corner-down-right", 16)}<span class="td-choice-text"><b>Move ${them} to another List</b>${others.length ? "" : `<span>This is the Project's only List.</span>`}</span></label>${others.length && state.move
          ? `<div class="td-choice-detail"><span class="settings-select"><select data-keep="dl-to" aria-label="List to move the Items to">${others.map((l) => `<option value="${esc(l.id)}"${l.id === state.to ? " selected" : ""}>${esc(l.hidden ? `${l.name} (hidden)` : l.name)}</option>`).join("")}</select>${icon("chevron-down", 14)}</span></div>` : ""}</div>
        <div class="td-choice${state.move ? "" : " is-on"}"${state.move ? "" : ' data-checked="true"'}><label class="td-choice-head"><input type="radio" name="dl-choice" data-act="dl-choice" data-move="0"${state.move ? "" : " checked"}>${icon("trash", 16)}<span class="td-choice-text"><b>Delete ${them} too</b><span>${live + archived === 1 ? "It goes" : "They go"} to the Trash${archived === 1 ? ", the archived one too" : archived ? ", the archived ones too" : ""}. Undo brings the List and ${them} back.</span></span></label></div>
      </fieldset>`,
      run() { deleteListNow(list, state.move && state.to ? { itemsTo: state.to } : { withItems: true }); },
    });
    return;
  }
  if (name === "open-groups") { go({ screen: "groups", projectId: null, view: null, itemId: null }); return; }
  if (name === "dl-choice" && ui.confirm && ui.confirm.state) { ui.confirm.state.move = el.dataset.move === "1"; render(); return; }
  if (name === "edit-group") { ui.renamingGroup = id; autofocus = "gname"; render(); return; }
  // Delete Project Group asks first; with Projects still in it, it names them: they go to the Trash with the group.
  if (name === "delete-group") {
    const g = groupById(id);
    if (!g) return;
    const projects = db.projects.filter((p) => p.groupId === g.id);
    const quoted = projects.map((p) => quote(p.name));
    const names = quoted.length > 4 ? [...quoted.slice(0, 3), `${quoted.length - 3} more`] : quoted;
    const noun = projects.length === 1 ? "Project" : "Projects";
    ask({
      title: projects.length ? `Delete ${quote(g.name)} and its ${projects.length === 1 ? "Project" : `${projects.length} projects`}?` : `Delete the Project Group ${quote(g.name)}?`,
      body: projects.length ? `${joinAnd(names)} ${projects.length === 1 ? "goes" : "go"} to the Trash with it. Undo brings ${projects.length === 1 ? "it" : "them"} back, and so does restoring a Project from the Trash.` : "It has no Projects. Undo brings it back.",
      yes: projects.length ? `Delete Project Group and ${noun}` : "Delete Project Group", danger: true,
      run() {
        commit(() => {
          for (const p of projects) trashProject(p.id);
          // Projects already in the Trash keep the group's record, so restoring one brings the group back.
          for (const p of trashRows("projects").filter((x) => x.groupId === g.id)) p.groupRef = { id: g.id, name: g.name, prefix: g.prefix };
          db.groups = db.groups.filter((x) => x.id !== g.id);
        }, projects.length ? `Deleted the group ${quote(g.name)} and ${projects.length === 1 ? "its Project" : `its ${projects.length} projects`}` : `Deleted the group ${quote(g.name)}`);
      },
    });
    return;
  }
  if (name === "archive-tab") { const a = astate(); a.confirm = null; a.emptyConfirm = false; go({ screen: "archive", projectId: null, view: null, itemId: null, tab: el.dataset.value === "trash" ? "trash" : undefined }, true); return; }
  if (name === "restore-entry" || name === "trash-entry" || name === "destroy-entry") {
    ui.menu = null;
    const entry = archiveEntry(el.dataset.removed, id);
    if (!entry) return;
    if (name === "restore-entry") {
      focusAfterArchiveChange(entry);
      let place = "";
      commit(() => {
        if (entry.entry) place = restoreTrashed(entry.entry);
        else if (entry.kind === "project") delete entry.project.archivedAt;
        else { setArchived(entry.id, false); place = (listById(entry.item.listId) || {}).name || (entry.item.inbox ? "Inbox" : ""); }
      }, () => `Restored ${quote(entry.title)}${place ? ` to ${place}` : ""}`);
    } else if (name === "trash-entry") {
      focusAfterArchiveChange(entry);
      commit(() => (entry.kind === "project" ? trashProject : removeItem)(entry.id), `Moved ${quote(entry.title)} to the Trash`);
    } else {
      astate().confirm = null;
      focusAfterArchiveChange(entry);
      commit(() => destroyTrashed([entry.entry]), `Deleted ${quote(entry.title)} forever`);
    }
    return;
  }
  if (name === "open-hit") {
    if (ui.searchOn && !ui.palette) rememberHit(el.dataset.type, id);
    ui.palette = false;
    ui.searchOn = false;
    ui.search = "";
    if (el.dataset.type === "project") go({ screen: "project", projectId: id, view: ui.lastView, itemId: null });
    else if (el.dataset.type === "group") go({ screen: "groups", projectId: null, view: null, itemId: null });
    else openItem(id);
    return;
  }
  if (name === "run-command") { paletteCommands().find((c) => c.id === id)?.run(); return; }
  if (name === "close-palette") { ui.palette = false; render(); return; }
  if (name === "close-help") { ui.help = false; render(); return; }
  if (name === "confirm-no" || name === "confirm-yes") { resolveConfirm(name === "confirm-yes"); return; }
  if (name === "undo") { doUndo(); return; }
  if (name === "dismiss-toast") { ui.toast = null; clearTimeout(toastTimer); render(); return; }
  if (name === "submit-inbox") { submitInbox(); return; }
  if (name === "open-help") { ui.help = true; render(); return; }
  if (name === "reset-appearance") {
    const defaults = defaultPrefs();
    APPEARANCE_PREFS.forEach((key) => { prefs[key] = defaults[key]; });
    applyPrefs();
    showToast("Reset appearance");
    render();
    return;
  }
  if (name === "reset-data") {
    ask({ title: "Reset demo data?", body: "Replaces the workspace in this browser with the sample New Project. Appearance stays as you set it.", yes: "Reset demo data", danger: true, run() {
      replaceWorkspace(freshDb(), "Restored the sample workspace");
    } });
    return;
  }
  if (name === "export-json") {
    finishTextEdit();
    downloadJson(JSON.stringify(db, null, 2), "todoi-workspace.json");
    showToast("Exported everything as a .json");
    render();
    return;
  }
  if (name === "select-pick") {
    const key = ui.menu?.key;
    const sel = key ? document.querySelector(`select[data-keep="${CSS.escape(key)}"]`) : null;
    ui.menu = null;
    if (sel) { sel.value = el.dataset.value; sel.dispatchEvent(new Event("change", { bubbles: true })); }
    render();
    const again = key ? document.querySelector(`select[data-keep="${CSS.escape(key)}"]`) : null;
    if (again && !(event && event.detail > 0)) again.focus();
    return;
  }
}
function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}
function fallbackCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch { return false; }
}
// In a select's filter field the arrows move the highlight (wrapping), ↵ picks the highlighted row and Esc closes the list.
function selectSearchKey(e) {
  const m = ui.menu, rows = selectEnabled(m);
  if (e.key === "Enter") { e.preventDefault(); if (rows[m.active]) onAction("select-pick", { dataset: { value: rows[m.active].value } }, e); return; }
  if (!rows.length || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
  e.preventDefault();
  m.active = (m.active + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
  render();
  document.querySelector("dialog.popover [data-active]")?.scrollIntoView({ block: "nearest" });
}
function onTypingKey(e, t) {
  const k = t.dataset.keep || "";
  if (k === "select-q" && ui.menu && ui.menu.id === "select") { selectSearchKey(e); return; }
  // The Project picker's search field drives its rows: ↑↓ move the highlighted row (quiet until then), Enter picks it
  if (k === "drill-q" && ui.menu && ui.menu.step === "project" && (ui.menu.view === "move" || ui.menu.view === "copy" || ui.menu.id === "file") && ["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) {
    const rows = [...document.querySelectorAll('dialog.popover .menu-item[data-act="transfer-project"]')];
    if (!rows.length) return;
    e.preventDefault();
    const at = Math.min(ui.drillIndex || 0, rows.length - 1);
    if (e.key === "Enter") { rows[at].click(); return; }
    ui.drillIndex = Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
    ui.drillMoved = true;
    rows.forEach((row, n) => row.classList.toggle("is-active", n === ui.drillIndex));
    rows[ui.drillIndex].scrollIntoView({ block: "nearest" });
    return;
  }
  if (k === "search" && e.key === "Enter" && e.shiftKey) { e.preventDefault(); pickHit("search", true); return; }
  // Tab leaves the suggestions closed behind it (the rows are arrow-only).
  if (k === "search" && e.key === "Tab" && ui.searchOn) { ui.searchOn = false; document.querySelector(".search-pop")?.remove(); return; }
  if (e.key === "Enter" && !e.shiftKey) {
    if (k === "composer") { e.preventDefault(); submitComposer(); }
    else if (k === "comment") { e.preventDefault(); submitComment(); }
    else if (k === "search") { e.preventDefault(); pickHit("search"); }
    else if (k === "sp-q") e.preventDefault();
    else if (k === "palette") { e.preventDefault(); pickHit("palette"); }
    else if (k === "add-list") { e.preventDefault(); ui.addingListText = t.value; submitAddList(); }
    else if (k === "sub-new") { e.preventDefault(); ui.subDraft = t.value; submitSub(); }
    else if (k === "inbox-new") { e.preventDefault(); ui.inboxDraft = t.value; submitInbox(); }
    else if (k === "np-name" || k === "np-prefix") { e.preventDefault(); saveForm(); }
    else if (k === "ptitle") { e.preventDefault(); finishProjectRename(t.value); }
    else if (k === "list-rename") { e.preventDefault(); finishListRename(t.dataset.id, t.value); }
    else if (k === "row-rename") { e.preventDefault(); finishItemRename(t.dataset.id, t.value, true); }
    else if (k === "gname") { e.preventDefault(); finishGroupRename(t.dataset.id, t.value); }
    else if (k === "gprefix") { e.preventDefault(); finishPrefixEdit(t.dataset.id, t.value); }
    else if (k === "project-settings-name") { e.preventDefault(); commitSettingsName(t.value); }
    else if (k === "side-rename") { e.preventDefault(); finishSideRename(t.dataset.id, t.value, true); }
    else if (k === "prow-name") { e.preventDefault(); finishRowRename(t.dataset.id, t.value, true); }
    else if (k === "attachment-rename") { e.preventDefault(); finishAttachmentRename(t.value, true); }
    else if (k === "view-rename") { e.preventDefault(); finishViewRename(t.dataset.id, t.value, true); }
    else if (k === "relation-q") { e.preventDefault(); document.querySelector('dialog.popover [data-act="add-relation"]')?.click(); }
  }
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && (k === "search" || k === "palette")) {
    e.preventDefault();
    const mode = k === "palette" ? "palette" : "search";
    const count = mode === "palette" ? paletteRows().length : searchHits(ui.search, mode).length;
    const key = mode === "palette" ? "paletteIndex" : "searchIndex";
    if (!count) return;
    ui[key] = Math.max(0, Math.min(count - 1, ui[key] + (e.key === "ArrowDown" ? 1 : -1)));
    render();
    document.querySelector(`${mode === "palette" ? ".palette-list" : ".search-scroll"} .hit.is-on`)?.scrollIntoView({ block: "nearest" });
  }
}
// The dropdown's Recent section: what was opened from it this session, newest first (kept in memory only).
function rememberHit(type, id) {
  ui.searchRecent = [{ type, id }, ...ui.searchRecent.filter((r) => !(r.type === type && r.id === id))].slice(0, 5);
}
function pickHit(mode, shift) {
  if (mode === "palette") { runPaletteRow(ui.paletteIndex); return; }
  const hits = searchHits(mode === "palette" ? ui.paletteQ : ui.search, mode);
  const idx = mode === "palette" ? ui.paletteIndex : ui.searchIndex;
  const hit = hits[Math.min(idx, hits.length - 1)];
  if (mode === "search" && (!hit || shift) && ui.search.trim()) { openSearchPage(ui.search.trim()); return; }
  if (!hit) return;
  rememberHit(hit.type, hit.id);
  ui.palette = false;
  ui.searchOn = false;
  ui.search = "";
  if (hit.type === "project") go({ screen: "project", projectId: hit.id, view: ui.lastView, itemId: null });
  else if (hit.type === "group") go({ screen: "groups", projectId: null, view: null, itemId: null });
  else openItem(hit.id);
}
function onEscape() {
  // In Project settings, Esc first puts back the name or description being typed; the next one closes the dialog.
  if (ui.projectSettings && ui.projectSettings.confirm) { ui.projectSettings.confirm = null; render(); return; }
  if (ui.projectSettings && !ui.confirm && !ui.menu) {
    const state = ui.projectSettings, project = projectById(state.id), field = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.keep : "";
    if (project && field === "project-settings-name" && state.name !== project.name) { state.name = project.name; render(); return; }
    if (project && field === "ps-desc" && state.desc !== (project.description || "")) { state.desc = project.description || ""; render(); return; }
  }
  // Inline renames end without saving; focus goes back to what was being renamed.
  if (ui.renamingSide) { finishSideRename(ui.renamingSide, null, true); return; }
  if (ui.renamingProjectRow) { finishRowRename(ui.renamingProjectRow, null, true); return; }
  if (ui.renamingGroup) { const id = ui.renamingGroup; ui.renamingGroup = null; autofocus = `edit-group-${id}`; render(); return; }
  if (ui.editingPrefix) { finishPrefixEdit(ui.editingPrefix, null); return; }
  if (ui.renamingView) { finishViewRename(ui.renamingView, null, false); return; }
  if (ui.menu && ui.menu.id === "filter" && ui.filterQ) { ui.filterQ = ""; render(); return; }
  if (ui.renamingItem) { finishItemRename(ui.renamingItem.id, null, true); return; }
  if (ui.confirm) { resolveConfirm(false); return; }
  if (ui.lightbox) { ui.lightbox = null; render(); return; }
  if (boardEscape()) return;
  if (ui.menu && ui.menu.view && ui.menu.view !== "main") { menuBack(); return; }
  if (ui.menu) { const key = ui.menu.id === "select" ? ui.menu.key : null; ui.menu = null; render(); if (key) document.querySelector(`select[data-keep="${CSS.escape(key)}"]`)?.focus(); return; }
  if (ui.actSearch) { ui.actSearch = false; ui.actQ = ""; autofocus = "activity-search-btn"; render(); return; }
  if (ui.subOpen && document.activeElement?.dataset?.keep === "sub-new") { ui.subOpen = false; ui.subDraft = ""; autofocus = "sub-add-btn"; render(); return; }
  if (ui.cardRow) { ui.cardRow = null; render(); return; }
  if (isMobile() && ui.drawer) { ui.drawer = false; render(); return; }
  if (ui.palette) { ui.palette = false; render(); return; }
  if (ui.help && ui.helpQ) { ui.helpQ = ""; render(); return; }
  if (ui.help) { ui.help = false; render(); return; }
  if (ui.form) { ui.form = null; render(); return; }
  if (ui.projectSettings) { ui.projectSettings = null; render(); return; }
  if (ui.portableImport) { ui.portableImport = null; render(); return; }
  if (ui.composer) { ui.composer = null; render(); return; }
  if (ui.capture && ui.route.screen === "inbox") { ui.capture = false; ui.captureTop = false; ui.inboxDraft = ""; render(); return; }
  if (ui.addingList) { ui.addingList = false; render(); return; }
  if (ui.renamingAttachment) { finishAttachmentRename(null, false); return; }
  if (ui.confirmAttachment) { autofocus = `attachment-menu-${ui.confirmAttachment}`; ui.confirmAttachment = null; render(); return; }
  if (ui.editingComment) { autofocus = `comment-edit-${ui.editingComment.id}`; ui.editingComment = null; render(); return; }
  if (ui.confirmComment) { autofocus = `comment-delete-${ui.confirmComment}`; ui.confirmComment = null; render(); return; }
  if (ui.editingDesc) { leaveDescEdit(); return; }
  if (ui.route.itemId) { closeItem(); return; }
  if (ui.selecting) { ui.selecting = false; ui.selectedIds = []; render(); return; }
  if (ui.searchOn) { ui.searchOn = false; ui.search = ""; render(); return; }
}
function moveFocus(dx, dy) {
  const cols = focusColumns().filter((c) => c.length);
  if (!cols.length) return;
  let c = 0;
  let r = 0;
  let found = false;
  for (let i = 0; i < cols.length; i++) {
    const j = cols[i].indexOf(ui.focusId);
    if (j >= 0) { c = i; r = j; found = true; break; }
  }
  if (!found) { ui.focusId = cols[0][0]; ui.wantsFocus = true; render(); return; }
  if (dy) {
    const nr = r + dy;
    if (nr >= 0 && nr < cols[c].length) { ui.focusId = cols[c][nr]; ui.wantsFocus = true; render(); }
  }
  if (dx) {
    let nc = c + dx;
    while (nc >= 0 && nc < cols.length && !cols[nc].length) nc += dx;
    if (nc >= 0 && nc < cols.length) { ui.focusId = cols[nc][Math.min(r, cols[nc].length - 1)]; ui.wantsFocus = true; render(); }
  }
}
function moveFocused(dx, dy) {
  if (!ui.focusId && document.activeElement && document.activeElement.dataset) ui.focusId = document.activeElement.dataset.focusItem || null;
  const item = itemById(ui.focusId);
  if (!item || item.parentId) return;
  moveItemBy(item, dx, dy);
}
// An item's place as shown: its list's visible top-level items (filters and Show completed apply), or its parent's subitems.
// `all`: every sibling, hidden ones too, in stored order.
function siblingsOf(item, all) {
  if (item.parentId) return subitems(item.parentId);
  const rows = topItems(item.listId).sort((a, b) => a.position - b.position);
  return all ? rows : rows.filter((s) => s === item || isVisible(s));
}
// Ctrl/Cmd+arrows and the item menu's Move up / Move down (the explicit alternative to dragging, also on touch):
// dy reorders the item among its siblings, dx moves a top-level item to the neighbouring list at the same place. One Undo each.
function moveItemBy(item, dx, dy) {
  if (!item || (!item.parentId && !item.listId) || (item.parentId && dx)) return;
  const lists = listsOf(item.projectId);
  const ci = lists.findIndex((l) => l.id === item.listId);
  if (dy) {
    // Steps past the neighbour that is shown; hidden siblings keep their places around it.
    const shown = siblingsOf(item), i = shown.indexOf(item), j = i + dy;
    if (i < 0 || j < 0 || j >= shown.length) return;
    const arr = siblingsOf(item, true).filter((s) => s !== item), at = arr.indexOf(shown[j]);
    arr.splice(dy > 0 ? at + 1 : at, 0, item);
    ui.wantsFocus = true;
    commit(() => arr.forEach((it, n) => { it.position = n; }), `Moved ${quote(item.title)}`, { quiet: true });
  }
  if (dx) {
    const ni = ci + dx;
    if (ni < 0 || ni >= lists.length) return;
    const dest = lists[ni];
    const arr = topItems(item.listId).slice().sort((a, b) => a.position - b.position);
    const index = Math.max(0, arr.findIndex((x) => x.id === item.id));
    const destItems = topItems(dest.id).filter((i) => i.id !== item.id).sort((a, b) => a.position - b.position);
    const before = destItems[Math.min(index, destItems.length - 1)];
    const beforeId = before && destItems.indexOf(before) >= index ? before.id : null;
    ui.wantsFocus = true;
    commit(() => relocate(item, dest.id, index >= destItems.length ? null : beforeId), `Moved ${quote(item.title)} to ${dest.name}`);
  }
}
// A, L, Shift+D and M on a focused List row open Assignees, Labels, Dates and Move to List at the row.
function onItemQuickKey(e) {
  if (ui.route.screen !== "project" || ui.route.itemId || ui.selecting || ui.chord) return false; // G then L is a view, not Labels
  const el = document.activeElement && document.activeElement.closest ? document.activeElement.closest("[data-focus-item]") : null;
  const item = el && el === document.activeElement ? itemById(el.dataset.focusItem) : null;
  if (!item || item.parentId || item.archived) return false;
  const card = el.classList.contains("td-card");
  const anchorMenu = (menu, field) => {
    // On a Board card the picker opens at the card's icon for that field (its details row opens first)
    if (card && field !== "list" && !el.querySelector(".td-card-details")) { ui.cardRow = item.id; render(); }
    const target = card ? document.querySelector(`.td-card[data-id="${CSS.escape(item.id)}"] .td-card-qa[data-field="${field}"]`) || document.querySelector(`.td-card[data-id="${CSS.escape(item.id)}"]`) : el;
    const onIcon = target && target.classList.contains("td-card-qa");
    toggleMenu({ dataset: { menuTrigger: menu, id: item.id, quick: "1", field, badge: onIcon ? "" : "1", card: card ? "1" : "" }, getBoundingClientRect: () => target.getBoundingClientRect(), closest: () => null });
  };
  // Shift+F10 or the menu key opens a focused card's ⋯ menu
  if (card && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
    e.preventDefault();
    toggleMenu({ dataset: { menuTrigger: "card", id: item.id, board: "1" }, getBoundingClientRect: () => el.querySelector(".td-card-more").getBoundingClientRect(), closest: () => null });
    return true;
  }
  if (e.altKey || e.shiftKey && e.key.toLowerCase() !== "d") return false;
  const k = e.key.toLowerCase();
  const map = { a: ["people", "assignees"], l: ["labels", "labels"], m: ["listquick", "list"], d: e.shiftKey ? ["due", "due"] : null };
  const hit = map[k];
  if (!hit) return false;
  e.preventDefault();
  anchorMenu(hit[0], hit[1]);
  return true;
}
function onKey(e) {
  if (onDatePickerKey(e)) return;
  const t = e.target;
  const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
  const meta = e.metaKey || e.ctrlKey;
  if (ui.menu && !typing && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
    const buttons = [...document.querySelectorAll("dialog.popover button:not([disabled])")];
    if (buttons.length) {
      e.preventDefault();
      // A menu opened by a pointer has no row highlighted yet (its first row holds focus without a mark): the first Down lands on the first row, the first Up on the last
      const byPointer = document.querySelector("dialog.popover[data-pointer]");
      const index = byPointer ? -1 : buttons.indexOf(document.activeElement);
      const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1
        : index < 0 ? (e.key === "ArrowDown" ? 0 : buttons.length - 1)
        : (index + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
      byPointer?.removeAttribute("data-pointer");
      buttons[next].focus();
    }
    return;
  }
  if (e.altKey && !meta && (e.key === "ArrowUp" || e.key === "ArrowDown") && t?.dataset?.sbKind) { e.preventDefault(); moveSidebarRow(t, e.key === "ArrowUp"); return; }
  if ((e.key === "Enter" || e.key === " ") && t?.matches?.("tr.td-table-row[data-act]") && !ui.menu) { e.preventDefault(); onAction(t.dataset.act, t, e); return; }
  if (ui.form && t?.matches?.('.td-pd-templaterow') && ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) {
    // One Tab stop; the arrow keys move and select, as a radio group does.
    e.preventDefault();
    const rows = [...document.querySelectorAll(".td-pd-templaterow")], i = rows.indexOf(t);
    const next = rows[(i + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1) + rows.length) % rows.length];
    onAction("pick-template", next, e);
    return;
  }
  if (ui.lightbox && !typing && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); stepLightbox(e.key === "ArrowRight" ? 1 : -1); return; }
  if (t?.dataset?.keep === "item-desc" && meta) {
    const format = { b: "bold", i: "italic", k: "link" }[e.key.toLowerCase()];
    if (format) { e.preventDefault(); formatMarkdown(t, format); return; }
    if (e.key === "Enter") { e.preventDefault(); finishDescEdit(true); return; }
  }
  if (t?.dataset?.keep === "comment-edit" && meta && e.key === "Enter") { e.preventDefault(); saveCommentEdit(); return; }
  if (meta && e.key.toLowerCase() === "k") {
    e.preventDefault();
    ui.palette = true;
    ui.paletteQ = "";
    ui.paletteIndex = 0;
    ui.menu = null;
    ui.help = false;
    autofocus = "palette";
    render();
    return;
  }
  if (settingsKey(e) || inboxKey(e)) return;
  if (e.key === "Escape") { e.preventDefault(); onEscape(); return; }
  if (typing) { onTypingKey(e, t); return; }
  if (ui.projectSettings || ui.portableImport) return;
  if ((meta && e.key.toLowerCase() === "z") || e.key.toLowerCase() === "z") {
    if (e.key.toLowerCase() === "z" && !meta && (ui.help || ui.palette || ui.confirm || ui.menu)) return;
    e.preventDefault();
    doUndo();
    return;
  }
  if (ui.help || ui.palette || ui.confirm || ui.menu) return;
  if (onCalendarKey(e)) return;
  if (!meta && onItemQuickKey(e)) return;
  const k = e.key.toLowerCase();
  if (meta && k === "a" && ui.route.screen === "project" && !ui.route.itemId) { e.preventDefault(); ui.selecting = true; ui.selectedIds = selectionIds(); render(); return; }
  if (ui.selecting && (k === "delete" || k === "backspace") && ui.selectedIds.length) { e.preventDefault(); applyBulk("delete"); return; }
  if (t.closest(".bulk-bar")) return;
  if (ui.chord === "g") {
    ui.chord = null;
    clearTimeout(ui.chordTimer);
    const map = { i: "inbox", p: "projects", g: "groups", a: "archive", s: "settings" };
    if (boardChord(k)) return;
    if (k === "arrowup" || k === "arrowdown") {
      e.preventDefault();
      const live = liveProjects(), at = live.findIndex((p) => p.id === ui.route.projectId);
      const target = live[at < 0 ? (k === "arrowdown" ? 0 : live.length - 1) : at + (k === "arrowdown" ? 1 : -1)];
      if (target) go({ screen: "project", projectId: target.id, view: ui.lastView, itemId: null });
      return;
    }
    if (k === "arrowleft" && ui.route.screen !== "project" && backTarget()) { e.preventDefault(); const back = backTarget(); go({ screen: "project", projectId: back.project.id, view: back.view || projectOpenView(back.project), itemId: null }); return; }
    if (calendarChord(k)) { e.preventDefault(); return; }
    if (map[k]) {
      go({ screen: map[k], projectId: null, view: null, itemId: null });
    }
    return;
  }
  if (onMapKey(e, k, meta)) return;
  if (meta && ["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
    e.preventDefault();
    // Grouped List view: Ctrl/Cmd+Shift+↑↓ moves the focused Item to the previous / next group that takes it; the Ctrl+arrow moves are off.
    if (listGrouped() && !ui.route.itemId) { if (e.shiftKey && (k === "arrowup" || k === "arrowdown")) moveFocusedGroup(k === "arrowdown" ? 1 : -1); return; }
    if (ui.route.screen === "project") moveFocused(k === "arrowright" ? 1 : k === "arrowleft" ? -1 : 0, k === "arrowdown" ? 1 : k === "arrowup" ? -1 : 0);
    return;
  }
  if (k === "arrowup" || k === "arrowdown" || k === "arrowleft" || k === "arrowright" || k === "j" || k === "k") {
    if (ui.route.screen !== "project" || ui.route.itemId) return;
    e.preventDefault();
    const dy = k === "arrowdown" || k === "j" ? 1 : k === "arrowup" || k === "k" ? -1 : 0;
    const dx = k === "arrowright" ? 1 : k === "arrowleft" ? -1 : 0;
    moveFocus(dx, dy);
    return;
  }
  if (e.key === "?" || (e.key === "/" && e.shiftKey)) { e.preventDefault(); ui.help = true; render(); return; }
  if (e.key === "/") { e.preventDefault(); ui.searchOn = true; autofocus = "search"; render(); return; }
  if (k === "n" && !meta) {
    e.preventDefault();
    if (e.shiftKey) { if (ui.route.screen === "project") onAction("start-add-list", { dataset: {} }); return; }
    if (ui.route.itemId) { ui.subOpen = true; autofocus = "subitem"; render(); return; }
    if (ui.route.screen === "inbox") { ui.capture = true; autofocus = "inbox"; render(); return; }
    if (ui.route.screen !== "project") return;
    const focused = ui.focusId && itemById(ui.focusId);
    if (listGrouped() && !ui.route.itemId) {
      // N opens the add field in the focused Item's group, else the first group with a +
      const here = document.activeElement && document.activeElement.closest ? document.activeElement.closest("[data-group-id]") : null;
      const mine = here && groupPreset(ui.group, here.dataset.groupId) ? here.dataset.groupId : null;
      const target = mine || (currentGroups().find((g) => groupPreset(ui.group, g.id)) || {}).id;
      if (target) onAction("group-add", { dataset: { group: target } });
      return;
    }
    const listId = focused && focused.listId && !focused.inbox ? focused.listId : (listsOf(ui.route.projectId)[0] || {}).id;
    if (!listId) { ui.addingList = true; autofocus = "add-list"; render(); return; }
    ui.composer = { listId, text: "", top: ui.route.view === "list" };
    autofocus = "composer";
    render();
    return;
  }
  if (k === "e") {
    // On a focused List view row E renames the title in place; anywhere else it opens the Item.
    const title = !ui.route.itemId && ui.route.screen === "project" && ui.route.view === "list" && t?.classList?.contains("td-list-row") ? t.querySelector('[data-act="rename-row"]') : null;
    const row = title && itemById(title.dataset.id);
    if (row) { e.preventDefault(); finishTextEdit(); ui.renamingItem = { id: row.id, text: row.title }; autofocus = "row-rename"; render(); return; }
    const item = targetItem(); if (item) openItem(item.id, true); return;
  }
  if (k === "d") { const item = targetItem(); if (item) commit(() => toggleDone(item), completionLabel(item, `${item.done ? "Opened" : "Completed"} ${quote(item.title)}`)); return; }
  if (k === "f" && ui.route.screen === "project") {
    e.preventDefault();
    const btn = document.querySelector('[data-menu-trigger="filter"]');
    if (btn) toggleMenu(btn);
    return;
  }
  if (k === "x") { ui.filters = []; render(); return; }
  if (k === "g" && !meta) { ui.chord = "g"; clearTimeout(ui.chordTimer); ui.chordTimer = setTimeout(() => { ui.chord = null; }, 900); return; }
  if ("01234".includes(e.key)) {
    const item = targetItem();
    if (!item) return;
    const value = e.key === "0" ? null : ["URGENT", "HIGH", "MEDIUM", "LOW"][Number(e.key) - 1];
    commit(() => { item.priority = value; log(item, value ? `set priority to ${PRIO_LABEL[value]}` : "cleared the priority"); }, value ? `Set priority to ${PRIO_LABEL[value]}` : "Cleared priority");
    return;
  }
  if ((e.key === "Backspace" || e.key === "Delete") && !ui.route.itemId && ui.focusId) {
    const item = itemById(ui.focusId);
    if (!item) return;
    e.preventDefault();
    commit(() => removeItem(item.id), `Deleted ${quote(item.title)}`);
  }
  if ((e.key === "Enter" || e.key === " ") && ui.focusId && !ui.route.itemId) {
    const el = document.activeElement;
    if (el && el.dataset && el.dataset.focusItem) { e.preventDefault(); openItem(ui.focusId); }
  }
}
// Drag and drop: native mouse drags and the touch layer share these, so a drop is the same single commit (one Undo) either way.
// ── Sidebar reordering (desktop drag and drop) ──
// Group headers, nav rows and project rows drag to a new place; groups and nav rows share one top-level order. A project lands only
// inside a group: between projects, or on a group header (top of an open group, end of a closed one) — never among the nav rows.
// The cues are the dragged row at 40% and a 1px ink line where it lands (a ringed header for a closed or empty group).
function sidebarLowerHalf(el, y) { const r = el.getBoundingClientRect(); return y > r.top + r.height / 2 ? 1 : 0; }
function sidebarProjectIds(groupId) { return (sidebarGroups().find((x) => x.g.id === groupId) || { projects: [] }).projects.map((p) => p.id); }
/** Paints the landing cue for a sidebar drag at (y) over `target` and records it in drag.sbIns; false when the point takes no drop. */
function sidebarDragCue(drag, target, y) {
  const aside = target.closest(".td-sidebar");
  drag.sbIns = null;
  if (!aside) return false;
  if (drag.kind === "sb-top") {
    const over = target.closest("[data-sb-top]");
    if (!over) return false;
    const ids = sidebarTopIds();
    const index = ids.indexOf(over.dataset.sbTop) + sidebarLowerHalf(over, y), from = ids.indexOf(drag.id);
    if (index === from || index === from + 1) return false;
    drag.sbIns = { index };
    const before = index < ids.length ? ids[index] : null, row = aside.querySelector(`[data-sb-top="${CSS.escape(before || ids[ids.length - 1])}"]`);
    row?.setAttribute("data-sb-insert", before ? "before" : "after");
    return true;
  }
  const head = target.closest("[data-sb-head]");
  const row = target.closest("[data-sb-pid]");
  const gid = head ? head.dataset.sbHead : row ? row.dataset.sbGid : null;
  if (!gid) return false;
  const ids = sidebarProjectIds(gid), from = ids.indexOf(drag.id);
  const open = !ui.sideClosed[gid];
  const index = head ? (open ? 0 : ids.length) : ids.indexOf(row.dataset.sbPid) + sidebarLowerHalf(row, y);
  if (from >= 0 && (index === from || index === from + 1)) return false;
  drag.sbIns = { gid, index };
  if (head && (!open || !ids.length)) head.setAttribute("data-sb-drop", "true");
  else {
    const rows = [...aside.querySelectorAll(`[data-sb-pid][data-sb-gid="${CSS.escape(gid)}"]`)];
    if (index < rows.length) rows[index].setAttribute("data-sb-insert", "before");
    else if (rows.length) rows[rows.length - 1].setAttribute("data-sb-insert", "after");
  }
  return true;
}
function dropSidebar(drag) {
  const ins = drag.sbIns;
  if (!ins) return;
  if (drag.kind === "sb-top") {
    const ids = sidebarTopIds(), from = ids.indexOf(drag.id);
    const next = ids.filter((x) => x !== drag.id);
    next.splice(ins.index > from ? ins.index - 1 : ins.index, 0, drag.id);
    reorderSidebar(next);
    autofocus = `sb-${drag.id}`;
    return;
  }
  const ids = sidebarProjectIds(ins.gid), from = ids.indexOf(drag.id);
  moveSidebarProject(drag.id, ins.gid, from >= 0 && ins.index > from ? ins.index - 1 : ins.index);
}
function reorderSidebar(top) {
  commit(() => { db.sidebarOrder = { ...db.sidebarOrder, top }; }, "Reordered the sidebar", { quiet: true });
}
/** A project moves to `index` (counted without it) in `groupId`: inside its own group only the order changes; into another group it is a real move. */
function moveSidebarProject(projectId, groupId, index, focus) {
  const project = projectById(projectId), to = groupById(groupId);
  if (!project || !to) return;
  const order = db.sidebarOrder;
  if (project.groupId === groupId) {
    autofocus = focus || `sb-${projectId}`;
    commit(() => { db.sidebarOrder = { ...order, projects: { ...order.projects, [groupId]: moveId(sidebarProjectIds(groupId), projectId, index) } }; }, "Reordered the sidebar", { quiet: true });
    return;
  }
  // Into another group: every Item of the project takes a new key from the destination group's counter, and Undo hands the old ones back.
  const from = project.groupId;
  let rekeyed = false;
  ui.sideClosed[groupId] = false;
  autofocus = focus || `sb-${projectId}`;
  commit(() => {
    const items = allRows("items").filter((i) => i.projectId === projectId).sort((a, b) => (a.num || 0) - (b.num || 0));
    project.groupId = groupId;
    if (items.length) {
      rekeyed = true;
      const nums = takeNums(groupId, items.length);
      items.forEach((i, n) => { i.num = nums[n]; });
    }
    db.sidebarOrder = { ...order, projects: { ...order.projects, [from]: sidebarProjectIds(from).filter((x) => x !== projectId), [groupId]: moveId(sidebarProjectIds(groupId).filter((x) => x !== projectId), projectId, index) } };
  }, () => `Moved ${quote(project.name)} to ${to.name}${rekeyed ? ` — its Item keys now start with ${to.prefix}` : ""}`);
}
/** Alt+↑ / Alt+↓ on a focused sidebar row: one place; a project at the edge of its group steps into the neighbouring group. */
function moveSidebarRow(el, up, focus) {
  const kind = el.dataset.sbKind, id = el.dataset.sbId;
  if (kind === "top") {
    const ids = sidebarTopIds(), i = ids.indexOf(id), j = i + (up ? -1 : 1);
    if (i < 0 || j < 0 || j >= ids.length) return;
    const next = ids.slice();
    next.splice(i, 1);
    next.splice(j, 0, id);
    autofocus = focus || `sb-${id}`;
    reorderSidebar(next);
    return;
  }
  const gid = el.dataset.sbGid, ids = sidebarProjectIds(gid), i = ids.indexOf(id);
  if (up ? i > 0 : i < ids.length - 1) { moveSidebarProject(id, gid, i + (up ? -1 : 1), focus); return; }
  const gids = sidebarTopIds().filter((x) => groupById(x));
  const next = gids[gids.indexOf(gid) + (up ? -1 : 1)];
  if (next) moveSidebarProject(id, next, up ? sidebarProjectIds(next).length : 0, focus);
}
// ── Settings › Appearance › Sidebar order: a row drags by its handle (pointer events on the grip, so a mouse, a pen and a finger all drag it) ──
// The dragged row (a Group with its Projects) dims to 40% and a 1px ink line shows where it lands (a Project's starts on its indent). A Group or page lands between the
// top-level rows, a Project only inside a Group; the commits are the sidebar's own (reorderSidebar / moveSidebarProject), so one Undo each.
let sboDrag = null;
function sboRows(list) { return [...list.children].map((li) => ({ li, kind: li.dataset.kind, id: li.dataset.sbId, gid: li.dataset.sbGid || "" })); }
function sboPlace(y) {
  const d = sboDrag;
  if (!d || !d.list.isConnected) return;
  const rows = sboRows(d.list), rects = rows.map((r) => r.li.getBoundingClientRect());
  if (!rows.length) return;
  const top0 = d.box.getBoundingClientRect().top + d.box.clientTop;
  const lineAt = (f) => (f < rects.length ? rects[f].top : rects[rects.length - 1].bottom) - top0;
  let k = rects.findIndex((r) => y < r.bottom);
  if (k < 0) k = rects.length - 1;
  const r = rows[k];
  let next = null;
  if (d.row.kind !== "project") {
    const topIds = sidebarTopIds(), tid = r.kind === "project" ? r.gid : r.id;
    const first = rows.findIndex((x) => x.kind !== "project" && x.id === tid);
    let end = first;
    while (end + 1 < rows.length && rows[end + 1].kind === "project") end++;
    const after = y > (rects[first].top + rects[end].bottom) / 2;
    const i = topIds.indexOf(tid) + (after ? 1 : 0), from = topIds.indexOf(d.row.id);
    if (i !== from && i !== from + 1) next = { index: i, y: lineAt(after ? end + 1 : first) };
  } else if (r.kind !== "nav") {
    const gid = r.kind === "group" ? r.id : r.gid;
    const head = rows.findIndex((x) => x.kind === "group" && x.id === gid);
    const i = r.kind === "group" ? 0 : k - head - 1 + (y > (rects[k].top + rects[k].bottom) / 2 ? 1 : 0);
    const from = sidebarProjectIds(gid).indexOf(d.row.id);
    if (!(from >= 0 && (i === from || i === from + 1))) next = { gid, index: i, y: lineAt(head + 1 + i), indent: true };
  }
  const a = d.landing;
  if ((!a && !next) || (a && next && a.y === next.y && a.index === next.index && a.gid === next.gid)) return;
  d.landing = next;
  d.line?.remove();
  d.line = null;
  if (!next) return;
  d.line = document.createElement("span");
  d.line.className = "td-sbo-line";
  if (next.indent) d.line.dataset.indent = "true";
  d.line.style.top = `${next.y - 1}px`;
  d.box.appendChild(d.line);
}
function sboScroller(el) {
  for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
  }
  return document.scrollingElement;
}
function sboEnd(commitDrop) {
  const d = sboDrag;
  if (!d) return;
  cancelAnimationFrame(d.raf);
  sboDrag = null;
  d.line?.remove();
  delete d.box.dataset.dragging;
  d.list.querySelectorAll("[data-drag-self]").forEach((n) => n.removeAttribute("data-drag-self"));
  const t = d.landing;
  if (!commitDrop || !t) return;
  const r = d.row;
  if (r.kind !== "project") {
    const ids = sidebarTopIds(), from = ids.indexOf(r.id), next = ids.filter((x) => x !== r.id);
    next.splice(t.index > from ? t.index - 1 : t.index, 0, r.id);
    reorderSidebar(next);
  } else {
    const ids = sidebarProjectIds(t.gid), from = ids.indexOf(r.id);
    moveSidebarProject(r.id, t.gid, from >= 0 && t.index > from ? t.index - 1 : t.index, "sbo-drop");
  }
  sboMoved(r.id, null, r.gid);
}
/** After a move made in the list: the row washes once, the focus stays on the arrow that moved it (the other once that reached an end), and the status line says where it went. */
function sboMoved(id, dir, gidBefore) {
  const li = [...document.querySelectorAll(".td-sbo-row")].find((n) => n.dataset.sbId === id && (n.dataset.kind === "project") === !!gidBefore);
  if (!li) return;
  li.dataset.moved = "true";
  if (dir) {
    const bs = li.querySelectorAll(".td-sbo-move"), b = bs[dir === "up" ? 0 : 1], o = bs[dir === "up" ? 1 : 0];
    (b.getAttribute("aria-disabled") !== "true" ? b : o).focus();
  }
  const name = li.querySelector(".td-sbo-name").textContent, how = dir ? ` ${dir}` : "", gid = li.dataset.sbGid;
  let msg;
  if (!gid) { const ids = sidebarTopIds(); msg = `${name} moved${how}. ${ids.indexOf(id) + 1} of ${ids.length}.`; }
  else if (gid !== gidBefore) msg = `${name} moved to ${(groupById(gid) || {}).name}.`;
  else { const ids = sidebarProjectIds(gid); msg = `${name} moved${how}. ${ids.indexOf(id) + 1} of ${ids.length} in ${(groupById(gid) || {}).name}.`; }
  const say = document.querySelector(".td-sbo > [role='status']");
  if (say) say.textContent = msg;
}
document.addEventListener("pointerdown", (e) => {
  const grip = e.target.closest?.(".td-sbo-grip");
  const li = grip && grip.closest(".td-sbo-row"), box = grip && grip.closest(".td-sbo");
  if (!li || !box || e.button || sboDrag) return;
  e.preventDefault();
  try { grip.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
  const list = box.querySelector(".td-sbo-list"), row = { kind: li.dataset.kind, id: li.dataset.sbId, gid: li.dataset.sbGid || "" };
  const d = { row, box, list, y: e.clientY, pointer: e.pointerId, raf: 0, scroller: sboScroller(box), landing: null, line: null };
  // The page scrolls under the pointer near its edges; the loop re-places the line as it goes
  const tick = () => {
    if (sboDrag !== d || !box.isConnected) return;
    const s = d.scroller, b = s === document.scrollingElement ? { top: 0, bottom: innerHeight } : s.getBoundingClientRect();
    const v = d.y < b.top + 40 ? -8 : d.y > b.bottom - 40 ? 8 : 0;
    if (v) { s.scrollTop += v; sboPlace(d.y); }
    d.raf = requestAnimationFrame(tick);
  };
  sboDrag = d;
  d.raf = requestAnimationFrame(tick);
  box.dataset.dragging = "true";
  li.dataset.dragSelf = "true";
  if (row.kind === "group") list.querySelectorAll(".td-sbo-row").forEach((n) => { if (n.dataset.kind === "project" && n.dataset.sbGid === row.id) n.dataset.dragSelf = "true"; });
}, true);
document.addEventListener("pointermove", (e) => { if (sboDrag && e.pointerId === sboDrag.pointer) { sboDrag.y = e.clientY; sboPlace(e.clientY); } }, true);
document.addEventListener("pointerup", (e) => { if (sboDrag && e.pointerId === sboDrag.pointer) sboEnd(true); }, true);
document.addEventListener("pointercancel", (e) => { if (sboDrag && e.pointerId === sboDrag.pointer) sboEnd(false); }, true);
document.addEventListener("lostpointercapture", (e) => { if (sboDrag && e.pointerId === sboDrag.pointer) sboEnd(false); }, true);
// Minimal underlines the Project rename field under the typed text: --td-title-line = text width, floored at 24px, capped at the field.
let titleMeasure = null;
function sizeTitleLine(input) {
  titleMeasure ??= document.createElement("canvas").getContext("2d");
  if (!titleMeasure) return;
  const cs = getComputedStyle(input);
  titleMeasure.font = cs.font;
  if ("letterSpacing" in titleMeasure) titleMeasure.letterSpacing = cs.letterSpacing;
  const w = Math.ceil(titleMeasure.measureText(input.value).width) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  input.style.setProperty("--td-title-line", `${Math.min(Math.max(w, 24), input.clientWidth)}px`);
}
function startDrag(el) {
  (el.dataset.dragKind === "list" ? el.closest(".td-list-column") || el : el).classList.add("is-dragging");
  const fromGroup = el.closest("[data-group-id]");
  ui.drag = { id: el.dataset.dragId, kind: el.dataset.dragKind || "item", grabbedDate: calendarGrabbedDate(el), fromGroup: fromGroup ? fromGroup.dataset.groupId : null };
  // A project dragged over the sidebar has no landing place among the nav rows: they dim.
  if (ui.drag.kind === "sb-project") document.querySelector(".td-sidebar")?.setAttribute("data-sb-dragging", "project");
  if (ui.drag.kind === "item") document.querySelector(".td-sidebar")?.setAttribute("data-item-dragging", "true");
}
function clearDropCues() {
  document.querySelectorAll("[data-sb-insert], [data-sb-drop]").forEach((n) => { n.removeAttribute("data-sb-insert"); n.removeAttribute("data-sb-drop"); });
  document.querySelectorAll(".is-drop, .is-drop-target").forEach((n) => n.classList.remove("is-drop", "is-drop-target"));
  document.querySelectorAll("[data-drop]").forEach((n) => n.removeAttribute("data-drop"));
  document.querySelectorAll(".td-list-section-dropnote").forEach((n) => n.remove());
}
function endDrag(suppress) {
  ui.drag = null;
  document.querySelector(".td-sidebar")?.removeAttribute("data-sb-dragging");
  document.querySelector(".td-sidebar")?.removeAttribute("data-item-dragging");
  document.querySelectorAll(".is-dragging").forEach((n) => n.classList.remove("is-dragging"));
  clearDropCues();
  hideLine();
  ui.suppressClick = true;
  setTimeout(() => { ui.suppressClick = false; }, suppress);
}
// Paints the cue for a point and records where a drop would land; false when the point is not a drop target.
function dragCue(drag, target, x, y) {
  clearDropCues();
  drag.refusal = null;
  if (!target) { hideLine(); return false; }
  if (drag.kind === "sb-top" || drag.kind === "sb-project") { hideLine(); return sidebarDragCue(drag, target, y); }
  if (drag.kind === "list") return listDragCue(drag, x);
  if (drag.kind === "sub") {
    drag.into = null;
    const into = target.closest(".td-list-row:not(.is-sub)[data-drag-kind='item']");
    if (into && !target.closest("[data-sub-id]") && into.dataset.id !== (itemById(drag.id) || {}).parentId && ui.route.view === "list") {
      into.classList.add("is-drop");
      drag.into = into.dataset.id;
      hideLine();
      return true;
    }
    const row = target.closest("[data-sub-id]");
    if (!row || row.dataset.subParent !== (itemById(drag.id) || {}).parentId) { hideLine(); return false; }
    // The slot is above the first sibling whose middle is below the point; past the last one it is the end.
    const rows = [...row.parentElement.querySelectorAll("[data-sub-id]")].filter((r) => r.dataset.subParent === row.dataset.subParent && r.dataset.subId !== drag.id);
    const beforeEl = rows.find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; }) || null;
    drag.before = beforeEl ? beforeEl.dataset.subId : null;
    placeLine(beforeEl ? row.parentElement : rows.at(-1) || row, beforeEl);
    return true;
  }
  const projectEl = target.closest("[data-drop-project]");
  if (projectEl) { projectEl.classList.add("is-drop"); hideLine(); return true; }
  if (calendarDragCue(drag, target, x)) return true;
  const group = listGrouped() ? target.closest("[data-group-id]") : null;
  if (group) return groupCue(drag, group);
  const col = target.closest("[data-drop-list]");
  if (!col) { hideLine(); return false; }
  col.classList.add("is-drop-target");
  const cards = [...col.querySelectorAll("[data-drag-kind='item']")].filter((c) => c.dataset.dragId !== drag.id);
  let beforeEl = null;
  for (const c of cards) {
    const r = c.getBoundingClientRect();
    if (y < r.top + r.height / 2) { beforeEl = c; break; }
  }
  drag.before = beforeEl ? beforeEl.dataset.dragId : null;
  drag.listId = col.dataset.dropList;
  placeLine(col, beforeEl);
  return true;
}
// Grouped List view: the group under the pointer takes the row (the accept ring) or refuses it with a reason (not-allowed, the reason in
// the header, said again in the toast when the drag ends there); the same group or a silent refusal is no drop target.
function groupCue(drag, section) {
  hideLine();
  const item = drag.kind === "item" ? itemById(drag.id) : null;
  const r = item ? groupDrop(ui.group, item, drag.fromGroup, section.dataset.groupId) : { ok: false, reason: null };
  if (r.ok) { section.setAttribute("data-drop", "accept"); return true; }
  if (r.reason) {
    section.setAttribute("data-drop", "refuse");
    drag.refusal = r.reason;
    const name = section.querySelector(".list-section-head > .td-list-name");
    if (name) name.insertAdjacentHTML("afterend", `<span class="td-list-section-dropnote">${icon("ban", 14)}<span>${esc(r.reason)}</span></span>`);
  }
  return false;
}
/** A Subitem dropped on another Item's row moves under it: one Undo, toast "Moved “…” under MP-103". */
function moveSubitemUnder(sub, parent) {
  if (!sub || !parent || parent.parentId || !sub.parentId || parent.id === sub.parentId) return;
  const from = sub.parentId;
  commit(() => {
    sub.parentId = parent.id;
    sub.listId = parent.listId;
    sub.projectId = parent.projectId;
    sub.position = 9999;
    subitems(parent.id).forEach((s, n) => { s.position = n; });
    subitems(from).forEach((s, n) => { s.position = n; });
    log(sub, `moved this Subitem under ${itemKey(parent)}`);
  }, `Moved ${quote(sub.title)} under ${itemKey(parent)}`);
}
function dropDrag(drag, target, x) {
  if (!target) return;
  if (drag.kind === "sb-top" || drag.kind === "sb-project") { dropSidebar(drag); return; }
  if (drag.kind === "list") {
    const t = listDropTarget(drag, x), list = listById(drag.id);
    if (t && list) reorderVisibleLists(list.projectId, t.order, `Moved ${quote(list.name)}`);
    return;
  }
  if (drag.kind === "sub") {
    const item = itemById(drag.id);
    if (!item) return;
    if (drag.into) { moveSubitemUnder(item, itemById(drag.into)); return; }
    const sibs = subitems(item.parentId).filter((s) => s.id !== item.id);
    const before = drag.before ? sibs.findIndex((s) => s.id === drag.before) : sibs.length;
    if (before < 0) return;
    sibs.splice(before, 0, item);
    commit(() => sibs.forEach((s, n) => { s.position = n; }), `Reordered ${quote(item.title)}`, { quiet: true });
    return;
  }
  const projectEl = target.closest("[data-drop-project]");
  if (projectEl) {
    const list = defaultList(projectEl.dataset.dropProject);
    const project = projectById(projectEl.dataset.dropProject);
    const item = itemById(drag.id);
    if (!item || !project) return;
    if (!list) { showToast(`${project.name} has no lists`); render(); return; }
    commit(() => relocate(item, list.id, null), `Filed ${quote(item.title)} to ${project.name}`);
    return;
  }
  if (calendarDrop(drag, target, x)) return;
  const group = listGrouped() ? target.closest("[data-group-id]") : null;
  if (group) {
    const to = group.dataset.groupId, moving = itemById(drag.id);
    const r = moving ? groupDrop(ui.group, moving, drag.fromGroup, to) : null;
    if (r && r.ok) moveToGroup(drag.id, drag.fromGroup, to);
    else if (r && r.reason) refuseGroupMove(r.reason, drag.id);
    return;
  }
  const col = target.closest("[data-drop-list]");
  if (!col) return;
  const item = itemById(drag.id);
  const list = listById(col.dataset.dropList);
  if (!item || !list) return;
  const changed = item.listId !== list.id || item.inbox;
  if (!changed && ui.sort.key !== "manual") ui.sort = { key: "manual", dir: "asc" };
  commit(() => relocate(item, list.id, drag.before || null), changed ? `Moved ${quote(item.title)} to ${list.name}` : `Moved ${quote(item.title)}`, { quiet: !changed });
  ui.focusId = item.id;
}
// Touch drag beside native drag-and-drop, which never starts from a finger. A long-press (350ms within
// 8px) lifts a raised copy that follows the finger while the source dims; edge zones auto-scroll the nearest scroller; release
// drops through dragCue/dropDrag like a mouse drag. Moving more than 8px first is a scroll and drops the press.
const TOUCH_DRAG = { delay: 350, slop: 8, edge: 40, speed: 14 };
const TOUCH_IGNORE = 'button, input, textarea, select, label, a[href], [contenteditable="true"], [role^="menu"], [data-popover]';
function bindTouchDrag() {
  let raf = 0;
  const edges = {};
  const ramp = (v) => Math.min(TOUCH_DRAG.speed, Math.max(2, Math.ceil((v / TOUCH_DRAG.edge) * TOUCH_DRAG.speed)));
  const scrollers = (el) => {
    const out = [];
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const sx = /(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 1;
      const sy = /(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1;
      if (sx || sy) out.push({ n, sx, sy });
    }
    return out;
  };
  const edge = (k, style) => {
    let e = edges[k];
    if (!style) { if (e) e.style.display = "none"; return; }
    if (!e) { e = edges[k] = document.createElement("div"); e.className = "td-touch-drag-edge"; e.setAttribute("aria-hidden", "true"); document.body.appendChild(e); }
    Object.assign(e.style, { display: "block" }, style);
  };
  const cancelPress = () => {
    if (!touchPress) return;
    clearTimeout(touchPress.timer);
    touchPress.el.classList.remove("is-touch-press");
    touchPress = null;
  };
  const update = () => {
    const d = touchDrag;
    d.ghost.style.transform = `translate(${d.x - d.ox}px, ${d.y - d.oy}px)`;
    d.target = document.elementFromPoint(d.x, d.y);
    if (ui.drag) dragCue(ui.drag, d.target, d.x, d.y);
  };
  const step = () => {
    const d = touchDrag;
    if (!d) return;
    let moved = false, ex = null, ey = null;
    for (const sc of scrollers(d.target || d.el)) {
      const r = sc.n.getBoundingClientRect();
      if (sc.sx && !ex) {
        const v = d.x < r.left + TOUCH_DRAG.edge && sc.n.scrollLeft > 0 ? -ramp(r.left + TOUCH_DRAG.edge - d.x)
          : d.x > r.right - TOUCH_DRAG.edge && sc.n.scrollLeft < sc.n.scrollWidth - sc.n.clientWidth - 1 ? ramp(d.x - (r.right - TOUCH_DRAG.edge)) : 0;
        if (v) { sc.n.scrollLeft += v; moved = true; ex = { top: `${r.top}px`, height: `${r.height}px`, width: "3px", left: `${v < 0 ? r.left : r.right - 3}px` }; }
      }
      if (sc.sy && !ey) {
        const v = d.y < r.top + TOUCH_DRAG.edge && sc.n.scrollTop > 0 ? -ramp(r.top + TOUCH_DRAG.edge - d.y)
          : d.y > r.bottom - TOUCH_DRAG.edge && sc.n.scrollTop < sc.n.scrollHeight - sc.n.clientHeight - 1 ? ramp(d.y - (r.bottom - TOUCH_DRAG.edge)) : 0;
        if (v) { sc.n.scrollTop += v; moved = true; ey = { left: `${r.left}px`, width: `${r.width}px`, height: "3px", top: `${v < 0 ? r.top : r.bottom - 3}px` }; }
      }
    }
    edge("x", ex);
    edge("y", ey);
    if (moved) update();
    raf = requestAnimationFrame(step);
  };
  const lift = () => {
    const p = touchPress;
    touchPress = null;
    p.el.classList.remove("is-touch-press");
    if (!p.el.isConnected || p.el.getAttribute("draggable") !== "true") return;
    const r = p.el.getBoundingClientRect();
    const ghost = p.el.cloneNode(true);
    ghost.classList.add("td-touch-drag-ghost");
    ghost.classList.remove("is-kb", "is-dragging");
    ["id", "data-id", "data-drag-id", "data-focus-item", "data-act", "data-selected", "tabindex"].forEach((a) => ghost.removeAttribute(a));
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    Object.assign(ghost.style, { position: "fixed", top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0", pointerEvents: "none", boxSizing: "border-box" });
    document.body.appendChild(ghost);
    startDrag(p.el);
    touchDrag = { id: p.id, el: p.el, ox: p.x, oy: p.y, x: p.x, y: p.y, ghost, target: null };
    document.documentElement.classList.add("td-touch-drag-active");
    try { navigator.vibrate?.(8); } catch { /* no haptics */ }
    update();
    raf = requestAnimationFrame(step);
  };
  const finish = (drop) => {
    const d = touchDrag, drag = ui.drag;
    touchDrag = null;
    cancelAnimationFrame(raf);
    edge("x", null);
    edge("y", null);
    d.ghost.remove();
    document.documentElement.classList.remove("td-touch-drag-active");
    endDrag(400);
    if (drop && drag) dropDrag(drag, document.elementFromPoint(d.x, d.y), d.x);
  };
  document.addEventListener("pointerdown", (e) => {
    lastPointerType = e.pointerType;
    if (e.pointerType === "mouse" || e.button !== 0 || touchPress || touchDrag) return;
    const el = e.target.closest?.("[data-drag-id]");
    if (!el || el.getAttribute("draggable") !== "true" || el.dataset.dragKind === "list") return;
    for (let n = e.target; n && n !== el; n = n.parentElement) if (n.matches(TOUCH_IGNORE)) return;
    el.classList.add("is-touch-press");
    touchPress = { el, id: e.pointerId, x: e.clientX, y: e.clientY, timer: setTimeout(lift, TOUCH_DRAG.delay) };
  }, true);
  document.addEventListener("pointermove", (e) => {
    if (touchPress && e.pointerId === touchPress.id) {
      if (Math.hypot(e.clientX - touchPress.x, e.clientY - touchPress.y) > TOUCH_DRAG.slop) cancelPress();
      return;
    }
    if (!touchDrag || e.pointerId !== touchDrag.id) return;
    e.preventDefault();
    touchDrag.x = e.clientX;
    touchDrag.y = e.clientY;
    update();
  }, true);
  const onUp = (e) => {
    if (touchPress && e.pointerId === touchPress.id) { cancelPress(); return; }
    if (!touchDrag || e.pointerId !== touchDrag.id) return;
    e.preventDefault();
    finish(e.type === "pointerup");
  };
  document.addEventListener("pointerup", onUp, true);
  document.addEventListener("pointercancel", onUp, true);
  // Once lifted, the finger drags instead of scrolling the page; no callout or menu while pressing.
  document.addEventListener("touchmove", (e) => { if (touchDrag) e.preventDefault(); }, { passive: false, capture: true });
  document.addEventListener("contextmenu", (e) => { if (touchPress || touchDrag) e.preventDefault(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && touchDrag) { e.stopPropagation(); e.preventDefault(); finish(false); } }, true);
}
function hideLine() {
  const line = document.getElementById("drop-line");
  if (line) line.remove();
  const bar = document.getElementById("list-drop-line");
  if (bar) bar.remove();
  document.querySelectorAll(".td-drop-slot").forEach((n) => n.remove());
}
function placeLine(col, beforeEl) {
  // A Board column opens a slot for the card (a 1px ink line with 5px of room on either side, the cards after it moving down)
  const stack = col.classList.contains("td-list-column") ? col.querySelector(".td-list-cards") : null;
  if (stack) {
    const old = document.getElementById("drop-line");
    if (old) old.remove();
    let slot = document.querySelector(".td-drop-slot");
    if (slot && slot.parentNode !== stack) { slot.remove(); slot = null; }
    if (!slot) { slot = document.createElement("div"); slot.className = "td-drop-slot"; slot.setAttribute("aria-hidden", "true"); }
    if (beforeEl) { if (slot.nextSibling !== beforeEl) stack.insertBefore(slot, beforeEl); } else if (stack.lastChild !== slot) stack.appendChild(slot);
    return;
  }
  let line = document.getElementById("drop-line");
  if (!line) { line = document.createElement("div"); line.id = "drop-line"; document.body.appendChild(line); }
  const cards = col.querySelector(".td-list-cards") || col;
  const host = beforeEl || cards;
  const r = host.getBoundingClientRect();
  line.style.top = `${beforeEl ? r.top - 1 : r.bottom + 2}px`;
  line.style.left = `${r.left}px`;
  line.style.width = `${r.width}px`;
}
// A tap, click or Enter/Space on a hinted control hides its hint until the pointer leaves and focus moves on.
// Focus that lands without Tab or arrow navigation (a menu handing focus back) counts as a press too.
function tipOf(target) { return target instanceof Element ? target.closest("[data-tip]") : null; }
function pressTip(el) {
  document.querySelectorAll("[data-tip-pressed]").forEach((other) => { if (other !== el) other.removeAttribute("data-tip-pressed"); });
  pressedTip = el ? focusSelector(el) : null;
  tipLeft = false;
  if (el) el.setAttribute("data-tip-pressed", "");
}
function releaseTip(el) {
  el.removeAttribute("data-tip-pressed");
  if (pressedTip && el.matches(pressedTip)) pressedTip = null;
}
// Settings › Suggest shortcuts: after a pointer action a key could have done, or when the pointer rests on
// an item, one quiet pill bottom-right names the key. Never while typing; any key press dismisses it; it goes after 6s; each
// situation shows at most 3 times (turning the setting back on starts over). The keys are the ones bound here (see ? › Keyboard shortcuts).
const SHORTCUT_HINTS = {
  item: [["Enter", "open"], ["E", "rename"], ["D", "done"], ["Delete", "delete"]],
  "add-item": [["N", "adds an item to the list you're in"]],
  "add-list": [["Shift N", "adds another list"]],
  /** Keyboard focus on an item: its keys while focus stays there (no budget, no timer). */
  "item-focus": [["Enter", "open"], ["E", "rename"], ["D", "done"], ["?", "all shortcuts"]],
  filter: [["F", "opens the filter menu"]],
  sort: [["O", "opens the sort menu"]],
  "clear-filters": [["X", "clears all filters"]],
  "move-item": [[`${MOD} ← →`, "moves the focused item to the next list"]],
};
const HINT_ACTS = { "composer-open": "add-item", "section-add": "add-item", "group-add": "add-item", "start-add-list": "add-list", "clear-filters": "clear-filters" };
let hintTimer = null;
let hoverHintTimer = null;
function isTypingIn(el) { return !!el && (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable); }
function hideHint() {
  clearTimeout(hintTimer);
  document.getElementById("shortcut-hint")?.remove();
}
function showHint(id) {
  if (!prefs.suggestShortcuts || !SHORTCUT_HINTS[id] || isTypingIn(document.activeElement)) return;
  const seen = prefs.hintsSeen[id] || 0;
  if (seen >= 3) return;
  prefs.hintsSeen = { ...prefs.hintsSeen, [id]: seen + 1 };
  try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  hideHint();
  const el = document.createElement("div");
  el.id = "shortcut-hint";
  el.className = "td-hint";
  el.dataset.hint = id;
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = SHORTCUT_HINTS[id].map(([keys, label]) => `<span class="td-hint-part"><span class="kbd">${esc(keys)}</span> ${esc(label)}</span>`).join('<span class="td-hint-dot">·</span>');
  document.body.appendChild(el);
  hintTimer = setTimeout(hideHint, 6000);
}
// The situation a pointer click on this control is, if a key could have done it.
function hintForClick(el) {
  if (!el) return null;
  if (el.dataset.menuTrigger === "filter") return "filter";
  if (el.dataset.menuTrigger === "sort") return "sort";
  if (el.dataset.act === "set-view") return `view-${el.dataset.view}`;
  return HINT_ACTS[el.dataset.act] || null;
}
// The focused item's keys stay for as long as keyboard focus is on an item (:focus-visible: a click's focus doesn't count).
function keyboardFocusedItem(t) {
  const el = t && t.closest ? t.closest("[data-focus-item]") : null;
  return el && el.matches(":focus-visible") ? el : null;
}
function showFocusHint() {
  if (!prefs.suggestShortcuts) return;
  clearTimeout(hintTimer);
  if (document.getElementById("shortcut-hint")?.dataset.hint === "item-focus") return;
  hideHint();
  const el = document.createElement("div");
  el.id = "shortcut-hint";
  el.className = "td-hint";
  el.dataset.hint = "item-focus";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = SHORTCUT_HINTS["item-focus"].map(([keys, label]) => `<span class="td-hint-part"><span class="kbd">${esc(keys)}</span> ${esc(label)}</span>`).join('<span class="td-hint-dot">·</span>');
  document.body.appendChild(el);
}
function bindShortcutHints() {
  document.addEventListener("keydown", (e) => {
    if (/^(Shift|Control|Meta|Alt)$/.test(e.key)) return;
    clearTimeout(hoverHintTimer);
    if (keyboardFocusedItem(document.activeElement) && document.getElementById("shortcut-hint")?.dataset.hint === "item-focus") return;
    hideHint();
  }, true);
  document.addEventListener("focusin", (e) => { if (keyboardFocusedItem(e.target)) { clearTimeout(hoverHintTimer); showFocusHint(); } });
  document.addEventListener("focusout", (e) => {
    if (document.getElementById("shortcut-hint")?.dataset.hint === "item-focus" && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("[data-focus-item]"))) hideHint();
  });
  document.addEventListener("click", (e) => {
    if (e.detail) showHint(hintForClick(e.target.closest?.("[data-menu-trigger], [data-act]")));
  }, true);
  document.addEventListener("mouseover", (e) => {
    const el = e.target.closest?.("[data-drag-kind='item']");
    if (!el || !prefs.suggestShortcuts) return;
    clearTimeout(hoverHintTimer);
    hoverHintTimer = setTimeout(() => showHint("item"), 900);
  });
  document.addEventListener("mouseout", (e) => {
    const el = e.target.closest?.("[data-drag-kind='item']");
    if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) clearTimeout(hoverHintTimer);
  });
}
function bindTipDismiss() {
  document.addEventListener("pointerdown", (e) => { tipNav = false; pressTip(tipOf(e.target)); }, true);
  document.addEventListener("keydown", (e) => {
    tipNav = e.key === "Tab" || e.key.startsWith("Arrow");
    if (e.key === "Enter" || e.key === " ") { const el = tipOf(e.target); if (el) pressTip(el); }
  }, true);
  document.addEventListener("focusin", (e) => { const el = tipOf(e.target); if (el && !tipNav) pressTip(el); }, true);
  document.addEventListener("focusout", (e) => {
    const el = tipOf(e.target);
    if (!painting && el && !el.contains(e.relatedTarget) && !el.matches(":hover")) releaseTip(el);
  }, true);
  // Leaving while the control keeps focus: re-entering shows the hint again. (A re-render under a still pointer is no re-entry.)
  document.addEventListener("pointerover", (e) => {
    const el = tipOf(e.target);
    if (e.pointerType !== "touch" && tipLeft && el?.hasAttribute("data-tip-pressed") && !el.contains(e.relatedTarget)) releaseTip(el);
  }, true);
  document.addEventListener("pointerout", (e) => {
    const el = tipOf(e.target);
    if (e.pointerType === "touch" || !el || el.contains(e.relatedTarget)) return;
    if (el.contains(document.activeElement)) tipLeft = el.hasAttribute("data-tip-pressed");
    else releaseTip(el);
  }, true);
}
function bind() {
  bindTipDismiss();
  document.addEventListener("click", (e) => {
    if (ui.suppressClick) { ui.suppressClick = false; return; }
    if (e.target.matches("dialog.td-sidebar-sheet")) {
      const r = e.target.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { ui.drawer = false; render(); return; }
    }
    if (e.target.matches("dialog.popover")) {
      const r = e.target.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        const under = boardIconUnder(e);
        ui.menu = null;
        if (under) { toggleMenu(under); return; }
        render(); return;
      }
    }
    if (e.target.closest("a.td-title-link")) return;
    // A board card's details row stays open after a quick pick until a click lands elsewhere than its row and the pickers.
    const rowCleared = !!ui.cardRow && !e.target.closest(".td-card-details, [data-popover]");
    if (rowCleared) ui.cardRow = null;
    const trigger = e.target.closest("[data-menu-trigger]");
    if (trigger) { toggleMenu(trigger); return; }
    if (e.target.closest(".td-card-details")) return;
    let closed = rowCleared;
    if (ui.menu && !e.target.closest("[data-popover]") && !(ui.menu.id === "select" && e.target.closest("select[data-keep]"))) { ui.menu = null; closed = true; }
    if (ui.searchOn && !e.target.closest(".td-topnav-search")) { ui.searchOn = false; closed = true; }
    if (ui.composer && !e.target.closest(".composer") && !e.target.closest('[data-act="composer-open"], [data-act="section-add"], [data-act="group-add"]')) { ui.composer = null; closed = true; }
    if (ui.capture && !ui.inboxDraft && !e.target.closest("[data-inbox-form], [data-act=\"inbox-add-open\"], [data-act=\"inbox-add-top\"]")) { ui.capture = false; ui.captureTop = false; closed = true; }
    const act = e.target.closest("[data-act]");
    if (!act) { if (closed) render(); return; }
    if (act.dataset.act === "close-overlay" && e.target.closest(".td-modal") && !e.target.closest(".td-modal-corner [data-act='close-overlay']")) return;
    if (act.dataset.act === "close-help" && e.target.closest(".help") && !e.target.closest(".help [data-act='close-help']")) return;
    if (act.dataset.act === "confirm-no" && e.target.closest(".confirm") && !e.target.closest(".confirm [data-act='confirm-no']")) return;
    if (act.dataset.act === "close-palette" && e.target.closest(".palette")) return;
    if (act.dataset.act === "open-item" && e.target.closest('[data-keep="row-rename"]')) return;
    if (act.dataset.act === "edit-desc" && e.target.closest("a")) return;
    if ((act.dataset.act === "rename-row" || act.dataset.act === "open-item") && e.target.closest("a.td-title-link")) return;
    if (act.dataset.act === "close-lightbox" && act !== e.target && !e.target.closest('button[data-act="close-lightbox"]')) return;
    if (act.dataset.act === "cancel-form" && e.target.closest("[data-form]") && !e.target.closest('button[data-act="cancel-form"]')) return;
    if (act.dataset.act === "close-project-settings" && e.target.closest("[data-project-settings]") && !e.target.closest('button[data-act="close-project-settings"]')) return;
    if (act.dataset.act === "close-import" && e.target.closest("[data-portable-import]") && !e.target.closest('button[data-act="close-import"]')) return;
    onAction(act.dataset.act, act, e);
  });
  document.addEventListener("input", (e) => {
    const el = e.target;
    const k = el.dataset ? el.dataset.keep : "";
    if (!k) return;
    if (k === "ptitle") sizeTitleLine(el);
    if (settingsInput(el, k)) return;
    if (k === "portable-text" && ui.portableImport) { ui.portableImport.text = el.value; return; }
    if (k === "portable-name" && ui.portableImport) { ui.portableImport.name = el.value; return; }
    if (k === "view-name") { ui.viewName = el.value; const save = el.form && el.form.querySelector('[type="submit"]'); if (save) save.disabled = !el.value.trim(); return; }
    if (k === "view-shared") { ui.viewShared = el.checked; return; }
    if (k === "project-settings-name" && ui.projectSettings) { ui.projectSettings.name = el.value; return; }
    if (k === "ps-desc" && ui.projectSettings) { const state = ui.projectSettings, was = state.desc !== ((projectById(state.id) || {}).description || ""); state.desc = el.value; if (was !== (state.desc !== ((projectById(state.id) || {}).description || ""))) render(); return; }
    if (k === "item-title" || k === "item-desc") {
      const item = itemById(el.dataset.id);
      if (item) editItemText(item, k === "item-title" ? "title" : "description", el.value);
      autosizeTextarea(el);
      return;
    }
    if (k === "comment") { ui.commentDraft = el.value; const foot = el.form?.querySelector(".composer-foot"); if (foot) foot.hidden = !el.value.trim(); autosizeTextarea(el); return; }
    if (k === "activity-q") { ui.actQ = el.value; render(); return; }
    if (k === "drill-q") { ui.drillQ = el.value; ui.drillIndex = 0; ui.drillMoved = true; render(); return; }
    if (k === "comment-edit" && ui.editingComment) { ui.editingComment.text = el.value; autosizeTextarea(el); return; }
    if (k === "attachment-rename" && ui.renamingAttachment) { ui.renamingAttachment.text = el.value; return; }
    if (/^date-(start|due|time)$/.test(k) && ui.dateDraft) { ui.dateDraft.typed[k.slice(5)] = el.value; render(); return; }
    if (k === "relation-q") { ui.relQ = el.value; render(); return; }
    if (k === "select-q" && ui.menu && ui.menu.id === "select") { ui.menu.q = el.value; ui.menu.active = 0; render(); return; }
    if ((k === "attach-url" || k === "attach-title") && ui.attachDraft) { ui.attachDraft[k === "attach-url" ? "url" : "title"] = el.value; return; }
    if (["repeat-interval", "repeat-until", "repeat-count"].includes(k) && ui.repeatDraft) {
      const d = ui.repeatDraft, n = Math.trunc(Number(el.value));
      if (k === "repeat-interval" && el.value.trim() && n >= 1) d.interval = Math.min(99, n);
      if (k === "repeat-count" && el.value.trim() && n >= 1) d.ends = { type: "after", count: Math.min(999, n) };
      if (k === "repeat-until") d.ends = { type: "on", date: parseIso(el.value) || null };
      const summary = document.querySelector(".repeat-summary");
      if (summary) summary.textContent = describeRepeat(repeatDraftRule(d), itemById(d.id)?.due);
      return;
    }
    if (k === "composer") { if (ui.composer) ui.composer.text = el.value; render(); return; }
    if (k === "search") { ui.search = el.value; ui.searchOn = true; ui.searchIndex = 0; render(); const list = document.querySelector(".search-scroll"); if (list) list.scrollTop = 0; return; }
    if (k === "palette") { ui.paletteQ = el.value; ui.paletteIndex = 0; render(); return; }
    if (k === "helpq") { ui.helpQ = el.value; render(); return; }
    if (k === "label-q") { ui.labelQ = el.value; render(); return; }
    if (k === "people-q") { ui.peopleQ = el.value; render(); return; }
    if (k === "list-q") { ui.listQ = el.value; render(); return; }
    if (k === "filter-q") { ui.filterQ = el.value; render(); return; }
    if (k === "sp-q") { ui.sp.q = el.value; ui.sp.shown = SEARCH_PAGE_SIZE; syncSearchHash(); render(); return; }
    if (k === "view-rename") return;
    if (k === "sub-q") { ui.subQ = el.value; render(); return; }
    if (k === "dl-to" && ui.confirm && ui.confirm.state) { ui.confirm.state.to = el.value; return; }
    if (k === "np-name" && ui.form) {
      const f = ui.form, wasMissing = f.tried && !f.name.trim();
      f.name = el.value;
      if (f.kind === "group" && !f.prefixTouched) {
        // The prefix follows the name until it is typed over; update its field and hint in place so typing keeps its caret.
        const prefix = suggestKeyPrefix(el.value);
        const field = document.querySelector('[data-keep="np-prefix"]'), hint = document.getElementById("pd-prefix-hint");
        if (field) field.value = prefix;
        if (hint) hint.textContent = `Items in this group get keys like ${prefix || "ABC"}-1. 2–5 letters or digits.`;
      }
      if (wasMissing) render();
      return;
    }
    if (k === "np-prefix" && ui.form) {
      el.value = el.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      ui.form.prefix = el.value;
      ui.form.prefixTouched = true;
      const hint = document.getElementById("pd-prefix-hint");
      if (hint) hint.textContent = `Items in this group get keys like ${el.value || "ABC"}-1. 2–5 letters or digits.`;
      return;
    }
    if (k === "add-list") { ui.addingListText = el.value; return; }
    if (k === "sub-new") { ui.subDraft = el.value; return; }
    if (k === "inbox-new") { ui.inboxDraft = el.value; return; }
    if (k === "row-rename" && ui.renamingItem) {
      if (/\n/.test(el.value)) el.value = el.value.replace(/\s*\n\s*/g, " ");
      ui.renamingItem.text = el.value;
      autosizeTextarea(el);
      return;
    }
    if (k === "list-rename" || k === "ptitle" || k === "gname" || k === "gprefix" || k === "side-rename" || k === "prow-name") return;
  });
  // The Dates picker: the field with the focus is the one the month writes into; text typed in a field counts when focus leaves it.
  document.addEventListener("focusin", (e) => {
    const el = e.target;
    if (painting || !ui.dateDraft || !isDueMenu() || !el.matches?.("input[data-field]")) return;
    if (ui.dateDraft.active !== el.dataset.field) { ui.dateDraft.active = el.dataset.field; render(); }
  });
  document.addEventListener("focusout", (e) => {
    const el = e.target;
    if (painting || !isDueMenu() || !el.matches?.("input[data-field]")) return;
    const k = el.dataset.field;
    setTimeout(() => { const item = dpItem(); if (item && isDueMenu()) commitTypedDate(item, k, true); }, 0);
  });
  // A pick button never takes the focus from the field being typed in, so a click on it is not lost to the commit-on-blur re-render.
  document.addEventListener("mousedown", (e) => { if (e.target.closest?.("[data-date-picker] button")) e.preventDefault(); });
  const nativeSelects = () => window.matchMedia("(hover: none)").matches;
  document.addEventListener("mousedown", (e) => {
    const sel = e.button === 0 && e.target.closest?.("select[data-keep]");
    if (!sel || sel.disabled || nativeSelects()) return;
    e.preventDefault();
    document.documentElement.dataset.pointer = "1";
    sel.focus();
    openSelectMenu(sel);
  }, true);
  document.addEventListener("pointerdown", () => { document.documentElement.dataset.pointer = "1"; }, true);
  document.addEventListener("keydown", (e) => {
    delete document.documentElement.dataset.pointer;
    const sel = e.target.closest?.("select[data-keep]");
    if (!sel || sel.disabled || nativeSelects() || e.ctrlKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === " " || e.key === "F4" || (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp"))) { e.preventDefault(); e.stopPropagation(); openSelectMenu(sel); }
  }, true);
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (settingsChange(el)) return;
    if (calendarChange(el)) return;
    if (el.dataset.keep === "ps-view") boardDefaultViewChange(el);
    if (el.dataset.keep === "repeat-ends" && ui.repeatDraft && el.checked) {
      const d = ui.repeatDraft;
      d.ends = el.value === "on" ? { type: "on", date: d.ends.date || null } : el.value === "after" ? { type: "after", count: d.ends.count || 5 } : { type: "never" };
      d.error = "";
      autofocus = el.value === "never" ? null : el.value === "on" ? "repeat-until" : "repeat-count";
      render();
    }
    if (el.dataset.keep === "repeat-interval" && ui.repeatDraft) render();
    if (el.id === "attachment-file" && el.files?.length) {
      const item = itemById(el.dataset.id), files = [...el.files];
      el.value = "";
      const asCover = !!item && ui.coverUpload === item.id;
      ui.coverUpload = null;
      el.removeAttribute("accept");
      if (item) addAttachmentFiles(item, files, { cover: asCover });
    }
    const key = el.dataset.keep;
    if (key && key.startsWith("sp-") && key !== "sp-q") {
      const field = { "sp-project": "project", "sp-status": "status", "sp-assignee": "assignee" }[key];
      if (field) ui.sp[field] = el.value; else if (key === "sp-archived") ui.sp.archived = el.checked;
      ui.sp.shown = SEARCH_PAGE_SIZE; render(); return;
    }
    if (key === "pref-week-start" && WEEK_START_OPTIONS.some(([value]) => value === Number(el.value))) { prefs.weekStart = Number(el.value); applyPrefs(); render(); }
    if (key === "pref-date-format" && DATE_FORMAT_OPTIONS.some(([value]) => value === el.value)) { prefs.dateFormat = el.value; applyPrefs(); render(); }
    if (key === "pref-default-priority" && DEFAULT_PRIORITY_OPTIONS.some(([value]) => value === el.value)) { prefs.defaultPriority = el.value; applyPrefs(); render(); }
    if (key === "pref-status-display" && STATUS_DISPLAY_OPTIONS.some(([value]) => value === el.value)) { prefs.statusDisplay = el.value; applyPrefs(); render(); }
    if (key === "np-group" && ui.form) ui.form.groupId = el.value;
    if (key === "np-copy" && ui.form) ui.form.copyFrom = el.value;
    if (key === "portable-format" && ui.portableImport) { ui.portableImport.format = el.value; ui.portableImport.error = ""; render(); }
    if (key === "portable-group" && ui.portableImport) ui.portableImport.groupId = el.value;
    if (el.id === "portable-file" && el.files?.[0] && ui.portableImport) {
      const file = el.files[0], draft = ui.portableImport;
      if (file.size > 10 * 1024 * 1024) { draft.error = "Choose a file smaller than 10 MB."; render(); return; }
      const reader = new FileReader();
      reader.onload = () => { if (ui.portableImport !== draft) return; draft.text = String(reader.result || ""); draft.filename = file.name; draft.error = ""; render(); };
      reader.onerror = () => { if (ui.portableImport === draft) { draft.error = "Could not read this file. Choose it again."; render(); } };
      reader.readAsText(file);
    }
  });
  document.addEventListener("focusin", (e) => {
    const focusItem = e.target.closest("[data-focus-item]")?.dataset.focusItem;
    if (focusItem) ui.focusId = focusItem;
    if (painting) return;
    if (e.target.dataset && e.target.dataset.keep === "search" && !ui.searchOn) {
      ui.searchOn = true;
      render();
    }
  });
  document.addEventListener("focusout", (e) => {
    if (painting) return;
    const el = e.target;
    if (!el || !el.dataset) return;
    // The description toolbar and its Done / Cancel keep the edit open; leaving the editor finishes it.
    const descEditor = el.closest?.("[data-desc-editor]");
    if (descEditor && e.relatedTarget && descEditor.contains(e.relatedTarget)) return;
    if (descEditor && el.dataset.keep !== "item-desc") {
      finishTextEdit();
      if (localChanges) persist();
      setTimeout(() => { if (painting || !ui.editingDesc) return; ui.editingDesc = false; ui.descBefore = null; render(); }, 0);
      return;
    }
    // The Activity search closes when focus leaves it; an empty Subitem field folds back into the add row.
    if (el.dataset.keep === "activity-q") {
      setTimeout(() => { if (painting || !ui.actSearch || document.activeElement?.dataset?.keep === "activity-q") return; ui.actSearch = false; ui.actQ = ""; render(); }, 0);
      return;
    }
    if (el.dataset.keep === "sub-new") {
      const form = el.form;
      setTimeout(() => { if (painting || !ui.subOpen || ui.subDraft || (form && form.contains(document.activeElement))) return; ui.subOpen = false; render(); }, 0);
      return;
    }
    if (el.dataset.keep === "attachment-rename") {
      const value = el.value;
      setTimeout(() => { if (ui.renamingAttachment) finishAttachmentRename(value, true); }, 0);
      return;
    }
    if (el.dataset.keep === "item-title" || el.dataset.keep === "item-desc") {
      finishTextEdit();
      if (localChanges) persist();
      const editing = el.dataset.keep === "item-desc";
      setTimeout(() => { if (painting) return; if (editing) ui.editingDesc = false; render(); }, 0);
    } else if (el.dataset.keep === "ptitle") {
      const value = el.value;
      setTimeout(() => finishProjectRename(value), 0);
    } else if (el.dataset.keep === "list-rename") {
      const value = el.value;
      const id = el.dataset.id;
      setTimeout(() => finishListRename(id, value), 0);
    } else if (el.dataset.keep === "row-rename") {
      const value = el.value;
      const id = el.dataset.id;
      setTimeout(() => finishItemRename(id, value, false), 0);
    } else if (el.dataset.keep === "view-rename") {
      const value = el.value;
      const id = el.dataset.id;
      setTimeout(() => finishViewRename(id, value, true), 0);
    } else if (el.dataset.keep === "gname") {
      const value = el.value;
      const id = el.dataset.id;
      setTimeout(() => finishGroupRename(id, value), 0);
    } else if (el.dataset.keep === "project-settings-name") {
      const value = el.value;
      setTimeout(() => { if (ui.projectSettings) commitSettingsName(value, false); }, 0);
    } else if (el.dataset.keep === "gprefix" || el.dataset.keep === "side-rename" || el.dataset.keep === "prow-name") {
      const value = el.value, id = el.dataset.id, key = el.dataset.keep;
      setTimeout(() => (key === "gprefix" ? finishPrefixEdit : key === "side-rename" ? finishSideRename : finishRowRename)(id, value, false), 0);
    }
  });
  document.addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.matches("[data-portable-import]")) { if (ui.portableImport?.plan) applyPortableImport(); else reviewImport(); }
    else if (e.target.matches("[data-save-view]")) saveView();
    else if (e.target.matches("[data-add-list]")) submitAddList();
    else if (e.target.matches("[data-form]")) saveForm();
    else if (e.target.matches("[data-comment-form]")) submitComment();
    else if (e.target.matches("[data-attach-link]")) submitAttachLink();
    else if (e.target.matches("[data-repeat-form]")) submitRepeatForm();
    else if (e.target.matches("[data-sub-form]")) submitSub();
    else if (e.target.matches("[data-inbox-form]")) submitInbox();
    else if (e.target.matches("[data-composer]")) submitComposer();
  });
  window.addEventListener("afterprint", () => document.getElementById("print-export")?.remove());
  document.addEventListener("keydown", onKey);
  document.addEventListener("mousedown", (e) => {
    const dragEl = e.target.closest("[data-drag-id]");
    const interactive = e.target.closest("button, input, textarea, a");
    // A sidebar row drags from its own button (the row's label), which is not a block for the drag.
    const sidebarRow = !!(interactive && dragEl && String(dragEl.dataset.dragKind).startsWith("sb-") && interactive.matches(".td-sidebar-row, .td-side-head"));
    blockDrag = !!(interactive && interactive !== dragEl && !sidebarRow && !(dragEl && dragEl.dataset.dragKind === "list" && interactive.matches(".td-list-name:not(input)")));
    // Toolbar, Done and Cancel act on the description without taking focus from it (DescriptionEdit keeps the editor focused).
    if (e.target.closest("[data-desc-editor] button")) e.preventDefault();
  });
  document.addEventListener("dragstart", (e) => {
    if (blockDrag || touchDrag) { e.preventDefault(); return; }
    const el = e.target.closest("[data-drag-id]");
    if (!el) return;
    e.dataTransfer.setData("text/plain", el.dataset.dragId);
    e.dataTransfer.effectAllowed = "move";
    startDrag(el);
    // The whole column goes with the pointer, held where it was picked up
    const column = el.dataset.dragKind === "list" ? el.closest(".td-list-column") : null;
    if (column) { const r = column.getBoundingClientRect(); e.dataTransfer.setDragImage(column, e.clientX - r.left, e.clientY - r.top); }
  });
  document.addEventListener("dragend", () => {
    // A drag that ends over a group that refuses says why (no drop event fires there)
    const refused = ui.drag && ui.drag.kind === "item" && ui.drag.refusal ? ui.drag : null;
    endDrag(100);
    if (refused) refuseGroupMove(refused.refusal, refused.id);
  });
  document.addEventListener("dragover", (e) => {
    if (ui.drag && dragCue(ui.drag, e.target, e.clientX, e.clientY)) e.preventDefault();
  });
  document.addEventListener("drop", (e) => {
    if (!ui.drag) return;
    e.preventDefault();
    const drag = ui.drag;
    ui.drag = null;
    hideLine();
    dropDrag(drag, e.target, e.clientX);
    if (drag.kind === "item" && e.target.closest(".td-board, .td-list-view")) showHint("move-item");
  });
  bindTouchDrag();
  bindShortcutHints();
  document.addEventListener("mouseover", (e) => {
    if (!e.target.closest || !e.target.closest(".td-toast")) return;
    clearTimeout(toastTimer);
  });
  document.addEventListener("mouseout", (e) => {
    if (!ui.toast || !e.target.closest || !e.target.closest(".td-toast")) return;
    const rel = e.relatedTarget;
    if (rel && rel.closest && rel.closest(".td-toast")) return;
    armToast(Math.max(800, toastDeadline - Date.now()), ui.toast.id);
  });
  window.addEventListener("hashchange", () => { ui.route = readRoute(); pinAddressView(); ui.menu = null; if (ui.route.screen !== "inbox") { ui.capture = false; ui.captureTop = false; } render(); });
  window.addEventListener("storage", (e) => {
    if (e.key !== DB_KEY && e.key !== null) return;
    try {
      if (localStorage.getItem(DB_KEY) === lastSavedRaw) return;
      setStorageConflict();
      render();
    } catch { /* The next save reports unavailable storage. */ }
  });
  window.addEventListener("beforeunload", (e) => {
    finishTextEdit();
    if (localChanges && !persist()) { e.preventDefault(); e.returnValue = ""; }
  });
  window.addEventListener("pagehide", () => { finishTextEdit(); if (localChanges) persist(); });
  let wasMobile = isMobile();
  window.addEventListener("resize", () => {
    const m = isMobile();
    if (m !== wasMobile) { wasMobile = m; ui.menu = null; render(); }
    else { fitDetailsLines(document.getElementById("app")); syncRailPagers(); fitCalendarItems(document.getElementById("app")); }
  });
  document.addEventListener("scroll", (e) => { if (e.target.classList && e.target.classList.contains("td-chips-rail")) syncRailPagers(); }, { capture: true, passive: true });
  watchToday();
}
// "Today" turns over at local midnight and is re-read when the tab comes back (a laptop waking from sleep skips its timers),
// so an open tab never keeps yesterday's overdue marks and "today" ring.
function watchToday() {
  let day = todayIso(), timer = 0;
  const check = () => {
    arm();
    if (todayIso() === day) return;
    day = todayIso();
    if (!ui.drag && !touchDrag) render();
  };
  const arm = () => {
    clearTimeout(timer);
    const now = new Date();
    timer = setTimeout(check, Math.max(1000, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1) - now));
  };
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
  arm();
}
// ======================================================================================================================
// Skip to content — the first Tab stop of the page, hidden until focused. It moves focus past the top bar and the
// toolbar to the content: onto the current row when there is one (the roving Tab stop the arrows and J / K go on
// from), else onto the first row, else onto the content itself. Added before #app, so it stays first however the app draws.
// ======================================================================================================================
function skipLinkInit() {
  const link = document.createElement("a");
  link.className = "td-skip";
  link.href = "#app"; // an address that exists on this page (the click is handled below, the hash routing is left alone)
  link.textContent = "Skip to content";
  link.addEventListener("click", (e) => {
    e.preventDefault();
    const main = document.querySelector("main.td-content");
    if (!main) return;
    const to = main.querySelector('[data-drag-id][tabindex="0"], tr.td-table-row[tabindex="0"]') || main.querySelector("[data-drag-id]") || main;
    // The content itself takes focus only from here (tabindex -1: no extra Tab stop)
    if (to === main && !main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
    to.focus();
    to.scrollIntoView?.({ block: "nearest" });
  });
  document.body.prepend(link);
}
skipLinkInit();
// ==== Board view =========================================================================================================================
// The Board: the project's Lists as columns, Items as cards (ID, title, labels, badges, due, assignees, cover). A column header drags to reorder
// the Lists, a card drags between columns (one Undo step), "Add an Item" opens the quick add at a column's foot, "Add List" ends the row. The view
// (List or Board) is kept per Project in this browser (`prefs.projectViews`, td-static-prefs-v1) and sits in the address (#/p/<id>/board).
const VIEW_ICONS = { list: "list", board: "kanban", calendar: "calendar" };
// The three view glyphs as the Minimal theme draws them at 16px (list, board, calendar): every rule on a pixel centre, stroke 1.1667 with round caps, so they read in full ink instead of the grey of a 24-unit drawing scaled down.
const VIEW_GLYPHS = {
  list: '<path d="M5 4.5H14"/><path d="M2.5 4.5h.01"/><path d="M5 8.5H14"/><path d="M2.5 8.5h.01"/><path d="M5 12.5H14"/><path d="M2.5 12.5h.01"/>',
  kanban: '<path d="M4.5 3v7"/><path d="M8.5 3v4"/><path d="M12.5 3v9"/>',
};
function viewGlyph(name) {
  return VIEW_GLYPHS[name] ? `<svg class="ico" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="stroke-width:1.1667" aria-hidden="true">${VIEW_GLYPHS[name]}</svg>` : icon(name, 16);
}
function loadBoardPrefs(raw) {
  prefs.projectViews = {};
  const saved = raw.projectViews;
  if (saved && typeof saved === "object" && !Array.isArray(saved)) for (const [id, view] of Object.entries(saved)) if (typeof view === "string" && Object.hasOwn(VIEW_ICONS, view)) prefs.projectViews[id] = view;
}
/** The view a Project opens in: the one picked here for it, else its own default view, else List. */
function boardOpenView(project) {
  if (!project) return "list";
  const own = prefs.projectViews && prefs.projectViews[project.id];
  return own && Object.hasOwn(VIEW_ICONS, own) ? own : project.defaultView && Object.hasOwn(VIEW_ICONS, project.defaultView) ? project.defaultView : "list";
}
/** The view in a copied address (#/p/<id>/board); an address without one opens the Project's own view. */
function boardRouteView(part, projectId) { return part === "board" || part === "list" || part === "calendar" ? part : boardOpenView(projectById(projectId)); }
/** The toolbar's List / Board switch (also G then L / B and the command palette): remember the pick for the Project, then show it. */
function setProjectView(view, projectId) {
  const pid = projectId || ui.route.projectId;
  if (!pid || !projectById(pid) || !Object.hasOwn(VIEW_ICONS, view)) return;
  prefs.projectViews = { ...prefs.projectViews, [pid]: view };
  ui.lastView = view;
  if (view === "calendar") rememberCalendarPeriod(pid, ui.calPeriod);
  applyPrefs();
  const here = ui.route.screen === "project" && ui.route.projectId === pid;
  if (here && ui.route.view === view) { render(); return; }
  ui.composer = null;
  ui.addingList = false;
  ui.cardRow = null;
  go(here ? Object.assign({}, ui.route, { view }) : { screen: "project", projectId: pid, view, itemId: null }, true);
}
/** Project settings › Defaults › Default view: what the Project opens in for people who have not picked a view for it here. */
function boardDefaultViewRow(project) {
  const view = project.defaultView && Object.hasOwn(VIEW_ICONS, project.defaultView) ? project.defaultView : "list";
  return projectSettingsRow("view", "Default view", "What the Project opens in for people who haven't picked a view", `<span class="settings-select td-ps-viewsel">${icon(VIEW_ICONS[view], 16)}<select data-keep="ps-view" aria-label="Default view">${[["list", "List"], ["board", "Board"], ["calendar", "Calendar"]].map(([v, name]) => `<option value="${v}" ${view === v ? "selected" : ""}>${name}</option>`).join("")}</select>${icon("chevron-down", 16)}</span>`);
}
function boardDefaultViewChange(el) {
  if (!ui.projectSettings || !Object.hasOwn(VIEW_ICONS, el.value)) return;
  const project = projectById(ui.projectSettings.id), value = el.value;
  if (project && (project.defaultView || "list") !== value) commit(() => { project.defaultView = value; }, `Set the default view of ${quote(project.name)} to ${value[0].toUpperCase()}${value.slice(1)}`, { quiet: true });
}
/** G then B / L: the Board or List of the open Project (or the last one open). */
function boardChord(k) {
  if (k !== "b" && k !== "l") return false;
  const pid = ui.route.screen === "project" ? ui.route.projectId : lastProjectId() || (liveProjects()[0] || {}).id;
  if (!pid) return false;
  setProjectView(k === "b" ? "board" : "list", pid);
  return true;
}
function cardProgress(id) {
  const subs = subitems(id);
  return subs.length ? { done: subs.filter((s) => s.done).length, total: subs.length } : null;
}
// What the ? dialog, the command palette and the shortcut hints say about the two views
Object.assign(SHORTCUT_HINTS, { "view-board": [["G then B", "Board view"]], "view-calendar": [["G then C", "Calendar view"]], "view-list": [["G then L", "List view"]] });
const boardHelp = HELP_SECTIONS.find(([title]) => title === "Go to");
if (boardHelp) boardHelp[1].splice(Math.min(3, boardHelp[1].length), 0, [["G", "then", "B"], "Board view"], [["G", "then", "L"], "List view"], [["G", "then", "C"], "Calendar view"]);
const boardEditHelp = HELP_SECTIONS.find(([title]) => title === "Edit the focused Item");
if (boardEditHelp) boardEditHelp[1].push([["shift", "+", "F10"], "Item menu of a Board card — rename, move, duplicate, archive (the menu key works too)"]);
function boardPaletteViews(add, inProject, v) {
  if (inProject) [["list", "List", "list", "L"], ["board", "Board", "kanban", "B"], ["calendar", "Calendar", "calendar", "C"]].forEach(([id, label, ic, key]) => add(v !== id && { id: `view-${id}`, title: `Switch to ${label} view`, icon: ic, keys: GO_KEYS(key), run: () => { ui.palette = false; setProjectView(id); } }));
}
/** The Board's menu state: a card's ⋯ menu (board) and its quick pickers (from a details-row icon, the due pill or the A / L / Shift+D / M keys) keep the card's row and ring. */
function boardCardMenuState(btn, id, board) {
  const card = board || btn.dataset.card === "1" || !!btn.closest?.(".td-card");
  if (!card) return;
  const field = btn.dataset.field || (id === "due" ? "due" : id === "people" ? "assignees" : id);
  Object.assign(ui.menu, { board, quick: !board, field, badge: btn.dataset.badge === "1", row: board || btn.dataset.badge !== "1", card: true });
  if (!board && btn.dataset.badge !== "1") ui.cardRow = btn.dataset.id;
  else if (btn.dataset.badge === "1") ui.cardRow = null;
  // The Status picker is 220px wide while it is locked to the card's own Status (the note needs the room), 200px otherwise
  if (!board && id === "status") { const target = itemById(btn.dataset.id); ui.menu.width = target && statusLock(target) !== "free" ? 220 : 200; }
}
/** Esc steps back one level in a card's menus: a drill (Move to, Make Subitem of…) to its rows, a quick picker from the details row to the card's ⋯ menu. */
function boardEscape() {
  const m = ui.menu;
  if (!m) return false;
  if (m.fromCard || ["move", "make-sub"].includes(m.id)) { Object.assign(m, { id: "card", fromCard: false, view: undefined, step: "project" }); ui.drillQ = ""; render(); return true; }
  if (m.quick && m.card && !m.badge && m.itemId) {
    const more = document.querySelector(`.td-card-more[data-id="${CSS.escape(m.itemId)}"]`);
    if (more) { ui.menu = null; ui.cardRow = null; more.style.display = "inline-flex"; toggleMenu(more); return true; } // the ⋯ is hidden until the card is hovered: measure it as shown
  }
  return false;
}
/** A card's open ⋯ menu or picker lets the next press reach an icon of its details row beneath the backdrop (the menus are not modal); on a phone they are sheets whose backdrop takes the press. */
function boardIconUnder(e) {
  if (!ui.menu || !ui.menu.card || window.matchMedia("(max-width: 767px)").matches) return null;
  return [...document.querySelectorAll(".td-card-qa, .td-due.is-action")].find((n) => { const b = n.getBoundingClientRect(); return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom; }) || null;
}
// ---- Cards and columns ----------------------------------------------------------------------------------------------------------------
// Each quick action: glyph, name, field (the picker it opens), and the menu that holds it
const CARD_QUICK = [["clock", "Due date", "due", "due"], ["calendar", "Start date", "start", "due"], ["users", "Assignees", "assignees", "people"], ["tag", "Labels", "labels", "labels"], ["flag", "Priority", "priority", "priority"], ["circle-dot", "Status", "status", "status"]];
/** The details row stays open while the card's ⋯ menu or one of its icon-anchored pickers is open, and after a pick until a click elsewhere. */
// On a touch screen there is no hover to find the quick actions by, so every card keeps its row open.
// The row's glyphs as the Minimal theme draws them at 14px: the stock shapes snapped to the 14px pixel grid (clock, people, tag, flag, plain circle).
const QA_ICON_PATHS = {
  due: '<circle cx="12.857" cy="12.857" r="10.286"/><path d="M12.857 6L12.857 12.857L16.286 14.571"/>',
  assignees: '<path d="M16.286 21.429L16.286 19.676C16.286 17.741 15.262 16.286 13.5 16.286L7.071 16.286C4.618 16.286 2.571 17.741 2.571 19.676L2.571 21.429"/><ellipse cx="10.286" cy="7.714" rx="4.286" ry="3.429"/><path d="M23.143 21.429L23.143 19.676C23.143 18.079 21.731 16.685 19.714 16.286"/><path d="M16.286 4.286C18.308 4.687 19.723 6.098 19.723 7.714C19.723 9.331 18.308 10.742 16.286 11.143"/>',
  labels: '<path d="M13.463 3.174C13.077 2.788 12.553 2.571 12.008 2.571L4.629 2.571C3.493 2.571 2.571 3.493 2.571 4.629L2.571 12.008C2.571 12.553 2.788 13.077 3.174 13.463L12.129 22.417C12.614 22.903 13.252 23.143 13.888 23.143C14.525 23.143 15.163 22.903 15.648 22.417L22.417 15.648C22.903 15.163 23.143 14.525 23.143 13.888C23.143 13.252 22.903 12.614 22.417 12.129L13.463 3.174Z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  priority: '<path d="M4.286 16.286C4.286 16.286 5.357 14.571 8.571 14.571C11.786 14.571 13.929 16.286 17.143 16.286C20.357 16.286 21.429 16.286 21.429 16.286L21.429 4.286C21.429 4.286 20.357 4.286 17.143 4.286C13.929 4.286 11.786 2.571 8.571 2.571C5.357 2.571 4.286 4.286 4.286 4.286L4.286 16.286Z"/><path d="M4.286 23.143L4.286 16.286"/>',
  circle: '<circle cx="12.857" cy="12.857" r="10.286"/>',
};
function qaIcon(key) { if (key === "start") return `<svg class="ico" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.0208333333333333" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="stroke-width:1.02083"><rect x="1.5" y="2.5" width="11" height="10" rx="1"/><path d="M4.5 1.5v2M9.5 1.5v2M1.5 5.5H12.5"/></svg>`;
  return `<svg class="ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${QA_ICON_PATHS[key]}</svg>`; }
function cardRowOpen(item) { return ui.cardRow === item.id || !!(ui.menu && ui.menu.row && ui.menu.itemId === item.id) || matchMedia("(hover: none) and (pointer: coarse)").matches; }
function cardDetailsHtml(item) {
  const open = cardRowOpen(item);
  if (!open) return ""; // collapsed, the row has no controls in the page at all
  const day = item.created ? formatDate(fmtDate(new Date(item.created))) : "";
  const pressed = ui.menu && ui.menu.quick && !ui.menu.badge && ui.menu.itemId === item.id ? ui.menu.field : "";
  const created = `<span class="td-card-meta-created"${day ? ` title="Created ${esc(day)}"` : ""}>${day ? `<span class="td-card-meta-word">Created </span>${esc(day)}` : ""}</span>`;
  // Status shows the glyph of the list the card is in: its role's glyph, a plain circle for a list without one
  const listGlyph = STATUS_GLYPH[listById(item.listId)?.status] || "circle";
  const buttons = CARD_QUICK.map(([ic, label, field, menu]) => `<button type="button" class="td-card-qa" data-tip="${label}" aria-label="${label}" data-field="${field}" data-menu-trigger="${menu}" data-quick="1" data-id="${esc(item.id)}" aria-expanded="${pressed === field}">${field === "status" && listGlyph === "circle" ? qaIcon("circle") : (QA_ICON_PATHS[field] || field === "start") ? qaIcon(field) : icon(field === "status" ? listGlyph : ic, 14)}</button>`).join("");
  return `<div class="td-card-details" data-expanded="true"><div class="td-card-meta" role="group" aria-label="Item details">${created}${buttons}</div></div>`;
}
function cardHtml(item, ids) {
  const labels = prefs.showLabels ? item.labelIds.map((id) => db.labels.find((l) => l.id === id)).filter(Boolean) : [];
  const prog = cardProgress(item.id);
  const tab = (ui.focusId && ids.includes(ui.focusId) ? ui.focusId : ids[0]) === item.id ? "0" : "-1";
  const badges = [];
  if (statusShown(item, true)) badges.push(statusChip(item));
  if (item.description) badges.push(`<span class="td-badge" role="img" aria-label="Has a description">${icon("align-left", 14)}</span>`);
  const blocked = blockedBadge(item, "td-badge");
  if (blocked) badges.push(blocked);
  // The words in the order the Minimal theme draws them (CSS order): due, assignees, Subitems, priority, then repeat and attachments, the key last
  if (item.due) badges.push(duePill(item, true));
  if (item.assigneeIds.length) badges.push(peopleStack(item.assigneeIds));
  if (prog) badges.push(`<span class="td-badge"${prog.done === prog.total ? ' data-complete="true"' : ""}>${icon("checksq", 14)}<span>${prog.done} of ${prog.total}</span></span>`);
  if (item.priority) badges.push(`<span class="td-badge prio" style="--c:${PRIO_COLOR[item.priority]}" >${icon("flag", 14)}<span class="prio-word">${esc(PRIO_LABEL[item.priority])}</span></span>`);
  if (item.repeat) badges.push(repeatBadge(item, "td-badge"));
  if (item.attachments?.length) badges.push(attachmentBadge(item, "td-badge"));
  badges.push(keyButton(item, true));
  return `<div class="td-card${ui.focusId === item.id ? " is-kb" : ""}${ui.menu && ui.menu.quick && ui.menu.itemId === item.id ? " is-quickedit" : ""}" data-selected="${ui.selectedIds.includes(item.id)}" data-act="open-item" data-id="${esc(item.id)}" data-focus-item="${esc(item.id)}" data-drag-kind="item" data-drag-id="${esc(item.id)}" draggable="${!ui.selecting}" tabindex="${tab}" role="listitem" aria-label="${esc(item.title)}">
    ${coverHtml(item, "td-card-cover")}
    <div class="td-card-body" style="--td-key-ch:${itemKey(item).length}">
      <div class="td-card-title">${selectionButton(item)}${item.done ? `<span class="done-ico">${icon("check", 16)}</span>` : ""}<span class="${item.done ? "is-done-title" : ""}">${titleHtml(item.title)}</span></div>
      ${labels.length ? `<div class="td-card-labels">${labels.map(labelChip).join("")}</div>` : ""}
      ${badges.some(Boolean) ? `<div class="td-card-badges">${badges.join("")}</div>` : ""}
    </div>
    <button type="button" class="td-card-more" tabindex="${tab}" data-menu-trigger="card" data-board="1" data-id="${esc(item.id)}" aria-label="Item options" data-tip="Item options">${icon("ellipsis", 14)}</button>
    ${cardDetailsHtml(item)}
  </div>`;
}
function renderColumn(list, ids) {
  const items = sortedItems(topItems(list.id).filter(isVisible));
  return `<section class="td-list-column" data-status="${esc(list.status || "")}" data-drop-list="${esc(list.id)}" aria-label="${esc(list.name)}">
    ${listHeaderHtml(list, "td-list-head")}
    ${composerSlot(list.id, true)}
    <div class="td-list-cards" role="list" aria-label="${esc(list.name)} items">${items.map((it) => cardHtml(it, ids)).join("")}</div>
    ${filteredNote(list)}
    ${composerSlot(list.id, false)}
  </section>`;
}
// A board card's ⋯ menu: Rename, Move to and Make Subitem of… drill inside the menu, Delete sits under a divider.
function boardCardMenu(item) {
  const blocked = subitems(item.id).length > 0 || db.items.some((i) => i.parentId === item.id);
  return menuItem("rename-item", "Rename", "pencil", { attrs: `data-id="${esc(item.id)}"` })
    + menuItem("open-menu", "Move to", "arrow-right", { attrs: `data-menu="move" data-id="${esc(item.id)}"`, trail: icon("chevron-right", 14) })
    + menuItem("duplicate-item", "Duplicate", "copy", { attrs: `data-id="${esc(item.id)}"` })
    + (blocked
      ? `<button type="button" class="menu-item" disabled title="An Item with Subitems can't become one">${icon("corner-down-right", 15)}<span class="grow">Make Subitem of…</span><span class="menu-trail">has Subitems</span></button>`
      : menuItem("open-menu", "Make Subitem of…", "corner-down-right", { attrs: `data-menu="make-sub" data-id="${esc(item.id)}"`, trail: icon("chevron-right", 14) }))
    + menuItem("archive-item", "Archive", "archive", { attrs: `data-id="${esc(item.id)}"` })
    + `<div class="menu-sep"></div>`
    + menuItem("delete-item", "Delete", "trash", { danger: true, attrs: `data-id="${esc(item.id)}"` });
}
/** Make Subitem of…: a search over the project's other top-level Items. */
function makeSubMenu(item) {
  const q = (ui.subQ || "").trim().toLowerCase();
  const rows = db.items.filter((i) => i.projectId === item.projectId && i.id !== item.id && !i.parentId && !i.archived && !i.inbox
    && (!q || i.title.toLowerCase().includes(q) || itemKey(i).toLowerCase().includes(q))).sort((a, b) => a.num - b.num).slice(0, 40);
  return `<button type="button" class="menu-item" data-act="open-menu" data-menu="card" data-id="${esc(item.id)}">${icon("chevron-left", 15)} Make Subitem of…</button><div class="menu-sep"></div>`
    + `<div class="menu-search">${icon("search", 14)}<input data-keep="sub-q" data-focus-target="sub-q" value="${esc(ui.subQ || "")}" placeholder="Search Items" aria-label="Search Items"></div>`
    + (rows.length ? rows.map((i) => menuItem("make-sub", i.title, "", { attrs: `data-id="${esc(item.id)}" data-parent="${esc(i.id)}"`, trail: `<span class="menu-trail">${esc(itemKey(i))}</span>` })).join("") : `<div class="menu-note">No Items match</div>`);
}
/** A Board card's quick picker sits like the other popovers: below its icon on the icon's left edge, 4px away; else above;
 *  else beside it (right, then left), the placement with the least overflow when none fits; then pushed back inside the window, 8px from its edges. */
function placeCardPicker(root) {
  const dlg = root.querySelector("dialog.popover[data-menu]");
  if (!dlg || !ui.menu || !ui.menu.quick || !ui.menu.card) return;
  const anchor = root.querySelector('.td-card-qa[aria-expanded="true"], .td-due.is-action[aria-expanded="true"]');
  if (!anchor) return;
  const a = anchor.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
  dlg.classList.remove("flip");
  dlg.style.maxHeight = `${vh - 16}px`;
  dlg.style.right = "auto";
  const w = dlg.offsetWidth, h = dlg.offsetHeight, gap = 4;
  // the flip's own padding: 9px on every side, 10px at the top (the preferred side is the bottom)
  const pad = { top: 10, right: 9, bottom: 9, left: 9 };
  const spots = {
    "bottom-start": [a.left, a.bottom + gap], "bottom-end": [a.right - w, a.bottom + gap],
    "top-start": [a.left, a.top - gap - h], "top-end": [a.right - w, a.top - gap - h],
    "right-start": [a.right + gap, a.top], "left-start": [a.left - gap - w, a.top],
    "right-end": [a.right + gap, a.bottom - h], "left-end": [a.left - gap - w, a.bottom - h],
  };
  const tried = Object.entries(spots).map(([name, [x, y]]) => {
    const over = { top: pad.top - y, bottom: y + h - (vh - pad.bottom), left: pad.left - x, right: x + w - (vw - pad.right) };
    const side = name.split("-")[0], end = name.endsWith("end");
    const across = side === "top" || side === "bottom" ? [end ? "left" : "right", end ? "right" : "left"] : [end ? "top" : "bottom", end ? "bottom" : "top"];
    return { name, x, y, over: [over[side], over[across[0]], over[across[1]]] };
  });
  const fits = tried.find((t) => t.over.every((o) => o <= 0));
  const best = fits || tried.filter((t) => t.over[0] <= 0).sort((p, q) => p.over[1] - q.over[1])[0]
    || tried.slice().sort((p, q) => p.over.filter((o) => o > 0).reduce((n, o) => n + o, 0) - q.over.filter((o) => o > 0).reduce((n, o) => n + o, 0))[0];
  let { x, y } = best;
  if (/^(top|bottom)/.test(best.name)) x = Math.max(8, Math.min(x, vw - 8 - w));
  else y = Math.max(8, Math.min(y, vh - 8 - h));
  dlg.style.left = `${Math.round(x)}px`;
  dlg.style.top = `${Math.round(y)}px`;
}
// Dragging a Board list by its header: a bar in the gap says where it lands; a drop that would leave the order
// as it is shows no bar and takes no drop.
function listDropTarget(drag, x) {
  const shown = viewLists(listById(drag.id)?.projectId || ui.route.projectId).map((l) => l.id);
  const cols = [...document.querySelectorAll(".td-list-column[data-drop-list]")].filter((c) => c.dataset.dropList !== drag.id);
  const col = cols.find((c) => { const r = c.getBoundingClientRect(); return x < r.left + r.width / 2; });
  const target = col || cols.at(-1);
  if (!target) return null;
  const side = col ? "before" : "after";
  const rest = shown.filter((id) => id !== drag.id);
  rest.splice(rest.indexOf(target.dataset.dropList) + (side === "after" ? 1 : 0), 0, drag.id);
  return rest.some((id, i) => id !== shown[i]) ? { el: target, side, order: rest } : null;
}
function listDragCue(drag, x) {
  hideLine();
  const t = listDropTarget(drag, x);
  drag.listTarget = t;
  if (!t) return false;
  let bar = document.createElement("div");
  bar.id = "list-drop-line";
  const r = t.el.getBoundingClientRect(), gap = parseFloat(getComputedStyle(t.el.parentElement).columnGap) || 24;
  bar.style.top = `${r.top}px`;
  bar.style.height = `${r.height}px`;
  bar.style.left = `${(t.side === "before" ? r.left - gap / 2 : r.right + gap / 2) - 1}px`;
  document.body.appendChild(bar);
  return true;
}
/** Move to: the card's Lists (the current one checked), then the other Projects. */
function boardMoveMenu(item) {
  const lists = listsOf(item.projectId || "");
  const ids = `data-id="${esc(item.id)}"`;
  return `<div class="td-project-picker-head"><button type="button" class="td-iconbtn" data-act="open-menu" data-menu="card" ${ids} aria-label="Back" data-focus-target="drill-back">${icon("chevron-left", 14)}</button><span class="td-project-picker-head-title">Move to</span></div>`
    + lists.map((l) => menuItem("move-list", l.name, STATUS_GLYPH[l.status] || "circle", { attrs: `${ids} data-list="${esc(l.id)}"`, trail: l.id === item.listId ? icon("check", 16) : "" })).join("")
    + `<div class="menu-sep"></div>`
    + menuItem("card-transfer", "Move to another Project…", "folder-input", { attrs: `${ids} data-view="move"`, trail: icon("chevron-right", 16) })
    + menuItem("card-transfer", "Copy to another Project…", "folder-output", { attrs: `${ids} data-view="copy"`, trail: icon("chevron-right", 16) });
}
/** The Board: one column per shown List (its header, cards, "Add an Item"), then "Add List" and the way back to hidden Lists. With no List, or every Item filtered out, the List view's empty state. */
function renderBoard() {
  const empty = renderListEmpty();
  if (empty) return empty;
  const ids = visibleIds();
  return `<div class="td-board" data-scroll="board">${viewLists(ui.route.projectId).map((l) => renderColumn(l, ids)).join("")}<div class="td-board-tail">${addListBox()}${hiddenListsButton()}</div></div>`;
}
function boot() {
  load();
  applyPrefs();
  const addressed = !!location.hash;
  if (!addressed) {
    history.replaceState({ td: true }, "", hashFor(workspaceStartRoute()));
  }
  ui.route = readRoute();
  if (addressed) pinAddressView();
  bind();
  render();
}
// ==== Board tooltips =====================================================================================================================
// A hint on a control inside a column's scrolling card stack (a card's ⋯, its quick-action icons, the Blocked word) is drawn in a fixed layer,
// so the stack's overflow cannot clip it (the last card's hint used to lose its foot and its shadow). 400ms to appear, 150ms
// fade, gone at once; below the control, centred, 6px away, flipped above when it would leave the window.
let boardTipEl = null, boardTipFor = null, boardTipTimer = 0;
function hideBoardTip() {
  clearTimeout(boardTipTimer);
  boardTipFor = null;
  if (boardTipEl) { boardTipEl.remove(); boardTipEl = null; }
}
function showBoardTip(anchor) {
  if (!anchor.isConnected || anchor.hasAttribute("data-tip-pressed") || anchor.getAttribute("aria-expanded") === "true") return;
  const pop = document.createElement("div");
  pop.className = "td-tip-pop";
  pop.setAttribute("role", "presentation");
  pop.innerHTML = `<span class="td-tip-pop-arrow"></span>`;
  pop.insertBefore(document.createTextNode(anchor.getAttribute("data-tip")), pop.firstChild);
  document.body.appendChild(pop);
  const a = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  const above = a.bottom + 6 + h > window.innerHeight - 8 && a.top - 6 - h >= 8;
  const left = Math.round(Math.max(8, Math.min(window.innerWidth - 8 - w, a.left + a.width / 2 - w / 2)));
  pop.style.left = `${left}px`;
  pop.style.top = `${Math.round(above ? a.top - 6 - h : a.bottom + 6)}px`;
  pop.dataset.side = above ? "top" : "bottom";
  pop.querySelector(".td-tip-pop-arrow").style.left = `${a.left + a.width / 2 - left - 4}px`;
  boardTipEl = pop;
}
function boardTipOf(target) { return target instanceof Element ? target.closest(".td-list-cards [data-tip]") : null; }
document.addEventListener("pointerover", (e) => {
  const el = boardTipOf(e.target);
  if (!el || el === boardTipFor || e.pointerType === "touch") return;
  hideBoardTip();
  boardTipFor = el;
  boardTipTimer = setTimeout(() => { if (boardTipFor === el) showBoardTip(el); }, 400);
});
document.addEventListener("pointerout", (e) => { if (boardTipFor && !boardTipFor.contains(e.relatedTarget)) hideBoardTip(); });
document.addEventListener("pointerdown", hideBoardTip, true);
document.addEventListener("keydown", hideBoardTip, true);
document.addEventListener("scroll", hideBoardTip, true);
document.addEventListener("focusin", (e) => {
  const el = boardTipOf(e.target);
  if (el && el.matches(":focus-visible")) { hideBoardTip(); boardTipFor = el; boardTipTimer = setTimeout(() => { if (boardTipFor === el) showBoardTip(el); }, 400); }
});
document.addEventListener("focusout", (e) => { if (boardTipFor && boardTipFor === boardTipOf(e.target)) hideBoardTip(); });
setInterval(() => { if (boardTipEl && !(boardTipFor && boardTipFor.isConnected && boardTipFor.matches(":hover, :focus-visible"))) hideBoardTip(); }, 250);
// Tab / Shift+Tab on a card, its ⋯ or an "Add Item" row step to the next / previous card or "Add Item" row in view order; before the
// first and past the last stop they are the browser's, so focus leaves the Board as ever.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Tab" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !(e.target instanceof Element)) return;
  const board = e.target.closest(".td-board");
  const here = board && e.target.closest(".td-card, .td-list-add");
  if (!here || e.target.closest("input, textarea, select, [contenteditable]")) return;
  const stops = [...board.querySelectorAll(".td-card, .td-list-add")].filter((n) => n.getClientRects().length);
  const to = stops[stops.indexOf(here) + (e.shiftKey ? -1 : 1)];
  if (!to) return;
  e.preventDefault();
  to.focus();
}, true);
window.__todoi = { parseQuick, resolveDate, todayIso, freshDb, itemKey };
boot();
