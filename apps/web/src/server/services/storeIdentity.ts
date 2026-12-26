// Which store this installation's uploads are in. A writable folder or bucket can still be the wrong one: an empty
// volume after a lost mount, or another server's bucket. Postgres names the store by a random id (upload_store), the
// store holds the same id in a marker file, and production doesn't start unless the two agree. A marker is never put
// back by itself: a missing one is what a lost mount looks like. Development only warns, as its databases and
// folders come and go.
import { eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { db } from "../db";
import { uploadStore } from "../db/schema";
import { ApiFailure } from "../errors";
import { StorageRefused } from "./r2Guard";
import type { UploadStore } from "./uploadStore";

/** Outside the upload keys (uploadStore.ts › checked), so nothing serves, counts or cleans it up. */
export const MARKER = ".todoi-store";
export interface NamedStore {
  store: UploadStore;
  driver: "local" | "r2";
  location: string;
}

export const readMarker = async (store: UploadStore) => (await store.read(MARKER))?.toString("utf8").trim() || null;
export const writeMarker = (store: UploadStore, storeId: string) => store.put(MARKER, Buffer.from(`${storeId}\n`), false);
/** Not uploads: the marker, a start's probe and a half-written derived file. */
export const isLeftover = (key: string) => key.startsWith("probe-") || key.endsWith(".tmp");

/** Every original the database refers to: attachments and avatars. */
export async function referencedKeys(): Promise<Set<string>> {
  const { rows } = await db.execute<{ key: string }>(sql`
    select storage_key as key from attachments
    union select substring(image from '^/api/avatars/(avatar-[A-Za-z0-9_-]{21})$') from users where image ~ '^/api/avatars/avatar-[A-Za-z0-9_-]{21}$'`);
  return new Set(rows.map((r) => r.key));
}

/** The store this process verified at its start; null in development and in tests, which don't hold on to one. */
let verified: string | null = null;

/** Throws while files may not change: a migration is comparing them, or this process still has the store it left. */
export async function storesWritable(): Promise<void> {
  const [row] = await db.select({ storeId: uploadStore.storeId, frozen: uploadStore.frozen }).from(uploadStore);
  if (row && (row.frozen || (verified && row.storeId !== verified))) throw new ApiFailure(503, "Files are being moved, so uploads are paused for a moment. Everything else still saves. Try again soon.");
}

/** How an operator runs the storage command (src/server/storage.ts): from a checkout, or in the image, which has no npm scripts. */
export const storageCommand = (args: string) => `npm run storage -- ${args} (in the container: node dist-server/storage.js ${args})`;
const refuse = (why: string, what: string): never => {
  throw new Error(`Todoi can't start: ${why}\n  ${what}\n  See README › Moving uploads to R2.`);
};
const nameOf = (s: { driver: string; location: string }) => `${s.driver} (${s.location})`;

/** Compare the configured store with the one on record, or record it the first time. Returns its id. */
export async function verifyStore(active: NamedStore, { dev, accept = false }: { dev: boolean; accept?: boolean }): Promise<string> {
  const id = await db.transaction(async (tx) => {
    // Two processes starting at once register one store.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('upload-store'))`);
    const [row] = await tx.select().from(uploadStore);
    let marker: string | null;
    try {
      marker = await readMarker(active.store);
    } catch (error) {
      // R2 requests are paused: an account and bucket name one store as surely as its marker does.
      if (error instanceof StorageRefused && row?.driver === active.driver && row.location === active.location) return row.storeId;
      throw error;
    }
    if (row && row.driver === active.driver && marker === row.storeId) {
      if (row.location !== active.location) await tx.update(uploadStore).set({ location: active.location });
      return row.storeId;
    }
    if (row && !dev && !accept) {
      const wanted = `This database's files are in ${nameOf(row)}, store ${row.storeId}.`;
      if (row.driver !== active.driver) refuse(`the uploads are on ${row.driver}, but STORAGE_DRIVER selects ${active.driver}.`, `${wanted} Set STORAGE_DRIVER=${row.driver}, or move the files first: ${storageCommand("migrate")}`);
      refuse(marker ? `${nameOf(active)} is another installation's upload store (${marker}).` : `${nameOf(active)} doesn't hold this installation's uploads: its marker is missing.`, `${wanted} Check the volume mount, UPLOAD_DIR or R2_BUCKET.`);
    }
    if (!row && !dev && !accept) {
      if (marker) refuse(`${nameOf(active)} already belongs to an installation (${marker}), and this database has no store on record.`, `Check DATABASE_URL and the store. If they do belong together, run: ${storageCommand("register --accept")}`);
      // The first start with this check: an existing installation must have every file its database names.
      const wanted = await referencedKeys(), here = new Set<string>();
      for await (const { key } of active.store.list()) if (!isLeftover(key)) here.add(key);
      const lost = [...wanted].filter((key) => !here.has(key)).length;
      if (lost) refuse(`${lost} of the ${wanted.size} files this database names aren't in ${nameOf(active)}.`, `Check the volume mount, UPLOAD_DIR or R2_BUCKET. If those files are known to be gone, run: ${storageCommand("register --accept")}`);
      if (!wanted.size && here.size) refuse(`${nameOf(active)} holds ${here.size} files this database knows nothing about.`, `Use an empty store for a new installation, or run: ${storageCommand("register --accept")}`);
    }
    if (row) console.warn(`Upload store re-registered: was ${nameOf(row)}, store ${row.storeId}; now ${nameOf(active)}`);
    const storeId = marker ?? nanoid();
    await tx.insert(uploadStore).values({ storeId, driver: active.driver, location: active.location }).onConflictDoUpdate({ target: uploadStore.id, set: { storeId, driver: active.driver, location: active.location, frozen: false, registeredAt: sql`now()` } });
    // Last, so a store that can't be written leaves no record.
    if (!marker) await writeMarker(active.store, storeId);
    return storeId;
  });
  if (!dev) verified = id;
  return id;
}

export const setFrozen = (frozen: boolean) => db.update(uploadStore).set({ frozen }).where(eq(uploadStore.id, 1)).returning({ storeId: uploadStore.storeId });
