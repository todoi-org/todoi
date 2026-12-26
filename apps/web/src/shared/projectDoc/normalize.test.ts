import { describe, expect, it } from "vitest";

import { docItem, docSubitem, type ProjectDoc } from "./model";
import { canonicalDoc, same, withIds } from "./normalize";

const doc = (over: Partial<ProjectDoc> = {}): ProjectDoc => ({ title: "Website", uuid: null, lists: [], ...over });

describe("withIds", () => {
  it("keeps the file's own ids and names what has none, or repeats one", () => {
    let n = 0;
    const out = withIds(doc({ lists: [{ id: "l1", name: "To do", items: [docItem("A", { id: "a", subitems: [docSubitem("A1", { id: "a" })] }), docItem("B")] }, { id: "l1", name: "Doing", items: [] }] }), () => `new${++n}`);
    const [first, second] = out.lists;
    expect([first!.id, first!.items[0]!.id]).toEqual(["l1", "a"]);
    const all = [first!.items[0]!.subitems[0]!.id, first!.items[1]!.id];
    expect(new Set(["a", ...all]).size).toBe(3);
    expect(second!.id).not.toBe("l1");
  });
  it("ends with a source of ids that repeats itself", () => {
    const out = withIds(doc({ lists: [{ id: null, name: "L", items: [docItem("A"), docItem("B"), docItem("C")] }] }), () => "same");
    expect(new Set(out.lists[0]!.items.map((x) => x.id)).size).toBe(3);
  });
});

describe("canonicalDoc", () => {
  it("orders Labels and assignees, so the order they were picked in is no difference", () => {
    const one = doc({ lists: [{ id: "l", name: "L", items: [docItem("A", { id: "a", labels: ["web", "Design"], assignees: ["sam", "robin"] })] }] });
    const other = doc({ lists: [{ id: "l", name: "L", items: [docItem("A", { id: "a", labels: ["Design", "web"], assignees: ["robin", "sam"] })] }] });
    expect(same(one, other)).toBe(false);
    expect(same(canonicalDoc(one), canonicalDoc(other))).toBe(true);
  });
});
