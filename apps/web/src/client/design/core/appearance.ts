// Appearance — the ONE display-preference store behind the SubNavbar Appearance menu and Settings ›
// Appearance (spec: DESIGN.md › Appearance preferences). First Zustand use. The look belongs to the account
//: this store is the browser's copy, the cache the first paint comes from, and app/appearanceSync.ts
// keeps it in step with the account's through the "account's copy" exports below.
//
// Two axes from themes.ts: theme × mode. Background and Foreground picks are remembered PER
// theme × mode slot; Colorize Board columns, Suggest shortcuts, Sidebar on left side, Row dividers and
// Sidebar icons are remembered PER theme (Rounded ships Colorize on, Minimal off; sidebar-left off, Suggest
// and row dividers on in both; Sidebar icons on in Minimal, the one theme that offers them as a choice). Persisted under one localStorage key, `td-appearance`; the design-system
// kit's td-* keys migrate on first read. DOM effects (<html data-theme data-mode data-colorize-columns
// data-sidebar-side data-row-dividers>, --chrome-canvas, the surface overrides and the tab favicon, which follows the Background)
// are applied from here, before React mounts.
import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { ROOT_PATH } from "../../basePath";
import { LOOK_COOKIE, lookHintIn } from "../../../shared/lookHint";
import { applyFavicon } from "./favicon";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  MODE_IDS,
  THEME_IDS,
  backgroundsOf,
  defaultBackground,
  defaultForeground,
  foregroundsOf,
  getTheme,
  isMode,
  isTheme,
  type ModeId,
  type ThemeBackground,
  type ThemeForeground,
  type ThemeId,
  APPEARANCE_STORAGE_KEY,
  APPEARANCE_STORAGE_VERSION,
} from "./themes";

export const STATUS_DISPLAY_OPTIONS = [
  { id: "informative", label: "When informative" },
  { id: "always", label: "Always" },
  { id: "never", label: "Never" },
] as const;
export type StatusDisplay = (typeof STATUS_DISPLAY_OPTIONS)[number]["id"];

interface SlotPicks {
  /** hex for --chrome-canvas; null = the theme's default */
  background: string | null;
  /** Foreground preset id; null = none / default */
  foreground: string | null;
}
interface ThemePrefs {
  colorizeColumns: boolean;
  suggestShortcuts: boolean;
  sidebarLeft: boolean;
  /** Hairlines between List-view rows. Only a theme that rules its rows (Minimal) draws them and offers the choice */
  rowDividers: boolean;
  /** Glyphs before the sidebar's rows. A theme that shows project icons (Rounded) always draws them; Minimal offers the choice */
  sidebarIcons: boolean;
}

export const THEME_PREF_DEFAULTS: Record<ThemeId, ThemePrefs> = {
  rounded: { colorizeColumns: true, suggestShortcuts: true, sidebarLeft: false, rowDividers: true, sidebarIcons: true },
  minimal: { colorizeColumns: false, suggestShortcuts: true, sidebarLeft: false, rowDividers: true, sidebarIcons: true },
};
/** Each per-theme preference with the design-system kit's key stem (`<stem>-<theme>`), for the one-time import. */
const THEME_PREF_KIT_KEYS: Record<keyof ThemePrefs, string> = {
  colorizeColumns: "td-colorize-columns",
  suggestShortcuts: "td-suggest-shortcuts",
  sidebarLeft: "td-sidebar-left",
  rowDividers: "td-row-dividers",
  sidebarIcons: "td-sidebar-icons",
};
const THEME_PREF_KEYS = Object.keys(THEME_PREF_KIT_KEYS) as Array<keyof ThemePrefs>;

/** What is persisted. Slot and per-theme maps are sparse: a missing entry means "default". */
interface PersistedState {
  theme: ThemeId;
  mode: ModeId;
  slots: Partial<Record<`${ThemeId}-${ModeId}`, Partial<SlotPicks>>>;
  themePrefs: Partial<Record<ThemeId, Partial<ThemePrefs>>>;
  showItemIds: boolean;
  showLabels: boolean;
  /** List view draws each Item's Subitems as rows under it; off, the row carries a Subitems count instead */
  showSubitems: boolean;
  statusDisplay: StatusDisplay;
}

/** The resolved view every consumer reads. */
export interface AppearanceState extends ThemePrefs {
  theme: ThemeId;
  mode: ModeId;
  background: string | null;
  foreground: string | null;
  showItemIds: boolean;
  showLabels: boolean;
  showSubitems: boolean;
  statusDisplay: StatusDisplay;
}

export const APPEARANCE_DEFAULTS: AppearanceState = {
  theme: DEFAULT_THEME,
  mode: DEFAULT_MODE,
  background: defaultBackground(DEFAULT_THEME, DEFAULT_MODE),
  foreground: defaultForeground(DEFAULT_THEME, DEFAULT_MODE),
  showItemIds: true,
  showLabels: true,
  showSubitems: true,
  statusDisplay: "informative",
  ...THEME_PREF_DEFAULTS[DEFAULT_THEME],
};

const PERSISTED_DEFAULTS: PersistedState = {
  theme: DEFAULT_THEME,
  mode: DEFAULT_MODE,
  slots: {},
  themePrefs: {},
  showItemIds: true,
  showLabels: true,
  showSubitems: true,
  statusDisplay: "informative",
};

const slotKey = (theme: ThemeId, mode: ModeId) => `${theme}-${mode}` as const;

/** Preserve saved colors and per-theme settings when Standard becomes Rounded. */
function migrateStoredAppearance(persisted: unknown): Partial<PersistedState> {
  const p = (persisted ?? {}) as Omit<Partial<PersistedState>, "theme"> & { theme?: ThemeId | "standard" };
  const slots: Record<string, Partial<SlotPicks>> = { ...p.slots };
  const themePrefs: Record<string, Partial<ThemePrefs>> = { ...p.themePrefs };
  for (const mode of MODE_IDS) {
    const oldKey = `standard-${mode}`;
    const newKey = slotKey("rounded", mode);
    if (slots[oldKey]) slots[newKey] ??= slots[oldKey];
    delete slots[oldKey];
  }
  if (themePrefs.standard) themePrefs.rounded ??= themePrefs.standard;
  delete themePrefs.standard;
  return { ...p, theme: p.theme === "standard" ? "rounded" : p.theme, slots, themePrefs };
}

// ── Resolution ─────────────────────────────────────────────────────────────────
function resolveSlot(s: PersistedState, theme: ThemeId, mode: ModeId): SlotPicks {
  const picks = s.slots[slotKey(theme, mode)] ?? {};
  const bg = picks.background;
  const fg = picks.foreground;
  return {
    // A remembered pick the palette no longer offers falls back to the default.
    background: bg != null && backgroundsOf(theme, mode).some((o) => o.value === bg) ? bg : defaultBackground(theme, mode),
    foreground: fg != null && foregroundsOf(theme, mode).some((o) => o.id === fg) ? fg : defaultForeground(theme, mode),
  };
}
function resolveThemePrefs(s: PersistedState, theme: ThemeId): ThemePrefs {
  return { ...THEME_PREF_DEFAULTS[theme], ...s.themePrefs[theme] };
}
export function resolveAppearance(s: PersistedState): AppearanceState {
  return {
    theme: s.theme,
    mode: s.mode,
    ...resolveSlot(s, s.theme, s.mode),
    ...resolveThemePrefs(s, s.theme),
    showItemIds: s.showItemIds,
    showLabels: s.showLabels,
    showSubitems: s.showSubitems,
    statusDisplay: s.statusDisplay,
  };
}

// ── Migration from the design-system kit's td-* keys (one-time, best effort) ───
function migrateLegacyKeys(): Partial<PersistedState> | null {
  if (typeof localStorage === "undefined") return null;
  const get = (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };
  const savedTheme = get("td-theme");
  const theme = savedTheme === "standard" ? "rounded" : savedTheme;
  const mode = get("td-mode");
  if (theme == null && mode == null) return null;
  const out: Partial<PersistedState> = { slots: {}, themePrefs: {} };
  if (isTheme(theme)) out.theme = theme;
  if (isMode(mode)) out.mode = mode;
  const bool = (k: string) => (get(k) == null ? undefined : get(k) !== "0");
  out.showItemIds = bool("td-show-ids");
  out.showLabels = bool("td-show-labels");
  const sd = get("td-status-display");
  if (sd && STATUS_DISPLAY_OPTIONS.some((o) => o.id === sd)) out.statusDisplay = sd as StatusDisplay;
  for (const t of THEME_IDS) {
    const legacyTheme = t === "rounded" ? "standard" : t;
    for (const m of MODE_IDS) {
      const background = get(`td-bg-${legacyTheme}-${m}`);
      const foreground = get(`td-fg-${legacyTheme}-${m}`);
      if (background != null || foreground != null) out.slots![slotKey(t, m)] = { background, foreground };
    }
    const prefs: Partial<ThemePrefs> = {};
    for (const key of THEME_PREF_KEYS) {
      const v = bool(`${THEME_PREF_KIT_KEYS[key]}-${legacyTheme}`);
      if (v !== undefined) prefs[key] = v;
    }
    if (Object.keys(prefs).length) out.themePrefs![t] = prefs;
  }
  // Strip undefined so the merge below keeps defaults.
  return JSON.parse(JSON.stringify(out));
}

// ── Store ──────────────────────────────────────────────────────────────────────
const persistedOf = (s: PersistedState): PersistedState => ({
  theme: s.theme,
  mode: s.mode,
  slots: s.slots,
  themePrefs: s.themePrefs,
  showItemIds: s.showItemIds,
  showLabels: s.showLabels,
  showSubitems: s.showSubitems,
  statusDisplay: s.statusDisplay,
});
/** A look as another copy holds it (the account's: shared/prefs.ts › appearance), before its ids are checked. */
export interface LooseLook {
  theme?: string;
  mode?: string;
  slots?: Record<string, Partial<SlotPicks>>;
  themePrefs?: Record<string, Partial<ThemePrefs>>;
  showItemIds?: boolean;
  showLabels?: boolean;
  showSubitems?: boolean;
  statusDisplay?: string;
}
/** A stored look over `base`: a theme, mode or option this version doesn't know falls back to `base`'s. */
function lookOver(p: LooseLook, base: PersistedState): PersistedState {
  const flag = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  return {
    theme: isTheme(p.theme) ? p.theme : base.theme,
    mode: isMode(p.mode) ? p.mode : base.mode,
    // Sparse: a slot or theme this version doesn't know is kept (another version's picks) and never resolved.
    slots: (p.slots ?? {}) as PersistedState["slots"],
    themePrefs: (p.themePrefs ?? {}) as PersistedState["themePrefs"],
    showItemIds: flag(p.showItemIds, base.showItemIds),
    showLabels: flag(p.showLabels, base.showLabels),
    showSubitems: flag(p.showSubitems, base.showSubitems),
    statusDisplay: STATUS_DISPLAY_OPTIONS.find((o) => o.id === p.statusDisplay)?.id ?? base.statusDisplay,
  };
}
/** Two looks with the same picks, whatever their key order (the account's copy comes back from jsonb reordered). */
function sameLook(a: PersistedState, b: PersistedState) {
  const canonical = (v: unknown): unknown =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().flatMap((k) => ((v as Record<string, unknown>)[k] === undefined ? [] : [[k, canonical((v as Record<string, unknown>)[k])]])))
      : v;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}
const editListeners = new Set<() => void>();

export type AppearancePatch = Partial<Omit<AppearanceState, "theme" | "mode">> & { theme?: ThemeId; mode?: ModeId };

interface AppearanceStore extends PersistedState {
  /** Patch one or more preferences. Background / Foreground write the current theme × mode slot;
   *  the per-theme preferences (Colorize, Suggest, Sidebar-left, Row dividers, Sidebar icons) write the current theme; changing theme
   *  or mode brings that slot's picks back. */
  set: (patch: AppearancePatch) => void;
  reset: () => void;
}

export const useAppearanceStore = create<AppearanceStore>()(
  persist(
    (set, get) => ({
      ...PERSISTED_DEFAULTS,
      set: (patch) => {
        const cur = get();
        const theme = patch.theme && isTheme(patch.theme) ? patch.theme : cur.theme;
        const mode = patch.mode && isMode(patch.mode) ? patch.mode : cur.mode;
        const next: Partial<PersistedState> = { theme, mode };
        if (patch.background !== undefined || patch.foreground !== undefined) {
          const key = slotKey(theme, mode);
          const slot = { ...cur.slots[key] };
          if (patch.background !== undefined) slot.background = patch.background;
          if (patch.foreground !== undefined) {
            slot.foreground =
              patch.foreground != null && !foregroundsOf(theme, mode).some((o) => o.id === patch.foreground)
                ? slot.foreground
                : patch.foreground;
          }
          next.slots = { ...cur.slots, [key]: slot };
        }
        const themePrefPatch: Partial<ThemePrefs> = {};
        for (const key of THEME_PREF_KEYS) if (patch[key] !== undefined) themePrefPatch[key] = patch[key];
        if (Object.keys(themePrefPatch).length) {
          next.themePrefs = { ...cur.themePrefs, [theme]: { ...cur.themePrefs[theme], ...themePrefPatch } };
        }
        if (patch.showItemIds !== undefined) next.showItemIds = patch.showItemIds;
        if (patch.showLabels !== undefined) next.showLabels = patch.showLabels;
        if (patch.showSubitems !== undefined) next.showSubitems = patch.showSubitems;
        if (patch.statusDisplay !== undefined && STATUS_DISPLAY_OPTIONS.some((o) => o.id === patch.statusDisplay)) {
          next.statusDisplay = patch.statusDisplay;
        }
        set(next);
        edited(cur);
      },
      reset: () => {
        const cur = get();
        set({ ...PERSISTED_DEFAULTS });
        edited(cur);
      },
    }),
    {
      name: APPEARANCE_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => persistedOf(s),
      merge: (persisted, current) => {
        const legacy = persisted == null ? migrateLegacyKeys() : null;
        return { ...current, ...lookOver((persisted as Partial<PersistedState> | undefined) ?? legacy ?? {}, current) };
      },
      version: APPEARANCE_STORAGE_VERSION,
      migrate: migrateStoredAppearance,
    },
  ),
);

/** Tell the edit listeners when a `set` or `reset` changed the look. */
function edited(before: PersistedState) {
  if (sameLook(persistedOf(before), persistedOf(useAppearanceStore.getState()))) return;
  hinted = null;
  for (const listener of editListeners) listener();
}

// ── The account's copy (app/appearanceSync.ts) ─────────────────────────────────
/** The look as this browser persists it: what the account keeps (shared/prefs.ts › appearance). */
export type StoredLook = PersistedState;
export const appearanceSnapshot = (): StoredLook => persistedOf(useAppearanceStore.getState());
/**
 * The look a log-in carried to this page (`takeLookHint`), while nothing replaced it: only theme and mode, and
 * not this device's pick, so it is never saved to an account as one.
 */
let hinted: StoredLook | null = null;
/** Whether a look is the defaults, or the look a log-in carried: nothing was picked here. */
export const isDefaultAppearance = (look: StoredLook) => sameLook(look, PERSISTED_DEFAULTS) || (hinted != null && sameLook(look, hinted));
/**
 * Show a look that comes from elsewhere — the account's copy, or the defaults for `null` — applied and cached like
 * any change, but not an edit: the edit listeners don't hear it. Values this version doesn't know fall back.
 */
export function adoptAppearance(look: LooseLook | null) {
  hinted = null;
  const next = lookOver(look ?? {}, PERSISTED_DEFAULTS);
  if (!sameLook(next, appearanceSnapshot())) useAppearanceStore.setState(next);
}
/**
 * Cache a look for the next page load only, as `adoptAppearance` would store it, while this page keeps showing its own:
 * a log-in about to load the app, whose first paint then comes in that look (index.html's pre-paint script).
 */
export function cacheAppearance(look: LooseLook | null) {
  const { name, storage, version } = useAppearanceStore.persist.getOptions();
  try {
    if (name && storage) void storage.setItem(name, { state: lookOver(look ?? {}, PERSISTED_DEFAULTS), version: version ?? 0 });
  } catch {
    // No storage: the load shows the cached look, then the account's.
  }
}
/** Hear every edit made here through `set` / `reset`; not adopted looks, nor another tab's. Returns the unsubscribe. */
export function onAppearanceEdit(listener: () => void): () => void {
  editListeners.add(listener);
  return () => void editListeners.delete(listener);
}

// ── DOM side effects ───────────────────────────────────────────────────────────
export function applyAppearance(a: AppearanceState) {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  el.setAttribute("data-theme", a.theme);
  el.setAttribute("data-mode", a.mode);
  if (a.background) el.style.setProperty("--chrome-canvas", a.background);
  else el.style.removeProperty("--chrome-canvas");
  const fg = foregroundsOf(a.theme, a.mode).find((o) => o.id === a.foreground);
  const bg = backgroundsOf(a.theme, a.mode).find((o) => o.value === a.background);
  const surfaces: Array<[string, string]> | null = fg
    ? [["--surface-list", fg.list], ["--surface-card", fg.card], ["--surface-panel", fg.panel]]
    : bg?.surfaces
      ? [["--surface-list", bg.value], ["--surface-card", bg.value], ["--surface-panel", bg.value]]
      : null;
  for (const name of ["--surface-list", "--surface-card", "--surface-panel"]) {
    const v = surfaces?.find(([n]) => n === name)?.[1];
    if (v) el.style.setProperty(name, v);
    else el.style.removeProperty(name);
  }
  el.setAttribute("data-colorize-columns", a.colorizeColumns ? "true" : "false");
  el.setAttribute("data-sidebar-side", a.sidebarLeft ? "left" : "right");
  el.setAttribute("data-row-dividers", a.rowDividers ? "true" : "false");
  const barColor = a.background ?? defaultBackground(a.theme, a.mode);
  if (barColor) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", barColor);
  applyFavicon(a.theme, a.mode, a.background);
}

/**
 * The first page after a log-in on a device with nothing stored starts in the account's theme and mode
 * (shared/lookHint.ts), as index.html's pre-paint script painted them, and caches them for the next load. A device with
 * a look of its own keeps it until the account's preferences answer (another account's stored workspace may answer
 * first: client/auth.ts › ensureBrowserSession). The cookie is used once either way.
 */
function takeLookHint() {
  const hint = lookHintIn(document.cookie);
  if (!hint) return;
  document.cookie = `${LOOK_COOKIE}=; Max-Age=0; Path=${ROOT_PATH}`;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(APPEARANCE_STORAGE_KEY);
  } catch {
    return;
  }
  if (stored != null || !isTheme(hint.theme) || !isMode(hint.mode)) return;
  adoptAppearance(hint);
  hinted = appearanceSnapshot();
}

if (typeof window !== "undefined") {
  takeLookHint();
  applyAppearance(resolveAppearance(useAppearanceStore.getState()));
  useAppearanceStore.subscribe((s) => applyAppearance(resolveAppearance(s)));
  // Another tab changed the preference: re-read and re-apply.
  window.addEventListener("storage", (e) => {
    if (e.key === APPEARANCE_STORAGE_KEY) void useAppearanceStore.persist.rehydrate();
  });
}

// ── Hook ───────────────────────────────────────────────────────────────────────
export interface Appearance extends AppearanceState {
  set: (patch: AppearancePatch) => void;
  reset: () => void;
  backgrounds: ReadonlyArray<ThemeBackground>;
  foregrounds: ReadonlyArray<ThemeForeground>;
}

/** The resolved appearance plus `set` / `reset` and the pickable palettes for the current theme × mode. */
export function useAppearance(): Appearance {
  const theme = useAppearanceStore((s) => s.theme);
  const mode = useAppearanceStore((s) => s.mode);
  const slots = useAppearanceStore((s) => s.slots);
  const themePrefs = useAppearanceStore((s) => s.themePrefs);
  const showItemIds = useAppearanceStore((s) => s.showItemIds);
  const showLabels = useAppearanceStore((s) => s.showLabels);
  const showSubitems = useAppearanceStore((s) => s.showSubitems);
  const statusDisplay = useAppearanceStore((s) => s.statusDisplay);
  const set = useAppearanceStore((s) => s.set);
  const reset = useAppearanceStore((s) => s.reset);
  return useMemo(
    () => ({
      ...resolveAppearance({ theme, mode, slots, themePrefs, showItemIds, showLabels, showSubitems, statusDisplay }),
      set,
      reset,
      backgrounds: backgroundsOf(theme, mode),
      foregrounds: foregroundsOf(theme, mode),
    }),
    [theme, mode, slots, themePrefs, showItemIds, showLabels, showSubitems, statusDisplay, set, reset],
  );
}

/** Subscribe only to one resolved per-theme preference, including its default. */
export function useThemePreference(key: keyof ThemePrefs): boolean {
  return useAppearanceStore((s) => s.themePrefs[s.theme]?.[key] ?? THEME_PREF_DEFAULTS[s.theme][key]);
}

/** Whether the current theme shows project icon glyphs (Minimal leads with the name instead). */
export function useProjectIcons(): boolean {
  return useAppearanceStore((s) => getTheme(s.theme).projectIcons);
}

/** Whether the sidebar's rows lead with their glyph: always where the theme shows project icons, by choice in Minimal. */
export function useSidebarIcons(): boolean {
  return useAppearanceStore((s) => getTheme(s.theme).projectIcons || (s.themePrefs[s.theme]?.sidebarIcons ?? THEME_PREF_DEFAULTS[s.theme].sidebarIcons));
}

/** Non-React read (tests, imperative code). */
export const getAppearance = () => resolveAppearance(useAppearanceStore.getState());

// Dev only: lets browser tests and the console drive the store (`window.__todoi.appearance`).
if (import.meta.env.DEV && typeof window !== "undefined") {
  const w = window as unknown as { __todoi?: Record<string, unknown> };
  w.__todoi = { ...w.__todoi, appearance: { store: useAppearanceStore, get: getAppearance } };
}
