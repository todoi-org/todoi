// The dropdown's search over the Device copy: the server's matching and order, on what this device holds.
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { keys } from "../data/queries";
import { searchDeviceCopy } from "./search";

const item = (id: string, title: string, more: Record<string, unknown> = {}) => ({ id, title, done: false, keyNumber: null, projectId: "p1", listId: "l1", parentItemId: null, updatedAt: "2026-12-01T00:00:00Z", ...more });

function client() {
  const qc = new QueryClient();
  qc.setQueryData(keys.groups, [{ id: "g1", keyPrefix: "MP", name: "Marketing", projects: [{ id: "p1", name: "Website", groupId: "g1" }] }]);
  qc.setQueryData(keys.project("p1"), { id: "p1", lists: [{ id: "l1", name: "To-do" }] });
  qc.setQueryData(keys.items({ projectId: "p1" }), [
    item("a", "Write the rotor copy", { keyNumber: 7, updatedAt: "2026-12-03T00:00:00Z" }),
    item("b", "Rotor blades", { keyNumber: 8 }),
    item("c", "Old rotor notes", { keyNumber: 9, done: true, updatedAt: "2026-12-09T00:00:00Z" }),
    item("d", "Check the rotor", { keyNumber: 10, parentItemId: "b", updatedAt: "2026-12-02T00:00:00Z" }),
  ]);
  qc.setQueryData(keys.items({ listId: "inbox" }), [item("e", "Rotor idea", { projectId: null, listId: "inbox-list" })]);
  // An archived Project's Items may still sit in the cache: not in the sidebar, so not searched.
  qc.setQueryData(keys.items({ projectId: "gone" }), [item("f", "Rotor in an archived Project", { projectId: "gone" })]);
  return qc;
}

describe("searchDeviceCopy", () => {
  it("matches titles anywhere, case-insensitively, in the server's order", () => {
    const hits = searchDeviceCopy(client(), "ROTOR");
    expect(hits.map((h) => h.id)).toEqual(["b", "e", "a", "d", "c"]);
  });
  it("says where each hit lives", () => {
    const hits = searchDeviceCopy(client(), "rotor");
    expect(hits.find((h) => h.id === "a")).toMatchObject({ projectName: "Website", listName: "To-do", keyPrefix: "MP", keyNumber: 7 });
    expect(hits.find((h) => h.id === "d")).toMatchObject({ parentItemId: "b", parentTitle: "Rotor blades" });
    expect(hits.find((h) => h.id === "e")).toMatchObject({ projectId: null, listName: "Inbox" });
  });
  it("looks up List details only for the returned hits and keeps parents outside the limit", () => {
    const qc = client();
    const read = vi.spyOn(qc, "getQueryData");
    expect(searchDeviceCopy(qc, "rotor", 1)).toMatchObject([{ id: "b", listName: "To-do" }]);
    expect(read.mock.calls.filter(([key]) => key[0] === keys.project("p1")[0])).toHaveLength(1);
    expect(searchDeviceCopy(qc, "MP-10", 1)).toMatchObject([{ id: "d", parentTitle: "Rotor blades" }]);
  });
  it("finds an Item by its key, with or without the prefix", () => {
    expect(searchDeviceCopy(client(), "MP-8").map((h) => h.id)).toEqual(["b"]);
    expect(searchDeviceCopy(client(), "8")[0]?.id).toBe("b");
    expect(searchDeviceCopy(client(), "XX-8")).toEqual([]);
  });
  it("leaves out Projects the sidebar doesn't hold, and an empty query", () => {
    expect(searchDeviceCopy(client(), "archived")).toEqual([]);
    expect(searchDeviceCopy(client(), "  ")).toEqual([]);
  });
});
