import { describe, expect, it } from "vitest";

import { IMPORT_LIMITS, importDocProblems, namesImporter, othersAssigned, type ImportPlan } from "./import";
import { docItem, type ProjectDoc } from "./projectDoc/model";

const me = { name: "Maya Lin", nickname: "ml", email: "maya@todoi.org" };

describe("namesImporter", () => {
  it("matches the full name, first name, handle or email in any case, with or without an @", () => {
    for (const a of ["Maya Lin", "maya", "@ML", "maya@todoi.org", "Maya@todoi.org", " maya "]) expect(namesImporter(a, me), a).toBe(true);
  });
  it("doesn't match someone else, part of a name or nothing", () => {
    for (const a of ["Mayan", "Lin", "Jo", "", null, undefined]) expect(namesImporter(a, me), String(a)).toBe(false);
    expect(namesImporter("ml", { ...me, nickname: null })).toBe(false);
  });
  it("counts the Items whose assignee is someone else", () => {
    const item = (assignee: string | null) => ({ title: "x", done: false, labels: [], assignee, subitems: [] });
    const plan: ImportPlan = { name: "P", lists: [{ name: "A", items: [item("maya"), item("Jo"), item(null), item("  ")] }, { name: "B", items: [item("Sam")] }], labels: [], warnings: [] };
    expect(othersAssigned(plan, me)).toBe(2);
  });
});

describe("importDocProblems Labels", () => {
  const withLabels = (count: number): ProjectDoc => ({
    title: "",
    uuid: null,
    lists: [{ id: null, name: "L", items: Array.from({ length: Math.ceil(count / 50) }, (_, i) => docItem(`Item ${i}`, { labels: Array.from({ length: Math.min(50, count - i * 50) }, (__, j) => `label ${i * 50 + j}`) })) }],
  });
  it("takes 5,000 distinct Labels and says so past that", () => {
    expect(IMPORT_LIMITS.labels).toBe(5000);
    expect(importDocProblems(withLabels(5000))).toEqual([]);
    expect(importDocProblems(withLabels(5001))).toEqual(["The file has 5,001 Labels; an import takes at most 5,000"]);
  });
});
