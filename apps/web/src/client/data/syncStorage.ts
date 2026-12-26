import type { SessionUser } from "../auth";

export interface SyncOperation {
  id: string;
  method: string;
  path: string;
  body: string;
  state: "pending" | "failed";
  createdAt: string;
  resource?: string;
  baseVersion?: number;
  predecessorId?: string;
  error?: string;
  status?: number;
  attempts: number;
  nextAttemptAt?: number;
  /** Desired local reaction state; the original toggle request body remains unchanged for replay. */
  reactionActive?: boolean;
}

export interface CachedReply {
  body: string;
  projectId?: string;
}

export interface LocalWorkspace {
  ownerId: string;
  user: SessionUser;
  /** The server's last answer per API path; what the screen shows is these plus pending operations (sync.ts) */
  replies: Record<string, CachedReply>;
  operations: SyncOperation[];
  versions?: Record<string, number>;
  results?: Record<string, { body: string; status: number; at: number }>;
  denials?: Record<string, { status: number; message: string }>;
  lastSynced: string | null;
  /** The change feed's number this device has caught up to (sync.ts › catchUp) */
  cursor?: number;
  /** The screens' query keys this device has replies for, by query hash: a new page restores them before the network */
  keys?: Record<string, readonly unknown[]>;
}

/** Everything but the replies and results: small, and what every save reads back (docs/adr/0003). */
export type WorkspaceMeta = Omit<LocalWorkspace, "replies" | "results">;
type Result = NonNullable<LocalWorkspace["results"]>[string];
interface ResultRow extends Result { ownerId: string; id: string }

// Version 3 (docs/adr/0003): `meta` holds one small row per account (the outbox and the bookkeeping that must not be lost
// between tabs); `replies` holds one row per API path, so a save writes only the replies it changed and reads none; and
// a list of items (a project's, the Inbox's) is kept as one `items` row per item, so a save writes only the items that
// changed rather than the whole list; and `results` keeps each acknowledged operation's answer for a day (how a tab
// learns that another tab sent its edit), one row each. Version 2 kept such lists as one reply each, and the results in
// the account's row; version 1 kept everything, cached
// views included, in one record per account that every save read and rewrote whole.
const DB = "todoi-sync";
const VERSION = 3;
/** `items`: the list is in the `items` store, one row per item, and `body` is empty */
type ReplyRow = CachedReply & { ownerId: string; path: string; items?: true };
interface ItemRow { ownerId: string; scope: string; id: string; position: number; createdAt: string; json: string }

/** A list of items the server answers whole (/api/items: the Inbox, ?projectId=, ?listId=), kept one row per item */
export const itemScope = (path: string) => {
  const url = new URL(path, "http://todoi.local");
  return url.pathname === "/api/items" && [...url.searchParams.keys()].every((key) => key === "projectId" || key === "listId");
};
/** Every row of an account in a store keyed [ownerId, …], or of one list of items */
const ownerRange = (ownerId: string, scope?: string) => (scope === undefined ? IDBKeyRange.bound([ownerId], [ownerId, []]) : IDBKeyRange.bound([ownerId, scope], [ownerId, scope, []]));
/** The list as the server sends it: by position, then creation (server/routes/items.ts) */
const listBody = (rows: ItemRow[]) => "[" + [...rows].sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt)).map((row) => row.json).join(",") + "]";
/** Each item of a list, as stored, by id. Kept per reply object so a save serialises only the list it is given. */
type ItemText = { text: string; position: number; createdAt: string };
const itemTexts = new WeakMap<CachedReply, Map<string, ItemText>>();
function itemsOf(reply: CachedReply | undefined) {
  if (!reply) return new Map<string, ItemText>();
  let texts = itemTexts.get(reply);
  if (!texts) {
    texts = new Map();
    for (const item of JSON.parse(reply.body || "[]") as Array<{ id: string; position: number; createdAt: string }>) texts.set(item.id, { text: JSON.stringify(item), position: item.position, createdAt: item.createdAt });
    itemTexts.set(reply, texts);
  }
  return texts;
}
/**
 * Whether a reply is written to the device copy. Archive answers stay in the tab's memory only: the archive loads when
 * opened and is kept until the tab closes, so the device copy holds just the open workspace.
 */
export const keptOnDevice = (path: string) => !/^\/api\/archive(\/|\?|$)/.test(path);

let database: Promise<IDBDatabase> | undefined;
/** Connections closed under us (the browser cleared or evicted storage, another tab upgraded or deleted it): "The database connection is closing" */
const closed = new WeakSet<IDBDatabase>();
/** Errors device storage gave, so deviceStorageMessage tells them from a canceled request's (both can be an AbortError). */
const storageErrors = new WeakSet<DOMException>();
function openDatabase() {
  if (database) return database;
  const opened: Promise<IDBDatabase> = new Promise<IDBDatabase>((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open(DB, VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "ownerId" });
      if (!db.objectStoreNames.contains("replies")) db.createObjectStore("replies", { keyPath: ["ownerId", "path"] }).createIndex("owner", "ownerId");
      if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", { keyPath: ["ownerId", "scope", "id"] });
      if (!db.objectStoreNames.contains("results")) db.createObjectStore("results", { keyPath: ["ownerId", "id"] });
      const tx = request.transaction!;
      /** An account's row without its results, which get rows of their own */
      const splitResults = (record: WorkspaceMeta & { results?: LocalWorkspace["results"] }) => {
        const { results, ...meta } = record;
        for (const [id, result] of Object.entries(results ?? {})) tx.objectStore("results").put({ ...result, ownerId: meta.ownerId, id } satisfies ResultRow);
        return meta;
      };
      // From version 2: lists of items kept as one reply each go; they download again, one row per item.
      if (event.oldVersion === 2) {
        const metas = tx.objectStore("meta").openCursor();
        metas.onsuccess = () => {
          const row = metas.result;
          if (!row) return;
          row.update(splitResults(row.value as WorkspaceMeta & { results?: LocalWorkspace["results"] }));
          row.continue();
        };
        const cursor = tx.objectStore("replies").openCursor();
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          if (itemScope((row.value as ReplyRow).path)) row.delete();
          row.continue();
        };
      }
      if (event.oldVersion < 1 || !db.objectStoreNames.contains("workspaces")) return;
      // Upgrading keeps every account's outbox and bookkeeping and drops its cached views: the server sends them
      // again.
      const old = tx.objectStore("workspaces");
      const all = old.getAll();
      all.onsuccess = () => {
        const meta = tx.objectStore("meta");
        for (const record of all.result as Array<LocalWorkspace & { queries?: unknown }>) {
          const { replies: _replies, queries: _queries, ...kept } = record;
          meta.put(splitResults(kept));
        }
        db.deleteObjectStore("workspaces");
      };
    };
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      const db = request.result;
      // Not a close we asked for: the next use opens a new connection (withDatabase) instead of keeping a dead one.
      const forget = () => {
        closed.add(db);
        if (database === opened) database = undefined;
      };
      // Another tab upgrading or deleting the database asks this connection to go.
      db.onversionchange = () => { db.close(); forget(); };
      db.onclose = forget;
      resolve(db);
    };
    request.onerror = () => { database = undefined; reject(request.error); };
    request.onblocked = () => {
      blocked = true;
      database = undefined;
      reject(new Error("Close other Todoi tabs to update device storage."));
    };
  });
  database = opened;
  // However opening failed (an `open` that throws at once included), the next call tries again: storage can come back.
  opened.catch(() => { if (database === opened) database = undefined; });
  return opened;
}

/**
 * Runs `use` on the device database. When the browser closed the connection (Chrome can clear or evict the storage of an
 * open tab), a new connection is opened and
 * `use` runs once more: a transaction on a closing connection wrote nothing, so running it again is safe. A database
 * the browser deleted is created again, empty (sync.ts writes back what the page holds).
 */
async function withDatabase<T>(use: (db: IDBDatabase) => Promise<T>): Promise<T> {
  try {
    const db = await openDatabase();
    try {
      return await use(db);
    } catch (error) {
      // A forced close aborts the open transactions first and fires `close` after: an abort waits a turn for it.
      if (error instanceof DOMException && error.name === "AbortError") await new Promise((resolve) => setTimeout(resolve, 0));
      const closing = closed.has(db) || error instanceof DOMException && error.name === "InvalidStateError";
      if (!closing) throw error;
      closed.add(db);
      if (database && await database.catch(() => undefined) === db) database = undefined;
      return await use(await openDatabase());
    }
  } catch (error) {
    if (error instanceof DOMException) storageErrors.add(error);
    throw error;
  }
}

/** A device-storage failure in plain words for the person, instead of the browser's ("The database connection is closing"); undefined for any other error. */
export function deviceStorageMessage(error: unknown): string | undefined {
  if (!(error instanceof DOMException) || !storageErrors.has(error)) return undefined;
  if (error.name === "QuotaExceededError") return "This device is out of space for Todoi.";
  if (["InvalidStateError", "TransactionInactiveError", "AbortError", "UnknownError", "NotFoundError"].includes(error.name)) return "The browser closed Todoi's storage on this device.";
  return undefined;
}

const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const toReply = ({ body, projectId }: ReplyRow): CachedReply => (projectId === undefined ? { body } : { body, projectId });
const toResults = (rows: ResultRow[]): NonNullable<LocalWorkspace["results"]> => Object.fromEntries(rows.map(({ ownerId: _o, id, ...result }) => [id, result]));

/** The account's small row: the outbox and bookkeeping, without the replies. */
export async function readMeta(ownerId: string): Promise<WorkspaceMeta | undefined> {
  return withDatabase((db) => done(db.transaction("meta", "readonly").objectStore("meta").get(ownerId)) as Promise<WorkspaceMeta | undefined>);
}

/** Some replies by path (another tab said which it changed); a removed one comes back undefined. */
export async function readReplies(ownerId: string, paths: string[]): Promise<Record<string, CachedReply | undefined>> {
  return withDatabase(async (db) => {
    const tx = db.transaction(["replies", "items"], "readonly");
    const replies = tx.objectStore("replies"), items = tx.objectStore("items");
    const read = await Promise.all(paths.map(async (path) => {
      const row = await done(replies.get([ownerId, path])) as ReplyRow | undefined;
      if (!row?.items) return row && toReply(row);
      return toReply({ ...row, body: listBody(await done(items.getAll(ownerRange(ownerId, path))) as ItemRow[]) });
    }));
    return Object.fromEntries(paths.map((path, i) => [path, read[i]]));
  });
}

/** Some acknowledged operations' answers (another tab said which it stored); a pruned one is left out. */
export async function readResults(ownerId: string, ids: string[]): Promise<NonNullable<LocalWorkspace["results"]>> {
  return withDatabase(async (db) => {
    const store = db.transaction("results", "readonly").objectStore("results");
    const rows = await Promise.all(ids.map((id) => done(store.get([ownerId, id])) as Promise<ResultRow | undefined>));
    return toResults(rows.filter((row): row is ResultRow => !!row));
  });
}

/** An account's stored replies and results, read in `tx`, each list of items put back together. Archive rows an earlier version stored are left out (and never rewritten). */
async function storedCopy(tx: IDBTransaction, ownerId: string): Promise<Pick<LocalWorkspace, "replies" | "results">> {
  const [rows, items, results] = await Promise.all([done(tx.objectStore("replies").index("owner").getAll(ownerId)), done(tx.objectStore("items").getAll(ownerRange(ownerId))), done(tx.objectStore("results").getAll(ownerRange(ownerId)))]) as [ReplyRow[], ItemRow[], ResultRow[]];
  const lists = new Map<string, ItemRow[]>();
  for (const item of items) {
    const list = lists.get(item.scope);
    if (list) list.push(item);
    else lists.set(item.scope, [item]);
  }
  return {
    replies: Object.fromEntries(rows.filter((row) => keptOnDevice(row.path)).map((row) => [row.path, toReply(row.items ? { ...row, body: listBody(lists.get(row.path) ?? []) } : row)])),
    results: toResults(results),
  };
}

/** The whole device copy: when a page opens it. */
export async function readWorkspace(ownerId: string): Promise<LocalWorkspace | undefined> {
  const [meta, stored] = await withDatabase((db) => {
    const tx = db.transaction(["meta", "replies", "items", "results"], "readonly");
    return Promise.all([done(tx.objectStore("meta").get(ownerId)) as Promise<WorkspaceMeta | undefined>, storedCopy(tx, ownerId)]);
  });
  return meta && { ...meta, ...stored };
}

export interface Saved {
  record: LocalWorkspace;
  /** Reply paths this save wrote or removed */
  changed: string[];
  /** Operations whose answer this save stored */
  answered: string[];
}

export interface SaveOptions {
  /**
   * After a save failed, what is stored no longer matches what the page holds: `change` gets the stored replies and
   * results, read in the transaction, rather than `current`'s, and what it returns is written as it differs from them.
   */
  full?: boolean;
}

/**
 * Read/modify/write the account's row in one transaction, so tabs cannot lose each other's queued operations. Replies
 * and results are server answers kept for this device: `current` gives the caller's copy of them (asked for once the transaction
 * runs, after any earlier save has landed), and only those the change made different are written (or removed), so a
 * save costs what it changed rather than the whole workspace. With `full`, or when the account has no row while the
 * page holds replies (the browser emptied device storage under the page), the stored ones are read and compared instead.
 */
export async function updateWorkspace(ownerId: string, current: () => Pick<LocalWorkspace, "replies" | "results">, change: (current: LocalWorkspace | undefined) => LocalWorkspace, options: SaveOptions = {}): Promise<Saved> {
  return withDatabase((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(["meta", "replies", "items", "results"], "readwrite", { durability: "strict" });
    const metaStore = tx.objectStore("meta"), replyStore = tx.objectStore("replies"), itemStore = tx.objectStore("items"), resultStore = tx.objectStore("results");
    let saved: Saved;
    const fail = (error: unknown) => {
      reject(error);
      try { tx.abort(); } catch { /* already ending */ }
    };
    /** The change, written as it differs from `stored`: the replies and results on the device */
    const write = (meta: WorkspaceMeta | undefined, stored: Pick<LocalWorkspace, "replies" | "results">) => {
      try {
        const replies = stored.replies, results = stored.results ?? {};
        const record = change(meta ? { ...meta, replies, results } : undefined);
        const { replies: next, results: nextResults = {}, ...nextMeta } = record;
        metaStore.put(nextMeta);
        const answered: string[] = [];
        for (const [id, result] of Object.entries(nextResults)) if (results[id] !== result) { resultStore.put({ ...result, ownerId, id } satisfies ResultRow); answered.push(id); }
        for (const id of Object.keys(results)) if (!(id in nextResults)) resultStore.delete([ownerId, id]);
        const changed: string[] = [];
        for (const [path, reply] of Object.entries(next)) {
          const before = replies[path];
          if (!keptOnDevice(path) || before === reply || before && before.body === reply.body && before.projectId === reply.projectId) continue;
          if (itemScope(path)) {
            // Only the items that differ from what this list last held: one row each.
            if (!before || before.projectId !== reply.projectId) replyStore.put({ ownerId, path, body: "", ...(reply.projectId === undefined ? {} : { projectId: reply.projectId }), items: true } satisfies ReplyRow);
            const old = itemsOf(before), now = itemsOf(reply);
            for (const [id, item] of now) if (old.get(id)?.text !== item.text) itemStore.put({ ownerId, scope: path, id, position: item.position, createdAt: item.createdAt, json: item.text } satisfies ItemRow);
            for (const id of old.keys()) if (!now.has(id)) itemStore.delete([ownerId, path, id]);
          } else replyStore.put({ ownerId, path, ...reply } satisfies ReplyRow);
          changed.push(path);
        }
        for (const path of Object.keys(replies)) {
          if (path in next || !keptOnDevice(path)) continue;
          replyStore.delete([ownerId, path]);
          if (itemScope(path)) itemStore.delete(ownerRange(ownerId, path));
          changed.push(path);
        }
        saved = { record, changed, answered };
      } catch (error) { fail(error); }
    };
    const request = metaStore.get(ownerId);
    request.onsuccess = () => {
      try {
        const meta = request.result as WorkspaceMeta | undefined;
        const kept = current();
        if (!options.full && (meta || !Object.keys(kept.replies).length)) write(meta, kept);
        else storedCopy(tx, ownerId).then((stored) => write(meta, stored), fail);
      } catch (error) { fail(error); }
    };
    tx.oncomplete = () => resolve(saved);
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("Couldn't save your changes on this device."));
  }));
}
