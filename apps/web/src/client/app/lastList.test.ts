// Where N puts a new Item: the last used List of the Project on screen, the last open or the last used one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

const load = () => import("./lastList");
const projects = [
  { id: "p1", lists: [{ id: "p1-todo" }, { id: "p1-doing" }] },
  { id: "p2", lists: [{ id: "p2-todo" }, { id: "p2-done" }] },
  { id: "p3" },
];

describe("noteListUsed", () => {
  it("keeps the last List per Project and the last Project, across a reload", async () => {
    const { noteListUsed, getLastLists, reloadLastLists } = await load();
    noteListUsed("p1", "p1-doing");
    noteListUsed("p2", "p2-done");
    reloadLastLists();
    expect(getLastLists()).toEqual({ project: "p2", byProject: { p1: "p1-doing", p2: "p2-done" } });
  });

  it("forgets the Projects used longest ago past 50", async () => {
    const { noteListUsed, getLastLists } = await load();
    for (let i = 0; i < 55; i++) noteListUsed(`p${i}`, `l${i}`);
    noteListUsed("p0", "l0");
    const kept = Object.keys(getLastLists().byProject);
    expect(kept).toHaveLength(50);
    expect(kept).toContain("p0");
    expect(kept).not.toContain("p5");
    expect(kept).toContain("p6");
  });

  it("reads broken storage as nothing used", async () => {
    storage.set("td-last-lists", "{not json");
    const { getLastLists } = await load();
    expect(getLastLists()).toEqual({ project: null, byProject: {} });
  });
});

describe("newItemTarget", () => {
  it("takes the Project on screen, in the List last used there", async () => {
    const { newItemTarget } = await load();
    const last = { project: "p2", byProject: { p1: "p1-doing", p2: "p2-done" } };
    expect(newItemTarget({ onScreen: "p1", lastOpen: "p2", projects, last })).toEqual({ projectId: "p1", listId: "p1-doing" });
  });

  it("falls back to the last open Project, then the last used, then the first", async () => {
    const { newItemTarget } = await load();
    const last = { project: "p2", byProject: { p2: "p2-done" } };
    expect(newItemTarget({ lastOpen: "p1", projects, last })).toEqual({ projectId: "p1", listId: "p1-todo" });
    expect(newItemTarget({ lastOpen: "gone", projects, last })).toEqual({ projectId: "p2", listId: "p2-done" });
    expect(newItemTarget({ projects, last: { project: "gone", byProject: {} } })).toEqual({ projectId: "p1", listId: "p1-todo" });
  });

  it("skips a List that is gone or hidden, and waits for Lists not loaded yet", async () => {
    const { newItemTarget } = await load();
    expect(newItemTarget({ onScreen: "p1", projects, last: { project: "p1", byProject: { p1: "hidden" } } })).toEqual({ projectId: "p1", listId: "p1-todo" });
    expect(newItemTarget({ onScreen: "p3", projects, last: { project: null, byProject: {} } })).toEqual({ projectId: "p3", listId: null });
  });

  it("has nowhere to go without Projects", async () => {
    const { newItemTarget } = await load();
    expect(newItemTarget({ projects: [], last: { project: "p1", byProject: {} } })).toBeNull();
  });
});
