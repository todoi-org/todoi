import { describe, expect, it } from "vitest";

import type { Item } from "./api";
import { optimisticMove, optimisticUpdate } from "./itemOptimism";
import { optimisticCreate } from "./mutations";

const item = (id: string, over: Partial<Item> = {}): Item => ({ id, projectId: "p", listId: "l1", parentItemId: null, keyNumber: 1, title: id, description: null, status: null, priorStatus: null, done: false, priority: null, startDate: null, dueDate: null, dueTime: null, repeatRule: null, repeatCount: 0, cover: null, notification: null, unread: false, position: 0, createdBy: null, archivedAt: null, deletedAt: null, createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "", labelIds: [], assigneeIds: [], attachmentCount: 0, ...over }) as Item;
const order = (items: Item[], listId = "l1") => items.filter((i) => i.listId === listId && !i.parentItemId).sort((a, b) => a.position - b.position).map((i) => `${i.id}@${i.position}`);
const dest = { listId: "l1", projectId: "p", statusRole: null };

describe("optimisticCreate", () => {
  // Gaps and ties, as archived or concurrently placed items leave them; the server renumbers the same way.
  const items = [item("b", { position: 4 }), item("a", { position: 1 }), item("c", { position: 4, createdAt: "2026-09-02T00:00:00.000Z" }), item("x", { listId: "l2", position: 0 }), item("sub", { parentItemId: "a", position: 9 })];

  it("places at the top or the end and renumbers the List's top-level items like the API", () => {
    expect(order(optimisticCreate(items, { id: "new", title: "New", position: "top" }, dest))).toEqual(["new@0", "a@1", "b@2", "c@3"]);
    expect(order(optimisticCreate(items, { id: "new", title: "New" }, dest))).toEqual(["a@0", "b@1", "c@2", "new@3"]);
    expect(order(optimisticCreate([], { id: "new", title: "New", position: "top" }, dest))).toEqual(["new@0"]);
    expect(order(optimisticCreate(items, { id: "new", title: "New" }, dest), "l2")).toEqual(["x@0"]);
  });

  it("takes the Status from the List's role, done in a Done list, unless one is given", () => {
    const made = (statusRole: Item["status"], status?: Item["status"]) => optimisticCreate([], { id: "new", title: "New", status }, { ...dest, statusRole }).at(-1)!;
    expect(made("DOING")).toMatchObject({ status: "DOING", done: false });
    expect(made("DONE")).toMatchObject({ status: "DONE", done: true, priorStatus: null });
    expect(made("DONE", "TODO")).toMatchObject({ status: "TODO", done: false });
    expect(made(null)).toMatchObject({ status: null, done: false });
  });

  it("puts subitems last without renumbering the List", () => {
    const next = optimisticCreate(items, { id: "s2", title: "Sub", parentItemId: "a" }, dest);
    expect(next.find((i) => i.id === "s2")).toMatchObject({ parentItemId: "a", position: 10 });
    expect(order(next)).toEqual(order(items));
  });
  it("preserves unchanged records while replacing siblings whose positions shift", () => {
    const records = [item("a"), item("b", { position: 1 }), item("other", { listId: "l2" })];
    records.forEach(Object.freeze);
    Object.freeze(records);
    const bottom = optimisticCreate(records, { id: "new", title: "New" }, dest);
    expect(bottom.slice(0, records.length)).toEqual(records);
    bottom.slice(0, records.length).forEach((record, i) => expect(record).toBe(records[i]));
    const top = optimisticCreate(records, { id: "new", title: "New", position: "top" }, dest);
    expect(top[0]).not.toBe(records[0]);
    expect(top[1]).not.toBe(records[1]);
    expect(top[2]).toBe(records[2]);
    expect(records.map((record) => record.position)).toEqual([0, 1, 0]);
  });
});

describe("optimisticMove", () => {
  const project = { linkStatuses: true, lists: [{ id: "l1", statusRole: "DOING" as const }, { id: "l2", statusRole: "DONE" as const }, { id: "l3", statusRole: null }] };
  const items = [item("a", { status: "DOING" }), item("b", { position: 1, status: "DOING" }), item("x", { listId: "l2", status: "DONE", done: true })];
  const a = (rows: Item[]) => rows.find((i) => i.id === "a");

  it("predicts the Status the new List gives the Item with its place, as the API does", () => {
    const moved = optimisticMove(items, "a", "l2", 1, project);
    expect(a(moved)).toMatchObject({ listId: "l2", position: 1, status: "DONE", done: true, priorStatus: "DOING" });
    expect(order(moved, "l2")).toEqual(["x@0", "a@1"]);
    // Its Undo, a move back, takes the first List's Status again
    expect(a(optimisticMove(moved, "a", "l1", 0, project))).toMatchObject({ listId: "l1", position: 0, status: "DOING", done: false, priorStatus: null });
  });

  it("leaves the Status alone with the setting off, without the Project, into a List without a role, and within the List", () => {
    expect(a(optimisticMove(items, "a", "l2", 0, { ...project, linkStatuses: false }))).toMatchObject({ listId: "l2", status: "DOING", done: false });
    expect(a(optimisticMove(items, "a", "l2", 0, null))).toMatchObject({ listId: "l2", status: "DOING", done: false });
    expect(a(optimisticMove(items, "a", "l3", 0, project))).toMatchObject({ listId: "l3", status: "DOING", done: false });
    const reordered = optimisticMove(items, "b", "l1", 0, project);
    expect(order(reordered)).toEqual(["b@0", "a@1"]);
    expect(reordered.find((i) => i.id === "b")).toMatchObject({ status: "DOING", done: false });
  });
});

describe("optimisticUpdate", () => {
  const project = { checkedMove: null, linkStatuses: true, lists: [{ id: "l1", statusRole: "TODO" as const, hidden: false }, { id: "l2", statusRole: "DONE" as const, hidden: false }] };
  const items = [item("a", { status: "TODO" }), item("x", { listId: "l2", position: 3 }), item("sub", { parentItemId: "a", position: 0 })];

  it("predicts a check taking the Item and its subitems to the end of the Done list, and the uncheck back", () => {
    const checked = optimisticUpdate(items, "a", {}, { done: true }, project);
    expect(checked.find((i) => i.id === "a")).toMatchObject({ listId: "l2", priorListId: "l1", position: 4, status: "DONE", done: true });
    expect(checked.find((i) => i.id === "sub")).toMatchObject({ listId: "l2" });
    const back = optimisticUpdate(checked, "a", {}, { done: false }, project);
    expect(back.find((i) => i.id === "a")).toMatchObject({ listId: "l1", priorListId: null, status: "TODO", done: false });
  });

  it("unticks a recurring Item's Subitems when it moves on to its next due, and ticks the same ones again on Undo", () => {
    const weekly = item("w", { status: "TODO", dueDate: "2026-09-12", repeatRule: { freq: "weekly" } });
    const family = [weekly, item("s1", { parentItemId: "w", status: "DONE", done: true, priorStatus: "TODO" }), item("s2", { parentItemId: "w" }), item("s3", { parentItemId: "w", status: "DONE", done: true }), item("other", { status: "DONE", done: true })];
    const ticks = (rows: Item[]) => rows.filter((i) => i.parentItemId === "w").map((i) => `${i.id}:${i.done ? "x" : " "}:${i.status}`);
    const rolled = optimisticUpdate(family, "w", {}, { done: true, ifDue: "2026-09-12" }, project);
    expect(rolled.find((i) => i.id === "w")).toMatchObject({ dueDate: "2026-09-19", done: false, listId: "l1" });
    expect(ticks(rolled)).toEqual(["s1: :TODO", "s2: :null", "s3: :null"]);
    expect(rolled.find((i) => i.id === "other")).toBe(family[4]);
    const undone = optimisticUpdate(rolled, "w", { dueDate: "2026-09-12", repeatCount: 0 }, { retickSubitems: ["s1", "s3"] }, project);
    expect(undone.filter((i) => i.parentItemId === "w")).toEqual(family.filter((i) => i.parentItemId === "w"));
    // A completion the Item has already moved on from (a retry) leaves its Subitems alone.
    expect(ticks(optimisticUpdate(family.map((i) => (i.id === "w" ? { ...i, dueDate: "2026-09-19" } : i)), "w", {}, { done: true, ifDue: "2026-09-12" }, project))).toEqual(ticks(family));
  });

  it("keeps the agent's AI and who answers for it when another person is named, and drops them with the agent", () => {
    const facts = { model: "Claude Opus 5.6", for: [{ name: "Martin" }], ai: { provider: "Claude", model: "Opus", version: "5.6" } };
    const scouted = [item("a", { creator: { userId: "u1", agent: "Scout", ...facts } })];
    const corrected = (creator: Item["creator"]) => optimisticUpdate(scouted, "a", { creator }, {}, project)[0]!.creator;
    expect(corrected({ userId: "u2", agent: "Scout" })).toEqual({ userId: "u2", agent: "Scout", ...facts, edit: { by: "", at: expect.any(String) } });
    expect(corrected({ userId: "u1", agent: "Codex" })).toEqual({ userId: "u1", agent: "Codex", edit: { by: "", at: expect.any(String) } });
  });

  it("moves nothing without the Project, with the setting off, or for a Status edit", () => {
    expect(optimisticUpdate(items, "a", {}, { done: true }, null).find((i) => i.id === "a")).toMatchObject({ listId: "l1", done: true });
    expect(optimisticUpdate(items, "a", {}, { done: true }, { ...project, checkedMove: false }).find((i) => i.id === "a")).toMatchObject({ listId: "l1", done: true });
    expect(optimisticUpdate(items, "a", {}, { status: "DONE" }, project).find((i) => i.id === "a")).toMatchObject({ listId: "l1", done: true });
  });
});
