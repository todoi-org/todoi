// Which store is ours, and moving to another: a wrong or lost store stops the start, a copy resumes and never touches
// what it didn't make, and the switch happens only when every file compares equal.
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeR2 } from "../../../tests/integration/fakeR2";
import { db } from "../db";
import { uploadCleanup, uploadCopies, uploadMigrations, uploadStore, users } from "../db/schema";
import { localUploads } from "./localUploads";
import { r2Uploads } from "./r2Uploads";
import { checkBudget, copiedOf, copyUploads, cutover, planOf } from "./storageMigration";
import type { R2Status } from "./r2Watch";
import { MARKER, readMarker, setFrozen, storesWritable, verifyStore, type NamedStore } from "./storeIdentity";
import { thumbKeyOf, uploads, viewKeyOf } from "./uploadStore";

const production = { dev: false };
let dirs: string[] = [], r2: Awaited<ReturnType<typeof fakeR2>>, disk: NamedStore, bucket: NamedStore;
async function folder(): Promise<NamedStore> {
  const directory = await mkdtemp(join(tmpdir(), "todoi-store-"));
  dirs.push(directory);
  return { driver: "local", location: directory, store: localUploads(directory) };
}
/** A file the database names: an avatar is the shortest way to one. */
const avatarId = () => `avatar-${nanoid()}`;
const name = (key: string) => db.insert(users).values({ id: nanoid(), name: "A", email: `${key}@example.test`, image: `/api/avatars/${key}` });
async function file(at: NamedStore, body: string, ...companions: Array<(key: string) => string>) {
  const key = avatarId();
  await at.store.put(key, Buffer.from(body), false);
  for (const of of companions) await at.store.put(of(key), Buffer.from(`${body} image`), false);
  await name(key);
  return key;
}
const forget = (key: string) => db.delete(users).where(eq(users.image, `/api/avatars/${key}`));

beforeEach(async () => {
  for (const table of [uploadCopies, uploadMigrations, uploadStore, users, uploadCleanup]) await db.delete(table);
  r2 = await fakeR2();
  bucket = { driver: "r2", location: "account/uploads", store: r2Uploads(r2.settings, { reserve: async () => {}, released: async () => {} }) };
  disk = await folder();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  r2.close();
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("the store on record", () => {
  it("is a new empty store, or an existing one that has every file the database names", async () => {
    const id = await verifyStore(disk, production);
    expect(await readMarker(disk.store)).toBe(id);
    expect(await verifyStore(disk, production)).toBe(id);
    // Two processes at once agree
    await db.delete(uploadStore);
    const other = await folder();
    await file(other, "one", thumbKeyOf);
    const [a, b] = await Promise.all([verifyStore(other, production), verifyStore(other, production)]);
    expect(a).toBe(b);
  });

  it("stops the start on an empty mount, another store, another driver or missing files, and puts no marker down", async () => {
    await file(disk, "one");
    const empty = await folder();
    await expect(verifyStore(empty, production)).rejects.toThrow("1 of the 1 files");
    expect(await db.select().from(uploadStore)).toEqual([]);
    await verifyStore(disk, production);
    await expect(verifyStore(empty, production)).rejects.toThrow("its marker is missing");
    expect(await readdir(empty.location)).toEqual([]);
    await empty.store.put(MARKER, Buffer.from("someone-else"), false);
    await expect(verifyStore(empty, production)).rejects.toThrow("another installation's upload store (someone-else)");
    await expect(verifyStore(bucket, production)).rejects.toThrow("STORAGE_DRIVER selects r2");
    expect(r2.files.size).toBe(0);
  });

  it("doesn't take a store that belongs to another database, or holds files this one doesn't know", async () => {
    await disk.store.put(MARKER, Buffer.from("theirs"), false);
    await expect(verifyStore(disk, production)).rejects.toThrow("already belongs to an installation");
    const used = await folder();
    await used.store.put(nanoid(), Buffer.from("x"), false);
    await expect(verifyStore(used, production)).rejects.toThrow("knows nothing about");
    expect(await verifyStore(used, { dev: false, accept: true })).toBeTruthy();
  });

  it("follows a moved mount, and only warns in development", async () => {
    const id = await verifyStore(disk, production);
    expect(await verifyStore({ ...disk, location: "/elsewhere" }, production)).toBe(id);
    expect((await db.select().from(uploadStore))[0]!.location).toBe("/elsewhere");
    expect(await verifyStore(await folder(), { dev: true })).not.toBe(id);
  });

  it("refuses to change files while frozen, and still reads them", async () => {
    await verifyStore(disk, production);
    const api = uploads(disk.store, storesWritable), key = await api.saveUpload(Buffer.from("x"));
    await setFrozen(true);
    await expect(api.saveUpload(Buffer.from("y"))).rejects.toMatchObject({ status: 503 });
    await expect(api.removeUpload(key)).rejects.toMatchObject({ status: 503 });
    expect((await api.readUpload(key))?.toString()).toBe("x");
    await setFrozen(false);
    await api.removeUpload(key);
  });
});

describe("a migration", () => {
  it("reports without writing, separating what is missing, queued, left over and unexplained", async () => {
    await file(disk, "one", thumbKeyOf, viewKeyOf);
    const lost = await file(disk, "two");
    await disk.store.remove(lost);
    const queued = nanoid(), stray = nanoid();
    for (const key of [queued, stray, `${stray}.x.tmp`]) await disk.store.put(key, Buffer.from("x"), false);
    await db.insert(uploadCleanup).values({ storageKey: queued });
    const plan = await planOf(disk.store);
    expect(plan).toMatchObject({ missing: [lost], cleanup: [queued], leftovers: [`${stray}.x.tmp`], unexplained: [stray], bytes: 3 + 9 + 9 });
    expect(plan.files.size).toBe(3);
    await verifyStore(disk, { dev: false, accept: true });
    await expect(copyUploads(disk, bucket)).rejects.toThrow("known to nobody");
    expect(r2.requests).toEqual([]);
  });

  it("goes to R2 and back with every byte, resuming, catching up and dropping what was deleted", async () => {
    const keys = [];
    for (let i = 0; i < 5; i++) keys.push(await file(disk, `file ${i}`, thumbKeyOf));
    await verifyStore(disk, production);
    expect(await copyUploads(disk, bucket, { limit: 4 })).toMatchObject({ copied: 4, left: 6 });
    // Cut off after a file's bytes arrived and before it was verified
    const [one] = await db.select().from(uploadCopies);
    await db.update(uploadCopies).set({ verifiedAt: null }).where(eq(uploadCopies.key, one!.key));
    expect(await copyUploads(disk, bucket)).toMatchObject({ copied: 7, kept: 3 });
    const puts = r2.requests.filter((r) => r.startsWith("PUT")).length;
    expect(await copyUploads(disk, bucket)).toMatchObject({ copied: 0, kept: 10 });
    expect(r2.requests.filter((r) => r.startsWith("PUT"))).toHaveLength(puts);

    // Meanwhile the store in use moved on: a new file, a thumbnail made again, one deleted
    const added = await file(disk, "added");
    await disk.store.put(thumbKeyOf(keys[0]!), Buffer.from("made again"), true);
    await forget(keys[1]!);
    await uploads(disk.store).removeUpload(keys[1]!);
    await expect(cutover(disk, bucket, { recoveryPoint: "backup" })).rejects.toThrow("Freeze the files first");
    await setFrozen(true);
    await expect(cutover(disk, bucket, { recoveryPoint: " " })).rejects.toThrow("Name the backup");
    const before = await readdir(disk.location);
    expect(await cutover(disk, bucket, { recoveryPoint: "backup" })).toMatchObject({ files: 9 });
    expect(await readdir(disk.location)).toEqual(before);
    expect((await db.select().from(uploadStore))[0]).toMatchObject({ driver: "r2", frozen: true, location: "account/uploads" });
    expect([...r2.files.keys()].filter((k) => k !== MARKER).sort()).toEqual(before.filter((k) => k !== MARKER).sort());
    expect(r2.files.get(thumbKeyOf(keys[0]!))!.toString()).toBe("made again");
    expect(r2.files.has(added)).toBe(true);

    // The old driver no longer starts; the new one does
    await expect(verifyStore(disk, production)).rejects.toThrow("STORAGE_DRIVER selects local");
    await verifyStore(bucket, production);
    await setFrozen(false);
    const onR2 = await file(bucket, "made on R2");
    // Back to disk: never into the old folder, which has fallen behind
    await expect(copyUploads(bucket, disk)).rejects.toThrow("already belongs to store");
    const fresh = await folder();
    await copyUploads(bucket, fresh);
    await setFrozen(true);
    expect(await cutover(bucket, fresh, { recoveryPoint: "backup 2" })).toMatchObject({ files: 10 });
    expect((await fresh.store.read(onR2))?.toString()).toBe("made on R2");
    await verifyStore(fresh, production);
  });

  it("doesn't switch while an upload's row is still to be committed", async () => {
    await verifyStore(disk, production);
    const key = avatarId();
    await db.insert(uploadCleanup).values({ storageKey: key, nextAttemptAt: new Date(Date.now() + 3_600_000) });
    await disk.store.put(key, Buffer.from("late"), false);
    await setFrozen(true);
    await expect(cutover(disk, bucket, { recoveryPoint: "backup" })).rejects.toThrow("still being saved");
    expect((await db.select().from(uploadStore))[0]).toMatchObject({ driver: "local" });
    await db.delete(uploadCleanup);
    await name(key);
    await cutover(disk, bucket, { recoveryPoint: "backup" });
    expect(r2.files.get(key)?.toString()).toBe("late");
  });

  it("asks the budget only for what is left to copy, and doesn't take its own first run for growth", async () => {
    for (let i = 0; i < 4; i++) await file(disk, `file ${i}`);
    await verifyStore(disk, production);
    const plan = await planOf(disk.store), room = { used: 0, projected: 0, limit: 1000 };
    const status = (used: number, projected: number) => ({ meters: { storage: { used, projected, limit: 40 }, classA: room, classB: room }, paused: { a: null, b: null }, check: { stale: false } }) as unknown as R2Status;
    expect(plan.bytes).toBe(24);
    expect(() => checkBudget(plan, { files: 0, bytes: 0 }, "local", status(0, 0))).not.toThrow();
    expect(() => checkBudget(plan, { files: 0, bytes: 0 }, "local", status(5, 5))).toThrow("past 70%");
    await copyUploads(disk, bucket);
    expect(await copiedOf(plan, bucket)).toEqual({ files: 4, bytes: 24 });
    expect(await copiedOf(plan, disk)).toEqual({ files: 0, bytes: 0 });
    expect(() => checkBudget(plan, { files: 4, bytes: 24 }, "local", status(24, 100))).not.toThrow();
  });

  it("lists a folder whose files come and go", async () => {
    const key = nanoid();
    const stopped = new AbortController();
    const churn = (async () => {
      while (!stopped.signal.aborted) await disk.store.put(key, Buffer.from("x"), true);
    })();
    try {
      for (let i = 0; i < 100; i++) for await (const { size } of disk.store.list()) expect(size).toBeLessThanOrEqual(1);
    } finally {
      stopped.abort();
      await churn;
    }
  });

  it("stops on files it didn't copy, a damaged copy, and a missing original", async () => {
    const key = await file(disk, "one");
    await verifyStore(disk, production);
    r2.files.set("stranger", Buffer.from("x"));
    await expect(copyUploads(disk, bucket)).rejects.toThrow("isn't empty (stranger)");
    r2.files.delete("stranger");
    await copyUploads(disk, bucket);
    r2.files.set("stranger", Buffer.from("x"));
    await expect(copyUploads(disk, bucket)).rejects.toThrow("didn't put there");
    r2.files.delete("stranger");
    await setFrozen(true);
    // Same length, other bytes: only reading it back shows it
    r2.files.set(key, Buffer.from("0ne"));
    await expect(cutover(disk, bucket, { recoveryPoint: "backup" })).rejects.toThrow("differs between the two stores");
    await writeFile(join(disk.location, key), "one");
    r2.files.set(key, Buffer.from("one"));
    await disk.store.remove(key);
    await expect(cutover(disk, bucket, { recoveryPoint: "backup" })).rejects.toThrow("missing from");
    expect((await db.select().from(uploadStore))[0]).toMatchObject({ driver: "local" });
  });
});
