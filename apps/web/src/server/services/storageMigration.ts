// Copy the uploads between disk and R2, in either direction, and switch to the copy (the R2 migration guide, sections
// 06 and 07). The source stays active until the switch and is never written to. Steps, each its own command
// (src/server/storage.ts): a dry run reports; `--apply` copies in batches and reads every file back; freezing stops
// changes to files; the cutover compares everything once more and changes the store on record in one transaction.
//
// The manifest (upload_copies) makes it resumable: a file is written down before its bytes go, so whatever is in the
// destination and not in the manifest isn't ours, and stops the run.
import { createHash } from "node:crypto";

import { and, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { R2_WARN } from "../../shared/r2Budget";
import { db } from "../db";
import { uploadCleanup, uploadCopies, uploadMigrations, uploadStore } from "../db/schema";
import type { R2Status } from "./r2Watch";
import { withPurpose } from "./storagePurpose";
import { isLeftover, MARKER, readMarker, referencedKeys, storageCommand, writeMarker, type NamedStore } from "./storeIdentity";
import { thumbKeyOf, viewKeyOf, type UploadStore } from "./uploadStore";

/** Stops a migration with something the operator has to settle. */
export class MigrationStopped extends Error {}
const stop = (message: string): never => {
  throw new MigrationStopped(message);
};
/** Transfers at a time */
const CONCURRENCY = 2;
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

export interface Plan {
  /** What to copy: each referenced original there is, and the images made from it */
  files: Map<string, number>;
  kinds: Record<"originals" | "thumbnails" | "views", { files: number; bytes: number }>;
  bytes: number;
  /** Named by the database, not in the store */
  missing: string[];
  /** Queued for removal: not copied */
  cleanup: string[];
  leftovers: string[];
  /** In the store, known to nobody */
  unexplained: string[];
}

export async function planOf(source: UploadStore): Promise<Plan> {
  const [wanted, pending] = await Promise.all([referencedKeys(), db.select({ key: uploadCleanup.storageKey }).from(uploadCleanup)]);
  const queued = new Set(pending.map((p) => p.key));
  const here = new Map<string, number>();
  for await (const { key, size } of source.list()) if (key !== MARKER) here.set(key, size);
  const plan: Plan = { files: new Map(), kinds: { originals: { files: 0, bytes: 0 }, thumbnails: { files: 0, bytes: 0 }, views: { files: 0, bytes: 0 } }, bytes: 0, missing: [], cleanup: [], leftovers: [], unexplained: [] };
  const take = (key: string, kind: keyof Plan["kinds"]) => {
    const size = here.get(key);
    if (size === undefined) return false;
    here.delete(key);
    plan.files.set(key, size);
    plan.kinds[kind].files++;
    plan.kinds[kind].bytes += size;
    plan.bytes += size;
    return true;
  };
  for (const key of wanted) {
    if (!take(key, "originals")) {
      plan.missing.push(key);
      continue;
    }
    take(thumbKeyOf(key), "thumbnails");
    take(viewKeyOf(key), "views");
  }
  for (const key of here.keys()) {
    const original = key.replace(/\.(thumb|view)\.webp$/, "");
    (queued.has(original) ? plan.cleanup : isLeftover(key) ? plan.leftovers : plan.unexplained).push(key);
  }
  return plan;
}

export function report(plan: Plan): string {
  const row = (name: string, files: number, bytes?: number) => `${name.padEnd(28)}${String(files).padStart(8)}${bytes === undefined ? "" : `   ${megabytes(bytes)}`}`;
  return [
    row("Originals", plan.kinds.originals.files, plan.kinds.originals.bytes),
    row("Thumbnails", plan.kinds.thumbnails.files, plan.kinds.thumbnails.bytes),
    row("SVG views", plan.kinds.views.files, plan.kinds.views.bytes),
    row("To copy", plan.files.size, plan.bytes),
    row("Missing originals", plan.missing.length),
    row("Waiting for removal", plan.cleanup.length),
    row("Leftover temporary files", plan.leftovers.length),
    row("Unexplained", plan.unexplained.length),
  ].join("\n");
}

/** The registered store, which must be the one this copy starts from. */
async function sourceOnRecord(source: NamedStore) {
  const [row] = await db.select().from(uploadStore);
  if (!row) return stop("No upload store is on record. Start Todoi once on the current store first.");
  if (row.driver !== source.driver) return stop(`The uploads are on ${row.driver}, not on ${source.driver}.`);
  if ((await readMarker(source.store)) !== row.storeId) return stop(`${source.location} isn't the store on record (${row.storeId}): its marker is missing or different.`);
  return row;
}

/** What of the plan an earlier run already copied to this destination and verified. */
export async function copiedOf(plan: Plan, to: NamedStore) {
  const rows = await db
    .select({ key: uploadCopies.key, bytes: uploadCopies.bytes })
    .from(uploadCopies)
    .innerJoin(uploadMigrations, eq(uploadMigrations.toStore, uploadCopies.toStore))
    .where(and(isNull(uploadMigrations.cutoverAt), eq(uploadMigrations.driver, to.driver), eq(uploadMigrations.location, to.location), isNotNull(uploadCopies.verifiedAt)));
  const same = rows.filter((r) => plan.files.get(r.key) === r.bytes);
  return { files: same.length, bytes: same.reduce((sum, r) => sum + r.bytes, 0) };
}

/** A copy to R2 must fit this server's share before its first request; a copy from R2 must fit its reads. */
export function checkBudget(plan: Plan, copied: { files: number; bytes: number }, from: "local" | "r2", s: R2Status) {
  const left = plan.files.size - copied.files;
  // To R2: one PUT and one GET for each file still to copy. From R2: one GET for each file. Then one more GET each for the final comparison.
  const need = { classA: from === "local" ? left : 0, classB: plan.files.size + (from === "local" ? left : plan.files.size), storage: from === "local" ? plan.bytes - copied.bytes : 0 };
  for (const meter of ["storage", "classA", "classB"] as const) {
    const { limit, ...m } = s.meters[meter];
    // Storage as it is now: its forecast would take the copy's own first run for a week's growth.
    const taken = meter === "storage" ? m.used : Math.max(m.used, m.projected);
    if (need[meter] && taken + need[meter] > limit * R2_WARN) stop(`This copy would take ${meter} past 70% of this server's R2 share (${taken.toLocaleString("en-US")} used or expected, ${need[meter].toLocaleString("en-US")} needed, ${limit.toLocaleString("en-US")} in all).`);
  }
  if (s.paused.a || s.paused.b) stop("R2 requests are paused. Resume them in the operator console first.");
  if (from === "local" && s.check.stale) stop(`Cloudflare's own R2 count hasn't been read in the last day. Set CLOUDFLARE_ANALYTICS_TOKEN and run: ${storageCommand("check")}`);
}

async function destinationOf(source: { storeId: string }, to: NamedStore, begin: boolean) {
  const marker = await readMarker(to.store);
  if (marker) {
    const [known] = await db.select().from(uploadMigrations).where(and(eq(uploadMigrations.toStore, marker), isNull(uploadMigrations.cutoverAt)));
    if (known?.fromStore !== source.storeId) return stop(`${to.location} already belongs to store ${marker}. Use an empty destination.`);
    return known;
  }
  if (!begin) return null;
  for await (const { key } of to.store.list()) stop(`${to.location} isn't empty (${key}). Use an empty destination.`);
  const [made] = await db.insert(uploadMigrations).values({ toStore: nanoid(), fromStore: source.storeId, driver: to.driver, location: to.location }).returning();
  await writeMarker(to.store, made!.toStore);
  return made!;
}

/** The destination holds the manifest's files and nothing else. Returns their sizes. */
async function listDestination(to: NamedStore, toStore: string) {
  const ours = new Map((await db.select().from(uploadCopies).where(eq(uploadCopies.toStore, toStore))).map((c) => [c.key, c]));
  const there = new Map<string, number>();
  for await (const { key, size } of to.store.list()) {
    if (key === MARKER) continue;
    if (!ours.has(key)) stop(`${to.location} holds ${key}, which this migration didn't put there.`);
    there.set(key, size);
  }
  return { ours, there };
}

async function inParallel<T>(all: Iterable<T>, run: (one: T) => Promise<void>) {
  const queue = all[Symbol.iterator]();
  let failed = false;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let next = queue.next(); !next.done && !failed; next = queue.next()) {
      try {
        await run(next.value);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }));
}

/** Copy what is missing or changed and read each file back. Safe to stop and run again. */
export async function copyUploads(from: NamedStore, to: NamedStore, { limit = Infinity, log = () => {} }: { limit?: number; log?: (line: string) => void } = {}) {
  return withPurpose("copy", async () => {
    const source = await sourceOnRecord(from);
    const plan = await planOf(from.store);
    if (plan.unexplained.length) stop(`${plan.unexplained.length} files in ${from.location} are known to nobody, such as ${plan.unexplained[0]}. Find out what they are before copying.`);
    const migration = (await destinationOf(source, to, true))!;
    const { ours, there } = await listDestination(to, migration.toStore);
    const counts = { copied: 0, kept: 0, bytes: 0, left: 0 };
    await inParallel(plan.files.keys(), async (key) => {
      const bytes = await from.store.read(key);
      // Removed since the inventory: the next run, or the final one, no longer lists it.
      if (!bytes) return;
      const digest = sha256(bytes), known = ours.get(key);
      if (known?.verifiedAt && known.sha256 === digest && there.get(key) === bytes.length) return void counts.kept++;
      if (counts.copied >= limit) return void counts.left++;
      counts.copied++;
      await db.insert(uploadCopies).values({ toStore: migration.toStore, key, bytes: bytes.length, sha256: digest }).onConflictDoUpdate({ target: [uploadCopies.toStore, uploadCopies.key], set: { bytes: bytes.length, sha256: digest, verifiedAt: null } });
      await to.store.put(key, bytes, true);
      const back = await to.store.read(key);
      if (!back || sha256(back) !== digest) stop(`${key} read back from ${to.location} differs from the original.`);
      await db.update(uploadCopies).set({ verifiedAt: sql`now()` }).where(and(eq(uploadCopies.toStore, migration.toStore), eq(uploadCopies.key, key)));
      counts.bytes += bytes.length;
      if (counts.copied % 20 === 0) log(`${counts.copied} copied and verified, ${counts.kept} already there`);
    });
    return { ...counts, plan, toStore: migration.toStore };
  });
}

/**
 * A file is queued for removal, some time ahead, before its bytes are written, and taken off the queue by the commit that
 * names it. Until then no row names it, so a switch would leave it behind for that long.
 */
async function stopForUploadsInFlight(from: NamedStore) {
  const ahead = await db.select({ key: uploadCleanup.storageKey }).from(uploadCleanup).where(and(eq(uploadCleanup.attempts, 0), gt(uploadCleanup.nextAttemptAt, sql`now()`)));
  for (const { key } of ahead) if ((await from.store.size(key)) !== null) stop(`An upload is still being saved (${key}). Leave the files frozen and start the cutover again in a few minutes. One cut off by a restart clears within the hour once files are unfrozen.`);
}

/**
 * With files frozen: bring the copy up to date, drop what was deleted meanwhile, compare every file with its source and
 * put the destination on record. Files stay frozen: the operator restarts on the new driver, checks it, and unfreezes.
 */
export async function cutover(from: NamedStore, to: NamedStore, { recoveryPoint, log = () => {} }: { recoveryPoint: string; log?: (line: string) => void }) {
  if (!recoveryPoint.trim()) stop("Name the backup of Postgres and the current store taken for this switch (--recovery-point).");
  const source = await sourceOnRecord(from);
  if (!source.frozen) stop(`Freeze the files first: ${storageCommand("freeze")}`);
  await withPurpose("copy", () => stopForUploadsInFlight(from));
  const { plan, toStore } = await copyUploads(from, to, { log });
  if (plan.missing.length) stop(`${plan.missing.length} files the database names are missing from ${from.location}, such as ${plan.missing[0]}.`);
  return withPurpose("copy", async () => {
    const { ours, there } = await listDestination(to, toStore);
    for (const key of ours.keys()) {
      if (plan.files.has(key)) continue;
      if (there.delete(key)) await to.store.remove(key);
      await db.delete(uploadCopies).where(and(eq(uploadCopies.toStore, toStore), eq(uploadCopies.key, key)));
    }
    if (there.size !== plan.files.size) stop(`${to.location} holds ${there.size} files, the source ${plan.files.size}.`);
    let compared = 0;
    await inParallel(plan.files.keys(), async (key) => {
      const [was, is] = [await from.store.read(key), await to.store.read(key)];
      if (!was || !is || sha256(was) !== sha256(is)) stop(`${key} differs between the two stores.`);
      if (++compared % 100 === 0) log(`${compared} of ${plan.files.size} compared`);
    });
    // Before looking for rows committed since: an upload in between is seen by one or the other.
    await stopForUploadsInFlight(from);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('upload-store'))`);
      const [now] = await tx.select().from(uploadStore).for("update");
      if (!now?.frozen || now.storeId !== source.storeId) stop("The files were unfrozen, or the store changed, during the comparison. Start the cutover again.");
      // A row committed since the inventory names a file that wasn't compared.
      for (const key of await referencedKeys()) if (!plan.files.has(key)) stop(`${key} was added during the comparison. Start the cutover again.`);
      await tx.update(uploadStore).set({ storeId: toStore, driver: to.driver, location: to.location, registeredAt: sql`now()` });
      await tx.update(uploadMigrations).set({ cutoverAt: sql`now()`, recoveryPoint }).where(eq(uploadMigrations.toStore, toStore));
    });
    return { files: plan.files.size, bytes: plan.bytes, toStore };
  });
}
