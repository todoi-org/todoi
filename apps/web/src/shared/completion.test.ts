import { describe, expect, it } from "vitest";

import { applyCompletion, checkedMoveTarget, complete, initialStatus, movesOnCheck, reopen, retick, statusChange, untickForNext, type CheckedMoveProject, type CompletionFields } from "./completion";

const open = (over: Partial<CompletionFields> = {}): CompletionFields => ({ status: "DOING", priorStatus: null, done: false, dueDate: null, repeatRule: null, repeatCount: 0, ...over });

describe("status invariant", () => {
  it("Done means done and remembers the Status to reopen with", () => {
    expect(statusChange(open(), "DONE")).toEqual({ status: "DONE", done: true, priorStatus: "DOING" });
    expect(reopen({ status: "DONE", done: true, priorStatus: "DOING" })).toEqual({ status: "DOING", done: false, priorStatus: null });
  });
  it("is idempotent: marking a done item done keeps what it reopens to", () => {
    const done = statusChange(open(), "DONE");
    expect(statusChange(done, "DONE")).toEqual(done);
    expect(complete({ ...open(), ...done }).patch).toEqual(done);
  });
  it("any other Status reopens and forgets", () => {
    expect(statusChange({ status: "DONE", done: true, priorStatus: "DOING" }, "TODO")).toEqual({ status: "TODO", done: false, priorStatus: null });
  });
  it("Canceled closes too: done, remembering the open Status, also when a Done item is canceled", () => {
    expect(statusChange(open(), "CANCELED")).toEqual({ status: "CANCELED", done: true, priorStatus: "DOING" });
    expect(statusChange({ status: "DONE", done: true, priorStatus: "REVIEW" }, "CANCELED")).toEqual({ status: "CANCELED", done: true, priorStatus: "REVIEW" });
    expect(reopen({ status: "CANCELED", done: true, priorStatus: "TODO" })).toEqual({ status: "TODO", done: false, priorStatus: null });
    expect(reopen({ status: "DONE", done: true, priorStatus: "CANCELED" })).toMatchObject({ status: null, done: false });
    // Review is open work: no box ticked
    expect(statusChange(open(), "REVIEW")).toEqual({ status: "REVIEW", done: false, priorStatus: null });
    expect(initialStatus("CANCELED")).toEqual({ status: "CANCELED", done: true, priorStatus: null });
  });
  it("never reopens into Done", () => {
    expect(reopen({ status: "DONE", done: true, priorStatus: "DONE" })).toMatchObject({ status: null, done: false });
    expect(reopen({ status: "DONE", done: true, priorStatus: null })).toMatchObject({ status: null, done: false });
  });
});

describe("completing a recurring item", () => {
  const weekly = { freq: "weekly" as const, ends: { type: "after" as const, count: 2 } };
  it("moves an open item to its next due and keeps it open", () => {
    const r = complete(open({ dueDate: "2026-09-12", repeatRule: weekly }));
    expect(r).toEqual({ patch: { dueDate: "2026-09-19", repeatCount: 1 }, occurrence: { from: "2026-09-12", next: "2026-09-19", count: 1, ended: false } });
  });
  it("is done on its last occurrence", () => {
    const r = complete(open({ dueDate: "2026-09-19", repeatRule: weekly, repeatCount: 1 }));
    expect(r).toEqual({ patch: { status: "DONE", done: true, priorStatus: "DOING", repeatCount: 2 }, occurrence: { from: "2026-09-19", next: null, count: 2, ended: true } });
  });
  it("without a due it completes like any item", () => {
    expect(complete(open({ repeatRule: weekly })).occurrence).toBeNull();
  });
});

describe("initialStatus", () => {
  it("starts an item in its list's Status, done only in a Done list", () => {
    expect(initialStatus("TODO")).toEqual({ status: "TODO", done: false, priorStatus: null });
    expect(initialStatus(null)).toEqual({ status: null, done: false, priorStatus: null });
    expect(initialStatus("DONE")).toEqual({ status: "DONE", done: true, priorStatus: null });
  });
});

describe("applyCompletion", () => {
  const daily = { freq: "daily" as const };
  it("done: true completes; a Done Status is literal", () => {
    expect(applyCompletion(open({ dueDate: "2026-09-12", repeatRule: daily }), { done: true }).patch).toEqual({ dueDate: "2026-09-13", repeatCount: 1 });
    expect(applyCompletion(open({ dueDate: "2026-09-12", repeatRule: daily }), { status: "DONE" })).toEqual({ patch: { status: "DONE", done: true, priorStatus: "DOING" }, occurrence: null });
  });
  it("Cancel Item (done with Canceled) closes as Canceled, also a recurring item, which ends instead of rolling on", () => {
    expect(applyCompletion(open({ dueDate: "2026-09-12", repeatRule: daily }), { done: true, status: "CANCELED" })).toEqual({ patch: { status: "CANCELED", done: true, priorStatus: "DOING" }, occurrence: null });
  });
  it("done: false reopens, to an explicit Status when one is given", () => {
    const done = open({ status: "DONE", done: true, priorStatus: "TODO" });
    expect(applyCompletion(done, { done: false }).patch).toEqual({ status: "TODO", done: false, priorStatus: null });
    expect(applyCompletion(done, { done: false, status: "BACKLOG" }).patch).toEqual({ status: "BACKLOG", done: false, priorStatus: null });
    expect(applyCompletion(done, {}).patch).toEqual({});
  });
  it("a retried completion of an occurrence the Item has moved on from changes nothing", () => {
    const moved = open({ dueDate: "2026-09-13", repeatRule: daily, repeatCount: 1 });
    expect(applyCompletion(moved, { done: true, ifDue: "2026-09-12" })).toEqual({ patch: {}, occurrence: null });
    expect(applyCompletion(moved, { done: true, ifDue: "2026-09-13" }).patch).toEqual({ dueDate: "2026-09-14", repeatCount: 2 });
    // only recurring items carry occurrences: a plain item is completed whatever due the request names
    expect(applyCompletion(open({ dueDate: "2026-09-13" }), { done: true, ifDue: "2026-09-12" }).patch).toMatchObject({ done: true });
  });
});

describe("Subitems of a recurring item", () => {
  const weekly = { freq: "weekly" as const, ends: { type: "after" as const, count: 2 } };
  const subitems = [
    { id: "ticked", status: "DONE" as const, done: true, priorStatus: "DOING" as const },
    { id: "ticked-no-status", status: "DONE" as const, done: true, priorStatus: null },
    { id: "open", status: "TODO" as const, done: false, priorStatus: null },
  ];
  it("start over unticked when the item moves on to its next due, each back to the Status it had", () => {
    const { occurrence } = complete(open({ dueDate: "2026-09-12", repeatRule: weekly }));
    expect(untickForNext(occurrence, subitems)).toEqual([
      { id: "ticked", patch: { status: "DOING", done: false, priorStatus: null } },
      { id: "ticked-no-status", patch: { status: null, done: false, priorStatus: null } },
    ]);
  });
  it("stay as they are on the last occurrence, on a plain completion and on a retried one", () => {
    expect(untickForNext(complete(open({ dueDate: "2026-09-19", repeatRule: weekly, repeatCount: 1 })).occurrence, subitems)).toEqual([]);
    expect(untickForNext(complete(open({ dueDate: "2026-09-19" })).occurrence, subitems)).toEqual([]);
    expect(untickForNext(applyCompletion(open({ dueDate: "2026-09-19", repeatRule: weekly }), { done: true, ifDue: "2026-09-12" }).occurrence, subitems)).toEqual([]);
  });
  it("are ticked again by the Undo exactly as they were", () => {
    const { occurrence } = complete(open({ dueDate: "2026-09-12", repeatRule: weekly }));
    for (const { id, patch } of untickForNext(occurrence, subitems)) {
      const before = subitems.find((s) => s.id === id)!;
      expect({ id, ...retick(patch) }).toEqual(before);
    }
  });
});

describe("a recurring range", () => {
  it("moves its start with its due, keeping the occurrence's length", () => {
    const r = complete(open({ startDate: "2026-09-10", dueDate: "2026-09-12", repeatRule: { freq: "weekly" } }));
    expect(r.patch).toEqual({ dueDate: "2026-09-19", startDate: "2026-09-17", repeatCount: 1 });
  });
});

describe("checked items move to Done", () => {
  const project = (over: Partial<CheckedMoveProject> = {}): CheckedMoveProject => ({
    checkedMove: null,
    linkStatuses: true,
    lists: [{ id: "todo", statusRole: "TODO", hidden: false }, { id: "done", statusRole: "DONE", hidden: false }, { id: "later", statusRole: null, hidden: false }],
    ...over,
  });
  const item = { listId: "todo", parentItemId: null, priorListId: null, done: false };

  it("follows the Status follows List setting until it is set", () => {
    expect(movesOnCheck({ checkedMove: null, linkStatuses: true })).toBe(true);
    expect(movesOnCheck({ checkedMove: null, linkStatuses: false })).toBe(false);
    expect(movesOnCheck({ checkedMove: true, linkStatuses: false })).toBe(true);
    expect(movesOnCheck({ checkedMove: false, linkStatuses: true })).toBe(false);
  });
  it("moves a checked item to the first visible Done list, and back on uncheck", () => {
    expect(checkedMoveTarget(item, true, project())).toBe("done");
    expect(checkedMoveTarget({ ...item, listId: "done", priorListId: "todo", done: true }, false, project())).toBe("todo");
    expect(checkedMoveTarget(item, true, project({ lists: [{ id: "todo", statusRole: "TODO", hidden: false }, { id: "done", statusRole: "DONE", hidden: true }] }))).toBeNull();
  });
  it("leaves subitems, unchanged done states, Inbox items and switched-off projects alone", () => {
    expect(checkedMoveTarget({ ...item, parentItemId: "p" }, true, project())).toBeNull();
    expect(checkedMoveTarget(item, false, project())).toBeNull();
    expect(checkedMoveTarget(item, true, null)).toBeNull();
    expect(checkedMoveTarget(item, true, project({ checkedMove: false }))).toBeNull();
    expect(checkedMoveTarget({ ...item, listId: "done" }, true, project())).toBeNull();
  });
  it("takes a canceled item to the first visible Canceled List, and back on Reopen; without one it stays", () => {
    const withCanceled = project({ lists: [...project().lists, { id: "dropped", statusRole: "CANCELED", hidden: false }] });
    expect(checkedMoveTarget(item, true, withCanceled, "CANCELED")).toBe("dropped");
    expect(checkedMoveTarget(item, true, withCanceled, "DONE")).toBe("done");
    expect(checkedMoveTarget({ ...item, listId: "dropped", priorListId: "todo", done: true }, false, withCanceled)).toBe("todo");
    expect(checkedMoveTarget(item, true, project(), "CANCELED")).toBeNull();
    expect(checkedMoveTarget(item, true, project({ ...withCanceled, checkedMove: false }), "CANCELED")).toBeNull();
  });
  it("only sends an item back from a Done list to a list that still exists", () => {
    expect(checkedMoveTarget({ ...item, listId: "later", priorListId: "todo", done: true }, false, project())).toBeNull();
    expect(checkedMoveTarget({ ...item, listId: "done", priorListId: "gone", done: true }, false, project())).toBeNull();
  });
});
