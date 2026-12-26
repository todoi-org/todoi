import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../data/api";
import { notifyFailure, useFeedback } from "./feedback";

const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

beforeEach(() => useFeedback.setState({ toast: null, stack: [], scope: "project", undoing: null }));

describe("confirmed undo", () => {
  it("keeps the entry pending, and ignores repeated Undo until it succeeds", async () => {
    const task = deferred();
    const restore = vi.fn(() => task.promise);
    useFeedback.getState().notify({ message: "Deleted item", restore });
    const undo = useFeedback.getState().undo();
    await useFeedback.getState().undo();
    expect(restore).toHaveBeenCalledTimes(1);
    expect(useFeedback.getState().stack).toHaveLength(1);
    expect(useFeedback.getState().toast?.message).toBe("Undoing…");
    // A slow Undo (one request per moved item) must not time out its own toast and lose the outcome.
    expect(useFeedback.getState().toast?.busy).toBe(true);
    task.resolve();
    await undo;
    expect(useFeedback.getState().stack).toHaveLength(0);
    expect(useFeedback.getState().toast?.message).toBe("Undid: deleted item");
    expect(useFeedback.getState().toast?.busy).toBeUndefined();
  });

  it("keeps failed restores retryable", async () => {
    const restore = vi.fn().mockRejectedValueOnce(new Error("Forbidden")).mockResolvedValue(undefined);
    useFeedback.getState().notify({ message: "Deleted item", restore });
    await useFeedback.getState().undo();
    expect(useFeedback.getState().stack).toHaveLength(1);
    expect(useFeedback.getState().toast?.actionLabel).toBe("Retry Undo");
    await useFeedback.getState().undo();
    expect(restore).toHaveBeenCalledTimes(2);
    expect(useFeedback.getState().stack).toHaveLength(0);
  });

  it("also retains history after a synchronous restore error", async () => {
    useFeedback.getState().notify({ message: "Deleted item", restore: () => { throw new Error("Failed"); } });
    await useFeedback.getState().undo();
    expect(useFeedback.getState().stack).toHaveLength(1);
    expect(useFeedback.getState().undoing).toBeNull();
  });

  it("preserves a newer outcome that arrives during restoration", async () => {
    const task = deferred();
    useFeedback.getState().notify({ message: "Deleted first", restore: () => task.promise });
    const undo = useFeedback.getState().undo();
    useFeedback.getState().notify({ message: "Deleted second", restore: vi.fn() });
    task.resolve();
    await undo;
    expect(useFeedback.getState().stack.map((e) => e.message)).toEqual(["Deleted second"]);
    expect(useFeedback.getState().toast?.message).toBe("Deleted second");
  });

  it.each([false, true])("does not overwrite the next screen when a pending restore settles (failure=%s)", async (fail) => {
    const task = deferred();
    useFeedback.getState().notify({ message: "Deleted first", restore: () => task.promise });
    const undo = useFeedback.getState().undo();
    useFeedback.getState().setScope("another Project");
    useFeedback.getState().notify({ message: "New screen" });
    if (fail) task.reject(new Error("Failed")); else task.resolve();
    await undo;
    expect(useFeedback.getState().stack).toEqual([]);
    expect(useFeedback.getState().toast?.message).toBe("New screen");
  });

  it("supports existing synchronous restore callbacks", async () => {
    const restore = vi.fn();
    useFeedback.getState().notify({ message: "Moved item", restore });
    await useFeedback.getState().undo();
    expect(restore).toHaveBeenCalledOnce();
    expect(useFeedback.getState().stack).toEqual([]);
  });

  it("preserves outcome messages across navigation while dropping their old Undo action", () => {
    useFeedback.getState().notify({ message: "Created project", restore: vi.fn() });
    useFeedback.getState().setScope("new project");
    expect(useFeedback.getState().toast?.message).toBe("Created project");
    expect(useFeedback.getState().toast?.undo).toBeUndefined();
    expect(useFeedback.getState().stack).toEqual([]);
  });

  it("keeps a carried outcome's Undo through one change of screen", async () => {
    const restore = vi.fn();
    useFeedback.getState().notify({ message: "Older", restore: vi.fn() });
    useFeedback.getState().notify({ message: "Archived “Garden plans”", restore, carry: true });
    useFeedback.getState().setScope("/projects");
    expect(useFeedback.getState().toast?.undo).toBeDefined();
    expect(useFeedback.getState().stack.map((e) => e.message)).toEqual(["Archived “Garden plans”"]);
    await useFeedback.getState().toast!.undo!();
    expect(restore).toHaveBeenCalledOnce();
    // Only once: the next screen drops it as usual
    useFeedback.getState().notify({ message: "Archived again", restore, carry: true });
    useFeedback.getState().setScope("/inbox");
    useFeedback.getState().setScope("/settings");
    expect(useFeedback.getState().toast?.undo).toBeUndefined();
    expect(useFeedback.getState().stack).toEqual([]);
  });
});

describe("a refused change with a Project's visibility waiting behind it", () => {
  const waits = "An earlier change needs your review first (Settings › Storage & sync). Who can see “Plans” hasn't changed yet.";

  it("says one thing in one toast, whichever of the two fails first or later", () => {
    const refused = new ApiError(409, "Someone else changed this content.", { fields: { heldVisibility: waits } });
    notifyFailure(refused);
    const shown = useFeedback.getState().toast;
    expect(shown?.message).toBe(waits);
    notifyFailure(new ApiError(409, waits, { fields: { heldVisibility: waits } }));
    notifyFailure(refused, "Couldn't move “Plans”: ");
    expect(useFeedback.getState().toast).toBe(shown);
  });
});
