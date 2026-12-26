import { describe, expect, it } from "vitest";

import { lockedStatusOptions, statusLock } from "./itemFields";

const lists = [{ id: "todo", statusRole: "TODO" as const }, { id: "doing", statusRole: "DOING" as const }, { id: "notes", statusRole: null }];

describe("statusLock", () => {
  it("is set by the List when the Item's Status is its list's role, whatever the other lists have", () => {
    expect(statusLock(lists, true, { listId: "doing", status: "DOING" })).toBe("byList");
    expect(statusLock(lists.slice(0, 2), true, { listId: "todo", status: "TODO" })).toBe("byList");
  });

  it("stays free with the setting off, in a list without a role, in a list not offered, or with another Status", () => {
    expect(statusLock(lists, false, { listId: "doing", status: "DOING" })).toBe("free");
    expect(statusLock(lists, undefined, { listId: "doing", status: "DOING" })).toBe("free");
    expect(statusLock(lists, true, { listId: "notes", status: null })).toBe("free");
    expect(statusLock(lists, true, { listId: "hidden-list", status: "DONE" })).toBe("free");
    expect(statusLock(lists, true, { listId: "doing", status: null })).toBe("free");
    expect(statusLock(lists, true, { listId: "doing", status: "DONE" })).toBe("free");
  });
});

describe("lockedStatusOptions", () => {
  it("keeps the item's own Status and the closed ones, Done and Canceled, which close it in place", () => {
    const enabled = lockedStatusOptions("DOING").filter((o) => !o.disabled).map((o) => o.value);
    expect(enabled).toEqual(["DOING", "DONE", "CANCELED"]);
  });
});
