import { readdir } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it, vi } from "vitest";

import { GUESTS_FULL, MB, UPLOAD_LIMITS } from "../../shared/uploads";
import { db } from "../db";
import { activity, attachments, groups, items, lists, projects, uploadCleanup, users } from "../db/schema";
import { env } from "../env";
import { storeAttachments, UploadRejected } from "./attachments";
import { guestRoom, guestUsedBytes } from "./quota";
import { openUpload } from "./uploads";

// Widen the window between the quota check and the commit, so racing uploads really overlap.
vi.mock("./activity", async (original) => {
  const actual = await original<typeof import("./activity")>();
  return { ...actual, logActivity: async (...args: Parameters<typeof actual.logActivity>) => { await new Promise((done) => setTimeout(done, 40)); return actual.logActivity(...args); } };
});

async function fixture(isAnonymous = false) {
  const userId = nanoid(), groupId = nanoid(), projectId = nanoid(), listId = nanoid(), itemId = nanoid();
  await db.insert(users).values({ id: userId, name: "Upload test", email: `${userId}@example.test`, isAnonymous });
  await db.insert(groups).values({ id: groupId, name: "Test", keyPrefix: "UP", ownerId: userId });
  await db.insert(projects).values({ id: projectId, groupId, name: "Uploads" });
  await db.insert(lists).values({ id: listId, projectId, name: "List" });
  await db.insert(items).values({ id: itemId, projectId, listId, title: "Has files" });
  return { item: { id: itemId, projectId, title: "Has files" }, uploader: { userId, isAnonymous } };
}

const stored = async () => (await readdir(env.UPLOAD_DIR).catch(() => [])).sort();
const file = (name: string, size: number) => new File([new Uint8Array(size).fill(65)], name, { type: "text/plain" });
const rejection = (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => error);

describe("storing attachment uploads", () => {
  it("stores a batch with one activity entry and no leftover cleanup leases", async () => {
    const f = await fixture();
    const made = await storeAttachments(f.item, [file("a.txt", 3), file("b.txt", 5)], f.uploader);
    expect(made.map((m) => [m.name, m.size])).toEqual([["a.txt", 3], ["b.txt", 5]]);
    for (const m of made) expect((await openUpload(m.storageKey))?.size).toBe(m.size);
    expect(await db.select().from(uploadCleanup)).toEqual([]);
    expect((await db.select().from(activity).where(eq(activity.itemId, f.item.id))).map((a) => a.text)).toEqual(["attached 2 files to “Has files”"]);
  });

  it("refuses a mixed batch before writing any bytes", async () => {
    const f = await fixture();
    const before = await stored();
    const error = await rejection(storeAttachments(f.item, [file("ok.txt", 3), file("huge.bin", 10 * MB + 1)], f.uploader));
    expect(error).toBeInstanceOf(UploadRejected);
    expect(error).toMatchObject({ status: 413, message: "huge.bin is larger than 10 MB" });
    expect(await stored()).toEqual(before);
    expect(await db.select().from(attachments).where(eq(attachments.itemId, f.item.id))).toEqual([]);
  });

  it("refuses apps, installers and scripts by name or by their bytes, before storing anything", async () => {
    const f = await fixture();
    const before = await stored();
    expect(await rejection(storeAttachments(f.item, [file("ok.txt", 3), file("setup.EXE", 3)], f.uploader))).toMatchObject({ status: 415, message: "setup.EXE can't be attached: apps, installers and scripts aren't accepted" });
    // Cut to 200 characters as it is stored, this name would end in .exe.
    expect(await rejection(storeAttachments(f.item, [file(`${"a".repeat(196)}.exe.txt`, 3)], f.uploader))).toMatchObject({ status: 415 });
    const elf = new File([new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0])], "photo.jpg", { type: "image/jpeg" });
    expect(await rejection(storeAttachments(f.item, [elf], f.uploader))).toMatchObject({ status: 415, message: "photo.jpg can't be attached: apps, installers and scripts aren't accepted" });
    expect(await stored()).toEqual(before);
    expect(await db.select().from(attachments).where(eq(attachments.itemId, f.item.id))).toEqual([]);
    expect(await db.select().from(uploadCleanup)).toEqual([]);
  });

  it("removes written bytes when the database rejects the batch", async () => {
    const f = await fixture();
    const before = await stored();
    // The item vanished after the request started: the insert fails on its foreign key.
    await db.delete(items).where(eq(items.id, f.item.id));
    await expect(storeAttachments(f.item, [file("a.txt", 3), file("b.txt", 3)], f.uploader)).rejects.toThrow();
    expect(await stored()).toEqual(before);
    expect(await db.select().from(uploadCleanup)).toEqual([]);
  });

  it("holds guests to their quota when uploads race", async () => {
    const f = await fixture(true);
    // Existing usage leaves room for exactly one of the racing files (recorded without bytes on disk).
    await db.insert(attachments).values({ id: nanoid(), itemId: f.item.id, name: "old.bin", size: UPLOAD_LIMITS.guest.quotaBytes - 15, storageKey: nanoid(), uploadedBy: f.uploader.userId });
    const before = await stored();
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => storeAttachments(f.item, [file(`${i}.txt`, 10)], f.uploader)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const refused of results.filter((r) => r.status === "rejected")) expect(refused.reason).toMatchObject({ status: 403, message: expect.stringContaining("Guest workspaces can store up to 4 MB") });
    expect((await stored()).length).toBe(before.length + 1);
    expect(await db.select().from(uploadCleanup)).toEqual([]);
  });

  it("lets guests and unconfirmed accounts fill only the part they share, and confirmed accounts go on (races included)", async () => {
    const guests = await Promise.all(Array.from({ length: 5 }, () => fixture(true))), unconfirmed = await fixture(), confirmed = await fixture();
    await db.update(users).set({ emailVerified: true }).where(eq(users.id, confirmed.uploader.userId));
    // Room for exactly one of the racing files (recorded without bytes on disk).
    const filler = nanoid();
    await db.insert(attachments).values({ id: filler, itemId: unconfirmed.item.id, name: "old.bin", size: guestRoom() - (await guestUsedBytes(db)) - 15, storageKey: nanoid(), uploadedBy: unconfirmed.uploader.userId });
    try {
      const results = await Promise.allSettled(guests.map((g) => storeAttachments(g.item, [file("a.txt", 10)], g.uploader)));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const refused of results.filter((r) => r.status === "rejected")) expect(refused.reason).toMatchObject({ status: 403, message: GUESTS_FULL.guest });
      expect(await storeAttachments(confirmed.item, [file("a.txt", 10)], confirmed.uploader)).toHaveLength(1);
      // Signed up but not confirmed: still the shared part. Confirmed: their own files leave it, and they upload.
      const last = guests[results.findIndex((r) => r.status === "rejected")]!;
      await db.update(users).set({ isAnonymous: false }).where(eq(users.id, last.uploader.userId));
      expect(await rejection(storeAttachments(last.item, [file("a.txt", 10)], last.uploader))).toMatchObject({ status: 403, message: GUESTS_FULL.unconfirmed });
      await db.update(users).set({ emailVerified: true }).where(eq(users.id, last.uploader.userId));
      expect(await storeAttachments(last.item, [file("a.txt", 10)], last.uploader)).toHaveLength(1);
      expect(await db.select().from(uploadCleanup)).toEqual([]);
    } finally {
      await db.delete(attachments).where(eq(attachments.id, filler));
    }
  });

  describe("limits by who uploads", () => {
    it("allows 2 MB per file to guests, and 10 MB with an account", async () => {
      for (const [isAnonymous, fileMb] of [[true, 2], [false, 10]] as const) {
        const f = await fixture(isAnonymous);
        expect(await storeAttachments(f.item, [file("edge.bin", fileMb * MB)], f.uploader)).toHaveLength(1);
        expect(await rejection(storeAttachments(f.item, [file("over.bin", fileMb * MB + 1)], f.uploader))).toMatchObject({ status: 413, message: `over.bin is larger than ${fileMb} MB` });
      }
    });

    it("stores 4 MB per guest, and 200 MB with an account", async () => {
      const cases = [[true, 4, "Guest workspaces can store up to 4 MB of attachments."], [false, 200, "Your account can store up to 200 MB of attachments."]] as const;
      for (const [isAnonymous, quotaMb, message] of cases) {
        const f = await fixture(isAnonymous);
        // Usage recorded without bytes on disk, leaving exactly 10 bytes.
        await db.insert(attachments).values({ id: nanoid(), itemId: f.item.id, name: "old.bin", size: quotaMb * MB - 10, storageKey: nanoid(), uploadedBy: f.uploader.userId });
        expect(await storeAttachments(f.item, [file("fits.txt", 10)], f.uploader)).toHaveLength(1);
        expect(await rejection(storeAttachments(f.item, [file("one-more.txt", 1)], f.uploader))).toMatchObject({ status: 403, message });
      }
    });

    it("keeps existing files above the quota and accepts uploads again once there is room", async () => {
      const f = await fixture();
      const [kept] = await storeAttachments(f.item, [file("keep.txt", 10)], f.uploader);
      const id = nanoid();
      await db.insert(attachments).values({ id, itemId: f.item.id, name: "old.bin", size: 200 * MB, storageKey: nanoid(), uploadedBy: f.uploader.userId });
      expect(await rejection(storeAttachments(f.item, [file("new.txt", 1)], f.uploader))).toMatchObject({ status: 403 });
      expect((await openUpload(kept!.storageKey))?.size).toBe(10);
      await db.delete(attachments).where(eq(attachments.id, id));
      expect(await storeAttachments(f.item, [file("new.txt", 1)], f.uploader)).toHaveLength(1);
    });

    it("applies an account's limits as soon as a guest has one", async () => {
      const f = await fixture(true);
      expect(await rejection(storeAttachments(f.item, [file("clip.mp4", 6 * MB)], f.uploader))).toMatchObject({ status: 413 });
      await db.update(users).set({ isAnonymous: false }).where(eq(users.id, f.uploader.userId));
      expect(await storeAttachments(f.item, [file("clip.mp4", 6 * MB)], f.uploader)).toHaveLength(1);
    });
  });
});
