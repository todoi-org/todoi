/* oxlint-disable design/no-raw-hex -- Fixtures exercise persisted palette values, not component styling. */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APPEARANCE_STORAGE_KEY, APPEARANCE_STORAGE_VERSION } from "./themes";

let storage: Map<string, string>;
beforeEach(() => {
  vi.resetModules();
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

function save(state: unknown, version = APPEARANCE_STORAGE_VERSION) {
  storage.set(APPEARANCE_STORAGE_KEY, JSON.stringify({ state, version }));
}

describe("appearance defaults and migration", () => {
  it("starts new devices in Rounded light on Powder and resets to the same preferences", async () => {
    const { APPEARANCE_DEFAULTS, getAppearance, useAppearanceStore } = await import("./appearance");
    expect(getAppearance()).toEqual(APPEARANCE_DEFAULTS);
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "light", background: "#a9c9ea", foreground: null, colorizeColumns: true, suggestShortcuts: true, rowDividers: true });
    useAppearanceStore.getState().set({ theme: "minimal", mode: "dark", background: "#121110", sidebarLeft: true });
    useAppearanceStore.getState().reset();
    expect(getAppearance()).toEqual(APPEARANCE_DEFAULTS);
  });

  it("migrates Standard and both saved mode palettes without losing preferences", async () => {
    save({
      theme: "standard", mode: "dark", showLabels: false,
      slots: { "standard-dark": { background: "#111b32", foreground: "pitch" }, "standard-light": { background: "#5ed8a9" }, "minimal-light": { background: "#f7f5f0" } },
      themePrefs: { standard: { colorizeColumns: false, suggestShortcuts: false, sidebarLeft: true } },
    }, 1);
    const { getAppearance, useAppearanceStore } = await import("./appearance");
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "dark", background: "#111b32", foreground: "pitch", showLabels: false, sidebarLeft: true, colorizeColumns: false, suggestShortcuts: false });
    const stored = JSON.parse(storage.get(APPEARANCE_STORAGE_KEY)!);
    expect(stored.version).toBe(APPEARANCE_STORAGE_VERSION);
    expect(stored.state.slots).not.toHaveProperty("standard-dark");
    expect(stored.state.themePrefs).not.toHaveProperty("standard");
    useAppearanceStore.getState().set({ mode: "light" });
    expect(getAppearance().background).toBe("#5ed8a9");
    useAppearanceStore.getState().set({ theme: "minimal" });
    expect(getAppearance().background).toBe("#f7f5f0");
  });

  it("preserves existing Minimal dark preferences and inactive Standard picks", async () => {
    save({ theme: "minimal", mode: "dark", slots: { "minimal-dark": { background: "#1b1917" }, "standard-light": { background: "#b191ea" } } }, 1);
    const { getAppearance, useAppearanceStore } = await import("./appearance");
    expect(getAppearance()).toMatchObject({ theme: "minimal", mode: "dark", background: "#1b1917" });
    useAppearanceStore.getState().set({ theme: "rounded", mode: "light" });
    expect(getAppearance().background).toBe("#b191ea");
  });

  it("still imports the design kit's old Standard keys", async () => {
    storage.set("td-theme", "standard");
    storage.set("td-mode", "light");
    storage.set("td-bg-standard-light", "#7c9fff");
    storage.set("td-sidebar-left-standard", "1");
    const { getAppearance } = await import("./appearance");
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "light", background: "#7c9fff", sidebarLeft: true });
  });

  it("remembers Row dividers per theme, on by default, and imports the kit's key", async () => {
    storage.set("td-theme", "minimal");
    storage.set("td-row-dividers-minimal", "0");
    const { getAppearance, useAppearanceStore } = await import("./appearance");
    expect(getAppearance()).toMatchObject({ theme: "minimal", rowDividers: false });
    useAppearanceStore.getState().set({ theme: "rounded" });
    expect(getAppearance().rowDividers).toBe(true);
    useAppearanceStore.getState().set({ theme: "minimal" });
    expect(getAppearance().rowDividers).toBe(false);
    useAppearanceStore.getState().set({ rowDividers: true });
    expect(getAppearance().rowDividers).toBe(true);
    expect(JSON.parse(storage.get(APPEARANCE_STORAGE_KEY)!).state.themePrefs).toEqual({ minimal: { rowDividers: true } });
    useAppearanceStore.getState().set({ rowDividers: false });
    useAppearanceStore.getState().reset();
    expect(getAppearance().rowDividers).toBe(true);
  });

  it("keeps Sidebar icons a Minimal choice, on by default; Rounded always shows them", async () => {
    const { getAppearance, useAppearanceStore } = await import("./appearance");
    useAppearanceStore.getState().set({ theme: "minimal" });
    expect(getAppearance()).toMatchObject({ theme: "minimal", sidebarIcons: true });
    useAppearanceStore.getState().set({ sidebarIcons: false });
    expect(JSON.parse(storage.get(APPEARANCE_STORAGE_KEY)!).state.themePrefs).toEqual({ minimal: { sidebarIcons: false } });
    useAppearanceStore.getState().set({ theme: "rounded" });
    expect(getAppearance().sidebarIcons).toBe(true);
    useAppearanceStore.getState().set({ theme: "minimal" });
    expect(getAppearance().sidebarIcons).toBe(false);
    useAppearanceStore.getState().reset();
    expect(getAppearance().sidebarIcons).toBe(true);
  });

  it("rehydrates current Rounded preferences", async () => {
    save({ theme: "rounded", mode: "dark", slots: { "rounded-dark": { foreground: "graphite" } } });
    const { getAppearance } = await import("./appearance");
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "dark", foreground: "graphite" });
  });
});

describe("the account's copy", () => {
  it("adopts a look from the account without telling the edit listeners, and caches it for the first paint", async () => {
    const { adoptAppearance, appearanceSnapshot, getAppearance, onAppearanceEdit } = await import("./appearance");
    const heard = vi.fn();
    onAppearanceEdit(heard);
    adoptAppearance({ theme: "rounded", mode: "light", slots: { "rounded-light": { background: "#f6d653" } }, showLabels: false });
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "light", background: "#f6d653", showLabels: false, showItemIds: true });
    expect(JSON.parse(storage.get(APPEARANCE_STORAGE_KEY)!).state).toEqual(appearanceSnapshot());
    expect(heard).not.toHaveBeenCalled();
  });

  it("starts an adopted look from the defaults, and falls back where this version doesn't know a value", async () => {
    save({ theme: "rounded", mode: "dark", showItemIds: false, themePrefs: { rounded: { sidebarLeft: true } } });
    const { adoptAppearance, appearanceSnapshot, getAppearance, isDefaultAppearance } = await import("./appearance");
    expect(isDefaultAppearance(appearanceSnapshot())).toBe(false);
    adoptAppearance({ theme: "sepia", mode: "dusk", statusDisplay: "sometimes", slots: { "minimal-light": { background: "#123456" } } });
    // The other person's Show item IDs and sidebar side don't carry over; an unknown theme, mode, option or pick falls back.
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "light", background: "#a9c9ea", showItemIds: true, sidebarLeft: false, statusDisplay: "informative" });
    adoptAppearance(null);
    expect(isDefaultAppearance(appearanceSnapshot())).toBe(true);
  });

  it("tells the edit listeners about each set or reset that changes the look, and nothing else", async () => {
    const { adoptAppearance, onAppearanceEdit, useAppearanceStore } = await import("./appearance");
    const heard = vi.fn();
    const stop = onAppearanceEdit(heard);
    useAppearanceStore.getState().set({ theme: "rounded", background: "#f6d653" });
    expect(heard).toHaveBeenCalledTimes(1);
    useAppearanceStore.getState().set({ theme: "rounded" });
    expect(heard).toHaveBeenCalledTimes(1);
    adoptAppearance({ theme: "minimal", mode: "dark" });
    expect(heard).toHaveBeenCalledTimes(1);
    useAppearanceStore.getState().reset();
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    useAppearanceStore.getState().set({ mode: "dark" });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("compares looks by their picks, not their key order (the account's copy comes back from jsonb reordered)", async () => {
    const { adoptAppearance, appearanceSnapshot, useAppearanceStore } = await import("./appearance");
    adoptAppearance({ theme: "rounded", mode: "light", slots: { "rounded-light": { background: "#f6d653" } } });
    const before = useAppearanceStore.getState().slots;
    const look = appearanceSnapshot();
    adoptAppearance(JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(look).reverse()))));
    expect(useAppearanceStore.getState().slots).toBe(before);
  });
});

describe("pre-paint appearance", () => {
  const html = readFileSync(new URL("../../../../index.html", import.meta.url), "utf8");
  const script = html.match(/<script>([\s\S]*?)<\/script>/)![1]!;
  function paint(cookie = "") {
    const attrs = Object.fromEntries([...html.matchAll(/(data-theme|data-mode)="([^"]+)"/g)].map((m) => [m[1], m[2]]));
    runInNewContext(script, { localStorage, document: { cookie, documentElement: { setAttribute: (key: string, value: string) => { attrs[key] = value; } } } });
    return attrs;
  }
  it("paints Rounded light before the app loads on a new device", () => {
    expect(paint()).toEqual({ "data-theme": "rounded", "data-mode": "light" });
  });
  it.each(["standard", "rounded"])("paints saved %s as Rounded before the app loads", (theme) => {
    save({ theme, mode: "dark" }, 1);
    expect(paint()).toEqual({ "data-theme": "rounded", "data-mode": "dark" });
  });
  it("keeps the defaults if storage is corrupt", () => {
    storage.set(APPEARANCE_STORAGE_KEY, "invalid JSON");
    expect(paint()).toEqual({ "data-theme": "rounded", "data-mode": "light" });
  });
  it("paints the look a log-in carries on a device with nothing stored", () => {
    expect(paint("td-home=account; td-look=rounded.dark")).toEqual({ "data-theme": "rounded", "data-mode": "dark" });
    expect(paint("td-look=minimal.dark; td-home=account")).toEqual({ "data-theme": "minimal", "data-mode": "dark" });
  });
  it("paints the stored look over the look a log-in carries", () => {
    save({ theme: "rounded", mode: "light" });
    expect(paint("td-look=minimal.dark")).toEqual({ "data-theme": "rounded", "data-mode": "light" });
  });
  it("keeps the defaults when a log-in's look names a theme or mode it doesn't know", () => {
    expect(paint("td-look=sepia.dark")).toEqual({ "data-theme": "rounded", "data-mode": "light" });
    expect(paint("td-look=minimal.dusk")).toEqual({ "data-theme": "rounded", "data-mode": "light" });
  });
});

describe("the look a log-in carries (shared/lookHint.ts)", () => {
  /** A browser page with `cookie`: the store module loads as the app does, then the cookie jar is returned */
  async function boot(cookie: string) {
    const jar = new Map(cookie.split("; ").filter(Boolean).map((c) => c.split("=") as [string, string]));
    const attrs: Record<string, string> = {};
    vi.stubGlobal("window", { addEventListener: () => undefined });
    vi.stubGlobal("document", {
      get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join("; "); },
      set cookie(line: string) { const [pair, ...rest] = line.split(";"); const [k, v] = pair!.split("="); if (rest.some((r) => r.trim() === "Max-Age=0")) jar.delete(k!.trim()); else jar.set(k!.trim(), v!); },
      documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; }, style: { setProperty: () => undefined, removeProperty: () => undefined } },
      querySelector: () => ({ getAttribute: () => null, setAttribute: () => undefined }),
    });
    const appearance = await import("./appearance");
    return { ...appearance, jar, attrs };
  }

  it("starts a device with nothing stored in the account's theme and mode, and is used once", async () => {
    const { getAppearance, jar, attrs } = await boot("td-home=account; td-look=rounded.dark");
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "dark" });
    expect(attrs).toMatchObject({ "data-theme": "rounded", "data-mode": "dark" });
    expect(JSON.parse(storage.get(APPEARANCE_STORAGE_KEY)!).state).toMatchObject({ theme: "rounded", mode: "dark" });
    expect([...jar.keys()]).toEqual(["td-home"]);
  });

  it("leaves a look stored on the device to the account's preferences, and is used up", async () => {
    save({ theme: "rounded", mode: "light", slots: { "rounded-light": { background: "#f6d653" } } });
    const { getAppearance, jar } = await boot("td-look=minimal.dark");
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "light", background: "#f6d653" });
    expect(jar.size).toBe(0);
  });

  it("is no pick of this device's: it counts as the defaults until an edit or the account's look replaces it", async () => {
    const { adoptAppearance, appearanceSnapshot, isDefaultAppearance, useAppearanceStore } = await boot("td-look=rounded.dark");
    expect(isDefaultAppearance(appearanceSnapshot())).toBe(true);
    useAppearanceStore.getState().set({ showLabels: false });
    useAppearanceStore.getState().set({ showLabels: true });
    expect(appearanceSnapshot()).toMatchObject({ theme: "rounded", mode: "dark" });
    expect(isDefaultAppearance(appearanceSnapshot())).toBe(false);
    adoptAppearance({ theme: "rounded", mode: "dark" });
    expect(isDefaultAppearance(appearanceSnapshot())).toBe(false);
  });

  it("ignores a theme or mode this version doesn't know, but still uses it up", async () => {
    const { getAppearance, jar } = await boot("td-look=sepia.dark");
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "light" });
    expect(storage.has(APPEARANCE_STORAGE_KEY)).toBe(false);
    expect(jar.size).toBe(0);
  });
});
