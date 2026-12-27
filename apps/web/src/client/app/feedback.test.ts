import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../data/api";
import { followChanges, ITEM_CHANGE } from "../data/itemChange";
import { notifyFailure, undoInOrderOf, useFeedback } from "./feedback";

const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

beforeEach(() => useFeedback.setState({ toast: null, later: null, stack: [], scope: "project", undoing: null }));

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

describe("Undo goes by when a change was made, not by when it is saved", () => {
  const { notify, undo } = useFeedback.getState();
  const toast = () => useFeedback.getState().toast?.message;
  const history = () => useFeedback.getState().stack.map((e) => e.message);
  let undone: string[] = [];
  let client: QueryClient;
  beforeEach(() => {
    undone = [];
    client = new QueryClient();
    undoInOrderOf(followChanges(client.getMutationCache(), () => ({ scope: useFeedback.getState().scope, undoing: !!useFeedback.getState().undoing })));
  });
  /** Sends a request the way mutations.ts does; `answer` and `refuse` are the server's */
  const send = (vars: Record<string, unknown> = {}) => {
    const task = deferred();
    const mutation = client.getMutationCache().build(client, { mutationKey: ITEM_CHANGE, mutationFn: () => task.promise });
    return { done: mutation.execute(vars), answer: task.resolve, refuse: () => task.reject(new ApiError(403, "Viewers can't move Items")) };
  };
  const say = (message: string) => notify({ message, restore: () => void undone.push(message) });
  /** A change with its toast and Undo once it is saved */
  const change = (message: string, vars?: Record<string, unknown>) => {
    const request = send(vars);
    const told = request.done.then(() => say(message), (error) => notifyFailure(error));
    return { ...request, answer: () => (request.answer(), told), refuse: () => (request.refuse(), told) };
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
  const saved = async (message: string) => { await change(message).answer(); await settled(); };

  it("waits for the change being saved and undoes that one, once, not the one before it", async () => {
    await saved("Moved A to Doing");
    const move = change("Moved A to Later");
    const twice = Promise.all([undo(), undo()]);
    expect(toast()).toBe("Undoing…");
    await move.answer();
    await twice;
    expect(undone).toEqual(["Moved A to Later"]);
    expect(toast()).toBe("Undid: moved A to Later");
  });

  it("leaves a change made while it waits alone", async () => {
    const first = change("First");
    const undoing = undo();
    const second = change("Second");
    await first.answer();
    await undoing;
    await second.answer();
    expect(undone).toEqual(["First"]);
    expect(history()).toEqual(["Second"]);
  });

  it("undoes nothing when the last change was refused, also when one before it was saved meanwhile, and leaves the reason showing", async () => {
    await saved("Older");
    const [first, last] = [change("First"), change("Last")];
    const undoing = undo();
    await first.answer();
    await last.refuse();
    await undoing;
    expect(undone).toEqual([]);
    expect(history()).toEqual(["First", "Older"]);
    expect(toast()).toContain("Viewers can't move Items");
  });

  it("goes on to the last undoable change when the last one has no Undo of its own", async () => {
    await saved("Older");
    const plain = send();
    const undoing = undo();
    plain.answer();
    await undoing;
    expect(undone).toEqual(["Older"]);
  });

  it("keeps the order the changes were made in when an answer comes late", async () => {
    const slow = change("Priority set");
    say("Archived B");
    await slow.answer();
    expect(toast()).toBe("Archived B");
    expect(history()).toEqual(["Archived B", "Priority set"]);
    await undo();
    await undo();
    expect(undone).toEqual(["Archived B", "Priority set"]);
  });

  it("waits for a whole selection, sent one Item after another", async () => {
    await saved("Older");
    const steps: Array<ReturnType<typeof send>> = [];
    const step = () => { const s = send(); steps.push(s); return s.done; };
    const bulk = (async () => { for (let i = 0; i < 3; i++) await step(); say("Moved 3 Items"); })();
    const undoing = undo();
    for (let i = 0; i < 3; i++) { steps[i]!.answer(); await settled(); }
    await bulk;
    await undoing;
    expect(undone).toEqual(["Moved 3 Items"]);
  });

  it("says a change saved after its screen has gone, without an Undo there", async () => {
    const late = change("Moved A to Later");
    useFeedback.getState().setScope("another Project");
    await late.answer();
    expect(toast()).toBe("Moved A to Later");
    expect(useFeedback.getState().toast?.undo).toBeUndefined();
    expect(history()).toEqual([]);
  });

  it("offline, a change to several Items keeps its toast and Undo when an Undo took back only one of them", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    try {
      notify({ message: "Priority Urgent", restore: () => { const back = send({ id: "a", priority: null, quiet: true }); back.answer(); return back.done; } });
      const steps: Array<ReturnType<typeof send>> = [];
      const bulk = (async () => { for (const id of ["a", "b"]) { const s = send({ id, priority: "LOW" }); steps.push(s); await s.done; } say("Priority Low on 2 Items"); })();
      await undo();
      steps[0]!.answer();
      await settled();
      steps[1]!.answer();
      await bulk;
      expect(toast()).toBe("Priority Low on 2 Items");
      expect(history()).toEqual(["Priority Low on 2 Items"]);
    } finally { vi.unstubAllGlobals(); }
  });

  it("offline, another List's move and a change made while Undo runs keep theirs", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    try {
      let back!: ReturnType<typeof send>;
      notify({ message: "Moved Alpha", restore: () => (back = send({ ids: ["Alpha", "Delta"], quiet: true })).done });
      const delta = change("Moved Delta", { ids: ["Delta", "Alpha"] });
      const undoing = undo();
      const [high, low] = [change("Priority High", { id: "b", priority: "HIGH" }), change("Priority Low", { id: "b", priority: "LOW" })];
      await delta.answer();
      back.answer();
      await undoing;
      await high.answer();
      await low.answer();
      expect(history()).toEqual(["Priority Low", "Priority High", "Moved Delta"]);
    } finally { vi.unstubAllGlobals(); }
  });

  it("tells a change saved late once the newer toast has gone, and Undo then takes back what the toast says", async () => {
    const bulk = change("Priority Low on 3 Items, 1 not changed");
    say("Archived D");
    await bulk.answer();
    await settled();
    expect(toast()).toBe("Archived D");
    useFeedback.getState().dismiss();
    expect(toast()).toBe("Priority Low on 3 Items, 1 not changed");
    await undo();
    expect(undone).toEqual(["Priority Low on 3 Items, 1 not changed"]);
    expect(history()).toEqual(["Archived D"]);
    useFeedback.getState().dismiss();
    expect(toast()).toBeUndefined();
  });

  it("doesn't tell a late change any more once it was undone", async () => {
    const slow = change("Priority set");
    say("Archived B");
    await slow.answer();
    await settled();
    await undo();
    await undo();
    expect(undone).toEqual(["Archived B", "Priority set"]);
    useFeedback.getState().dismiss();
    expect(toast()).toBeUndefined();
  });

  it("undoes a newer change at once, whatever happens to an older one still being saved", async () => {
    const slow = change("Slow");
    say("Archived B");
    await undo();
    expect(undone).toEqual(["Archived B"]);
    await slow.refuse();
    expect(history()).toEqual([]);
  });

  it("keeps the newer toast of this screen when a change made on the one before is saved, and tells it after", async () => {
    const late = change("Moved A to Later");
    useFeedback.getState().setScope("another Project");
    say("Archived B");
    await late.answer();
    await settled();
    expect(toast()).toBe("Archived B");
    useFeedback.getState().dismiss();
    expect(toast()).toBe("Moved A to Later");
    expect(useFeedback.getState().toast?.undo).toBeUndefined();
    await undo();
    expect(undone).toEqual(["Archived B"]);
  });

  it("takes back what the toast offers while the Undo before it is still running, after that one", async () => {
    const slow = deferred();
    notify({ message: "First", restore: async () => { await slow.promise; undone.push("First"); } });
    const undoing = undo();
    await undo();
    expect(useFeedback.getState().undoing?.message).toBe("First");
    say("Second");
    const next = undo();
    await undo();
    expect(toast()).toBe("Undoing…");
    slow.resolve();
    await Promise.all([undoing, next]);
    expect(undone).toEqual(["First", "Second"]);
    expect(history()).toEqual([]);
  });

  it("says that an Undo failed also when a newer toast came in between, and Retry is for that one", async () => {
    let refused = true;
    const slow = deferred();
    notify({ message: "First", restore: async () => { await slow.promise; if (refused) throw new ApiError(403, "Viewers can't move Items"); undone.push("First"); } });
    const undoing = undo();
    say("Second");
    slow.resolve();
    await undoing;
    expect(toast()).toBe("Second");
    useFeedback.getState().dismiss();
    expect(toast()).toContain("Couldn't undo.");
    refused = false;
    await undo();
    expect(undone).toEqual(["First"]);
    expect(history()).toEqual(["Second"]);
  });

  const button = () => { useFeedback.getState().toast!.undo!(); };
  it("a toast's button takes back what the toast says, not a change to another Item still being saved", async () => {
    await change("A Urgent", { id: "a", priority: "URGENT" }).answer();
    await settled();
    const other = change("B High", { id: "b", priority: "HIGH" });
    button();
    await settled();
    expect(undone).toEqual(["A Urgent"]);
    await other.answer();
    expect(history()).toEqual(["B High"]);
  });

  it("a toast's button takes back the newest change when that is to the same Item", async () => {
    await change("A to Doing", { id: "a", listId: "doing" }).answer();
    await settled();
    const again = change("A to Later", { id: "a", listId: "later" });
    button();
    expect(toast()).toBe("Undoing…");
    await again.answer();
    await vi.waitFor(() => expect(undone).toEqual(["A to Later"]));
  });

  it("a toast's button takes back its own change when a selection with that Item is still being saved, which is told after", async () => {
    await change("A Urgent", { id: "a", priority: "URGENT" }).answer();
    await settled();
    const steps: Array<ReturnType<typeof send>> = [];
    const bulk = (async () => { for (const id of ["a", "b"]) { const s = send({ id, priority: "LOW" }); steps.push(s); await s.done; } say("Low on 2 Items"); })();
    button();
    steps[0]!.answer();
    await settled();
    steps[1]!.answer();
    await bulk;
    await vi.waitFor(() => expect(undone).toEqual(["A Urgent"]));
    expect(history()).toEqual(["Low on 2 Items"]);
    useFeedback.getState().dismiss();
    expect(toast()).toBe("Low on 2 Items");
  });

  it("doesn't offer a late change again while that is being undone", async () => {
    const late = change("Late");
    say("Archived B");
    await late.answer();
    await settled();
    await undo();
    const slow = deferred();
    useFeedback.setState({ stack: useFeedback.getState().stack.map((e) => Object.assign(e, { restore: () => slow.promise })) });
    const undoing = undo();
    useFeedback.getState().dismiss();
    expect(toast()).toBeUndefined();
    slow.resolve();
    await undoing;
    expect(history()).toEqual([]);
  });

  it("Retry Undo is for the Undo that failed, also with a newer change to that Item on its way", async () => {
    let refused = true;
    notify({ message: "First", restore: () => { if (refused) throw new ApiError(403, "Viewers can't move Items"); undone.push("First"); } });
    await undo();
    expect(toast()).toContain("Couldn't undo.");
    refused = false;
    change("Newer", { id: "a", priority: "LOW" });
    button();
    await settled();
    expect(undone).toEqual(["First"]);
  });

  it("says at once that an Undo failed when nothing else is showing", async () => {
    const slow = deferred();
    notify({ message: "First", restore: async () => { await slow.promise; throw new ApiError(403, "Viewers can't move Items"); } });
    const undoing = undo();
    say("Second");
    useFeedback.getState().dismiss();
    slow.resolve();
    await undoing;
    expect(toast()).toContain("Couldn't undo.");
  });

  it("doesn't keep the screen on Undoing… while the Undo before it waits for the connection", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    try {
      const slow = deferred();
      notify({ message: "First", restore: () => slow.promise });
      const undoing = undo();
      say("Archived B");
      await undo();
      expect(toast()).toBe("Your last Undo is still being saved. Try Undo again in a moment.");
      say("Archived C");
      expect(toast()).toBe("Archived C");
      slow.resolve();
      await undoing;
      expect(history()).toEqual(["Archived C", "Archived B"]);
    } finally { vi.unstubAllGlobals(); }
  });

  it("offers no Undo for a change that has no place left behind ten newer ones", async () => {
    const slow = change("Slow");
    for (let i = 0; i < 10; i++) say(`Newer ${i}`);
    useFeedback.getState().dismiss();
    await slow.answer();
    expect(toast()).toBe("Slow");
    expect(useFeedback.getState().toast?.undo).toBeUndefined();
  });

  it("stops waiting when the connection goes", async () => {
    await saved("Older");
    change("Last");
    const undoing = undo();
    vi.stubGlobal("navigator", { onLine: false });
    try {
      await undoing;
      expect(toast()).toContain("still being saved");
      expect(undone).toEqual([]);
      await undo();
      expect(undone).toEqual(["Older"]);
    } finally { vi.unstubAllGlobals(); }
  });

  it("undoes nothing on the next screen when it was asked on the one before", async () => {
    await saved("Older");
    const late = change("Late");
    const undoing = undo();
    useFeedback.getState().setScope("another Project");
    say("New there");
    await late.answer();
    await undoing;
    expect(undone).toEqual([]);
    expect(history()).toEqual(["New there"]);
  });

  it("offline, a waiting change that an Undo took back has nothing left to say; one to another field has", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    try {
      notify({ message: "Priority Low", restore: () => { const back = send({ id: "a", priority: "HIGH", quiet: true }); back.answer(); return back.done; } });
      const [same, other] = [change("Priority Medium", { id: "a", priority: "MEDIUM" }), change("Due date set", { id: "a", dueDate: "2027-01-01" })];
      await undo();
      expect(toast()).toBe("Undid: priority Low");
      await same.answer();
      expect(toast()).toBe("Undid: priority Low");
      await other.answer();
      expect(history()).toEqual(["Due date set"]);
    } finally { vi.unstubAllGlobals(); }
  });

  it("says so when saving takes too long, and can be asked again", async () => {
    vi.useFakeTimers();
    try {
      const slow = change("Slow");
      const undoing = undo();
      await vi.advanceTimersByTimeAsync(11_000);
      await undoing;
      expect(undone).toEqual([]);
      expect(toast()).toContain("still being saved");
      await slow.answer();
      await vi.advanceTimersByTimeAsync(5);
      await undo();
      expect(undone).toEqual(["Slow"]);
    } finally { vi.useRealTimers(); }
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
