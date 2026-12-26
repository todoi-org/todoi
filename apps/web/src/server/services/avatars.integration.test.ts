import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import sharp from "sharp";
import { expect, it } from "vitest";

import { call, signUp } from "../../../tests/integration/accounts";
import { db } from "../db";
import { uploadCleanup, users } from "../db/schema";
import { previewType } from "../../shared/uploads";
import { avatarKey, setAvatar } from "./avatars";
import { AVATAR_MAX_PX } from "./thumbnails";
import { readUpload } from "./uploads";

const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"));
async function user() {
  const id = nanoid();
  await db.insert(users).values({ id, name: "Avatar", email: `${id}@example.test` });
  return id;
}
const file = () => new File([png], "image.png", { type: "text/html" });

it("concurrent replacements keep only the current image and clean both leases", async () => {
  const id = await user();
  const updates = await Promise.all([setAvatar(id, file()), setAvatar(id, file())]);
  const [current] = await db.select().from(users).where(eq(users.id, id));
  for (const update of updates) {
    const bytes = await readUpload(avatarKey(update.image)!);
    // Shrunk when sharp reads it, else as it came (this 1-pixel fixture): an image either way.
    if (update.image === current!.image) expect(previewType(bytes!)).not.toBeNull();
    else expect(bytes).toBeNull();
  }
  expect(await db.select().from(uploadCleanup)).toHaveLength(0);
  const removed = await setAvatar(id, null);
  expect(removed.image).toBeNull();
  expect(await readUpload(avatarKey(current!.image)!)).toBeNull();
});

it("refuses active content, empty files and oversized images without changing the stored image", async () => {
  const id = await user();
  const current = await setAvatar(id, file());
  for (const rejected of [new File(["<svg />"], "fake.png", { type: "image/png" }), new File([], "empty.png"), new File([new Uint8Array(2 * 1024 * 1024 + 1)], "large.png")]) {
    await expect(setAvatar(id, rejected)).rejects.toThrow(/Choose/);
  }
  expect((await db.select().from(users).where(eq(users.id, id)))[0]!.image).toBe(current.image);
  expect(previewType((await readUpload(avatarKey(current.image)!))!)).not.toBeNull();
});

it("stores an avatar small: a WebP at most 256 px a side, never enlarged", async () => {
  const id = await user();
  const photo = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: { r: 40, g: 120, b: 200 } } }).jpeg({ quality: 95 }).toBuffer();
  const updated = await setAvatar(id, new File([photo], "me.jpg", { type: "image/jpeg" }));
  const stored = (await readUpload(avatarKey(updated.image)!))!;
  const meta = await sharp(stored).metadata();
  expect([meta.format, meta.width, meta.height]).toEqual(["webp", AVATAR_MAX_PX, 192]);
  expect(stored.byteLength).toBeLessThan(photo.byteLength);
  const tiny = await setAvatar(id, file());
  expect((await sharp((await readUpload(avatarKey(tiny.image)!))!).metadata()).width).toBe(1);
});

it("serves an avatar the browser keeps and checks each time: 304 while unchanged, 404 once removed", async () => {
  const person = await signUp("Avatar viewer");
  const { image } = await setAvatar(person.id, file());
  const first = await call(image!, { cookie: person.cookie });
  expect(first.status).toBe(200);
  expect(first.headers.get("cache-control")).toBe("private, no-cache");
  const etag = first.headers.get("etag")!;
  expect(etag).toBe(`"${avatarKey(image)}"`);
  const again = await call(image!, { cookie: person.cookie, headers: { "if-none-match": etag } });
  expect(again.status).toBe(304);
  await setAvatar(person.id, null);
  expect((await call(image!, { cookie: person.cookie, headers: { "if-none-match": etag } })).status).toBe(404);
});
