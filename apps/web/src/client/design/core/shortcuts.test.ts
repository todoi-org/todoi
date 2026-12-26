import { describe, expect, it } from "vitest";

import { SHORTCUTS } from "./shortcuts";

const ev = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods }) as unknown as KeyboardEvent;

describe("SHORTCUTS", () => {
  it("matches single keys only without modifiers", () => {
    expect(SHORTCUTS.is("new-item", ev("n"))).toBe(true);
    expect(SHORTCUTS.is("new-item", ev("n", { ctrlKey: true }))).toBe(false);
    expect(SHORTCUTS.is("new-list", ev("N", { shiftKey: true }))).toBe(true);
    // N is the New Item window, A adds in place; Ctrl/⌘+A stays Select all
    expect(SHORTCUTS.is("new-item", ev("N", { shiftKey: true }))).toBe(false);
    expect(SHORTCUTS.is("add-item", ev("a"))).toBe(true);
    expect(SHORTCUTS.is("add-item", ev("A", { shiftKey: true }))).toBe(false);
    expect(SHORTCUTS.is("add-item", ev("a", { metaKey: true }))).toBe(false);
    expect(SHORTCUTS.is("help", ev("?", { shiftKey: true }))).toBe(true);
    expect(SHORTCUTS.is("search", ev("/"))).toBe(true);
  });
  it("accepts Ctrl or ⌘ for modified shortcuts", () => {
    expect(SHORTCUTS.is("palette", ev("k", { ctrlKey: true }))).toBe(true);
    expect(SHORTCUTS.is("palette", ev("k", { metaKey: true }))).toBe(true);
    expect(SHORTCUTS.is("palette", ev("k"))).toBe(false);
    expect(SHORTCUTS.is("undo", ev("z"))).toBe(true);
    expect(SHORTCUTS.is("undo", ev("Z", { shiftKey: true }))).toBe(false);
    expect(SHORTCUTS.is("select-all", ev("a", { metaKey: true }))).toBe(true);
  });
  it("derives item actions, focus and selection moves", () => {
    expect(SHORTCUTS.itemAction(ev("d"))).toBe("done");
    expect(SHORTCUTS.itemAction(ev("Backspace"))).toBe("delete");
    expect(SHORTCUTS.itemAction(ev("3"))).toBe("priority-3");
    expect(SHORTCUTS.itemAction(ev("d", { ctrlKey: true }))).toBeNull();
    expect(SHORTCUTS.itemAction(ev("D", { shiftKey: true }))).toBeNull();
    expect(SHORTCUTS.focusMove(ev("ArrowDown"))).toBe("down");
    expect(SHORTCUTS.focusMove(ev("k"))).toBe("up");
    expect(SHORTCUTS.focusMove(ev("ArrowDown", { shiftKey: true }))).toBeNull();
    expect(SHORTCUTS.selectMove(ev("ArrowDown", { shiftKey: true }))).toBe("down");
    // Sidebar rows: plain arrows, Home and End only; Alt+↑↓ is the reorder
    expect(SHORTCUTS.rowStep(ev("ArrowDown"))).toBe("down");
    expect(SHORTCUTS.rowStep(ev("End"))).toBe("last");
    expect(SHORTCUTS.rowStep(ev("j"))).toBeNull();
    expect(SHORTCUTS.rowStep(ev("ArrowUp", { altKey: true }))).toBeNull();
    expect(SHORTCUTS.rowStep(ev("ArrowUp", { shiftKey: true }))).toBeNull();
    expect(SHORTCUTS.itemMove(ev("ArrowRight", { metaKey: true }))).toBe("right");
    expect(SHORTCUTS.itemMove(ev("ArrowRight"))).toBeNull();
    // Grouped List view: Ctrl/Cmd+Shift+↑↓ is a group move (checked before itemMove, which matches it too)
    expect(SHORTCUTS.groupMove(ev("ArrowDown", { ctrlKey: true, shiftKey: true }))).toBe("down");
    expect(SHORTCUTS.groupMove(ev("ArrowUp", { metaKey: true, shiftKey: true }))).toBe("up");
    expect(SHORTCUTS.groupMove(ev("ArrowUp", { ctrlKey: true }))).toBeNull();
    expect(SHORTCUTS.groupMove(ev("ArrowLeft", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(SHORTCUTS.groupMove(ev("ArrowDown", { ctrlKey: true, shiftKey: true, altKey: true }))).toBeNull();
  });
  it("steps with Tab and shift+Tab, and leaves modified Tab to the browser and the app", () => {
    expect(SHORTCUTS.tabStep(ev("Tab"))).toBe(1);
    expect(SHORTCUTS.tabStep(ev("Tab", { shiftKey: true }))).toBe(-1);
    expect(SHORTCUTS.tabStep(ev("Tab", { ctrlKey: true }))).toBeNull();
    expect(SHORTCUTS.tabStep(ev("Tab", { altKey: true }))).toBeNull();
    expect(SHORTCUTS.tabStep(ev("Tab", { metaKey: true }))).toBeNull();
    expect(SHORTCUTS.tabStep(ev("j"))).toBeNull();
  });
  it("opens the Board card quick pickers with A, L and shift+D", () => {
    expect(SHORTCUTS.itemQuickEdit(ev("a"))).toBe("assignees");
    expect(SHORTCUTS.itemQuickEdit(ev("l"))).toBe("labels");
    expect(SHORTCUTS.itemQuickEdit(ev("D", { shiftKey: true }))).toBe("dates");
    expect(SHORTCUTS.itemQuickEdit(ev("d"))).toBeNull();
    expect(SHORTCUTS.itemQuickEdit(ev("a", { metaKey: true }))).toBeNull();
    expect(SHORTCUTS.itemQuickEdit(ev("L", { shiftKey: true }))).toBeNull();
  });
  it("resolves the G chord", () => {
    expect(SHORTCUTS.goTarget("B")).toEqual({ view: "board" });
    expect(SHORTCUTS.goTarget("i")).toEqual({ nav: "inbox" });
    expect(SHORTCUTS.goTarget("A")).toEqual({ nav: "archive" });
    expect(SHORTCUTS.goTarget("ArrowDown")).toEqual({ project: "next" });
    expect(SHORTCUTS.goTarget("q")).toBeNull();
  });
  it("keeps delete and archive, and the plain and shifted item keys, apart", () => {
    expect(SHORTCUTS.itemAction(ev("Backspace"))).toBe("delete");
    expect(SHORTCUTS.itemAction(ev("Backspace", { shiftKey: true }))).toBe("archive");
    expect(SHORTCUTS.itemAction(ev("c"))).toBe("comment");
    expect(SHORTCUTS.itemAction(ev("C", { shiftKey: true }))).toBe("duplicate");
    expect(SHORTCUTS.itemAction(ev("y"))).toBe("copy-link");
    expect(SHORTCUTS.itemAction(ev("Y", { shiftKey: true }))).toBe("copy-key");
    expect(SHORTCUTS.itemAction(ev("i"))).toBe("assign-me");
    expect(SHORTCUTS.itemAction(ev("D", { shiftKey: true }))).toBeNull();
    expect(SHORTCUTS.itemAction(ev("i", { ctrlKey: true }))).toBeNull();
    expect(SHORTCUTS.itemAction(ev("C", { metaKey: true, shiftKey: true }))).toBe("copy-link");
    expect(SHORTCUTS.is("sidebar", ev("["))).toBe(true);
    expect(SHORTCUTS.is("save-view", ev("s", { ctrlKey: true }))).toBe(true);
    expect(SHORTCUTS.is("save-view", ev("s"))).toBe(false);
    expect(SHORTCUTS.goTarget("ArrowLeft")).toEqual({ project: "back" });
  });
  it("matches the Move to List, open-item, calendar, saved-view and Inbox keys", () => {
    expect(SHORTCUTS.itemQuickEdit(ev("m"))).toBe("list");
    expect(SHORTCUTS.itemQuickEdit(ev("M", { shiftKey: true }))).toBeNull();
    expect(SHORTCUTS.is("members", ev("M", { shiftKey: true }))).toBe(true);
    expect(SHORTCUTS.overlayKey(ev("j"))).toBe("next");
    expect(SHORTCUTS.overlayKey(ev("E", { shiftKey: true }))).toBe("description");
    expect(SHORTCUTS.overlayKey(ev("e"))).toBeNull();
    expect(SHORTCUTS.calendarKey(ev("t"))).toBe("today");
    expect(SHORTCUTS.calendarKey(ev("T", { shiftKey: true }))).toBeNull();
    expect(SHORTCUTS.savedViewStep(ev("v"))).toBe(1);
    expect(SHORTCUTS.savedViewStep(ev("V", { shiftKey: true }))).toBe(-1);
    expect(SHORTCUTS.inboxKey(ev("R", { shiftKey: true }))).toBe("read-all");
  });
  it("gives every plain letter one job per place", () => {
    // The app shell's single keys never double as a focused item's key (KeyNav sees the event first).
    for (const k of ["o", "b", "v"]) {
      expect(SHORTCUTS.itemAction(ev(k))).toBeNull();
      expect(SHORTCUTS.itemQuickEdit(ev(k))).toBeNull();
    }
  });
  it("opens the New Item window's fields with alt and the physical key, whatever character ⌥ makes", () => {
    const alt = (code: string, key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) => ({ ...ev(key, { altKey: true, ...mods }), code }) as unknown as KeyboardEvent;
    expect(SHORTCUTS.newItemField(alt("KeyP", "π"))).toBe("priority");
    expect(SHORTCUTS.newItemField(alt("KeyM", "µ"))).toBe("list");
    expect(SHORTCUTS.newItemField(alt("KeyS", "ß"))).toBe("status");
    expect(SHORTCUTS.newItemField(alt("KeyD", "∂"))).toBe("dates");
    expect(SHORTCUTS.newItemField(alt("KeyL", "¬"))).toBe("labels");
    expect(SHORTCUTS.newItemField(alt("KeyA", "å"))).toBe("assignees");
    expect(SHORTCUTS.newItemField(alt("KeyX", "≈"))).toBeNull();
    expect(SHORTCUTS.newItemField(alt("KeyP", "∏", { shiftKey: true }))).toBeNull();
    expect(SHORTCUTS.newItemField(alt("KeyP", "p", { ctrlKey: true }))).toBeNull();
    expect(SHORTCUTS.newItemField({ ...ev("p"), code: "KeyP" } as unknown as KeyboardEvent)).toBeNull();
  });
  it("labels keys for the platform and lists every section", () => {
    expect(SHORTCUTS.keyLabel("ctrl")).toBe(SHORTCUTS.isMac ? "⌘" : "ctrl");
    expect(SHORTCUTS.keyLabel("↵")).toBe("↵");
    expect(SHORTCUTS.sections.length).toBeGreaterThan(3);
    // Light / dark and the sidebar are Appearance, not a Project's filters and views
    const section = (key: readonly string[]) => SHORTCUTS.sections.find((s) => s.rows.some(([k]) => k === key))?.title;
    expect(section(SHORTCUTS.keys.mode)).toBe("Appearance and panels");
    expect(section(SHORTCUTS.keys.sidebar)).toBe("Appearance and panels");
    for (const s of SHORTCUTS.sections) for (const [keys, desc] of s.rows) {
      expect(keys.length).toBeGreaterThan(0);
      expect(desc.length).toBeGreaterThan(0);
    }
  });
});
