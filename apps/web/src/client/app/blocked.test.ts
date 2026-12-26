import { describe, expect, it } from "vitest";

import type { Item } from "../data/api";
import { blockedHint, blockedItems } from "./blocked";

const item = (id: string, over: Partial<Item> = {}): Item =>
  ({ id, projectId: "p", listId: "l", parentItemId: null, keyNumber: null, title: id, done: false, blockedBy: [], blockedElsewhere: 0, ...over }) as Item;

describe("blockedHint", () => {
  it("names one open blocker by key and title, or by its quoted title without a key", () => {
    expect(blockedHint([{ title: "Prepare the helicopter quote", keyNumber: 115 }], 0, "HE")).toBe("Blocked by HE-115 · Prepare the helicopter quote");
    expect(blockedHint([{ title: "Call the hangar", keyNumber: null }], 0, "HE")).toBe("Blocked by “Call the hangar”");
    expect(blockedHint([{ title: "Inbox note", keyNumber: 4 }], 0, "")).toBe("Blocked by “Inbox note”");
  });
  it("counts several, and one it can't name, in lowercase like every count", () => {
    expect(blockedHint([{ title: "A", keyNumber: 1 }, { title: "B", keyNumber: 2 }], 0, "HE")).toBe("Blocked by 2 items");
    expect(blockedHint([{ title: "A", keyNumber: 1 }], 2, "HE")).toBe("Blocked by 3 items");
    expect(blockedHint([], 1, "HE")).toBe("Blocked by 1 item");
    expect(blockedHint([], 0, "HE")).toBeNull();
  });
});

describe("blockedItems", () => {
  it("blocks while a blocker among the rows is open: done or missing (archived, in the Trash) ones no longer block", () => {
    const rows = [
      item("quote", { keyNumber: 115, title: "Prepare the helicopter quote" }),
      item("done", { keyNumber: 116, done: true }),
      item("renew", { blockedBy: ["quote"] }),
      item("after-done", { blockedBy: ["done"] }),
      item("after-trash", { blockedBy: ["trashed"] }),
      item("two", { blockedBy: ["quote", "done", "renew"] }),
    ];
    expect([...blockedItems(rows, "HE")]).toEqual([
      ["renew", "Blocked by HE-115 · Prepare the helicopter quote"],
      ["two", "Blocked by 2 items"],
    ]);
  });
  it("counts the open blockers elsewhere, and a completed Item shows nothing", () => {
    const rows = [item("far", { blockedElsewhere: 1 }), item("both", { blockedBy: ["near"], blockedElsewhere: 1 }), item("near", { keyNumber: 3 }), item("finished", { done: true, blockedBy: ["near"] })];
    expect(Object.fromEntries(blockedItems(rows, "HE"))).toEqual({ far: "Blocked by 1 item", both: "Blocked by 2 items" });
  });
  it("reads rows stored before the API had blockers as unblocked", () => {
    const { blockedBy: _b, blockedElsewhere: _e, ...old } = item("old");
    expect(blockedItems([old as Item, item("new")], "HE").size).toBe(0);
  });
  it("follows the blocker's own row: completing it, then reopening it", () => {
    const blocker = item("quote", { keyNumber: 115 });
    const blocked = item("renew", { blockedBy: ["quote"] });
    expect(blockedItems([blocker, blocked], "HE").has("renew")).toBe(true);
    expect(blockedItems([{ ...blocker, done: true }, blocked], "HE").has("renew")).toBe(false);
    expect(blockedItems([blocked], "HE").has("renew")).toBe(false);
  });
});
