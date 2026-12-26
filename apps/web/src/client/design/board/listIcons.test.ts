import { describe, expect, it } from "vitest";

import { iconColorVar, listGlyph, listIconFor } from "./listIcons";

const icon = (...args: Parameters<typeof listIconFor>) => listIconFor(...args).icon;

describe("listIconFor", () => {
  it("picks the glyph from the name alone where no role is passed", () => {
    expect(icon("New")).toBe("circle-dashed");
    expect(icon("Backlog")).toBe("archive");
    expect(icon("To-do")).toBe("circle-todo");
    expect(icon("Doing")).toBe("circle-dot");
    expect(icon("Done")).toBe("circle-check");
    expect(icon("In review")).toBe("circle-ellipsis");
    expect(icon("Blocked")).toBe("circle-alert");
    expect(icon("On hold")).toBe("circle-pause");
    expect(icon("Ongoing")).toBe("infinity");
    expect(icon("Cancelled")).toBe("circle-x");
    expect(icon("Duplicate")).toBe("circle-x");
    expect(icon("Groceries")).toBe("circle");
    expect(icon(null)).toBe("circle");
  });

  it("matches whole words, so a name that only contains a Status word stays plain", () => {
    expect(icon("Inactive")).toBe("circle");
    expect(icon("Unfinished")).toBe("circle");
  });

  it("keeps the name's glyph where the stored role agrees with the name", () => {
    expect(icon("Done", "DONE")).toBe("circle-check");
    expect(icon("In review", "REVIEW")).toBe("circle-ellipsis");
    expect(icon("Won't do", "CANCELED")).toBe("circle-x");
    expect(icon("Groceries", null)).toBe("circle");
    // No stage of its own, so no link either: the loose reading still gives it a glyph
    expect(icon("Waiting on client", null)).toBe("circle-pause");
    expect(icon("Evergreen", null)).toBe("infinity");
    expect(icon("Ongoing", "DOING")).toBe("infinity");
  });

  it("never looks linked to another Status than the List has", () => {
    // An unlinked "Done" list (somebody picked None)
    expect(icon("Done", null)).toBe("circle");
    // A role picked against the name, or for a name that says nothing
    expect(icon("Done", "DOING")).toBe("circle-dot");
    expect(icon("Ongoing", null)).toBe("circle");
    expect(icon("Ongoing", "BACKLOG")).toBe("archive");
    expect(icon("Finito", "DONE")).toBe("circle-check");
  });
});

describe("listGlyph", () => {
  it("shows the picked icon and color, and the automatic ones where none is picked", () => {
    expect(listGlyph({ name: "Doing", statusRole: "DOING" })).toEqual({ icon: "circle-dot", color: "var(--blue-500)" });
    expect(listGlyph({ name: "Doing", statusRole: "DOING", color: "teal" })).toEqual({ icon: "circle-dot", color: "var(--icon-teal)" });
    expect(listGlyph({ name: "Doing", statusRole: "DOING", icon: "rocket" })).toEqual({ icon: "rocket", color: "var(--blue-500)" });
    expect(listGlyph({ name: "Ideas", icon: "lightbulb", color: "amber" })).toEqual({ icon: "lightbulb", color: "var(--icon-amber)" });
  });

  it("ignores a color the palette doesn't have", () => {
    expect(iconColorVar("teal")).toBe("var(--icon-teal)");
    expect(iconColorVar("chartreuse")).toBeNull();
    expect(iconColorVar(null)).toBeNull();
    expect(listGlyph({ name: "Done", statusRole: "DONE", color: "x);background:red" }).color).toBe("var(--success-icon)");
  });
});
