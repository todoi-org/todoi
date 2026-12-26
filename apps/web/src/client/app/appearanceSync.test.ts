// Appearance per account: what the browser does with the account's look once its preferences load,
// and how edits reach the account. The API and the toast are stand-ins; the Appearance store is the real one.
/* oxlint-disable design/no-raw-hex -- Fixtures exercise persisted palette values, not component styling. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { APPEARANCE_STORAGE_KEY, APPEARANCE_STORAGE_VERSION } from "../design/core/themes";

const patch = vi.fn<(req: { json: { appearance: unknown } }) => Promise<Response>>();
const failed = vi.fn();
vi.mock("../data/api", () => ({ api: { api: { me: { prefs: { $patch: (req: { json: { appearance: unknown } }) => patch(req) } } } }, unwrap: (r: Response) => r }));
vi.mock("./feedback", () => ({ notifyFailure: (...args: unknown[]) => failed(...args) }));

let storage: Map<string, string>;
beforeEach(() => {
  vi.resetModules();
  patch.mockReset().mockResolvedValue(new Response("{}"));
  failed.mockReset();
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

const BUTTER = { theme: "rounded", mode: "light", slots: { "rounded-light": { background: "#f6d653" } } };
const cache = (state: unknown, account?: string) => {
  storage.set(APPEARANCE_STORAGE_KEY, JSON.stringify({ state, version: APPEARANCE_STORAGE_VERSION }));
  if (account) storage.set("td-appearance-account", account);
};
const load = async () => ({ ...(await import("./appearanceSync")), ...(await import("../design/core/appearance")) });
/** Let the queued save go out (it waits for the end of the task). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const sent = () => patch.mock.calls.map(([req]) => req.json.appearance);

describe("appearanceStep", () => {
  it("adopts the account's look, else keeps or uploads this browser's, unless it is another account's", async () => {
    const { appearanceStep } = await load();
    expect(appearanceStep(BUTTER, null, "ada", false)).toBe("adopt");
    expect(appearanceStep(BUTTER, "robin", "ada", true)).toBe("adopt");
    expect(appearanceStep(null, "robin", "ada", false)).toBe("defaults");
    expect(appearanceStep(null, null, "ada", false)).toBe("upload");
    expect(appearanceStep(null, "ada", "ada", false)).toBe("upload");
    expect(appearanceStep(null, null, "ada", true)).toBe("keep");
  });
});

describe("syncing the look with the account", () => {
  it("adopts the account's look over the cached one and claims the cache for the account", async () => {
    cache({ theme: "minimal", mode: "dark" }, "robin");
    const { getAppearance, syncAppearance } = await load();
    syncAppearance("ada", BUTTER);
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "light", background: "#f6d653" });
    expect(storage.get("td-appearance-account")).toBe("ada");
    expect(JSON.parse(storage.get(APPEARANCE_STORAGE_KEY)!).state).toMatchObject(BUTTER);
    await settle();
    expect(patch).not.toHaveBeenCalled();
  });

  it("saves this browser's look once to an account that has none yet (every account on the day this ships)", async () => {
    cache(BUTTER);
    const { appearanceSnapshot, syncAppearance } = await load();
    syncAppearance("robin", null);
    syncAppearance("robin", null);
    await settle();
    expect(sent()).toEqual([appearanceSnapshot()]);
    expect(storage.get("td-appearance-account")).toBe("robin");
  });

  it("starts a second account on a shared browser from the defaults, not the first one's look", async () => {
    cache(BUTTER, "robin");
    const { appearanceSnapshot, getAppearance, isDefaultAppearance, syncAppearance } = await load();
    syncAppearance("ada", null);
    expect(isDefaultAppearance(appearanceSnapshot())).toBe(true);
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "light" });
    expect(storage.get("td-appearance-account")).toBe("ada");
    await settle();
    expect(patch).not.toHaveBeenCalled();
  });

  it("leaves a browser that never picked a look alone", async () => {
    const { syncAppearance } = await load();
    syncAppearance("ada", null);
    await settle();
    expect(patch).not.toHaveBeenCalled();
  });

  it("never saves the look a log-in carried as a pick: a guest's stored workspace answering first keeps it, then the account's look lands", async () => {
    // A device with nothing stored; Ada's session began without the log-in form (shared/lookHint.ts)
    const jar = new Map([["td-look", "rounded.dark"]]);
    vi.stubGlobal("window", { addEventListener: () => undefined });
    vi.stubGlobal("document", {
      get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join("; "); },
      set cookie(line: string) { jar.delete(line.slice(0, line.indexOf("="))); },
      documentElement: { setAttribute: () => undefined, style: { setProperty: () => undefined, removeProperty: () => undefined } },
      querySelector: () => ({ getAttribute: () => null, setAttribute: () => undefined }),
    });
    storage.set("td-appearance-account", "guest");
    const { getAppearance, syncAppearance } = await load();
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "dark" });
    // The guest's stored workspace answers before the session is confirmed: nothing to save, the look stays
    syncAppearance("guest", null);
    await settle();
    expect(patch).not.toHaveBeenCalled();
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "dark" });
    syncAppearance("ada", { ...BUTTER, theme: "rounded", mode: "dark", slots: { "rounded-dark": { background: "#111b32" } } });
    expect(getAppearance()).toMatchObject({ theme: "rounded", mode: "dark", background: "#111b32" });
  });

  it("saves every edit once the account's look has synced, one save per task with the look as it ends", async () => {
    const { appearanceSnapshot, syncAppearance, useAppearanceStore } = await load();
    useAppearanceStore.getState().set({ mode: "dark" });
    await settle();
    // Before the account's look arrives, an edit stays here: the account's look replaces it.
    expect(patch).not.toHaveBeenCalled();
    syncAppearance("ada", BUTTER);
    useAppearanceStore.getState().set({ theme: "minimal" });
    useAppearanceStore.getState().set({ showLabels: false });
    await settle();
    expect(sent()).toEqual([appearanceSnapshot()]);
    expect(sent()[0]).toMatchObject({ theme: "minimal", showLabels: false, slots: BUTTER.slots });
  });

  it("doesn't adopt a copy that loads while an edit is on its way: the edit is newer", async () => {
    let answer: (r: Response) => void = () => undefined;
    patch.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { getAppearance, syncAppearance, useAppearanceStore } = await load();
    syncAppearance("ada", BUTTER);
    useAppearanceStore.getState().set({ background: "#5ed8a9" });
    await settle();
    syncAppearance("ada", BUTTER);
    expect(getAppearance().background).toBe("#5ed8a9");
    answer(new Response("{}"));
    await settle();
    syncAppearance("ada", { ...BUTTER, slots: { "rounded-light": { background: "#5ed8a9" } } });
    expect(getAppearance().background).toBe("#5ed8a9");
  });

  it("says so when the account refuses the look", async () => {
    patch.mockRejectedValue(new Error("Offline"));
    const { syncAppearance, useAppearanceStore } = await load();
    syncAppearance("ada", BUTTER);
    useAppearanceStore.getState().set({ mode: "dark" });
    await settle();
    expect(failed).toHaveBeenCalledWith(expect.any(Error), "Couldn't save your Appearance to your account: ");
  });

  it("does nothing on a page the browser tests pinned to its own look (dev only)", async () => {
    storage.set("td-appearance-pinned", "1");
    cache({ theme: "minimal", mode: "dark" });
    const { getAppearance, syncAppearance, useAppearanceStore } = await load();
    syncAppearance("ada", BUTTER);
    useAppearanceStore.getState().set({ showLabels: false });
    await settle();
    expect(getAppearance()).toMatchObject({ theme: "minimal", mode: "dark" });
    expect(patch).not.toHaveBeenCalled();
    expect(storage.has("td-appearance-account")).toBe(false);
  });
});
