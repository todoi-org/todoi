// What the images made from an upload take (services/thumbnails.ts: its thumbnail, an SVG's view) counts toward its
// uploader's quota with the file: about what they take is reserved when the file is stored, then they are made within
// that and whatever else the quota has free, never past it, and what they took is counted, until it goes with the file.
// Rows without it are measured from disk by the image-previews job.
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UPLOAD_LIMITS } from "../../shared/uploads";
import { db } from "../db";
import { attachments, groups, items, lists, projects, users } from "../db/schema";
import { env } from "../env";
import { storeAttachments, usedBytes } from "./attachments";
import { derivedRoom } from "./quota";
import { drawSvg } from "./svgDrawing";
import { measureDerivedBytes, SVG_RESERVED_BYTES, THUMB_RESERVED_BYTES, thumbnailSoon, thumbnailsSettled } from "./thumbnails";
import { drainUploadCleanup } from "./uploadCleanup";
import { saveDerived, saveUpload, thumbKeyOf, uploadExists, viewKeyOf } from "./uploads";

// Drawings as they are, unless a test holds them back
vi.mock("./svgDrawing", async (original) => {
  const actual = await original<typeof import("./svgDrawing")>();
  return { ...actual, drawSvg: vi.fn(actual.drawSvg) };
});
const drawForReal = vi.mocked(drawSvg).getMockImplementation()!;
afterEach(() => void vi.mocked(drawSvg).mockImplementation(drawForReal));

async function fixture(isAnonymous = true) {
  const userId = nanoid(), groupId = nanoid(), projectId = nanoid(), listId = nanoid(), itemId = nanoid();
  await db.insert(users).values({ id: userId, name: "Derived bytes", email: `${userId}@example.test`, isAnonymous });
  await db.insert(groups).values({ id: groupId, name: "Test", keyPrefix: "DB", ownerId: userId });
  await db.insert(projects).values({ id: projectId, groupId, name: "Images" });
  await db.insert(lists).values({ id: listId, projectId, name: "List" });
  await db.insert(items).values({ id: itemId, projectId, listId, title: "Has images" });
  return { item: { id: itemId, projectId, title: "Has images" }, uploader: { userId } };
}

const quota = UPLOAD_LIMITS.guest.quotaBytes;
const svg = (i = 0) => new File([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="${20 + (i % 20)}" height="20" fill="#2563eb"/></svg>`], `logo-${i}.svg`, { type: "image/svg+xml" });
const photo = async () => new File([new Uint8Array(await sharp({ create: { width: 1600, height: 1200, channels: 3, background: { r: 200, g: 160, b: 40 } } }).jpeg().toBuffer())], "photo.jpg", { type: "image/jpeg" });
const sizeOnDisk = (key: string) => stat(join(env.UPLOAD_DIR, key)).then((s) => s.size, () => 0);
const rowOf = async (id: string) => (await db.select().from(attachments).where(eq(attachments.id, id)))[0]!;
const rejection = (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => error);
/** What devices go by (sync): the row's version, and the change feed's stamps on it and its Item */
const seenBy = async (id: string) =>
  (await db.execute<{ version: number; row: string; item: string }>(sql`select a.version, a.change_xid as row, i.change_xid as item from ${attachments} a join ${items} i on i.id = a.item_id where a.id = ${id}`)).rows[0];

describe("derived files and the quota", { timeout: 120_000 }, () => {
  it("are reserved when an image is stored, about what they take, then counted as they are, quietly", async () => {
    const f = await fixture();
    const made = await storeAttachments(f.item, [await photo(), svg(), new File(["notes"], "notes.txt", { type: "text/plain" })], f.uploader);
    // As the rows are made: a thumbnail for the photo, a thumbnail and a view for the SVG, nothing for the text
    expect(made.map((m) => m.derivedBytes)).toEqual([THUMB_RESERVED_BYTES, SVG_RESERVED_BYTES, 0]);
    await thumbnailsSettled();
    const [jpeg, logo, notes] = await Promise.all(made.map((m) => rowOf(m.id)));
    expect(jpeg!.derivedBytes).toBe(await sizeOnDisk(thumbKeyOf(jpeg!.storageKey)));
    expect(logo!.derivedBytes).toBe((await sizeOnDisk(thumbKeyOf(logo!.storageKey))) + (await sizeOnDisk(viewKeyOf(logo!.storageKey))));
    expect(await sizeOnDisk(viewKeyOf(logo!.storageKey))).toBeGreaterThan(0);
    for (const row of [jpeg!, logo!]) expect(row.derivedBytes).toBeGreaterThan(0);
    expect(notes!.derivedBytes).toBe(0);
    // A derived write: nobody's edit is refused for it
    expect([jpeg!.version, logo!.version]).toEqual([1, 1]);
    expect(await usedBytes(db, f.uploader.userId)).toBe([jpeg!, logo!, notes!].reduce((n, r) => n + r.size + r.derivedBytes!, 0));
  });

  it("count the reservation at upload: a file with room for its bytes but not for its images' is refused", async () => {
    const f = await fixture();
    const file = svg();
    // Usage recorded without bytes on disk, leaving one byte less than the SVG and what is reserved for its drawing
    const [usage] = await db.insert(attachments).values({ id: nanoid(), itemId: f.item.id, name: "old.bin", size: quota - (file.size + SVG_RESERVED_BYTES) + 1, derivedBytes: 0, storageKey: nanoid(), uploadedBy: f.uploader.userId }).returning();
    expect(await rejection(storeAttachments(f.item, [file], f.uploader))).toMatchObject({ status: 403, message: "Guest workspaces can store up to 4 MB of attachments." });
    await db.update(attachments).set({ size: usage!.size - 1 }).where(eq(attachments.id, usage!.id));
    expect(await storeAttachments(f.item, [file], f.uploader)).toHaveLength(1);
    await thumbnailsSettled();
  });

  it("are made within what the quota has left: the first of a batch takes the room besides its reservation, the rest theirs", async () => {
    const f = await fixture();
    // Drawings of noise: each takes all it may
    vi.mocked(drawSvg).mockClear().mockImplementation(async (_svg, { viewMaxBytes, thumbMaxBytes }) => ({ view: new Uint8Array(viewMaxBytes!), thumb: new Uint8Array(thumbMaxBytes!) }));
    // Room for ten SVGs and what is reserved for their drawings (recorded without bytes on disk), and a little more
    const batch = Array.from({ length: 10 }, (_, i) => svg(i));
    const spare = 50_000;
    await db.insert(attachments).values({ id: nanoid(), itemId: f.item.id, name: "old.bin", size: quota - batch.length * (batch[0]!.size + SVG_RESERVED_BYTES) - spare, derivedBytes: 0, storageKey: nanoid(), uploadedBy: f.uploader.userId });
    expect(await storeAttachments(f.item, batch, f.uploader)).toHaveLength(batch.length);
    expect(await rejection(storeAttachments(f.item, [svg(10)], f.uploader))).toMatchObject({ status: 403 });
    await thumbnailsSettled();
    // What each drawing was given, view and thumbnail together: the first one the spare room too
    const given = vi.mocked(drawSvg).mock.calls.map(([, caps]) => caps.viewMaxBytes! + caps.thumbMaxBytes!);
    expect(given).toEqual([SVG_RESERVED_BYTES + spare, ...Array<number>(batch.length - 1).fill(SVG_RESERVED_BYTES)]);
    // Full to the byte, never past it
    expect(await usedBytes(db, f.uploader.userId)).toBe(quota);
  });

  it("leave an image what its row counts for it and what the quota has free; with no quota to keep, their most", async () => {
    const f = await fixture();
    const [mine, nobodys] = [nanoid(), nanoid()];
    await db.insert(attachments).values([
      { id: nanoid(), itemId: f.item.id, name: "mine.png", size: 1000, derivedBytes: 5000, storageKey: mine, uploadedBy: f.uploader.userId },
      { id: nanoid(), itemId: f.item.id, name: "nobodys.png", size: 1000, derivedBytes: 5000, storageKey: nobodys, uploadedBy: null },
    ]);
    expect(await derivedRoom(mine)).toBe(5000 + quota - 6000);
    expect(await derivedRoom(nobodys)).toBeNull();
    // A full quota still leaves it what it counts for it
    await db.insert(attachments).values({ id: nanoid(), itemId: f.item.id, name: "old.bin", size: quota, derivedBytes: 0, storageKey: nanoid(), uploadedBy: f.uploader.userId });
    expect(await derivedRoom(mine)).toBe(5000);
  });

  it("are made as small as a typical one when the quota has no room: a file from before never loses its preview for it", async () => {
    const f = await fixture();
    // An SVG whose row counts nothing for its drawing (measured before it had one), and a full quota
    const key = await saveUpload(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20"/></svg>'));
    const [row] = await db.insert(attachments).values({ id: nanoid(), itemId: f.item.id, name: "logo.svg", size: quota, derivedBytes: 0, storageKey: key, uploadedBy: f.uploader.userId }).returning();
    thumbnailSoon([key], { uploader: f.uploader.userId });
    await thumbnailsSettled();
    const drawn = await rowOf(row!.id);
    expect(drawn.thumbhash).not.toBe("");
    for (const derived of [thumbKeyOf(key), viewKeyOf(key)]) expect(await uploadExists(derived)).toBe(true);
    // Past the quota by what a new row reserves, at most
    expect(drawn.derivedBytes).toBeGreaterThan(0);
    expect(drawn.derivedBytes).toBeLessThanOrEqual(SVG_RESERVED_BYTES);
    expect(await usedBytes(db, f.uploader.userId)).toBe(quota + drawn.derivedBytes!);
  });

  it("free what they took with the file", async () => {
    const f = await fixture();
    const [logo] = await storeAttachments(f.item, [svg()], f.uploader);
    await thumbnailsSettled();
    expect(await usedBytes(db, f.uploader.userId)).toBeGreaterThan(logo!.size);
    await db.delete(attachments).where(eq(attachments.id, logo!.id));
    expect(await usedBytes(db, f.uploader.userId)).toBe(0);
    await drainUploadCleanup();
    for (const key of [logo!.storageKey, thumbKeyOf(logo!.storageKey), viewKeyOf(logo!.storageKey)]) expect(await uploadExists(key)).toBe(false);
  });

  it("are measured from disk for rows from before they counted, once, without a device hearing of it", async () => {
    const f = await fixture();
    const [old, known] = [nanoid(), nanoid()];
    await saveDerived(new Uint8Array(1000), thumbKeyOf(old));
    await saveDerived(new Uint8Array(3000), viewKeyOf(old));
    const [row] = await db.insert(attachments).values({ id: nanoid(), itemId: f.item.id, name: "old.svg", size: 200, storageKey: old, uploadedBy: f.uploader.userId }).returning();
    await db.insert(attachments).values({ id: nanoid(), itemId: f.item.id, name: "known.png", size: 400, derivedBytes: 5, storageKey: known, uploadedBy: f.uploader.userId });
    // Not measured yet: only the files count
    expect(await usedBytes(db, f.uploader.userId)).toBe(200 + 400 + 5);
    const before = await seenBy(row!.id);
    expect(await measureDerivedBytes()).toBeGreaterThanOrEqual(1);
    expect(await rowOf(row!.id)).toMatchObject({ derivedBytes: 4000 });
    expect(await seenBy(row!.id)).toEqual(before);
    expect(await usedBytes(db, f.uploader.userId)).toBe(200 + 4000 + 400 + 5);
    expect(await measureDerivedBytes()).toBe(0);
  });

  it("move no version and stamp nothing when they alone change; any other write of the row as before", async () => {
    const f = await fixture();
    const [row] = await db.insert(attachments).values({ id: nanoid(), itemId: f.item.id, name: "logo.svg", size: 200, derivedBytes: SVG_RESERVED_BYTES, storageKey: nanoid(), uploadedBy: f.uploader.userId }).returning();
    const at = await seenBy(row!.id);
    await db.execute(sql`update ${attachments} set derived_bytes = 7 where id = ${row!.id}`);
    expect(await seenBy(row!.id)).toEqual(at);
    // With another column, or with none (how a related row bumps a version): a version up, the row and its Item stamped
    for (const change of [sql`derived_bytes = 8, name = 'renamed.svg'`, sql`derived_bytes = derived_bytes`]) {
      const was = (await seenBy(row!.id))!;
      await db.execute(sql`update ${attachments} set ${change} where id = ${row!.id}`);
      const now = (await seenBy(row!.id))!;
      expect([now.version, now.row === was.row, now.item === was.item]).toEqual([was.version + 1, false, false]);
    }
  });
});
