import { hashKey, QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionUser } from "../auth";
import type { Item } from "./api";
import { predictCreated } from "./itemOptimism";
import type { CachedReply, LocalWorkspace, Saved, WorkspaceMeta } from "./syncStorage";

type Results = NonNullable<LocalWorkspace["results"]>;
type Step = Error | Promise<void>;

/**
 * Device storage in memory, saving the way syncStorage › updateWorkspace does: one save at a time (IndexedDB runs
 * transactions on the same stores in turn, each starting in a task of its own), and a save writes only the replies and
 * results its change made different from the copy it was given (the tab's, or with `full` the stored one).
 */
const device = vi.hoisted(() => {
  // sync.ts opens its BroadcastChannel when it loads, in a page: the globals a page has, and a channel that delivers to
  // the other instances of its name the way the browser's does (a task later, never to the sender).
  class Channel {
    static open = new Set<Channel>();
    private listeners: Array<(event: { data: unknown }) => void> = [];
    constructor(readonly name: string) { Channel.open.add(this); }
    addEventListener(_type: "message", listener: (event: { data: unknown }) => void) { this.listeners.push(listener); }
    postMessage(data: unknown) {
      for (const other of Channel.open) if (other !== this && other.name === this.name) setImmediate(() => { for (const listener of other.listeners) listener({ data }); });
    }
    close() { Channel.open.delete(this); }
  }
  const local = new Map<string, string>();
  Object.assign(globalThis, {
    window: { location: { origin: "http://todoi.test" }, addEventListener() {} },
    localStorage: { getItem: (key: string) => local.get(key) ?? null, setItem: (key: string, value: string) => local.set(key, value), removeItem: (key: string) => local.delete(key) },
    BroadcastChannel: Channel,
  });
  const state = {
    Channel,
    meta: undefined as WorkspaceMeta | undefined,
    replies: {} as Record<string, CachedReply>,
    results: {} as Results,
    /** What the next saves meet once their change ran, in order: an error to fail with, or a promise to wait for */
    steps: [] as Step[],
    /** Every save fails, as on a device out of space */
    outOfSpace: false,
    /** What the replies another tab changed wait for before they are read */
    reading: undefined as Promise<void> | undefined,
    /** Saves that read the stored replies back (a full save) */
    fullReads: 0,
    queue: Promise.resolve() as Promise<unknown>,
    reset() {
      Channel.open.clear();
      local.clear();
      Object.assign(state, { meta: undefined, replies: {}, results: {}, steps: [], outOfSpace: false, reading: undefined, fullReads: 0, queue: Promise.resolve() });
    },
    update(ownerId: string, current: () => Pick<LocalWorkspace, "replies" | "results">, change: (old: LocalWorkspace | undefined) => LocalWorkspace, options: { full?: boolean } = {}): Promise<Saved> {
      const run = state.queue.then(() => new Promise((resolve) => setImmediate(resolve))).then(async () => {
        const kept = current();
        const full = options.full || !state.meta && Object.keys(kept.replies).length > 0;
        if (full) state.fullReads += 1;
        const replies = full ? { ...state.replies } : kept.replies, results = full ? { ...state.results } : kept.results ?? {};
        const record = change(state.meta ? { ...state.meta, replies, results } : undefined);
        const step = state.steps.shift();
        if (step instanceof Promise) await step;
        else if (step) throw step;
        if (state.outOfSpace) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        const { replies: next, results: nextResults = {}, ...meta } = record;
        const changed: string[] = [], answered: string[] = [];
        for (const [path, reply] of Object.entries(next)) if (replies[path]?.body !== reply.body) { state.replies[path] = reply; changed.push(path); }
        for (const path of Object.keys(replies)) if (!(path in next)) { delete state.replies[path]; changed.push(path); }
        for (const [id, result] of Object.entries(nextResults)) if (results[id] !== result) { state.results[id] = result; answered.push(id); }
        state.meta = { ...meta, ownerId };
        return { record, changed, answered };
      });
      state.queue = run.catch(() => undefined);
      return run;
    },
  };
  return state;
});

vi.mock("./syncStorage", async (importOriginal) => ({
  ...await importOriginal<typeof import("./syncStorage")>(),
  readMeta: async () => device.meta,
  readReplies: async (_owner: string, paths: string[]) => {
    const read = Object.fromEntries(paths.map((path) => [path, device.replies[path]]));
    await device.reading;
    return read;
  },
  readResults: async (_owner: string, ids: string[]) => Object.fromEntries(ids.filter((id) => device.results[id]).map((id) => [id, device.results[id]!])),
  readWorkspace: async () => device.meta && { ...device.meta, replies: { ...device.replies }, results: { ...device.results } },
  updateWorkspace: device.update,
}));

const user = { id: "u1", email: "robin@todoi.org", name: "Robin" } as SessionUser;
const fetchMock = vi.fn<typeof fetch>();
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
/** Let the saves and replies under way run (each save step and channel message waits a task). */
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");
const edit = (sync: typeof import("./sync"), id: string) => void sync.syncFetch(`/api/items/${id}`, { method: "PATCH", body: JSON.stringify({ done: true }) });
const queued = (operations: Array<{ path: string }> | undefined) => operations?.map((op) => op.path.split("/").at(-1));

/** sync.ts with no state left from another test, the account open, its profile stored as `name` */
async function open(name: string) {
  vi.resetModules();
  device.reset();
  device.replies["/api/me"] = { body: JSON.stringify({ name }) };
  device.meta = { ownerId: user.id, user, operations: [], lastSynced: null };
  const sync = await import("./sync");
  await sync.openSyncOwner(user);
  return sync;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a tab ahead of device storage", () => {
  it("keeps a reply it took in while a save was under way, and writes it once the device has room", async () => {
    const sync = await open("Before");
    // A save fails for a reason other than space: the tab is ahead of device storage, and its next saves are full.
    device.steps.push(new DOMException("The database connection is closing.", "InvalidStateError"));
    edit(sync, "a");
    await settle();
    // Two more edits: the first one's save runs out of space; the second one's is written while a reply arrives.
    let land!: () => void;
    device.steps.push(quota(), new Promise<void>((resolve) => { land = resolve; }));
    edit(sync, "b");
    edit(sync, "c");
    await settle();
    fetchMock.mockResolvedValueOnce(json({ name: "After" }));
    expect(await (await sync.syncFetch("/api/me")).json()).toEqual({ name: "After" });
    land();
    await settle();
    expect(queued(sync.useSyncState.getState().operations)).toEqual(["a", "b", "c"]);
    // Offline, the tab answers from its own copy: the reply it took in, not the one the landed save had.
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await (await sync.syncFetch("/api/me")).json()).toEqual({ name: "After" });
    // Once a save may try the device again, the tab's copy is written back with it.
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 31_000);
    edit(sync, "d");
    await settle();
    expect(JSON.parse(device.replies["/api/me"]!.body)).toEqual({ name: "After" });
    expect(queued(device.meta?.operations)).toEqual(["a", "b", "c", "d"]);
    expect(sync.useSyncState.getState().storageError).toBeNull();
  });

  it("keeps the reply a landed save took in where the tab didn't change it meanwhile", async () => {
    const sync = await open("Before");
    device.steps.push(new DOMException("The database connection is closing.", "InvalidStateError"));
    edit(sync, "a");
    await settle();
    // An edit's save runs out of space while a reply's save waits behind it; an edit made meanwhile stays in the tab.
    let land!: () => void;
    device.steps.push(quota(), new Promise<void>((resolve) => { land = resolve; }));
    fetchMock.mockResolvedValueOnce(json({ name: "Server" }));
    edit(sync, "b");
    const read = sync.syncFetch("/api/me");
    await settle();
    edit(sync, "c");
    await settle();
    land();
    expect(await (await read).json()).toEqual({ name: "Server" });
    await settle();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await (await sync.syncFetch("/api/me")).json()).toEqual({ name: "Server" });
    expect(queued(sync.useSyncState.getState().operations)).toEqual(["a", "b", "c"]);
  });

  it("doesn't put the tab's older reply back over one a landed save wrote", async () => {
    const sync = await open("Before");
    // Out of space: an edit and a reply stay in the tab.
    device.steps.push(quota());
    edit(sync, "a");
    await settle();
    fetchMock.mockResolvedValueOnce(json({ name: "Older" }));
    await sync.syncFetch("/api/me");
    // A while later an edit's save runs out of space again while a newer reply's save waits behind it, and an edit made
    // meanwhile stays in the tab.
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000);
    let land!: () => void;
    device.steps.push(quota(), new Promise<void>((resolve) => { land = resolve; }));
    fetchMock.mockResolvedValueOnce(json({ name: "Newer" }));
    edit(sync, "x");
    const read = sync.syncFetch("/api/me");
    await settle();
    edit(sync, "b");
    await settle();
    land();
    await read;
    await settle();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await (await sync.syncFetch("/api/me")).json()).toEqual({ name: "Newer" });
    expect(queued(sync.useSyncState.getState().operations)).toEqual(["a", "x", "b"]);
  });

  it("on a device out of space, writes its copy back a few seconds after another tab saved, once for many saves", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const sync = await open("Before");
    sync.initializeSync(new QueryClient());
    device.outOfSpace = true;
    edit(sync, "a");
    await settle();
    expect(sync.useSyncState.getState().storageError).not.toBeNull();
    const reads = device.fullReads;
    // The other tab saves again and again (its small saves still fit).
    const other = new device.Channel("todoi-sync");
    for (let i = 0; i < 5; i++) {
      other.postMessage({ ownerId: user.id, changed: [], answered: [] });
      await settle();
      await vi.advanceTimersByTimeAsync(500);
      await settle();
    }
    expect(device.fullReads, "no rewrite within 5 seconds of running out of space").toBe(reads);
    await vi.advanceTimersByTimeAsync(2_500);
    await settle();
    expect(device.fullReads, "one rewrite for all five saves").toBe(reads + 1);
    // Room again: the next save heard of writes the tab's copy back.
    device.outOfSpace = false;
    other.postMessage({ ownerId: user.id, changed: [], answered: [] });
    await settle();
    await vi.advanceTimersByTimeAsync(5_000);
    await settle();
    expect(queued(device.meta?.operations)).toEqual(["a"]);
    expect(sync.useSyncState.getState().storageError).toBeNull();
  });

  it("writes its copy back at once when another tab saved and the device isn't out of space", async () => {
    const sync = await open("Before");
    sync.initializeSync(new QueryClient());
    device.steps.push(new DOMException("The database connection is closing.", "InvalidStateError"));
    edit(sync, "a");
    await settle();
    const other = new device.Channel("todoi-sync");
    other.postMessage({ ownerId: user.id, changed: [], answered: [] });
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await settle();
    expect(queued(device.meta?.operations)).toEqual(["a"]);
    expect(sync.useSyncState.getState().storageError).toBeNull();
  });
});

describe("an edit on screen while something else draws from the stored copy", () => {
  const p1 = { projectId: "p1" };
  const itemsPath = "/api/items?projectId=p1";
  const row = (id: string, more: Partial<Item> = {}): Item => ({ ...predictCreated({ id, title: id }, { listId: "l1", projectId: "p1", statusRole: null }), createdAt: "2026-12-01T00:00:00.000Z", version: 1, ...more });
  const feed = (more: Record<string, unknown> = {}) => ({ cursor: 5, more: false, items: [], lists: [], labels: [], projects: [], groups: [], deleted: [], lost: [], ...more });
  /** Under their own hashes, as the app stores them: under others it saves them again, 30 ms into the next test */
  const keysOf = (...keys: QueryKey[]) => Object.fromEntries(keys.map((key) => [hashKey(key), key]));
  type Screen = { items: Item[] | undefined; project: { name: string; lists: Array<{ id: string; name: string }> } | undefined };

  /** Project p1 open with Items a and b; `answer` says what the server has for a request that isn't the change feed's */
  async function openProject(answer: (method: string, path: string) => Response | Promise<Response> = () => new Promise(() => undefined), stored: Record<string, CachedReply> = {}) {
    vi.stubGlobal("navigator", { onLine: true });
    vi.resetModules();
    device.reset();
    device.replies[itemsPath] = { projectId: "p1", body: JSON.stringify([row("a"), row("b", { position: 1 })]) };
    device.replies["/api/projects/p1"] = { projectId: "p1", body: JSON.stringify({ id: "p1", name: "Plans", version: 1, lists: [{ id: "l1", projectId: "p1", name: "Now" }, { id: "l2", projectId: "p1", name: "Later" }] }) };
    Object.assign(device.replies, stored);
    device.meta = { ownerId: user.id, user, operations: [], lastSynced: null, cursor: 5, keys: keysOf(["items", p1], ["project", "p1"]) };
    const pages: Array<Promise<unknown>> = [];
    fetchMock.mockImplementation(async (path, init) => String(path).startsWith("/api/sync/changes") ? json(await (pages.shift() ?? feed())) : answer(init?.method ?? "GET", String(path)));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: "always" } } });
    const sync = await import("./sync");
    sync.initializeSync(client);
    await sync.openSyncOwner(user);
    await settle();
    const now = (): Screen => ({ items: client.getQueryData(["items", p1]), project: client.getQueryData(["project", "p1"]) });
    return {
      sync, client, now,
      /** The next change feed answers, in order */
      pages,
      /** An edit as its mutation makes it: on screen at once, then sent. What the screen showed from then on is in `drawn`. */
      make(method: string, path: string, body: unknown, patch: (items: Item[]) => Item[] = (items) => items) {
        client.setQueryData<Item[]>(["items", p1], (items) => patch(items!));
        const drawn: Screen[] = [];
        client.getQueryCache().subscribe((event) => { if (event.type === "updated") drawn.push(now()); });
        const answered = sync.syncFetch(path, { method, body: JSON.stringify(body) });
        answered.catch(() => undefined);
        return { drawn, answered };
      },
    };
  }
  const find = (screen: Screen, id: string) => screen.items?.find((entry) => entry.id === id);
  const set = (id: string, more: Partial<Item>) => (items: Item[]) => items.map((entry) => (entry.id === id ? { ...entry, ...more } : entry));

  const cover = { attachmentId: "file" } as Item["cover"];
  /** Each kind of edit: its request, what it draws, and whether the screen holds it */
  const EDITS: Array<[string, string, string, unknown, (items: Item[]) => Item[], (screen: Screen) => boolean]> = [
    ["a title", "PATCH", "/api/items/a", { title: "Renamed" }, set("a", { title: "Renamed" }), (s) => find(s, "a")?.title === "Renamed"],
    ["a Status", "PATCH", "/api/items/a", { status: "DOING" }, set("a", { status: "DOING" }), (s) => find(s, "a")?.status === "DOING"],
    ["a cover", "PATCH", "/api/items/a", { cover }, set("a", { cover }), (s) => !!find(s, "a")?.cover],
    ["a moved card", "POST", "/api/items/a/move", { listId: "l2", position: 0 }, set("a", { listId: "l2" }), (s) => find(s, "a")?.listId === "l2"],
    ["a new Item", "POST", "/api/items", { id: "c", title: "New", listId: "l1" }, (items) => [...items, row("c")], (s) => s.items?.filter((entry) => entry.id === "c").length === 1],
    ["a deleted Item", "DELETE", "/api/items/a", undefined, (items) => items.filter((entry) => entry.id !== "a"), (s) => !!s.items && !find(s, "a")],
  ];

  it.each(EDITS)("keeps %s while a catch-up's save that began before it lands", async (_kind, method, path, body, patch, holds) => {
    const { sync, now, pages, make } = await openProject();
    let land!: () => void;
    device.steps.push(new Promise<void>((go) => (land = go)));
    pages.push(Promise.resolve(feed({ cursor: 6, items: [row("b", { title: "From elsewhere", position: 1, version: 2 })] })));
    void sync.catchUp();
    await settle();
    const { drawn } = make(method, path, body, patch);
    land();
    await settle();
    expect(find(now(), "b")?.title, "the other change arrived").toBe("From elsewhere");
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.map(holds)).toEqual(drawn.map(() => true));
  });

  it("keeps it while the answer to the edit before is saved", async () => {
    let answer!: () => void;
    const { now, make } = await openProject((_method, path) => path === "/api/items/b" ? new Promise((go) => (answer = () => go(json({ ...row("b", { title: "First" }), version: 2 })))) : new Promise(() => undefined));
    make("PATCH", "/api/items/b", { title: "First" }, set("b", { title: "First" }));
    await settle();
    let land!: () => void;
    device.steps.push(new Promise<void>((go) => (land = go)));
    answer();
    await settle();
    const { drawn } = make("PATCH", "/api/items/a", { title: "Second" }, set("a", { title: "Second" }));
    land();
    await settle();
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.map((s) => [find(s, "b")?.title, find(s, "a")?.title])).toEqual(drawn.map(() => ["First", "Second"]));
    expect(find(now(), "a")?.title).toBe("Second");
  });

  it("keeps it while another tab's save is read", async () => {
    const { now, make } = await openProject();
    let read!: () => void;
    device.reading = new Promise<void>((go) => (read = go));
    device.replies[itemsPath] = { projectId: "p1", body: JSON.stringify([row("a"), row("b", { title: "Other tab", position: 1, version: 2 })]) };
    new device.Channel("todoi-sync").postMessage({ ownerId: user.id, changed: [itemsPath], answered: [] });
    await settle();
    let land!: () => void;
    device.steps.push(new Promise<void>((go) => (land = go)));
    const { drawn } = make("PATCH", "/api/items/a", { title: "Mine" }, set("a", { title: "Mine" }));
    read();
    await settle();
    expect(find(now(), "b")?.title).toBe("Other tab");
    land();
    await settle();
    expect(drawn.map((s) => find(s, "a")?.title)).toEqual(drawn.map(() => "Mine"));
  });

  it("keeps a confirmed edit when a catch-up answer the server read before it arrives after it", async () => {
    let page!: (value: unknown) => void;
    const { sync, now, pages, make } = await openProject((method) => method === "PATCH" ? json({ ...row("a", { title: "Mine" }), version: 3 }) : new Promise(() => undefined));
    // Read while a's file was added (version 2), before its cover or, here, its title (version 3)
    pages.push(new Promise((go) => (page = go)), Promise.resolve(feed({ cursor: 7, items: [row("a", { title: "Mine", version: 3 })] })));
    void sync.catchUp();
    await settle();
    const { drawn, answered } = make("PATCH", "/api/items/a", { title: "Mine" }, set("a", { title: "Mine" }));
    expect((await answered).status).toBe(200);
    await settle();
    page(feed({ cursor: 6, items: [row("a", { version: 2 }), row("b", { title: "From elsewhere", position: 1, version: 2 })] }));
    await settle();
    expect(find(now(), "b")?.title, "the rest of the answer is taken").toBe("From elsewhere");
    expect(drawn.map((s) => find(s, "a")?.title)).toEqual(drawn.map(() => "Mine"));
    expect(JSON.parse(device.replies[itemsPath]!.body)).toContainEqual(expect.objectContaining({ id: "a", title: "Mine" }));
    // The next catch-up goes on from where that answer was read, so nothing is missed.
    void sync.catchUp();
    await settle();
    expect(fetchMock.mock.calls.map(([path]) => String(path)).filter((path) => path.startsWith("/api/sync/changes")).at(-1)).toBe("/api/sync/changes?since=6");
  });

  it("leaves out that older answer where another tab saw the edit confirmed", async () => {
    let page!: (value: unknown) => void;
    const { sync, now, pages } = await openProject();
    pages.push(new Promise((go) => (page = go)));
    void sync.catchUp();
    await settle();
    // The other tab stored the server's answer to its edit; this tab hasn't read it yet when the older page comes.
    const theirs = { projectId: "p1", body: JSON.stringify([row("a", { title: "Theirs", version: 3 }), row("b", { position: 1 })]) };
    device.replies[itemsPath] = theirs;
    device.meta = { ...device.meta!, versions: { "items/a": 3 } };
    page(feed({ cursor: 6, items: [row("a", { version: 2 })] }));
    await settle();
    expect(device.replies[itemsPath]).toBe(theirs);
    new device.Channel("todoi-sync").postMessage({ ownerId: user.id, changed: [itemsPath], answered: [] });
    await settle();
    expect(find(now(), "a")?.title).toBe("Theirs");
  });

  it("answers a read that failed with the refusal, when its Project was refused since it was asked", async () => {
    let fail!: () => void;
    const { sync, now } = await openProject((_method, path) => path === itemsPath ? new Promise((_go, no) => (fail = () => no(new TypeError("Failed to fetch")))) : new Response(JSON.stringify({ error: "No access" }), { status: 403 }));
    const read = sync.syncFetch(itemsPath);
    await settle();
    expect((await sync.syncFetch("/api/projects/p1")).status).toBe(403);
    fail();
    expect((await read).status).toBe(403);
    expect(now()).toEqual({ items: undefined, project: undefined });
  });

  it("shows every one of several edits made at once, also those only their save draws", async () => {
    const { sync, now } = await openProject();
    for (const [id, name] of [["l1", "First"], ["l2", "Second"]] as const) void sync.syncFetch(`/api/lists/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });
    await settle();
    expect(now().project?.lists.map((list) => list.name)).toEqual(["First", "Second"]);
  });

  it("takes an edit back that can't be saved at all, though a catch-up drew it meanwhile", async () => {
    // Its save reads every stored reply for the version it is based on, and one of them is no JSON.
    const { sync, now, pages, make } = await openProject(undefined, { "/api/broken": { body: "<html>" } });
    let land!: () => void;
    device.steps.push(new Promise<void>((go) => (land = go)));
    pages.push(Promise.resolve(feed({ cursor: 6, items: [row("b", { title: "From elsewhere", position: 1, version: 2 })] })));
    void sync.catchUp();
    await settle();
    // A List's name: its mutation has nothing to roll back, since it draws nothing itself.
    const { drawn, answered } = make("PATCH", "/api/lists/l1", { name: "Renamed" });
    land();
    await expect(answered).rejects.toThrow();
    await settle();
    expect(drawn.map((s) => s.project?.lists[0]?.name)).toContain("Renamed");
    expect(now().project?.lists[0]?.name).toBe("Now");
    expect(find(now(), "b")?.title).toBe("From elsewhere");
  });

  it("doesn't bring a refused Project back for an edit of it that is being saved", async () => {
    const { sync, now, make } = await openProject(() => new Response(JSON.stringify({ error: "No access" }), { status: 403 }));
    let land!: () => void;
    device.steps.push(new Promise<void>((go) => (land = go)));
    const read = sync.syncFetch("/api/projects/p1");
    await settle();
    const { drawn, answered } = make("PATCH", "/api/items/a", { title: "Mine" }, set("a", { title: "Mine" }));
    land();
    expect((await read).status).toBe(403);
    expect((await answered).status).toBe(403);
    await settle();
    expect(now()).toEqual({ items: undefined, project: undefined });
    // Once refused, neither its own save nor its refusal drew the Project again.
    const from = drawn.findIndex((s) => !s.items);
    expect(from).toBeGreaterThanOrEqual(0);
    expect(drawn.slice(from).every((s) => !s.items)).toBe(true);
  });

  it("doesn't draw one account's edit in the next account, opened meanwhile", async () => {
    const { sync, client } = await openProject();
    const inbox = ["items", { listId: "inbox" }];
    device.meta = { ownerId: "u2", user: { ...user, id: "u2" }, operations: [], lastSynced: null, keys: keysOf(inbox) };
    device.replies = { "/api/items": { body: "[]" } };
    let land!: () => void;
    device.steps.push(new Promise<void>((go) => (land = go)));
    const opened = sync.openSyncOwner({ ...user, id: "u2" });
    await settle();
    void sync.syncFetch("/api/items", { method: "POST", body: JSON.stringify({ id: "c", title: "Hers" }) });
    land();
    await opened;
    expect(client.getQueryData(inbox)).toEqual([]);
  });

  it("keeps the later read's answer when an earlier one arrives after it", async () => {
    const answers: Array<(name: string) => void> = [];
    const { sync, now } = await openProject((method, path) => new Promise((go) => method === "GET" && path === "/api/projects/p1" && answers.push((name) => go(json({ id: "p1", name, version: 1, lists: [] })))));
    const read = async () => (await sync.syncFetch("/api/projects/p1")).json() as Promise<{ name: string }>;
    const [earlier, later] = [read(), read()];
    await settle();
    answers[1]!("New name");
    expect((await later).name).toBe("New name");
    answers[0]!("Old name");
    expect((await earlier).name).toBe("New name");
    // Any later edit redraws the screens from the stored answer
    void sync.syncFetch("/api/items/a", { method: "PATCH", body: JSON.stringify({ title: "Renamed" }) });
    await settle();
    expect(now().project?.name).toBe("New name");
  });

  it("answers a read that failed with the edits made since it was asked", async () => {
    let fail!: () => void;
    const { sync, client } = await openProject((method) => method === "GET" ? new Promise((_go, no) => (fail = () => no(new TypeError("Failed to fetch")))) : new Promise(() => undefined));
    const read = client.fetchQuery({ queryKey: ["project", "p1"], queryFn: async () => (await sync.syncFetch("/api/projects/p1")).json() as Promise<unknown> });
    await settle();
    void sync.syncFetch("/api/lists/l1", { method: "PATCH", body: JSON.stringify({ name: "Renamed" }) });
    await settle();
    fail();
    expect(await read).toMatchObject({ lists: [{ name: "Renamed" }, { name: "Later" }] });
  });

  it("sends no version with the Undo of deleting a List it renamed: the server has no row to compare it with", async () => {
    const { sync } = await openProject();
    device.meta = { ...device.meta!, versions: { "lists/l2": 4 } };
    const sent = async (method: string, path: string, body?: unknown) => {
      fetchMock.mockClear();
      fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
      await sync.syncFetch(path, { method, body: JSON.stringify(body) });
      return (fetchMock.mock.calls.find(([url]) => url === path)![1]!.headers as Record<string, string>)["X-Todoi-Base-Version"];
    };
    expect(await sent("DELETE", "/api/lists/l2")).toBe("4");
    expect(await sent("POST", "/api/lists/restore", { list: { id: "l2" }, projectId: "p1" })).toBeUndefined();
    expect(await sent("POST", "/api/archive/lists/l2/restore")).toBeUndefined();
    expect(await sent("PATCH", "/api/lists/l2", { name: "Later on" })).toBe("4");
  });

  // sent with its Item's version, a Comment was refused once a teammate had commented or changed the Item.
  it("sends no version with a new Comment: it adds to its Item and overwrites nothing", async () => {
    const { sync } = await openProject();
    device.meta = { ...device.meta!, versions: { "items/a": 12 } };
    const sent = async (method: string, path: string, body: unknown) => {
      fetchMock.mockClear();
      fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
      await sync.syncFetch(path, { method, body: JSON.stringify(body) });
      return (fetchMock.mock.calls.find(([url]) => url === path)![1]!.headers as Record<string, string>)["X-Todoi-Base-Version"];
    };
    expect(await sent("POST", "/api/items/a/comments", { id: "c1", body: "A first Comment" })).toBeUndefined();
    expect(await sent("POST", "/api/items/a/comments", { id: "c2", body: "And the next" })).toBeUndefined();
    // An edit of the Item itself is still weighed against what this device last saw of it.
    expect(await sent("PATCH", "/api/items/a", { title: "Renamed" })).toBe("12");
  });

  it("follows an Item again after the server came back from a backup, where its number is lower", async () => {
    const { sync, client, now, pages } = await openProject((_method, path) => path === itemsPath ? json([row("a", { title: "As in the backup", version: 3 })]) : new Promise(() => undefined), { [itemsPath]: { projectId: "p1", body: JSON.stringify([row("a", { version: 9 })]) } });
    device.meta = { ...device.meta!, versions: { "items/a": 9 } };
    const leave = new QueryObserver(client, { queryKey: ["items", p1], queryFn: async () => (await sync.syncFetch(itemsPath)).json() }).subscribe(() => undefined);
    pages.push(Promise.resolve(feed({ cursor: 2, reset: true })));
    await sync.catchUp();
    await settle();
    expect(find(now(), "a")?.title).toBe("As in the backup");
    pages.push(Promise.resolve(feed({ cursor: 3, items: [row("a", { title: "Changed since", version: 4 })] })));
    await sync.catchUp();
    await settle();
    expect(find(now(), "a")?.title).toBe("Changed since");
    leave();
  });
});

describe("retrying a refused change", () => {
  it("answers with the retry's own outcome, not the refusal a save started before it still carries", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.resetModules();
    device.reset();
    const body = JSON.stringify({ deleted: false });
    // An Undo's restore todoi refused: kept on the device as a change to review, where Retry Undo sends it again.
    device.meta = { ownerId: user.id, user, lastSynced: null, operations: [{ id: "restore", path: "/api/items/a", method: "PATCH", body, state: "failed", status: 422, error: "Simulated validation failure", resource: "items/a", createdAt: "2026-12-16T09:00:00.000Z", attempts: 0 }] };
    fetchMock.mockImplementation(async (path) => json({ id: String(path).split("/").at(-1) }));
    const sync = await import("./sync");
    await sync.openSyncOwner(user);
    sync.initializeSync(new QueryClient());
    // Another edit's save is under way, holding a copy of the outbox from before the retry: the refusal still in it.
    let release!: () => void;
    device.steps.push(new Promise<void>((go) => (release = go)));
    edit(sync, "b");
    await settle();
    const retried = sync.syncFetch("/api/items/a", { method: "PATCH", body });
    await settle();
    release();
    const answer = await Promise.race([retried, new Promise<"none">((done) => setTimeout(() => done("none"), 2000))]);
    expect(answer).not.toBe("none");
    expect((answer as Response).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith("/api/items/a", expect.objectContaining({ method: "PATCH" }));
  });
});

describe("a Project's visibility", () => {
  /**
   * A Project open on screen that the server has as public, and what the server answers to a change. `earlier`: changes
   * queued before this page loaded; `elsewhere`: the ones among them another open tab waits for.
   */
  async function shared(answer: (path: string) => Response | Promise<Response>, earlier: LocalWorkspace["operations"] = [], elsewhere: string[] = []) {
    const locks = { request: async (_name: string, ...rest: unknown[]) => (rest.at(-1) as (lock: object) => unknown)({}), query: async () => ({ held: elsewhere.map((id) => ({ name: `todoi-waiting:${id}` })) }) };
    vi.stubGlobal("navigator", { onLine: true, locks });
    vi.resetModules();
    device.reset();
    device.replies["/api/projects/p1"] = { projectId: "p1", body: JSON.stringify({ id: "p1", name: "Plans", visibility: "public", lists: [], version: 3 }) };
    device.replies["/api/groups"] = { body: JSON.stringify([{ id: "g1", projects: [{ id: "p1", name: "Plans", visibility: "public", version: 3 }, { id: "p2", name: "Home", visibility: "public", version: 1 }] }]) };
    device.meta = { ownerId: user.id, user, operations: earlier, lastSynced: null, keys: { p1: ["project", "p1"] } };
    const sent: string[] = [];
    const said: string[] = [];
    fetchMock.mockImplementation(async (path, init) => {
      if (!init?.method || init.method === "GET") throw new TypeError("Failed to fetch");
      sent.push(`${init.method} ${String(path)}`);
      return answer(String(path));
    });
    const client = new QueryClient();
    const sync = await import("./sync");
    sync.initializeSync(client, (message) => said.push(message));
    await sync.openSyncOwner(user);
    const shown = () => client.getQueryData<{ visibility: string }>(["project", "p1"])?.visibility;
    const hide = () => sync.syncFetch("/api/projects/p1", { method: "PATCH", body: JSON.stringify({ visibility: "private" }) });
    return { sync, sent, said, shown, hide };
  }
  const waits = "An earlier change needs your review first (Settings › Storage & sync). Who can see “Plans” hasn't changed yet.";
  const earlier = (id: string, path: string, body: object) => ({ id, path, method: "PATCH", body: JSON.stringify(body), state: "pending" as const, resource: path.replace("/api/", ""), createdAt: "2026-12-23T09:00:00.000Z", attempts: 0 });
  const conflict = () => new Response(JSON.stringify({ error: "Someone else changed this content. Your saved change has been kept." }), { status: 409 });

  it("goes back to the server's at once when the change is refused", async () => {
    let refuse!: () => void;
    const { shown, hide } = await shared(() => new Promise((resolve) => (refuse = () => resolve(conflict()))));
    const answer = hide();
    await settle();
    expect(shown()).toBe("private");
    refuse();
    const refusal = await answer;
    expect(refusal.status).toBe(409);
    expect(((await refusal.json()) as { error: string }).error).toBe("Someone else changed this content. Your saved change has been kept. Who can see “Plans” hasn't changed yet.");
    await settle();
    expect(shown()).toBe("public");
  });

  it("hears that it waits when a change queued before it is refused, and goes once that one is reviewed", async () => {
    let refuse!: () => void;
    const { sync, sent, said, shown, hide } = await shared((path) => path === "/api/items/a" ? new Promise((resolve) => (refuse = () => resolve(conflict()))) : json({ id: "p1", name: "Plans", visibility: "private", version: 4 }));
    const first = sync.syncFetch("/api/items/a", { method: "PATCH", body: JSON.stringify({ done: true }) });
    await settle();
    const answer = hide();
    let renamed = false;
    void sync.syncFetch("/api/items/b", { method: "PATCH", body: JSON.stringify({ title: "Later" }) }).then(() => (renamed = true));
    await settle();
    expect(shown()).toBe("private");
    refuse();
    // The refused change says why beside its own draft (`error`); as a toast it says what the visibility's does, once
    expect(await (await first).json()).toEqual({ error: "Someone else changed this content. Your saved change has been kept.", fields: { heldVisibility: waits } });
    const held = await answer;
    expect(held.status).toBe(409);
    expect(await held.json()).toEqual({ error: waits, fields: { heldVisibility: waits } });
    await settle();
    expect(shown()).toBe("public");
    // Any other change waits as before, unsaid
    expect(renamed).toBe(false);
    expect(said).toEqual([]);
    expect(queued(sync.useSyncState.getState().operations)).toEqual(["a", "p1", "b"]);
    await sync.discardOperation(sync.useSyncState.getState().operations[0]!.id);
    await settle();
    expect(sent.slice(0, 2)).toEqual(["PATCH /api/items/a", "PATCH /api/projects/p1"]);
    expect(shown()).toBe("private");
  });

  it("says it once when the page it was picked in is gone, naming every Project it holds for", async () => {
    const operations = [earlier("edit", "/api/items/a", { done: true }), earlier("hide", "/api/projects/p1", { visibility: "private" }), earlier("hide-2", "/api/projects/p2", { visibility: "private" })];
    const { said, sent, shown } = await shared(conflict, operations);
    await settle();
    expect(sent).toEqual(["PATCH /api/items/a"]);
    expect(said).toEqual([waits.replace("“Plans”", "“Plans” and “Home”")]);
    expect(shown()).toBe("public");
  });

  it("says why when the change itself is refused with its page gone", async () => {
    const { said } = await shared(conflict, [earlier("hide", "/api/projects/p1", { visibility: "private" })]);
    await settle();
    expect(said).toEqual(["Someone else changed this content. Your saved change has been kept. Who can see “Plans” hasn't changed yet."]);
  });

  it("leaves the saying to the tab it was picked in while that one is open", async () => {
    const { said, sent } = await shared(conflict, [earlier("edit", "/api/items/a", { done: true }), earlier("hide", "/api/projects/p1", { visibility: "private" })], ["hide"]);
    await settle();
    expect(sent).toEqual(["PATCH /api/items/a"]);
    expect(said).toEqual([]);
  });

  it("says so, rather than wait unsent, when a refused change of something else holds the outbox", async () => {
    const { sync, sent, shown, hide } = await shared(conflict);
    edit(sync, "a");
    await settle();
    expect(sent).toEqual(["PATCH /api/items/a"]);
    const answer = await hide();
    expect(answer.status).toBe(409);
    expect(((await answer.json()) as { error: string }).error).toBe("An earlier change needs your review first (Settings › Storage & sync). Who can see this Project hasn't changed.");
    await settle();
    expect(shown()).toBe("public");
    // Not queued to land by surprise once the other is reviewed; any other edit waits as before
    expect(queued(sync.useSyncState.getState().operations)).toEqual(["a"]);
    void sync.syncFetch("/api/projects/p1", { method: "PATCH", body: JSON.stringify({ name: "Plans 2027" }) });
    await settle();
    expect(queued(sync.useSyncState.getState().operations)).toEqual(["a", "p1"]);
    expect(sent).toEqual(["PATCH /api/items/a"]);
  });
});

describe("a Project refused while screens are open", () => {
  const gone = () => new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  /** The account open with p1 and p2 in the sidebar and `denials` on record; `answers` says what the server has per path (none: gone) */
  async function openScreens(answers: Record<string, unknown>, denials: LocalWorkspace["denials"] = {}) {
    vi.stubGlobal("navigator", { onLine: false });
    vi.resetModules();
    device.reset();
    device.meta = { ownerId: user.id, user, operations: [], lastSynced: null, denials };
    const asked: string[] = [];
    fetchMock.mockImplementation(async (path) => {
      asked.push(String(path));
      return String(path) in answers ? json(answers[String(path)]) : gone();
    });
    const sync = await import("./sync");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: "always" } } });
    sync.initializeSync(client);
    await sync.openSyncOwner(user);
    /** A mounted screen's query on `path` */
    const show = (queryKey: QueryKey, path: string) => {
      const observer = new QueryObserver(client, { queryKey, queryFn: async () => {
        const response = await sync.syncFetch(path);
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<unknown>;
      } });
      observer.subscribe(() => undefined);
      return () => { const { status, fetchStatus, data } = observer.getCurrentResult(); return { status, fetchStatus, data }; };
    };
    return { sync, client, asked, show };
  }
  const shown = (data: unknown) => ({ status: "success", fetchStatus: "idle", data });
  const sidebar = (...ids: string[]) => [{ id: "g1", projects: ids.map((id) => ({ id })) }];

  it("asks again for the archive, search and activity it emptied, though their answers had come", async () => {
    const answers: Record<string, unknown> = { "/api/groups": sidebar("p1", "p2"), "/api/archive": { items: ["old"] }, "/api/search/full?q=rotor": ["hit"], "/api/activity?projectId=p1": ["edit"] };
    const { sync, asked, show } = await openScreens(answers);
    const screens = [show(["archive", "all"], "/api/archive"), show(["search", { full: { q: "rotor" } }], "/api/search/full?q=rotor"), show(["activity", "p1"], "/api/activity?projectId=p1")];
    await sync.syncFetch("/api/groups");
    await settle();
    expect(screens.map((read) => read())).toEqual([shown({ items: ["old"] }), shown(["hit"]), shown(["edit"])]);
    // p2 was deleted for good elsewhere: the sidebar comes without it, and its own address answers 404.
    Object.assign(answers, { "/api/groups": sidebar("p1"), "/api/archive": { items: ["new"] } });
    await sync.syncFetch("/api/groups");
    await settle();
    expect(asked).toContain("/api/projects/p2");
    expect(screens.map((read) => read())).toEqual([shown({ items: ["new"] }), shown(["hit"]), shown(["edit"])]);
  });

  it("shows the refusal on the Project's own screen, and stops asking", async () => {
    const answers: Record<string, unknown> = { "/api/projects/p2": { id: "p2", lists: [] }, "/api/items?projectId=p2": [], "/api/labels?projectId=p2": [], "/api/activity?projectId=p2": [], "/api/archive": { items: [] } };
    const { client, asked, show } = await openScreens(answers);
    const own = [show(["project", "p2"], "/api/projects/p2"), show(["items", { projectId: "p2" }], "/api/items?projectId=p2"), show(["labels", "p2"], "/api/labels?projectId=p2"), show(["activity", "p2"], "/api/activity?projectId=p2")];
    const archive = show(["archive", "all"], "/api/archive");
    await settle();
    expect(own.map((read) => read().status)).toEqual(["success", "success", "success", "success"]);
    for (const path of Object.keys(answers)) if (path !== "/api/archive") delete answers[path];
    asked.length = 0;
    // One of them hears it first.
    void client.invalidateQueries({ queryKey: ["project", "p2"] });
    for (let i = 0; i < 5; i++) await settle();
    expect(own.map((read) => read())).toEqual(own.map(() => ({ status: "error", fetchStatus: "idle", data: undefined })));
    expect(archive()).toEqual(shown({ items: [] }));
    const after = asked.length;
    for (let i = 0; i < 5; i++) await settle();
    expect(asked.length, "no more requests once each was refused").toBe(after);
  });

  it("empties the screens for another tab's refusal once, not again on each of its later saves", async () => {
    const refusal = { status: 404, message: "This content has been deleted." };
    const { asked, show } = await openScreens({ "/api/archive": { items: ["old"] } }, { "/api/projects/p2": refusal });
    const archive = show(["archive", "all"], "/api/archive");
    await settle();
    expect(archive()).toEqual(shown({ items: ["old"] }));
    asked.length = 0;
    const other = new device.Channel("todoi-sync");
    const save = async () => {
      other.postMessage({ ownerId: user.id, changed: [], answered: [] });
      await settle();
    };
    // The refusal it already knew of changes nothing here.
    await save();
    expect(archive()).toEqual(shown({ items: ["old"] }));
    expect(asked).toEqual([]);
    // A new one empties the archive, which may name that Project: asked again once.
    device.meta = { ...device.meta!, denials: { ...device.meta!.denials, "/api/projects/p3": refusal } };
    await save();
    await save();
    expect(archive()).toEqual(shown({ items: ["old"] }));
    expect(asked).toEqual(["/api/archive"]);
  });

  it("empties them too when a save of its own read the other tab's refusal first", async () => {
    const refusal = { status: 404, message: "This content has been deleted." };
    const answers: Record<string, unknown> = { "/api/projects/p2": { id: "p2", lists: [] }, "/api/groups": [] };
    const { sync, client, show } = await openScreens(answers);
    const project = show(["project", "p2"], "/api/projects/p2");
    await settle();
    expect(project()).toEqual(shown({ id: "p2", lists: [] }));
    // The other tab was refused p2 and saved that; this tab stores a reply (taking the refusal in) before it hears.
    delete answers["/api/projects/p2"];
    device.meta = { ...device.meta!, denials: { "/api/projects/p2": refusal } };
    delete device.replies["/api/projects/p2"];
    await sync.syncFetch("/api/groups");
    const other = new device.Channel("todoi-sync");
    other.postMessage({ ownerId: user.id, changed: ["/api/projects/p2"], answered: [] });
    await settle();
    expect(project()).toEqual({ status: "error", fetchStatus: "idle", data: undefined });
    // Invited back, then refused again in the other tab: emptied again.
    answers["/api/projects/p2"] = { id: "p2", lists: [] };
    await client.invalidateQueries({ queryKey: ["project", "p2"] });
    expect(project()).toEqual(shown({ id: "p2", lists: [] }));
    delete answers["/api/projects/p2"];
    device.meta = { ...device.meta!, denials: { "/api/projects/p2": refusal } };
    delete device.replies["/api/projects/p2"];
    other.postMessage({ ownerId: user.id, changed: ["/api/projects/p2"], answered: [] });
    await settle();
    expect(project()).toEqual({ status: "error", fetchStatus: "idle", data: undefined });
  });

  it("doesn't empty them again for its own refusal when another tab saves", async () => {
    const answers: Record<string, unknown> = { "/api/projects/p2": { id: "p2", lists: [] }, "/api/items?projectId=p2": [], "/api/archive": { items: ["old"] } };
    const { sync, asked, show } = await openScreens(answers);
    const archive = show(["archive", "all"], "/api/archive");
    await sync.syncFetch("/api/projects/p2");
    await sync.syncFetch("/api/items?projectId=p2");
    delete answers["/api/projects/p2"];
    expect((await sync.syncFetch("/api/projects/p2")).status).toBe(404);
    await settle();
    expect(Object.keys(device.meta!.denials!).sort()).toEqual(["/api/items?projectId=p2", "/api/projects/p2"]);
    asked.length = 0;
    new device.Channel("todoi-sync").postMessage({ ownerId: user.id, changed: [], answered: [] });
    await settle();
    expect(archive()).toEqual(shown({ items: ["old"] }));
    expect(asked).toEqual([]);
  });
});

describe("a suspended account", () => {
  it("stops sending, keeps the queued changes and the stored copy, and asks no more", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.resetModules();
    device.reset();
    const op = (id: string) => ({ id, path: `/api/items/${id}`, method: "PATCH", body: JSON.stringify({ done: true }), state: "pending" as const, resource: `items/${id}`, createdAt: "2026-12-17T09:00:00.000Z", attempts: 0 });
    device.meta = { ownerId: user.id, user, lastSynced: null, operations: [op("s1"), op("s2")] };
    device.replies["/api/projects/p1"] = { body: JSON.stringify({ id: "p1", name: "Plans", lists: [] }), projectId: "p1" };
    const suspended = () => new Response(JSON.stringify({ error: "This account is suspended.", code: "forbidden", requestId: "r", fields: { account: "ACCOUNT_SUSPENDED" } }), { status: 403 });
    fetchMock.mockImplementation(async () => suspended());
    const sync = await import("./sync");
    await sync.openSyncOwner(user);
    sync.initializeSync(new QueryClient());
    await sync.retrySync();
    await settle();
    expect(sync.useSyncState.getState().suspended).toBe(true);
    // Neither change is marked failed or dropped: both wait for a log-in here once the suspension is lifted.
    expect(sync.useSyncState.getState().operations.map((o) => [o.id, o.state])).toEqual([["s1", "pending"], ["s2", "pending"]]);
    // A read refused the same way isn't a lost Project: its stored copy stays.
    expect((await sync.syncFetch("/api/projects/p1")).status).toBe(403);
    await settle();
    expect(device.replies["/api/projects/p1"]).toBeDefined();
    expect(device.meta?.denials ?? {}).toEqual({});
    // No retry loop: nothing more is sent, however often replay is asked.
    const sends = () => fetchMock.mock.calls.filter(([path]) => String(path).startsWith("/api/items/s")).length;
    const sent = sends();
    expect(sent).toBeGreaterThan(0);
    await sync.retrySync();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sends()).toBe(sent);
  });
});

describe("a change past the account's limits", () => {
  it("leaves the queue with the changes built on it, answers each with the refusal and sends the rest", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.resetModules();
    device.reset();
    const op = (id: string, method: string, path: string, body: unknown) => ({ id, path, method, body: JSON.stringify(body), state: "pending" as const, createdAt: "2026-12-17T09:00:00.000Z", attempts: 0 });
    // A new Item (refused), an edit and a Subitem of it, a Comment on that Subitem, and an unrelated edit behind them.
    device.meta = { ownerId: user.id, user, lastSynced: null, operations: [
      op("create", "POST", "/api/items", { id: "newItemAAAAAAAAAAAAAAA", title: "One more", listId: "l1" }),
      op("rename", "PATCH", "/api/items/newItemAAAAAAAAAAAAAAA", { title: "Renamed" }),
      op("sub", "POST", "/api/items", { id: "newSubBBBBBBBBBBBBBBBB", title: "Sub", parentItemId: "newItemAAAAAAAAAAAAAAA" }),
      op("comment", "POST", "/api/items/newSubBBBBBBBBBBBBBBBB/comments", { id: "c1", body: "Hi" }),
      op("other", "PATCH", "/api/items/otherCCCCCCCCCCCCCCCC", { done: true }),
    ] };
    const refused = { error: "You have 100,000 items, the most an account can have. Delete some to add more.", code: "forbidden", requestId: "r1", fields: { accountLimit: "ACCOUNT_LIMIT", kind: "items", limit: "100000", tier: "account" } };
    const calls: string[] = [];
    fetchMock.mockImplementation(async (path, init) => {
      calls.push(`${init?.method} ${String(path)}`);
      return String(path) === "/api/items" ? new Response(JSON.stringify(refused), { status: 403 }) : json({ id: "otherCCCCCCCCCCCCCCCC" });
    });
    const sync = await import("./sync");
    await sync.openSyncOwner(user);
    const heard: string[] = [];
    sync.initializeSync(new QueryClient(), (message) => heard.push(message));
    await sync.retrySync();
    await settle();
    expect(calls.filter((call) => !call.startsWith("undefined"))).toEqual(["POST /api/items", "PATCH /api/items/otherCCCCCCCCCCCCCCCC"]);
    expect(sync.useSyncState.getState().operations).toEqual([]);
    for (const id of ["create", "rename", "sub", "comment"]) expect(device.results[id]).toMatchObject({ status: 403, body: JSON.stringify(refused) });
    // Nothing on this page waited for them (they were queued before a reload): said once, and nothing was purged.
    expect(heard).toEqual([refused.error]);
    expect(device.meta?.denials ?? {}).toEqual({});
  });

  it("leaves the saying to the change's own mutation when one on this page waits for it", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.resetModules();
    device.reset();
    device.meta = { ownerId: user.id, user, lastSynced: null, operations: [] };
    const refused = { error: "You have 100,000 items, the most an account can have. Delete some to add more.", code: "forbidden", requestId: "r1", fields: { accountLimit: "ACCOUNT_LIMIT", kind: "items", limit: "100000", tier: "account" } };
    fetchMock.mockImplementation(async (path) => (String(path) === "/api/items" ? new Response(JSON.stringify(refused), { status: 403 }) : json({})));
    const sync = await import("./sync");
    await sync.openSyncOwner(user);
    const heard: string[] = [];
    sync.initializeSync(new QueryClient(), (message) => heard.push(message));
    const answer = await sync.syncFetch("/api/items", { method: "POST", body: JSON.stringify({ id: "newItemAAAAAAAAAAAAAAA", title: "One more", listId: "l1" }) });
    await settle();
    expect(answer.status).toBe(403);
    expect(heard).toEqual([]);
  });
});
