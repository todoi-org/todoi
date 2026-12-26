import { describe, expect, it, vi } from "vitest";

import { isStaleBuildError, reloadForNewBuild, whileReloading } from "./staleBuild";

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("isStaleBuildError", () => {
  it("knows a chunk that couldn't be loaded, in each browser's words", () => {
    for (const m of ["Failed to fetch dynamically imported module: https://staging.example.com/assets/SettingsScreen-abc.js", "Importing a module script failed.", "error loading dynamically imported module: https://x/assets/a.js", "Unable to preload CSS for /assets/a.css"]) expect(isStaleBuildError(new TypeError(m)), m).toBe(true);
  });
  it("leaves other failures alone", () => {
    expect(isStaleBuildError(new TypeError("Failed to fetch"))).toBe(false);
    expect(isStaleBuildError("Failed to fetch dynamically imported module")).toBe(false);
  });
});

describe("reloadForNewBuild", () => {
  it("reloads once, then not again within half a minute, then again after", () => {
    const storage = store(), reload = vi.fn();
    expect(reloadForNewBuild({ storage, reload, now: 1_000_000, online: true })).toBe(true);
    expect(reloadForNewBuild({ storage, reload, now: 1_010_000, online: true })).toBe(false);
    expect(reloadForNewBuild({ storage, reload, now: 1_031_000, online: true })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
  it("doesn't reload when the tab can't remember that it did", () => {
    const reload = vi.fn();
    const broken = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    expect(reloadForNewBuild({ storage: broken, reload, now: 1, online: true })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
  it("doesn't reload offline, where the chunk failed for want of a connection", () => {
    const storage = store(), reload = vi.fn();
    expect(reloadForNewBuild({ storage, reload, now: 1_000_000, online: false })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    // and the guard isn't spent: back online, the first try reloads
    expect(reloadForNewBuild({ storage, reload, now: 1_000_001, online: true })).toBe(true);
  });
});

describe("whileReloading", () => {
  it("passes a loaded module through", async () => {
    await expect(whileReloading(async () => ({ a: 1 }))()).resolves.toEqual({ a: 1 });
  });
  it("waits while the page reloads, then fails as a stale build when the tab stayed", async () => {
    vi.useFakeTimers();
    try {
      let settled: unknown = "pending";
      const load = whileReloading(async () => undefined, 10_000)();
      load.then((v) => (settled = v), (e: unknown) => (settled = e));
      await vi.advanceTimersByTimeAsync(9_999);
      expect(settled).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      expect(isStaleBuildError(settled)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
