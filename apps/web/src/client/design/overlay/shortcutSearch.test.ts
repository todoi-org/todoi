import { describe, expect, it } from "vitest";

import type { ShortcutSection } from "../core/shortcuts";
import { SHORTCUT_SECTIONS } from "../core/shortcuts";
import { filterShortcutSections } from "./shortcutSearch";

const sections: ShortcutSection[] = [
  { title: "Go to", rows: [[["G", "then", "B"], "Board view"], [["ctrl", "+", "K"], "Command palette"]] },
  { title: "Edit", rows: [[["E"], "Rename the Item"], [["⌫"], "Delete the Item"], [["esc"], "Close the overlay"], [["shift", "+", "A"], "Show the sidebar"]] },
  { title: "Quick-add syntax (in the A field and the N window)", rows: [[["#design"], "Label"]] },
];
const rows = (query: string) => filterShortcutSections(sections, query).flatMap((s) => s.rows.map((r) => r[1]));

describe("filterShortcutSections", () => {
  it("keeps everything for a blank query", () => {
    expect(filterShortcutSections(sections, "")).toEqual(sections);
    expect(filterShortcutSections(sections, "  + ")).toEqual(sections);
  });

  it("matches the description, case-insensitively, on word starts", () => {
    expect(rows("RENAME")).toEqual(["Rename the Item"]);
    expect(rows("pal")).toEqual(["Command palette"]);
    expect(rows("ame")).toEqual([]);
  });

  it("matches a typed key, by name or as drawn", () => {
    expect(rows("k")).toEqual(["Command palette"]);
    expect(rows("shift")).toEqual(["Show the sidebar"]);
    expect(rows("escape")).toEqual(["Close the overlay"]);
    expect(rows("backspace")).toEqual(["Delete the Item"]);
    expect(rows("⌫")).toEqual(["Delete the Item"]);
    expect(rows("cmd")).toEqual(["Command palette"]);
  });

  it("needs every term, splitting on spaces and +", () => {
    expect(rows("ctrl k")).toEqual(["Command palette"]);
    expect(rows("ctrl+k")).toEqual(["Command palette"]);
    expect(rows("shift b")).toEqual([]);
    expect(rows("g then b")).toEqual(["Board view"]);
  });

  it("matches a row through its section title, but not through the parenthetical", () => {
    expect(filterShortcutSections(sections, "go to").map((s) => s.title)).toEqual(["Go to"]);
    expect(rows("edit")).toEqual(["Rename the Item", "Delete the Item", "Close the overlay", "Show the sidebar"]);
    expect(rows("window")).toEqual([]);
  });

  it("drops sections without a matching row and keeps the section's title and other fields", () => {
    const out = filterShortcutSections(sections, "board");
    expect(out).toEqual([{ title: "Go to", rows: [sections[0]!.rows[0]!] }]);
  });

  it("finds typed symbols such as ? and #", () => {
    const all = filterShortcutSections(SHORTCUT_SECTIONS, "?");
    expect(all.flatMap((s) => s.rows).some(([keys]) => keys.includes("?"))).toBe(true);
    expect(rows("#")).toEqual(["Label"]);
  });

  it("returns nothing when nothing matches", () => {
    expect(filterShortcutSections(sections, "zzz")).toEqual([]);
  });
});
