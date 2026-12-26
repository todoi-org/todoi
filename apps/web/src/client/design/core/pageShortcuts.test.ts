import { beforeEach, describe, expect, it, vi } from "vitest";

import { PAGE_HINT_SIZE, PAGE_SHORTCUTS, pageHintId, pageShortcuts, takePageShortcuts, type PageHintId } from "./pageShortcuts";
import { SHORTCUT_SECTIONS } from "./shortcuts";

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

const ids = Object.keys(PAGE_SHORTCUTS) as PageHintId[];
const projectViews: PageHintId[] = ["board", "list", "calendar"];

describe("pageHintId", () => {
  it("names a Project view by the view, other pages by their path", () => {
    expect(pageHintId("list", "/website")).toBe("list");
    expect(pageHintId("calendar", "/p/abc")).toBe("calendar");
    expect(pageHintId(null, "/inbox")).toBe("inbox");
    expect(pageHintId(null, "/groups")).toBe("groups");
    expect(pageHintId(null, "/account")).toBe("settings");
    expect(pageHintId(null, "/search")).toBe("other");
  });
});

describe("PAGE_SHORTCUTS", () => {
  it("keeps a short set for each Project view and longer sets for other pages, with no duplicates", () => {
    for (const id of ids) {
      const set = pageShortcuts(id, { back: true });
      if (projectViews.includes(id)) expect(set, id).toHaveLength(3);
      else expect(set.length, id).toBeGreaterThanOrEqual(PAGE_HINT_SIZE * 2 - 1);
      expect(new Set(set.map((x) => x.keys.join(" "))).size, id).toBe(set.length);
    }
  });
  it("only names keys the shortcut map has", () => {
    const known = new Set(SHORTCUT_SECTIONS.flatMap((sec) => sec.rows.flatMap(([keys]) => keys)));
    for (const id of ids) for (const x of PAGE_SHORTCUTS[id]) for (const k of x.keys) expect(known, `${id}: ${x.label}`).toContain(k);
  });
  it("leaves edit keys out of a read-only view", () => {
    for (const id of projectViews) expect(pageShortcuts(id, { readOnly: true }), id).toHaveLength(2);
  });
  it("names G then ← only where there is a Project to go back to", () => {
    expect(pageShortcuts("settings", { back: true })[0]!.label).toBe("back to your Project");
    for (const id of ids) expect(pageShortcuts(id, { back: true }).some((x) => x.back), id).toBe(!projectViews.includes(id));
    expect(pageShortcuts("settings").some((x) => x.back)).toBe(false);
  });
});

describe("takePageShortcuts", () => {
  it("shows the next five on each arrival, round the whole set, per page", () => {
    const set = pageShortcuts("inbox");
    const seen: string[] = [];
    const rounds = Math.ceil(set.length / PAGE_HINT_SIZE);
    for (let i = 0; i < rounds; i++) {
      const got = takePageShortcuts("inbox");
      expect(got).toHaveLength(PAGE_HINT_SIZE);
      seen.push(...got.map((x) => x.label));
    }
    // Every key came up, the first five first
    expect(new Set(seen)).toEqual(new Set(set.map((x) => x.label)));
    expect(seen.slice(0, PAGE_HINT_SIZE)).toEqual(set.slice(0, PAGE_HINT_SIZE).map((x) => x.label));
    // Another page keeps its own place
    expect(takePageShortcuts("projects")[0]).toEqual(pageShortcuts("projects")[0]);
  });
  it("shows Project view keys in the same order on every visit, even with an old cursor", () => {
    localStorage.setItem("td-hint-page", JSON.stringify({ board: 10, list: 5, calendar: 5 }));
    for (const id of projectViews) {
      expect(takePageShortcuts(id)).toEqual(pageShortcuts(id));
      expect(takePageShortcuts(id)).toEqual(pageShortcuts(id));
    }
  });
  it("starts over when the stored place is unreadable", () => {
    localStorage.setItem("td-hint-page", "not json");
    expect(takePageShortcuts("inbox")[0]).toEqual(pageShortcuts("inbox")[0]);
  });
});
