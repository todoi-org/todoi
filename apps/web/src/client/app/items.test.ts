import { describe, expect, it } from "vitest";

import type { Item, Label } from "../data/api";
import { AT_END } from "../design/board/useItemDnd";
import { autoCover, coverOf, dueStateOf, keyOf, placeAmongAll, rowsByList, rowsForList } from "./items";

const item = (over: Partial<Item>): Item => ({ id: "x", projectId: "p", listId: "l1", parentItemId: null, keyNumber: 7, title: "T", description: null, status: "TODO", priorStatus: null, done: false, priority: null, startDate: null, dueDate: null, dueTime: null, repeatRule: null, repeatCount: 0, cover: null, notification: null, unread: false, position: 0, createdBy: null, archivedAt: null, deletedAt: null, createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "", labelIds: [], assigneeIds: [], attachmentCount: 0, ...over }) as Item;

describe("item helpers", () => {
  it("derives due state from today and done", () => {
    expect(dueStateOf({ dueDate: "2026-09-30", done: false }, "2026-10-01")).toBe("overdue");
    expect(dueStateOf({ dueDate: "2026-10-01", done: false }, "2026-10-01")).toBe("default");
    expect(dueStateOf({ dueDate: "2026-09-30", done: true }, "2026-10-01")).toBe("complete");
  });
  it("formats keys only with a prefix", () => {
    expect(keyOf({ keyNumber: 12 }, "MP")).toBe("MP-12");
    expect(keyOf({ keyNumber: 12 }, "")).toBeUndefined();
    expect(keyOf({ keyNumber: null }, "MP")).toBeUndefined();
  });
  it("resolves covers by attachment, sample or colour", () => {
    expect(coverOf(undefined)).toBeNull();
    expect(coverOf({ cover: { color: "blue" } })).toEqual({ color: "var(--label-blue)" });
    expect(coverOf({ cover: { attachmentId: "a1" } })).toMatchObject({ attachmentId: "a1" });
    expect(coverOf({ cover: { sample: "nope" } })).toBeNull();
  });
  it("builds rows per list with subitems, labels, people and order", () => {
    const labels = [{ id: "lb", name: "design", color: "pink" }] as Label[];
    const people = [{ id: "u1", name: "Lena", avatarColor: "teal" }];
    const items = [item({ id: "b", position: 1, title: "Second" }), item({ id: "a", position: 0, title: "First", labelIds: ["lb"], assigneeIds: ["u1"], dueDate: "2026-09-30", priority: "HIGH", attachmentCount: 2 }), item({ id: "s", parentItemId: "a", title: "Sub", labelIds: ["lb"], assigneeIds: ["u1"] }), item({ id: "o", listId: "l2", title: "Other" })];
    const rows = rowsForList(items, "l1", { prefix: "MP", labels, people, today: "2026-10-01" });
    expect(rows.map((r) => r.title)).toEqual(["First", "Second"]);
    expect(rows[0]).toMatchObject({ itemId: "MP-7", dueState: "overdue", priority: "High", attachments: 2, labels: [{ color: "pink", text: "design" }], assignees: [{ name: "Lena", color: "var(--label-teal)" }] });
    expect(rows[0]!.subitems).toMatchObject([{ title: "Sub", labels: [{ text: "design" }], assignees: [{ name: "Lena" }] }]);
    const sorted = rowsForList(items, "l1", { prefix: "MP", labels, people, today: "2026-10-01", order: (a, b) => b.title.localeCompare(a.title) });
    expect(sorted.map((r) => r.title)).toEqual(["Second", "First"]);
  });
  it("groups lists without mutating records and keeps child ordering within their list", () => {
    const items = [
      item({ id: "b", position: 1 }), item({ id: "a", position: 0 }),
      item({ id: "s2", parentItemId: "a", position: 2 }), item({ id: "s1", parentItemId: "a", position: 1 }),
      item({ id: "other", listId: "l2" }), item({ id: "wrong-list", listId: "l2", parentItemId: "a" }),
    ];
    const before = structuredClone(items);
    items.forEach(Object.freeze);
    Object.freeze(items);
    const rows = rowsByList(items, { prefix: "MP", labels: [], people: [], today: "2026-10-01" });
    expect(rows.get("l1")?.map((row) => row.id)).toEqual(["a", "b"]);
    expect(rows.get("l1")?.[0]?.subitems.map((row) => row.id)).toEqual(["s1", "s2"]);
    expect(rows.get("l2")?.map((row) => row.id)).toEqual(["other"]);
    expect(items).toEqual(before);
  });
});

describe("where a drop among the rows on the page lands among all of a List's Items", () => {
  // The page shows b, d and e; a, c and f are closed or filtered out. In another order than the List's, as the API may send them.
  const items = [...["f", "e", "d", "c", "b", "a"].map((id) => item({ id, position: "abcdef".indexOf(id) })), item({ id: "s", parentItemId: "b" }), item({ id: "x", listId: "l2" })];
  const shown = [{ id: "b" }, { id: "d" }, { id: "e" }];
  const order = (id: string, position: number, rows = shown, list = "l1") => {
    const all = items.filter((i) => i.listId === list && !i.parentItemId && i.id !== id).sort((a, b) => a.position - b.position).map((i) => i.id);
    all.splice(placeAmongAll(items, list, rows, id, position), 0, id);
    return all.join("");
  };
  it("takes the place in front of the row that follows", () => {
    expect(order("x", 0)).toBe("axbcdef");
    expect(order("x", 1)).toBe("abcxdef");
    expect(order("x", 2)).toBe("abcdxef");
  });
  it("goes right after the last row, in front of what is hidden below it", () => {
    expect(order("x", 3)).toBe("abcdexf");
  });
  it("counts without the row itself in its own List", () => {
    expect(order("b", 1)).toBe("acdbef");
    expect(order("e", 0)).toBe("aebcdf");
  });
  it("goes to the very end when the List took it as a whole, or shows no row", () => {
    expect(order("x", AT_END)).toBe("abcdefx");
    expect(order("x", 0, [])).toBe("abcdefx");
    expect(order("a", 0, [], "l3")).toBe("a");
  });
});

describe("the cover an Item takes when files are attached", () => {
  const pdf = { id: "pdf", image: false }, photo = { id: "photo", image: true }, sketch = { id: "sketch", image: true };
  it("is the first image of them, while the Item has no cover", () => {
    expect(autoCover({ cover: null }, [pdf, photo, sketch])).toEqual({ attachmentId: "photo" });
  });
  it("is none without an image", () => {
    expect(autoCover({ cover: null }, [pdf])).toBeNull();
    expect(autoCover({ cover: null }, [])).toBeNull();
  });
  it("keeps a cover the Item has: an image or a colour someone chose", () => {
    expect(autoCover({ cover: { attachmentId: "earlier" } }, [photo])).toBeNull();
    expect(autoCover({ cover: { color: "blue" } }, [photo])).toBeNull();
  });
  it("is none for an Item no longer there", () => {
    expect(autoCover(undefined, [photo])).toBeNull();
  });
});
