import { type Query, type QueryClient } from "@tanstack/react-query";
import { nanoid } from "nanoid";
import { create } from "zustand";
import { shallow } from "zustand/shallow";

import { ACCOUNT_SUSPENDED } from "../../shared/accountLinks";
import type { SessionUser } from "../auth";
import { apiFetch } from "../basePath";
import { joinAnd, quote } from "../design/core/text";
import type { FeedPage } from "./api";
import { acknowledgeReplies, changesVisibility, createdCommentVersion, createsComment, foldFeed, heldVisibility, isAccountLimitRefusal, isRejectedAttachmentRename, mergeReplies, mergeStored, namesRow, operationBody, projectFor, reactionIntent, reconcileSnapshot, refusedForItemVersion, resourceFor, rowFor, sentAgain, withDependents } from "./syncModel";
import { deviceStorageMessage, readMeta, readReplies, readResults, readWorkspace, updateWorkspace, type LocalWorkspace, type Saved, type SyncOperation } from "./syncStorage";
export type { SyncOperation } from "./syncStorage";

interface SyncState {
  ownerId: string | null;
  user: SessionUser | null;
  operations: SyncOperation[];
  saving: boolean;
  persisting: number;
  transientRequests: number;
  storageError: string | null;
  lastSynced: string | null;
  /** The server said this account is suspended (shared/accountLinks.ts › ACCOUNT_SUSPENDED): the app shows its suspended page instead */
  suspended: boolean;
}
export const useSyncState = create<SyncState>(() => ({ ownerId: null, user: null, operations: [], saving: false, persisting: 0, transientRequests: 0, storageError: null, lastSynced: null, suspended: false }));

const OWNER_KEY = "td-sync-owner";
const PERSIST_KEY = "td-storage-persist-asked";
// The archive is not among them: it loads when opened and stays only for the session (syncStorage › keptOnDevice).
const WORKSPACE_KEYS = new Set(["groups", "project", "items", "item", "labels", "saved-views", "inbox", "activity", "search", "me"]);
// Access changes require a live confirmation; an unrelated project edit must not delay a leave.
const queueable = (path: string) => !/\/(ownership|members|invites)(\/|$)/.test(path) && (/^\/api\/(items|comments|groups|projects|lists|labels|saved-views|archive|inbox|attachments|activity|search)(\/|$)/.test(path) && !path.includes("/file") || path === "/api/me/prefs" || path === "/api/me");
/** The change replay sends next: the first in the queue. */
const nextUp = (operations: SyncOperation[]) => operations[0];
let client: QueryClient | undefined;
let workspace: LocalWorkspace | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let keysTimer: ReturnType<typeof setTimeout> | undefined;
let drain: Promise<void> | undefined;
let restoring = false;
/**
 * Set while this tab holds changes device storage doesn't have (a save failed and applied here only): what device
 * storage held when the tab last matched it. The next save that works writes the whole workspace, merged with what is
 * stored then (syncModel › mergeStored).
 */
let unsaved: LocalWorkspace | undefined;
/** Changes applied in this tab only, counted: a save under way meanwhile was written without them (editWorkspace). */
let changedInTab = 0;
/**
 * When device storage last ran out of space: for 30 seconds, changes stay in the tab rather than read the whole account
 * back to fail again; another tab's save brings the next try forward, to 5 seconds after it (rewriteSoon).
 */
let outOfSpaceAt = 0;
let rewriteTimer: ReturnType<typeof setTimeout> | undefined;
const waiters = new Map<string, (response: Response) => void>();
/**
 * Retries whose operation isn't saved as pending yet. A retry keeps its refused operation's id, so until its own save
 * lands, a save that started before it still carries the old refusal under that id: not the retry's answer (an Undo
 * retried, sent and done read "Couldn't undo" again).
 */
const resending = new Set<string>();
/**
 * Edits whose own save on the device is under way, each as what it does to the stored copy's queue. The screen shows them
 * since the press, and no stored copy has them yet: what is drawn from one meanwhile (a catch-up, the answer to the edit
 * before, another tab's save) is drawn with them (`drawn`), or they would leave the screen until their save lands.
 */
const storing = new Map<string, (record: LocalWorkspace) => LocalWorkspace>();
/**
 * The refused paths this tab's screens were emptied for. A refusal stays on record, so another tab's every save names it
 * again: emptying the screens each time would have two tabs keep each other asking the server.
 */
let offScreen = new Set<string>();
const channel = typeof window !== "undefined" && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("todoi-sync") : null;

/**
 * A refusal because an operator suspended the account (server/services/suspension.ts). It isn't about the content it
 * names: nothing is purged or marked failed, replay stops, and queued changes stay pending on this device, to be sent
 * if the person logs in here again once the suspension is lifted. The app frame shows the suspended page instead.
 */
const isSuspension = (status: number, body: { fields?: Record<string, string> } | null | undefined) => status === 403 && body?.fields?.account === ACCOUNT_SUSPENDED;
async function suspendedBy(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  const body = await response.clone().json().catch(() => null) as { fields?: Record<string, string> } | null;
  if (!isSuspension(response.status, body)) return false;
  clearTimeout(timer);
  useSyncState.setState({ suspended: true });
  return true;
}
const watched = async (response: Promise<Response>) => {
  const answer = await response;
  await suspendedBy(answer);
  return answer;
};

function storageFailure(error: unknown) {
  // The browser's own words ("Failed to execute 'transaction' on 'IDBDatabase'…") mean nothing to the person; todoi's are kept.
  const own = error instanceof Error && error.name === "Error" ? error.message : "";
  useSyncState.setState({ storageError: deviceStorageMessage(error) ?? (own || "Todoi couldn't save on this device.") });
}
function adopt(record: LocalWorkspace) {
  workspace = record;
  // Each read from device storage is a fresh copy. Keep the same user while it is unchanged, or every sync step
  // re-renders everything that shows who is signed in, the project's list among them.
  const { user } = useSyncState.getState();
  useSyncState.setState({ ownerId: record.ownerId, user: user && shallow(user, record.user) ? user : record.user, operations: record.operations, lastSynced: record.lastSynced });
  // A visibility change behind a refused one stays queued, but its mutation hears now that it waits: the screen went back
  // to the server's. The refused one's answer carries the same words, so one toast says it (feedback.ts › notifyFailure).
  const held = heldVisibility(record.operations).filter((op) => op.state === "pending" && waiters.has(op.id));
  const fields = held[0] && { heldVisibility: heldMessage(record, held[0]) };
  for (const [id, resolve] of waiters) {
    const result = record.results?.[id];
    const failed = !resending.has(id) && record.operations.find((op) => op.id === id && op.state === "failed");
    if (result) { resolve(responseFor(result.body, result.status)); waiters.delete(id); }
    else if (failed) { resolve(responseFor(JSON.stringify({ error: changesVisibility(failed) ? heldMessage(record, failed) : failed.error, fields }), failed.status ?? 409, id)); waiters.delete(id); }
    else if (fields && held.some((op) => op.id === id)) { resolve(responseFor(JSON.stringify({ error: fields.heldVisibility, fields }), 409, id)); waiters.delete(id); }
  }
}
/** Tell this browser's other tabs which replies changed and which operations got answers, so they read just those. */
function broadcast(changed: string[], answered: string[]) { channel?.postMessage({ ownerId: workspace?.ownerId, changed, answered }); }
function restoreQueries(record: LocalWorkspace) {
  if (!client) return;
  restoring = true;
  // What this device last showed, from its stored replies plus pending operations: usable at once, but every new page
  // revalidates it against the server (updatedAt 0 makes it stale). Queries already in memory are projected below.
  for (const key of Object.values(record.keys ?? {})) {
    const path = queryPath(key);
    const reply = path && record.replies[path];
    if (!path || !reply || client.getQueryCache().find({ queryKey: key, exact: true })) continue;
    client.setQueryData(key, projectedData(path, reply.body, key, record), { updatedAt: 0 });
  }
  restoring = false;
  // Another tab's purge must also remove data already on screen.
  const denied = Object.keys(record.denials ?? {});
  for (const path of denied) if (!offScreen.has(path)) clearDeniedQueries(record, projectFor(record, path), path);
  offScreen = new Set(denied);
  projectCachedQueries(record);
}

/** A change device storage couldn't take applies in this tab only: a queued edit stays queued and is sent from here. */
function inTab(change: (record: LocalWorkspace) => LocalWorkspace): LocalWorkspace {
  const latest = workspace!;
  unsaved ??= latest;
  changedInTab += 1;
  const record = change(latest);
  adopt(record);
  return record;
}

/**
 * Change the workspace and save it on the device. When device storage fails (the browser closed or deleted it and it
 * can't be opened again, or the device is full), the change still applies in this tab: a queued edit stays queued and
 * is sent from here, "Device save failed" asks to keep the tab open, and the next save that works writes the whole
 * workspace back, merged with what device storage holds then. A device out of space is tried again after 30 seconds, or
 * once another tab saved.
 */
async function editWorkspace(change: (record: LocalWorkspace) => LocalWorkspace): Promise<LocalWorkspace> {
  const current = workspace;
  if (!current) throw new Error("Open your workspace before saving changes.");
  const owner = current.ownerId;
  const mine = () => (workspace?.ownerId === owner ? workspace : current);
  const startBase = unsaved;
  const full = !!startBase;
  if (full && Date.now() < outOfSpaceAt + 30_000) return inTab(change);
  // What this save writes holds the changes applied in the tab until now (a full save: until it reads the tab's copy),
  // and the replies it writes are its change made to the tab's replies then (`seen`).
  let holds = changedInTab;
  let seen = current.replies;
  let saved: Saved;
  try {
    saved = await updateWorkspace(owner, mine, (old) => {
      if (!full) {
        const input = old ?? current;
        seen = input.replies;
        return change(input);
      }
      holds = changedInTab;
      seen = mine().replies;
      // The latest base for this account: another account opened meanwhile has a base of its own.
      const base = unsaved?.ownerId === owner ? unsaved : startBase;
      return change(base ? mergeStored(mine(), old, base) : old ?? current);
    }, { full });
  } catch (error) {
    if (workspace?.ownerId !== owner) throw error;
    // Each try reads the whole account back: a device out of space is tried again in a while, or after another tab saved.
    if (error instanceof DOMException && error.name === "QuotaExceededError") outOfSpaceAt = Date.now();
    storageFailure(error);
    return inTab(change);
  }
  const { record, changed, answered } = saved;
  let adopted = record;
  if (workspace?.ownerId === owner) {
    if (unsaved && changedInTab !== holds) {
      // A save that failed while this one was under way applied in the tab only, and this one was written without it:
      // the tab keeps both (a reply the tab changed after this one read it stays the tab's), and the device now has this
      // one's outbox and bookkeeping, until a save writes the whole.
      adopted = { ...mergeStored(workspace, record, unsaved), replies: mergeReplies(workspace.replies, record.replies, seen) };
      unsaved = { ...record, replies: unsaved.replies, results: unsaved.results };
    } else if (full) {
      unsaved = undefined;
      outOfSpaceAt = 0;
    }
    adopt(adopted);
    if (!unsaved && useSyncState.getState().storageError) useSyncState.setState({ storageError: null });
  }
  broadcast(changed, answered);
  return adopted;
}

/**
 * Another tab saved while this tab is ahead of device storage: write the tab's copy back, merged with what the other
 * stored, rather than read over it. Saves heard of in quick succession share one rewrite, and a device out of space is
 * tried again 5 seconds after it ran out (the other tab's save worked, so there may be room), not on every save.
 */
function rewriteSoon() {
  if (rewriteTimer) return;
  rewriteTimer = setTimeout(() => {
    rewriteTimer = undefined;
    if (!unsaved) return;
    outOfSpaceAt = 0;
    void editWorkspace((record) => record).then(restoreQueries).catch(storageFailure);
  }, Math.max(0, outOfSpaceAt + 5_000 - Date.now()));
}

/**
 * Ask the browser to keep todoi's storage rather than evict it when the device runs low: it holds the outbox. Chrome
 * decides by itself, without asking; Firefox asks the person, so this asks at most once a week.
 */
function keepDeviceStorage() {
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  if (!storage?.persist) return;
  try {
    const asked = Number(localStorage.getItem(PERSIST_KEY) ?? 0);
    if (Date.now() - asked < 7 * 86_400_000) return;
    localStorage.setItem(PERSIST_KEY, String(Date.now()));
    void storage.persisted().then((kept) => kept || storage.persist()).catch(() => undefined);
  } catch { /* Storage the browser refuses (a private window, storage blocked): only a request, never a reason to stop syncing. */ }
}

/**
 * This account's latest outbox and bookkeeping from device storage (another tab may have queued or confirmed something)
 * with the replies this tab holds: what a request or the replay loop needs, without reading every reply back.
 */
async function latestOf(ownerId: string): Promise<LocalWorkspace | undefined> {
  // This tab is ahead of device storage (a save failed), or can't read it: its own copy is the latest there is, so a
  // screen still loads and the outbox is still sent.
  const meta = unsaved ? null : await readMeta(ownerId).catch((error: unknown) => { storageFailure(error); return null; });
  if (workspace?.ownerId !== ownerId) return undefined;
  if (meta === null) return workspace;
  // Nothing deletes an account's row, so a missing one while this tab holds edits means the browser wiped device storage
  // under the open tab: this tab's copy, outbox included, is written back (whole: updateWorkspace) and sent rather than dropped.
  if (!meta) return workspace.operations.length ? editWorkspace((latest) => latest) : undefined;
  return { ...meta, replies: workspace.replies, results: workspace.results };
}

/** Says a refusal nobody in this tab is waiting for (a change queued before a reload): the app's toast. */
let heard: ((message: string) => void) | undefined;

export function initializeSync(queryClient: QueryClient, say?: (message: string) => void) {
  client = queryClient;
  heard = say;
  // Remember which screens' queries this device can restore before the network (their data is the stored replies).
  // A save writes only what changed, so this records a key once, not a snapshot of every query on every update.
  const fresh = new Map<string, readonly unknown[]>();
  client.getQueryCache().subscribe((event) => {
    const { query } = event;
    if (restoring || !workspace || event.type !== "updated" || query.state.status !== "success" || !WORKSPACE_KEYS.has(String(query.queryKey[0])) || !queryPath(query.queryKey) || workspace.keys?.[query.queryHash]) return;
    fresh.set(query.queryHash, query.queryKey);
    clearTimeout(keysTimer);
    const owner = workspace.ownerId;
    keysTimer = setTimeout(() => {
      if (workspace?.ownerId !== owner || !fresh.size) return;
      const added = Object.fromEntries(fresh);
      fresh.clear();
      void editWorkspace((record) => ({ ...record, keys: { ...record.keys, ...added } })).catch(storageFailure);
    }, 30);
  });
  channel?.addEventListener("message", (event: MessageEvent<{ ownerId?: string; changed?: string[]; answered?: string[] }>) => {
    const owner = workspace?.ownerId;
    if (!owner || event.data.ownerId !== owner || useSyncState.getState().persisting) return;
    // This tab is ahead of device storage: write it back (with what the other tab stored) rather than read over it.
    if (unsaved) { rewriteSoon(); return; }
    const changed = event.data.changed ?? [];
    void Promise.all([readMeta(owner), readReplies(owner, changed), readResults(owner, event.data.answered ?? [])]).then(([meta, read, answers]) => {
      if (!meta || workspace?.ownerId !== owner) return;
      const replies = { ...workspace.replies };
      for (const [path, reply] of Object.entries(read)) {
        if (reply) replies[path] = reply;
        else delete replies[path];
      }
      const record = { ...meta, replies, results: { ...workspace.results, ...answers } };
      adopt(record);
      restoreQueries(record);
      void retrySync();
    }).catch(storageFailure);
  });
  if (typeof window !== "undefined") {
    window.addEventListener("online", () => void retrySync());
    window.addEventListener("focus", () => void retrySync());
  }
}

export async function openSyncOwner(user: SessionUser) {
  if (workspace?.ownerId === user.id) return;
  clearTimeout(keysTimer);
  if (workspace) client?.clear();
  clearTimeout(rewriteTimer);
  rewriteTimer = undefined;
  unsaved = undefined;
  outOfSpaceAt = 0;
  const opened = (old: LocalWorkspace | undefined): LocalWorkspace => ({ ...(old ?? { ownerId: user.id, operations: [], replies: {}, lastSynced: null }), user });
  let stored: LocalWorkspace | undefined;
  let record: LocalWorkspace;
  try {
    stored = await readWorkspace(user.id);
    ({ record } = await updateWorkspace(user.id, () => ({ replies: stored?.replies ?? {}, results: stored?.results ?? {} }), opened));
    useSyncState.setState({ storageError: null });
  } catch (error) {
    // Device storage that can't be read or saved: the workspace works from this tab (with what it could read), and is
    // written whole once storage works again, merged with what it holds then (all of it, when nothing could be read).
    record = opened(stored);
    unsaved = stored ?? record;
    storageFailure(error);
  }
  adopt(record);
  restoreQueries(record);
  localStorage.setItem(OWNER_KEY, user.id);
  keepDeviceStorage();
  void retrySync();
  // Learn where the change feed stands (or catch up from where this device left off).
  void catchUp();
}

let sessionCheck: Promise<void> = Promise.resolve();
/**
 * Local-first start (client/auth.ts): the stored workspace is on screen while `check` asks the server whose
 * session this is. Nothing goes to the network before it settles, neither a read nor a queued write, so a
 * request can't be refused (and its stored copy purged) for a session that turns out to be gone. A check that
 * never settles means the page is being replaced.
 */
export function holdSyncUntil(check: Promise<void>) {
  sessionCheck = check;
  // The same account carries on: send what waited in the outbox across the reload and catch up, as openSyncOwner
  // does for a page that started from the server. (Online and focus events would do it too, but a reload fires neither.)
  void check.then(() => {
    keepDeviceStorage();
    void retrySync();
    void catchUp();
  }, () => undefined);
}

/** The workspace this device last had open, from its stored copy: before the session check answers, and when it can't. */
export async function restoreOfflineOwner(): Promise<boolean> {
  const ownerId = localStorage.getItem(OWNER_KEY);
  if (!ownerId) return false;
  const record = await readWorkspace(ownerId);
  if (!record) return false;
  adopt(record);
  restoreQueries(record);
  return true;
}

export function clearSyncOwner() {
  clearTimeout(keysTimer);
  clearTimeout(timer);
  clearTimeout(rewriteTimer);
  rewriteTimer = undefined;
  workspace = undefined;
  unsaved = undefined;
  outOfSpaceAt = 0;
  client?.clear();
  localStorage.removeItem(OWNER_KEY);
  useSyncState.setState({ ownerId: null, user: null, operations: [], saving: false, lastSynced: null });
}

function responseFor(body: string, status = 200, operationId?: string): Response {
  return new Response(status === 204 ? null : body, { status, headers: { "content-type": "application/json", ...(operationId ? { "x-todoi-local-operation-id": operationId } : {}) } });
}

function queryPath(key: readonly unknown[]): string | undefined {
  const [kind, id, detail] = key;
  if (kind === "me" && (id === undefined || id === "prefs")) return "/api/me";
  if (kind === "groups") return "/api/groups";
  if (kind === "project") return `/api/projects/${id}`;
  if (kind === "labels" || kind === "saved-views") return `/api/${kind}?projectId=${id}`;
  if (kind === "items") {
    const scope = id as { projectId?: string; listId?: string };
    return scope.projectId ? `/api/items?projectId=${scope.projectId}` : scope.listId && scope.listId !== "inbox" ? `/api/items?listId=${scope.listId}` : "/api/items";
  }
  if (kind === "item") return `/api/items/${id}${detail === "details" ? "/details" : ""}`;
  if (kind === "activity") return `/api/activity?projectId=${id}`;
  // The dropdown's ["search", q]; the Search page's pages and people are not kept for offline use.
  if (kind === "search") return typeof id === "string" ? `/api/search?q=${encodeURIComponent(id)}` : undefined;
  if (kind === "archive") return id && id !== "all" ? `/api/archive?projectId=${id}` : "/api/archive";
  return undefined;
}

/** What a screen shows of a server answer: with the changes `record` has queued and the ones still being saved (`storing`). */
const drawn = (path: string, snapshot: unknown, record: LocalWorkspace): unknown =>
  reconcileSnapshot(path, snapshot, [...storing.values()].reduce((held, queue) => queue(held), record));

function projectedData(path: string, body: string, key: readonly unknown[], record: LocalWorkspace): unknown {
  const data = drawn(path, JSON.parse(body), record);
  return key[0] === "me" && key[1] === "prefs" ? (data as { prefs: unknown }).prefs : data;
}

/** Results computed per query rather than rows (archive lists, activity, search): they span projects, and the change feed can't patch them. */
export const NOT_ROW_KINDS = ["search", "archive", "activity"] as const;
const NOT_ROW_PATH = new RegExp(`^/api/(${NOT_ROW_KINDS.join("|")})`);
const unscopedPrivate = (key: readonly unknown[]) => (NOT_ROW_KINDS as readonly string[]).includes(String(key[0]));

function provisionalReplies(record: LocalWorkspace, op: SyncOperation): LocalWorkspace["replies"] {
  const body = operationBody(op);
  if (op.path !== "/api/items" || op.method !== "POST" || typeof body.id !== "string") return record.replies;
  const details = `/api/items/${body.id}/details`;
  return { ...record.replies, [details]: record.replies[details] ?? { projectId: projectFor(record, op.path, body), body: JSON.stringify({ labelIds: body.labelIds ?? [], assigneeIds: body.assigneeIds ?? [], watcherIds: [], watching: false, comments: [], relations: [], subitems: [], attachments: [] }) } };
}

function pendingCreation(record: LocalWorkspace, path: string): boolean {
  const itemId = /^\/api\/items\/([^/]+)/.exec(path)?.[1];
  return !!itemId && record.operations.some((op) => op.path === "/api/items" && op.method === "POST" && op.state === "pending" && operationBody(op).id === itemId);
}

function projectCachedQueries(record: LocalWorkspace) {
  if (!client) return;
  restoring = true;
  for (const query of client.getQueryCache().getAll()) {
    const path = queryPath(query.queryKey);
    const reply = path && record.replies[path];
    if (path && reply) client.setQueryData(query.queryKey, projectedData(path, reply.body, query.queryKey, record), { updatedAt: query.state.dataUpdatedAt });
  }
  restoring = false;
}

/**
 * What a refusal takes off the screen: the Project's own queries, and every archive, activity and search result, which
 * may name it. Emptied, a screen waits for an answer nobody asked for (the Archive stayed on "Loading…", Search said "No
 * results"), so those on screen are asked again: still allowed, they come back without the Project; refused, they say
 * why. Only what held data is: a refused query never holds any again, so this ends.
 */
function clearDeniedQueries(record: LocalWorkspace, projectId: string | undefined, path: string) {
  if (!client) return;
  offScreen.add(path);
  for (const [stored, reply] of Object.entries(record.replies)) if (projectId && reply.projectId === projectId) offScreen.add(stored);
  const emptied = new Set<string>();
  restoring = true;
  for (const query of client.getQueryCache().getAll()) {
    const mapped = queryPath(query.queryKey);
    if (query.state.data !== undefined && (projectId && unscopedPrivate(query.queryKey) || mapped && (mapped === path || projectId && record.replies[mapped]?.projectId === projectId))) {
      query.setState({ data: undefined, dataUpdatedAt: 0 });
      emptied.add(query.queryHash);
    }
  }
  restoring = false;
  if (emptied.size) void client.invalidateQueries({ predicate: (query) => emptied.has(query.queryHash) });
}

async function purgeScope(record: LocalWorkspace, projectId: string | undefined, path: string, status = 403) {
  const message = status === 404 ? "This content has been deleted. Your saved change is kept so you can copy it." : "You no longer have access to this Project. Your saved change is kept here so you can copy it.";
  const kept = await editWorkspace((latest) => ({ ...latest, denials: { ...latest.denials, ...Object.fromEntries(Object.entries(latest.replies).filter(([key, reply]) => key === path || projectId && reply.projectId === projectId).map(([key]) => [key, { status, message }])), [path]: { status, message } }, replies: Object.fromEntries(Object.entries(latest.replies).filter(([key, reply]) => key !== path && (!projectId || reply.projectId !== projectId && !NOT_ROW_PATH.test(key)))), operations: latest.operations.map((op) => projectId && projectFor(latest, op.path, operationBody(op)) === projectId ? { ...op, state: "failed" as const, status, error: message } : op) }));
  clearDeniedQueries(record, projectId, path);
  return kept;
}

/** Reads in the order they were asked for, and per path the latest whose answer is stored: an earlier one that answers
 *  after it holds older content (an account read from before a new avatar), so it never replaces it. */
let readsAsked = 0;
const lastStored = new Map<string, number>();

async function readSnapshot(path: string, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const ownerId = workspace?.ownerId;
  if (!ownerId || !queueable(path.split("?")[0]!)) return watched(apiFetch(input, init));
  const local = await latestOf(ownerId) ?? workspace!;
  if (workspace?.ownerId !== ownerId) return watched(apiFetch(input, init));
  const asked = ++readsAsked;
  let response: Response;
  try {
    response = await apiFetch(input, init);
  } catch (error) {
    if (init?.signal?.aborted || error instanceof DOMException && error.name === "AbortError") throw error;
    // From this tab's copy as it is by now: an edit or a refusal may have come since the read was asked for.
    const now = workspace?.ownerId === ownerId ? workspace : local;
    const denial = now.denials?.[path];
    if (denial) return responseFor(JSON.stringify({ error: denial.message }), denial.status);
    const reply = now.replies[path];
    if (reply) return responseFor(JSON.stringify(drawn(path, JSON.parse(reply.body), now)));
    throw error;
  }
  if (workspace?.ownerId !== ownerId) throw new DOMException("The workspace changed while loading.", "AbortError");
  if (await suspendedBy(response)) return response;
  // A refusal is authoritative, even if writing the purge to device storage fails.
  if ([401, 403, 404].includes(response.status)) {
    const provisional = local.replies[path];
    if (response.status === 404 && provisional && pendingCreation(local, path)) return responseFor(JSON.stringify(reconcileSnapshot(path, JSON.parse(provisional.body), local)));
    const scope = response.status !== 404 || /^\/api\/projects\/[^/]+$/.test(path) ? projectFor(local, path) : undefined;
    try { await purgeScope(local, scope, path, response.status); }
    catch (error) { storageFailure(error); clearDeniedQueries(local, scope, path); }
    return response;
  }
  if (!response.ok) return response;
  const body = await response.clone().text();
  const value: unknown = JSON.parse(body);
  if (init?.signal?.aborted) throw new DOMException("The snapshot was canceled.", "AbortError");
  const projectId = projectFor(local, path);
  offScreen.delete(path);
  let record = local;
  let newer: string | undefined;
  try {
    record = await editWorkspace((latest) => {
      // The transaction may have waited behind an acknowledgement that cancelled this read.
      if (init?.signal?.aborted) return latest;
      newer = (lastStored.get(path) ?? 0) > asked ? latest.replies[path]?.body : undefined;
      if (newer !== undefined) return latest;
      lastStored.set(path, asked);
      const { [path]: _denied, ...denials } = latest.denials ?? {};
      return { ...latest, denials, replies: { ...latest.replies, [path]: { body, projectId } } };
    });
  } catch (error) { storageFailure(error); }
  if (init?.signal?.aborted) throw new DOMException("The snapshot was canceled.", "AbortError");
  if (newer !== undefined) return responseFor(JSON.stringify(drawn(path, JSON.parse(newer), record)));
  if (path === "/api/groups" && Array.isArray(value)) {
    const available = new Set(value.flatMap((group: { projects?: Array<{ id: string }> }) => group.projects?.map((project) => project.id) ?? []));
    const previous = local.replies[path];
    if (previous) {
      const old = JSON.parse(previous.body) as Array<{ projects: Array<{ id: string }> }>;
      for (const project of old.flatMap((group) => group.projects)) if (!available.has(project.id)) {
        // Sidebar absence also means archived/trashed. Only a resource refusal proves access loss.
        const projectPath = `/api/projects/${project.id}`;
        let access: Response;
        try { access = await apiFetch(projectPath, { signal: init?.signal }); }
        catch { continue; }
        if (![403, 404].includes(access.status) || await suspendedBy(access)) continue;
        try { record = await purgeScope(record, project.id, projectPath, access.status); }
        catch (error) { storageFailure(error); clearDeniedQueries(local, project.id, projectPath); }
      }
    }
  }
  return responseFor(JSON.stringify(drawn(path, value, record)));
}

// ── Change feed (docs/adr/0004) ──────────────────────────────────────────────────
// The server numbers committed transactions; this device keeps the number it has caught up to (`cursor`) and asks
// what changed since. Changed rows go into the stored server replies, never straight onto the screen, so pending
// operations still overlay them (projectCachedQueries) and the device copy keeps what the screen shows.

let catching: Promise<boolean> | undefined;
let catchAgain = false;

/**
 * Catch up with the server through the change feed: after this device's own confirmed edit, on a nudge, and on the
 * safety-net refresh (app/freshness.ts). True when it did; false when it couldn't (offline, no workspace, an older
 * server), and the caller falls back to refreshing whole scopes. Calls during a catch-up run once more after it.
 */
export function catchUp(): Promise<boolean> {
  if (catching) { catchAgain = true; return catching; }
  catching = (async () => {
    let ok = false;
    do { catchAgain = false; ok = await catchUpOnce(); } while (catchAgain && ok);
    return ok;
  })().catch(() => false).finally(() => { catching = undefined; });
  return catching;
}

async function catchUpOnce(): Promise<boolean> {
  await sessionCheck;
  const owner = workspace?.ownerId;
  if (!owner || !navigator.onLine) return false;
  for (;;) {
    const since = workspace?.cursor;
    const response = await apiFetch(`/api/sync/changes${since ? `?since=${since}` : ""}`, { credentials: "same-origin" });
    if (!response.ok) {
      await suspendedBy(response);
      return false;
    }
    const page = await response.json() as FeedPage;
    if (workspace?.ownerId !== owner) return false;
    if (page.reset) {
      // A starting point (a new device, or one away longer than the feed remembers). What is cached may predate it,
      // so it refreshes once from the server; after that, only changes travel. The versions it remembers go too: a server
      // back from a backup counts from lower ones.
      await editWorkspace((latest) => ({ ...latest, cursor: page.cursor, versions: {} }));
      void client?.invalidateQueries();
      return true;
    }
    // Nothing new, the usual answer to a poll: no save, and nothing for the other tabs to read.
    if (page.cursor === since && !page.more && !page.lost.length && ![page.items, page.lists, page.labels, page.projects, page.groups, page.deleted].some((rows) => rows.length)) return true;
    let folded: ReturnType<typeof foldFeed> | undefined;
    const record = await editWorkspace((latest) => (folded = foldFeed(latest, page)).next);
    projectCachedQueries(record);
    const { counted, changedItems } = folded!;
    // A changed item may have new comments, relations or attachments: its details (not its location, which the row
    // itself says) refetch if open.
    for (const id of changedItems) void client?.invalidateQueries({ queryKey: ["item", id, "details"] });
    for (const id of counted) void client?.invalidateQueries({ queryKey: ["project", id] });
    if (counted.size || page.groups.length) void client?.invalidateQueries({ queryKey: ["groups"] });
    // A lost project this device holds goes the way of an access refusal (or a deletion): its content leaves this
    // device, unsent text stays recoverable. One it never held needs nothing: purging also clears every activity and
    // search result, which would disturb what is on screen for no reason.
    const deletedProjects = new Set(page.deleted.filter((d) => d.kind === "projects").map((d) => d.id));
    for (const id of page.lost) {
      if (!Object.values(record.replies).some((reply) => reply.projectId === id)) continue;
      await purgeScope(record, id, `/api/projects/${id}`, deletedProjects.has(id) ? 404 : 403).catch(storageFailure);
    }
    if (!page.more) return true;
  }
}

/** The RPC boundary owns serializable handlers, so replay never depends on mounted React hooks. */
const REVIEW_FIRST = "An earlier change needs your review first (Settings › Storage & sync).";
const HELD_BACK = `${REVIEW_FIRST} Who can see this Project hasn't changed.`;
/**
 * What the person hears of a queued visibility change that isn't on its way (heldVisibility): why, and that who can see
 * the Project hasn't changed: "yet" while it can still go after the review, so not once access is lost. By name, and
 * every Project it holds for: they may be on another screen by now, and one toast shows at a time.
 */
function heldMessage(record: LocalWorkspace, op: SyncOperation): string {
  const names = new Set(heldVisibility(record.operations).map((held) => rowFor(record, held.resource ?? "")?.name).filter((name) => typeof name === "string"));
  return `${op.state === "failed" ? op.error : REVIEW_FIRST} Who can see ${names.size ? joinAnd([...names].map((name) => quote(name))) : "the Project"} hasn't changed${op.status === 403 || op.status === 404 ? "" : " yet"}.`;
}
/** Held by the page whose mutation waits for this change's answer, so a tab that replays it knows it is told there. */
const waitingLock = (id: string) => `todoi-waiting:${id}`;
/**
 * A refusal answers every visibility change queued behind it. Where no open page waits for them (made before a reload, or
 * in a tab closed since), this tab's toast says it: the first one's answer names them all.
 */
async function hearVisibility(operations: SyncOperation[]) {
  const ids = operations.filter((op) => changesVisibility(op) && !waiters.has(op.id)).map((op) => op.id);
  const locks = ids.length && navigator.locks ? (await navigator.locks.query()).held ?? [] : [];
  const unheard = ids.find((id) => !locks.some((lock) => lock.name === waitingLock(id)));
  if (unheard) waiters.set(unheard, (answer) => void answer.json().then(({ error }: { error: string }) => heard?.(error)));
}
export async function syncFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
  const path = url.pathname + url.search;
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  await sessionCheck;
  if (method === "GET") return readSnapshot(path, input, init);
  if (!workspace || !queueable(url.pathname) || init?.body && typeof init.body !== "string") {
    useSyncState.setState((state) => ({ transientRequests: state.transientRequests + 1 }));
    try { return await watched(apiFetch(input, init)); }
    finally { useSyncState.setState((state) => ({ transientRequests: state.transientRequests - 1 })); }
  }
  const body = typeof init?.body === "string" ? init.body : "";
  const operationId = new Headers(init?.headers).get("X-Todoi-Operation-Id");
  // An inline Retry resubmits its saved operation rather than adding a successor behind itself.
  // Not an older client's Comment that goes out again by itself: this one is a next Comment, in line behind it.
  const previous = workspace.operations.find((op) => op.state === "failed" && op.method === method && op.path === path && (!operationId || op.id === operationId) && !refusedForItemVersion(op));
  if (previous?.status === 409) return responseFor(JSON.stringify({ error: "This content changed elsewhere. Your draft is saved in Storage & sync; review it before applying your change." }), 409, previous.id);
  const id = operationId ?? (previous && previous.body === body ? previous.id : nanoid());
  const draft: SyncOperation = { id, path, method, body, state: "pending", createdAt: new Date().toISOString(), attempts: 0 };
  // Behind a refused change it would wait unsent, for as long as that takes to review: not something to leave unsaid
  // about who can see a Project.
  const first = nextUp(workspace.operations);
  if (first?.state === "failed" && first.id !== previous?.id && changesVisibility(draft)) return responseFor(JSON.stringify({ error: HELD_BACK }), 409, first.id);
  const resource = resourceFor(path, operationBody(draft));
  const result = new Promise<Response>((resolve) => waiters.set(id, resolve));
  if (changesVisibility(draft)) void navigator.locks?.request(waitingLock(id), () => result).catch(() => undefined);
  /** The queue with this change in it: at its end, or in the place of the refused one it sends again */
  const queue = (operations: SyncOperation[], op: SyncOperation) => previous ? operations.map((entry) => entry.id === previous.id ? { ...op, createdAt: entry.createdAt, baseVersion: entry.baseVersion, predecessorId: entry.predecessorId } : entry.predecessorId === previous.id ? { ...entry, predecessorId: id } : entry) : [...operations, op];
  const { ownerId } = workspace;
  storing.set(id, (held) => held.ownerId !== ownerId || held.operations.some((op) => op.id === id && op.state === "pending") ? held : { ...held, operations: queue(held.operations, draft) });
  if (previous?.id === id) resending.add(id);
  useSyncState.setState((state) => ({ persisting: state.persisting + 1 }));
  try {
    const record = await editWorkspace((latest) => {
      const predecessor = latest.operations.findLast((op) => op.resource === resource && resource !== undefined && op.id !== previous?.id);
      const there = resource && namesRow(path, resource) ? resource : undefined;
      const observed = there ? rowFor(latest, there)?.version : undefined;
      const version = Math.max(typeof observed === "number" ? observed : 0, there ? latest.versions?.[there] ?? 0 : 0);
      const intent = previous?.body === body && previous.reactionActive !== undefined ? previous.reactionActive : reactionIntent({ ...latest, operations: latest.operations.filter((entry) => entry.id !== previous?.id) }, draft);
      const op = { ...draft, resource, reactionActive: intent, baseVersion: typeof version === "number" && version > 0 && !createsComment(draft) ? version : undefined, predecessorId: predecessor?.id };
      return { ...latest, operations: queue(latest.operations, op), replies: provisionalReplies(latest, op) };
    });
    resending.delete(id);
    storing.delete(id);
    // Of edits saved at once (a selection's), the last draws them all: each redraw goes through every edit not sent yet.
    if (!storing.size) projectCachedQueries(record);
    void retrySync();
  } catch (error) {
    waiters.delete(id);
    storageFailure(error);
    // Not queued after all: off the screens that were drawn with it meanwhile.
    if (storing.delete(id) && workspace) projectCachedQueries(workspace);
    throw error;
  } finally {
    resending.delete(id);
    useSyncState.setState((state) => ({ persisting: state.persisting - 1 }));
  }
  return result;
}

function scheduleRetry(delay: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void retrySync(), delay);
}

function withoutOperation(operations: SyncOperation[], id: string) {
  return operations.filter((op) => op.id !== id).map((op) => op.predecessorId === id ? { ...op, predecessorId: undefined } : op);
}

function withResult(record: LocalWorkspace, id: string, body: string, status: number) {
  return { ...Object.fromEntries(Object.entries(record.results ?? {}).filter(([, result]) => result.at > Date.now() - 86_400_000)), [id]: { body, status, at: Date.now() } };
}

async function rejectAttachmentRename(op: SyncOperation, body: string, status: number) {
  const record = await editWorkspace((latest) => ({
    ...latest,
    operations: withoutOperation(latest.operations, op.id),
    results: withResult(latest, op.id, body, status),
  }));
  projectCachedQueries(record);
}

/**
 * A change past an account's limits (shared/accountLimits.ts) leaves the queue with the changes built on it, each with
 * the refusal as its answer: the screen goes back to what the server holds and the queue goes on. A mutation waiting in
 * this tab says why; with none here (a change queued before a reload), `heard` does, once.
 */
async function dropOverLimit(op: SyncOperation, body: string, status: number) {
  let gone = new Set<string>();
  // Taken before the edit: adopting its results answers (and forgets) the waiters.
  const waiting = new Set(waiters.keys());
  const record = await editWorkspace((latest) => {
    gone = withDependents(latest.operations, op);
    return {
      ...latest,
      operations: latest.operations.filter((entry) => !gone.has(entry.id)).map((entry) => (entry.predecessorId && gone.has(entry.predecessorId) ? { ...entry, predecessorId: undefined } : entry)),
      results: [...gone].reduce((results, id) => withResult({ ...latest, results }, id, body, status), latest.results),
    };
  });
  projectCachedQueries(record);
  void client?.invalidateQueries();
  if (![...gone].some((id) => waiting.has(id))) {
    let message = "";
    try { message = (JSON.parse(body) as { error?: string }).error ?? ""; } catch { /* the refusal is JSON */ }
    if (message) heard?.(message);
  }
}

async function replay() {
  await sessionCheck;
  const ownerId = workspace?.ownerId;
  if (!ownerId || !navigator.onLine || useSyncState.getState().suspended) return;
  // Every write authenticates the session and checks X-Todoi-Owner-Id on the server.
  // A separate session preflight adds a round trip and cannot protect against a later account switch.
  for (;;) {
    const record = await latestOf(ownerId);
    if (!record || workspace?.ownerId !== ownerId) return;
    adopt(record);
    const op = nextUp(record.operations);
    if (!op) return;
    if (op.state === "failed") {
      // Older clients had a new Comment refused for its Item's version, and it held every change behind it. Nothing
      // is left to review: it goes out again, without that version (syncModel.ts › createsComment).
      if (refusedForItemVersion(op)) {
        await editWorkspace((latest) => ({ ...latest, operations: latest.operations.map((entry) => (entry.id === op.id && refusedForItemVersion(entry) ? sentAgain(entry) : entry)) }));
        continue;
      }
      // Older clients kept invalid attachment names at the head of the queue. Release those edits on upgrade.
      if (!op.status || !isRejectedAttachmentRename(op, op.status)) return;
      await rejectAttachmentRename(op, JSON.stringify({ error: op.error }), op.status);
      continue;
    }
    if (op.nextAttemptAt && op.nextAttemptAt > Date.now()) { scheduleRetry(op.nextAttemptAt - Date.now()); return; }
    useSyncState.setState({ saving: true });
    try {
      const response = await apiFetch(op.path, { method: op.method, body: op.body || undefined, credentials: "same-origin", headers: { "content-type": "application/json", "X-Todoi-Operation-Id": op.id, "X-Todoi-Owner-Id": ownerId, ...(op.baseVersion !== undefined && !createsComment(op) ? { "X-Todoi-Base-Version": String(op.baseVersion) } : {}) }, signal: AbortSignal.timeout(15_000) });
      const body = await response.text();
      if (workspace?.ownerId !== ownerId) return;
      if ([408, 425, 429].includes(response.status) || response.status >= 500) throw new TypeError("Todoi hasn't confirmed this change yet.");
      if (isRejectedAttachmentRename(op, response.status)) {
        await rejectAttachmentRename(op, body, response.status);
        continue;
      }
      if (isAccountLimitRefusal(response.status, body)) {
        await dropOverLimit(op, body, response.status);
        continue;
      }
      if (!response.ok) {
        let detail: { error?: string; fields?: Record<string, string> } = {};
        try { detail = JSON.parse(body) as typeof detail; } catch { /* A proxy refusal may have no JSON body. */ }
        if (isSuspension(response.status, detail)) {
          useSyncState.setState({ suspended: true });
          return;
        }
        const sessionEnded = response.status === 401;
        const error = sessionEnded ? "Your session has ended or your account changed. Log in to the account that made these changes, then retry." : detail.error ?? "Couldn't send this change. Review it and try again.";
        // Before the edit: adopting it answers this one and what waits behind it, here and in the other tabs.
        await hearVisibility(record.operations);
        if (workspace?.ownerId !== ownerId) return;
        projectCachedQueries(await editWorkspace((latest) => ({ ...latest, operations: latest.operations.map((entry) => (entry.id === op.id || sessionEnded && entry.state === "pending") ? { ...entry, state: "failed", status: response.status, error } : entry) })));
        if ([403, 404].includes(response.status)) await purgeScope(record, response.status === 403 ? projectFor(record, op.path, operationBody(op)) : undefined, op.path, response.status);
        return;
      }
      const version = Number(response.headers.get("X-Todoi-Version"));
      let acknowledgedBody = body;
      let affected: Record<string, { before: number; after: number }> = JSON.parse(response.headers.get("X-Todoi-Affected-Versions") ?? "{}");
      if (body) {
        const payload = JSON.parse(body) as Record<string, unknown>;
        if (!Array.isArray(payload) && payload.__syncVersions) {
          const { __syncVersions, ...result } = payload;
          affected = __syncVersions as typeof affected;
          acknowledgedBody = JSON.stringify(result);
        }
      }
      const createdComment = createdCommentVersion(op, acknowledgedBody);
      // A snapshot started before this write may contain older server data. Abort it before
      // dropping the local overlay; it starts again below, after the acknowledgment.
      const synced = (query: Query) => queryPath(query.queryKey) !== undefined;
      const interrupted = new Set(client?.getQueryCache().findAll({ predicate: (query) => synced(query) && query.state.fetchStatus === "fetching" }).map((query) => query.queryHash));
      await client?.cancelQueries({ predicate: synced });
      if (workspace?.ownerId !== ownerId) return;
      // Mounted mutations refresh their own scopes. Restored operations need the transport to do it.
      const handled = waiters.has(op.id);
      const complete = await editWorkspace((latest) => {
        const next: LocalWorkspace = {
          ...latest,
          replies: acknowledgeReplies(latest, op, acknowledgedBody),
          lastSynced: new Date().toISOString(),
          results: withResult(latest, op.id, acknowledgedBody, response.status),
          versions: { ...latest.versions, ...Object.fromEntries(Object.entries(affected).map(([resource, change]) => [resource, change.after])), ...(op.resource && version > 0 ? { [op.resource]: version } : {}), ...(createdComment ? { [createdComment.resource]: createdComment.version } : {}) },
          operations: latest.operations.filter((entry) => entry.id !== op.id).map((entry) => {
            if (entry.predecessorId === op.id) return { ...entry, predecessorId: undefined, ...(version > 0 && !createsComment(entry) ? { baseVersion: version } : {}) };
            if (createdComment && entry.resource === createdComment.resource && entry.baseVersion === undefined) return { ...entry, baseVersion: createdComment.version };
            const change = entry.resource && affected[entry.resource];
            return change && entry.baseVersion === change.before ? { ...entry, baseVersion: change.after } : entry;
          }),
        };
        return next;
      });
      // What is on screen follows the stored replies and the changes still queued, now without this one: its answer
      // alone, put beside the predictions of the ones queued after it, disagrees with them (an Item added to the Inbox
      // comes back in its real List and first, the next ones still say otherwise) and rows would leave and come back.
      projectCachedQueries(complete);
      // Live hooks perform their normal invalidations; restored operations have no mounted handler.
      if (!handled && !complete.operations.length) void client?.invalidateQueries();
      // Restart the snapshots aborted above. A cancelled first load has no data to fall back on, so a
      // screen opened while this write was in flight (a notification's item) would otherwise stay loading.
      if (interrupted.size) void client?.invalidateQueries({ predicate: (query) => interrupted.has(query.queryHash) });
    } catch (error) {
      if (workspace?.ownerId !== ownerId) return;
      if (!(error instanceof TypeError) && !(error instanceof DOMException)) { storageFailure(error); return; }
      const attempts = op.attempts + 1;
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempts - 1, 5));
      await editWorkspace((latest) => ({ ...latest, operations: latest.operations.map((entry) => entry.id === op.id ? { ...entry, attempts, nextAttemptAt: Date.now() + delay } : entry) }));
      scheduleRetry(delay);
      return;
    } finally { useSyncState.setState({ saving: false }); }
  }
}

export function retrySync(): Promise<void> {
  drain ??= (async () => {
    const owner = workspace?.ownerId;
    if (!owner) return;
    if (navigator.locks) await navigator.locks.request(`todoi-replay:${owner}`, { ifAvailable: true }, (lock) => lock ? replay() : Promise.resolve());
    else await replay(); // Receipts still deduplicate retries in browsers without Web Locks.
  })().catch((error: unknown) => {
    if (error instanceof TypeError || error instanceof DOMException) scheduleRetry(5000);
    else storageFailure(error);
  }).finally(() => {
    drain = undefined;
    const first = workspace && nextUp(workspace.operations);
    if (navigator.onLine && first?.state === "pending" && !first.nextAttemptAt && !useSyncState.getState().suspended) scheduleRetry(0);
  });
  return drain;
}

export async function retryOperation(id: string, overwrite = false): Promise<void> {
  let replacement = id;
  await editWorkspace((record) => ({ ...record, operations: record.operations.map((op) => {
    if (op.id !== id) return op;
    // A conflict is a new user decision; it must not change the fingerprint of an old receipt.
    replacement = overwrite ? nanoid() : id;
    return { ...op, id: replacement, state: "pending" as const, error: undefined, status: undefined, nextAttemptAt: undefined, ...(overwrite ? { baseVersion: undefined } : {}) };
  }).map((op) => op.predecessorId === id && replacement !== id ? { ...op, predecessorId: replacement } : op) }));
  if (replacement !== id) {
    const waiter = waiters.get(id);
    if (waiter) { waiters.set(replacement, waiter); waiters.delete(id); }
  }
  await retrySync();
}

export async function discardOperation(id: string): Promise<void> {
  await drain;
  if (!workspace?.operations.some((op) => op.id === id)) return;
  const record = await editWorkspace((latest) => ({ ...latest, operations: withoutOperation(latest.operations, id) }));
  waiters.get(id)?.(responseFor(JSON.stringify({ error: "You discarded this local change." }), 409));
  waiters.delete(id);
  projectCachedQueries(record);
  void client?.invalidateQueries();
  await retrySync();
}

/** The saved changes that belong to a project: its own, and those of its lists, items and their comments. */
export function projectOperations(projectId: string): SyncOperation[] {
  const record = workspace;
  return record ? record.operations.filter((op) => projectFor(record, op.path, operationBody(op)) === projectId) : [];
}

/**
 * Drop every saved change of a project that is about to be deleted for good (the welcome tour's temporary project):
 * there will be nothing to apply them to, and nothing for the person to review. Call it while the project is still
 * known here, since that is how its changes are recognised.
 */
export async function discardProjectOperations(projectId: string): Promise<void> {
  for (const op of projectOperations(projectId)) await discardOperation(op.id);
}
