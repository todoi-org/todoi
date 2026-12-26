// Image thumbnails (services/thumbnails.ts): made when an image is attached, served
// at /api/attachments/:id/thumb under the file's own access, queued by the first request for an image that has none
// (which gets the original), and removed with the file. With each thumbnail comes the image's preview (a ThumbHash, its
// size, and where its subject is), which reaches devices through the Item's coverPreview and the change feed without
// changing any version.
import { access, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { call, signIn, signUp, type Person } from "../../../tests/integration/accounts";
import { app } from "../app";
import { db } from "../db";
import { attachments, items } from "../db/schema";
import { env } from "../env";
import { parseFocus } from "../../shared/focus";
import { thumbHashFromBase64 } from "../../shared/thumbhash";
import { queueMissingPreviews, THUMB_MAX_PX, thumbnailsSettled } from "../services/thumbnails";
import { THUMB_CACHE_SECONDS } from "../services/attachmentResponse";
import { SVG_VIEW_MAX_PX } from "../services/svgDrawing";
import { thumbKeyOf, viewKeyOf } from "../services/uploads";

let robin: Person, other: Person, itemId = "";
const exists = (key: string) => access(join(env.UPLOAD_DIR, key)).then(() => true, () => false);
/** A helicopter of sorts: a red block low and right under a grey sky, where a strip across the middle would miss it. */
const subjectLow = async () =>
  new Uint8Array(
    await sharp({ create: { width: 1200, height: 1200, channels: 3, background: { r: 128, g: 130, b: 136 } } })
      .composite([{ input: { create: { width: 600, height: 260, channels: 3, background: { r: 214, g: 40, b: 30 } } }, left: 480, top: 780 }])
      .png()
      .toBuffer(),
  );
const photo = async () => new Uint8Array(await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 200, g: 160, b: 40 } } }).jpeg({ quality: 95 }).toBuffer());

async function attach(files: File[]): Promise<Array<{ id: string; storageKey: string }>> {
  const form = new FormData();
  for (const f of files) form.append("files", f);
  const res = await app.request(`/api/items/${itemId}/attachments`, { method: "POST", body: form, headers: { origin: env.APP_URL, cookie: robin.cookie } });
  expect(res.status).toBe(201);
  const made = (await res.json()) as Array<{ id: string }>;
  return Promise.all(made.map(async (m) => (await db.select().from(attachments).where(eq(attachments.id, m.id)))[0]!));
}

beforeAll(async () => {
  [robin, other] = await Promise.all([signUp("Robin"), signUp("Other")]);
  itemId = nanoid();
  expect((await call("/api/items", { cookie: robin.cookie, json: { id: itemId, title: "Hangar photos" } })).status).toBe(201);
});

describe("image thumbnails", () => {
  it("are made once an image is attached, and served as a WebP within THUMB_MAX_PX", async () => {
    const [image] = await attach([new File([await photo()], "rotor.jpg", { type: "image/jpeg" })]);
    // Made in the background after the upload's rows commit
    await vi.waitFor(async () => expect(await exists(thumbKeyOf(image!.storageKey))).toBe(true), { timeout: 10_000 });
    const res = await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe(`private, max-age=${THUMB_CACHE_SECONDS}`);
    expect(res.headers.get("etag")).toMatch(/^"[\w-]{22}"$/);
    expect(res.headers.get("content-disposition")).toBe("inline; filename*=UTF-8''rotor.webp");
    const meta = await sharp(new Uint8Array(await res.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", THUMB_MAX_PX, 683]);
  });

  it("are queued by the first request for an image that has none yet, which gets the original meanwhile", async () => {
    const [image] = await attach([new File([await photo()], "older.jpg", { type: "image/jpeg" })]);
    await thumbnailsSettled();
    await rm(join(env.UPLOAD_DIR, thumbKeyOf(image!.storageKey)));
    const first = await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie });
    expect(first.headers.get("content-type")).toBe("image/jpeg");
    // The original stands in only until the thumbnail is there, so it isn't kept
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    await thumbnailsSettled();
    expect(await exists(thumbKeyOf(image!.storageKey))).toBe(true);
    expect((await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie })).headers.get("content-type")).toBe("image/webp");
  });

  it("answer a file that can't have one with the file itself, sandboxed as /file serves it", async () => {
    const [note, fake] = await attach([new File(["just text"], "note.txt", { type: "text/plain" }), new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode("<script>")])], "fake.png", { type: "image/png" })]);
    const text = await call(`/api/attachments/${note!.id}/thumb`, { cookie: robin.cookie });
    expect(text.headers.get("content-type")).toBe("application/octet-stream");
    expect(await text.text()).toBe("just text");
    for (let i = 0; i < 2; i++) {
      const broken = await call(`/api/attachments/${fake!.id}/thumb`, { cookie: robin.cookie });
      expect(broken.headers.get("content-type")).toBe("image/png");
      expect(broken.headers.get("content-security-policy")).toContain("sandbox");
      await thumbnailsSettled();
    }
    expect(await exists(thumbKeyOf(fake!.storageKey))).toBe(false);
  });

  it("answer the browser's copy with a 304 once the access check passes again", async () => {
    const [image] = await attach([new File([await photo()], "cached.jpg", { type: "image/jpeg" })]);
    await thumbnailsSettled();
    const fresh = await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie });
    const etag = fresh.headers.get("etag")!;
    const again = await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie, headers: { "if-none-match": etag } });
    expect(again.status).toBe(304);
    expect(again.headers.get("etag")).toBe(etag);
    expect(again.headers.get("cache-control")).toBe(`private, max-age=${THUMB_CACHE_SECONDS}`);
    expect(await again.text()).toBe("");
    // Without reading the store, where each read of an R2 bucket is billed: the thumbnail isn't even there now
    const stored = join(env.UPLOAD_DIR, thumbKeyOf(image!.storageKey)), kept = await readFile(stored);
    await rm(stored);
    expect((await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie, headers: { "if-none-match": etag } })).status).toBe(304);
    await writeFile(stored, kept);
    // A tag that no longer matches (the file was replaced) gets the bytes
    expect((await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie, headers: { "if-none-match": '"older"' } })).status).toBe(200);
    // Knowing the tag opens nothing: someone who can't see the Item is refused before it is compared
    expect((await call(`/api/attachments/${image!.id}/thumb`, { cookie: other.cookie, headers: { "if-none-match": etag } })).ok).toBe(false);
  });

  it("are kept by the browser only for the cookies they were fetched with, and signing out holds nothing up", async () => {
    const [image] = await attach([new File([await photo()], "shared-device.jpg", { type: "image/jpeg" })]);
    await thumbnailsSettled();
    expect((await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie })).headers.get("vary")).toBe("Cookie");
    const res = await call("/api/auth/sign-out", { cookie: await signIn(other.email), json: {} });
    expect(res.status).toBe(200);
    expect(res.headers.get("clear-site-data")).toBeNull();
  });

  it("are refused to someone who can't see the Item, and removed with the file", async () => {
    const [image] = await attach([new File([await photo()], "private.jpg", { type: "image/jpeg" })]);
    expect((await call(`/api/attachments/${image!.id}/thumb`, { cookie: other.cookie })).ok).toBe(false);
    await thumbnailsSettled();
    expect((await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie })).headers.get("content-type")).toBe("image/webp");
    expect((await call(`/api/attachments/${image!.id}`, { method: "DELETE", cookie: robin.cookie })).status).toBe(204);
    await vi.waitFor(async () => {
      expect(await exists(image!.storageKey)).toBe(false);
      expect(await exists(thumbKeyOf(image!.storageKey))).toBe(false);
    }, { timeout: 10_000 });
  });
});

describe("image previews", () => {
  const rowOf = async (id: string) => (await db.select().from(attachments).where(eq(attachments.id, id)))[0]!;
  const itemNow = async () => (await (await call(`/api/items/${itemId}`, { cookie: robin.cookie })).json()) as { version: number; cover: unknown; coverPreview: unknown };
  /** As if attached before previews existed: an ordinary update, which versions the rows as any edit does. */
  const forget = (id: string) => db.update(attachments).set({ thumbhash: null, width: null, height: null }).where(eq(attachments.id, id));

  it("are made with the thumbnail: a ThumbHash and the size the image shows at", async () => {
    const [image] = await attach([new File([await photo()], "hangar.jpg", { type: "image/jpeg" })]);
    await thumbnailsSettled();
    const row = await rowOf(image!.id);
    expect(thumbHashFromBase64(row.thumbhash!)).not.toBeNull();
    expect([row.width, row.height]).toEqual([3000, 2000]);
    const details = (await (await call(`/api/items/${itemId}/details`, { cookie: robin.cookie })).json()) as { attachments: Array<{ id: string; thumbhash: string | null; width: number | null }> };
    expect(details.attachments.find((a) => a.id === image!.id)).toMatchObject({ thumbhash: row.thumbhash, width: 3000 });
    // A file that isn't an image never gets one
    const [note] = await attach([new File(["text"], "readme.txt", { type: "text/plain" })]);
    await thumbnailsSettled();
    expect((await rowOf(note!.id)).thumbhash).toBeNull();
  });

  it("come with an Item whose cover is the image, and reach devices through the feed without a new version", async () => {
    const [image] = await attach([new File([await photo()], "cover.jpg", { type: "image/jpeg" })]);
    await thumbnailsSettled();
    expect((await call(`/api/items/${itemId}`, { method: "PATCH", cookie: robin.cookie, json: { cover: { attachmentId: image!.id } } })).status).toBe(200);
    const preview = { attachmentId: image!.id, thumbhash: (await rowOf(image!.id)).thumbhash, width: 3000, height: 2000, focus: "50,50" };
    const inbox = (await (await call("/api/items", { cookie: robin.cookie })).json()) as Array<{ id: string; coverPreview: unknown }>;
    expect(inbox.find((i) => i.id === itemId)?.coverPreview).toEqual(preview);

    await forget(image!.id);
    expect((await itemNow()).coverPreview).toBeNull();
    const { version } = await itemNow();
    const attachmentVersion = (await rowOf(image!.id)).version;
    const { cursor } = (await (await call("/api/sync/changes", { cookie: robin.cookie })).json()) as { cursor: number };

    expect(await queueMissingPreviews()).toBeGreaterThan(0);
    await thumbnailsSettled();
    expect((await rowOf(image!.id)).thumbhash).toBe(preview.thumbhash);
    // Quiet: no version moved, so nothing anyone sent meanwhile looks like a conflict…
    expect((await itemNow()).version).toBe(version);
    expect((await rowOf(image!.id)).version).toBe(attachmentVersion);
    // …yet devices hear of it: the Item comes through the feed, preview and all
    const feed = (await (await call(`/api/sync/changes?since=${cursor}`, { cookie: robin.cookie })).json()) as { items: Array<{ id: string; version: number; coverPreview: unknown }> };
    expect(feed.items.find((i) => i.id === itemId)).toMatchObject({ version, coverPreview: preview });
    // An edit made with the version seen before the preview arrived is kept
    const edit = await call(`/api/items/${itemId}`, { method: "PATCH", cookie: robin.cookie, json: { title: "Hangar photos, sorted" }, headers: { "X-Todoi-Operation-Id": nanoid(), "X-Todoi-Base-Version": String(version) } });
    expect(edit.status).toBe(200);
  });

  it("say where the image's subject is, so a card's cover strip shows it", async () => {
    const [image] = await attach([new File([await subjectLow()], "chopper.png", { type: "image/png" })]);
    await thumbnailsSettled();
    const focus = parseFocus((await rowOf(image!.id)).focus);
    // The block's middle is at 65%, 76%
    expect(focus!.x).toBeGreaterThan(55);
    expect(focus!.y).toBeGreaterThan(66);
    expect(focus!.y).toBeLessThan(86);
    // An image without a subject keeps the middle
    const [plain] = await attach([new File([await photo()], "plain.jpg", { type: "image/jpeg" })]);
    await thumbnailsSettled();
    expect((await rowOf(plain!.id)).focus).toBe("50,50");
  });

  it("are given their focus when they were made before it: by the backfill or a request for the thumbnail, quietly", async () => {
    const [first, second] = await attach([new File([await subjectLow()], "before-focus.png", { type: "image/png" }), new File([await photo()], "before-focus.jpg", { type: "image/jpeg" })]);
    await thumbnailsSettled();
    const made = await rowOf(first!.id);
    await db.update(attachments).set({ focus: null }).where(eq(attachments.id, first!.id));
    await db.update(attachments).set({ focus: null }).where(eq(attachments.id, second!.id));
    const { version } = await rowOf(first!.id);

    expect((await call(`/api/attachments/${second!.id}/thumb`, { cookie: robin.cookie })).headers.get("content-type")).toBe("image/webp");
    await thumbnailsSettled();
    expect((await rowOf(second!.id)).focus).toBe("50,50");

    expect(await queueMissingPreviews()).toBe(1);
    await thumbnailsSettled();
    expect(await rowOf(first!.id)).toMatchObject({ focus: made.focus, thumbhash: made.thumbhash, version });
    expect(await queueMissingPreviews()).toBe(0);
  });

  /** A tab's nudge stream (events.ts): the names of the events it has received */
  async function follow(cookie: string) {
    const controller = new AbortController();
    const response = await app.request("/api/events", { headers: { origin: env.APP_URL, cookie }, signal: controller.signal });
    const reader = response.body!.getReader();
    const events: string[] = [];
    const reading = (async () => {
      for (;;) {
        const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
        if (done) return;
        for (const match of new TextDecoder().decode(value).matchAll(/^event: (\w+)$/gm)) events.push(match[1]!);
      }
    })();
    await vi.waitFor(() => expect(events).toContain("ready"));
    return { events, close: async () => { controller.abort(); await reader.cancel().catch(() => undefined); await reading; } };
  }

  it("nudge the tabs that can see the Item, since no request made them: a cover on screen moves over its subject at once", async () => {
    const [image] = await attach([new File([await subjectLow()], "late-focus.png", { type: "image/png" })]);
    await thumbnailsSettled();
    // The Item is in Robin's Inbox. As if someone else had attached the file before it moved there: who sees the Item
    // now is told, not who attached it
    await db.update(attachments).set({ focus: null, uploadedBy: other.id }).where(eq(attachments.id, image!.id));
    const mine = await follow(robin.cookie), theirs = await follow(other.cookie);
    try {
      expect(await queueMissingPreviews()).toBe(1);
      await thumbnailsSettled();
      await vi.waitFor(() => expect(mine.events).toContain("change"));
      // Give a wrong nudge time to arrive before saying it didn't
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(theirs.events).not.toContain("change");
      // A file that can't have a preview changes nothing anyone sees: no nudge
      mine.events.length = 0;
      await attach([new File(["not really"], "no-nudge.png", { type: "image/png" })]);
      await vi.waitFor(() => expect(mine.events).toContain("change")); // the upload itself, a request
      mine.events.length = 0;
      expect(await queueMissingPreviews()).toBe(1);
      await thumbnailsSettled();
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(mine.events).not.toContain("change");
    } finally {
      await mine.close();
      await theirs.close();
    }
  });

  it("are made for an older image when its thumbnail is asked for, from the thumbnail it already has", async () => {
    const [image] = await attach([new File([await photo()], "old.jpg", { type: "image/jpeg" })]);
    await thumbnailsSettled();
    await forget(image!.id);
    const res = await call(`/api/attachments/${image!.id}/thumb`, { cookie: robin.cookie });
    expect(res.headers.get("content-type")).toBe("image/webp");
    await thumbnailsSettled();
    expect((await rowOf(image!.id)).thumbhash).not.toBeNull();
  });

  it("aren't asked for again once every image has one, and aren't made for files that only look like images", async () => {
    await thumbnailsSettled();
    const [fake] = await attach([new File(["not really"], "photo.png", { type: "image/png" })]);
    await thumbnailsSettled();
    // Its bytes aren't an image, so the upload queued nothing; the backfill tries it once and marks it ("": none possible),
    // so it isn't asked again, by the next process either, nor by a request for its thumbnail
    expect(await queueMissingPreviews()).toBe(1);
    await thumbnailsSettled();
    expect((await rowOf(fake!.id)).thumbhash).toBe("");
    expect(await queueMissingPreviews()).toBe(0);
    expect((await call(`/api/attachments/${fake!.id}/thumb`, { cookie: robin.cookie })).status).toBe(200);
    await thumbnailsSettled();
    expect(await queueMissingPreviews()).toBe(0);
  });

  it("leave an Item without a cover when its cover is a file with no image in it", async () => {
    const [fake] = await attach([new File(["not really"], "broken.png", { type: "image/png" })]);
    expect((await call(`/api/items/${itemId}`, { method: "PATCH", cookie: robin.cookie, json: { cover: { attachmentId: fake!.id } } })).status).toBe(200);
    await queueMissingPreviews();
    await thumbnailsSettled();
    expect((await rowOf(fake!.id)).thumbhash).toBe("");
    // It would draw an empty strip: the Item shows no cover (the stored choice stays, for the project file)
    expect(await itemNow()).toMatchObject({ cover: null, coverPreview: null });
    expect((await db.select({ cover: items.cover }).from(items).where(eq(items.id, itemId)))[0]?.cover).toEqual({ attachmentId: fake!.id });
    expect((await call(`/api/items/${itemId}`, { method: "PATCH", cookie: robin.cookie, json: { cover: null } })).status).toBe(200);
  });
});

describe("SVG drawings", () => {
  const rowOf = async (id: string) => (await db.select().from(attachments).where(eq(attachments.id, id)))[0]!;
  const source = (attributes: string) => `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" ${attributes} onload="alert(document.cookie)"><script>alert(1)</script><rect width="100%" height="100%" fill="#2563eb"/></svg>`;
  const svgFile = (attributes: string, name = "logo.svg", type = "image/svg+xml") => new File([source(attributes)], name, { type });
  const sizeOf = async (res: Response) => {
    const meta = await sharp(new Uint8Array(await res.arrayBuffer())).metadata();
    return [meta.format, meta.width, meta.height];
  };

  it("are made once an SVG is attached: a thumbnail and a larger view, sized by its shape, never by the size it gives", async () => {
    const [logo] = await attach([svgFile('width="24" height="12"')]);
    await thumbnailsSettled();
    expect(await exists(viewKeyOf(logo!.storageKey))).toBe(true);
    const row = await rowOf(logo!.id);
    expect(thumbHashFromBase64(row.thumbhash!)).not.toBeNull();
    // A 24px logo shows as large as the view: a vector has no pixels of its own to keep to
    expect([row.width, row.height]).toEqual([SVG_VIEW_MAX_PX, SVG_VIEW_MAX_PX / 2]);
    const thumb = await call(`/api/attachments/${logo!.id}/thumb`, { cookie: robin.cookie });
    expect(thumb.headers.get("content-type")).toBe("image/webp");
    expect(thumb.headers.get("content-disposition")).toBe("inline; filename*=UTF-8''logo.webp");
    expect(await sizeOf(thumb)).toEqual(["webp", THUMB_MAX_PX, THUMB_MAX_PX / 2]);
  });

  it("show in the SVG's place when it is opened, sandboxed as every file is; Download gives the SVG as a file", async () => {
    const [plan] = await attach([svgFile('width="210mm" height="297mm" viewBox="0 0 210 297"', "floor plan.svg")]);
    await thumbnailsSettled();
    const shown = await call(`/api/attachments/${plan!.id}/file`, { cookie: robin.cookie });
    expect(shown.headers.get("content-type")).toBe("image/webp");
    expect(shown.headers.get("content-disposition")).toBe("inline; filename*=UTF-8''floor%20plan.webp");
    expect(shown.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'; frame-ancestors 'none'");
    expect(shown.headers.get("x-content-type-options")).toBe("nosniff");
    expect(shown.headers.get("cache-control")).toBe("private, no-store");
    expect(await sizeOf(shown)).toEqual(["webp", 1448, SVG_VIEW_MAX_PX]);
    const download = await call(`/api/attachments/${plan!.id}/file?download`, { cookie: robin.cookie });
    expect(download.headers.get("content-type")).toBe("application/octet-stream");
    expect(download.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''floor%20plan.svg");
    expect(await download.text()).toBe(source('width="210mm" height="297mm" viewBox="0 0 210 297"'));
    expect((await call(`/api/attachments/${plan!.id}/file`, { cookie: other.cookie })).ok).toBe(false);
  });

  it("are waited for by a request that comes before they are made, since no original can stand in", async () => {
    const [logo] = await attach([svgFile('viewBox="0 0 300 100"')]);
    await thumbnailsSettled();
    await rm(join(env.UPLOAD_DIR, thumbKeyOf(logo!.storageKey)));
    await rm(join(env.UPLOAD_DIR, viewKeyOf(logo!.storageKey)));
    // Both answer with the drawing, made while they wait, never with the SVG
    const [thumb, shown] = await Promise.all([call(`/api/attachments/${logo!.id}/thumb`, { cookie: robin.cookie }), call(`/api/attachments/${logo!.id}/file`, { cookie: robin.cookie })]);
    expect(await sizeOf(thumb)).toEqual(["webp", THUMB_MAX_PX, 342]);
    expect(await sizeOf(shown)).toEqual(["webp", SVG_VIEW_MAX_PX, 683]);
  });

  it("come with an Item whose cover is the SVG", async () => {
    const [logo] = await attach([svgFile('width="40" height="20"', "brand.svg")]);
    await thumbnailsSettled();
    expect((await call(`/api/items/${itemId}`, { method: "PATCH", cookie: robin.cookie, json: { cover: { attachmentId: logo!.id } } })).status).toBe(200);
    const item = (await (await call(`/api/items/${itemId}`, { cookie: robin.cookie })).json()) as { cover: unknown; coverPreview: unknown };
    expect(item.cover).toEqual({ attachmentId: logo!.id });
    expect(item.coverPreview).toMatchObject({ attachmentId: logo!.id, width: SVG_VIEW_MAX_PX, height: SVG_VIEW_MAX_PX / 2 });
    expect((await call(`/api/items/${itemId}`, { method: "PATCH", cookie: robin.cookie, json: { cover: null } })).status).toBe(200);
  });

  it("are made by the backfill for an SVG that has none, named so though its type wasn't given, and removed with the file", async () => {
    const [logo] = await attach([svgFile('width="10" height="10"', "mark.svg", "")]);
    await thumbnailsSettled();
    // No image type: the backfill finds it by its name
    expect((await rowOf(logo!.id)).mime).not.toMatch(/^image\//);
    // As an SVG attached before drawings, once 0046 cleared its mark
    await rm(join(env.UPLOAD_DIR, thumbKeyOf(logo!.storageKey)));
    await rm(join(env.UPLOAD_DIR, viewKeyOf(logo!.storageKey)));
    await db.update(attachments).set({ thumbhash: null, focus: null, width: null, height: null }).where(eq(attachments.id, logo!.id));
    expect(await queueMissingPreviews()).toBe(1);
    await thumbnailsSettled();
    expect(await rowOf(logo!.id)).toMatchObject({ width: SVG_VIEW_MAX_PX, height: SVG_VIEW_MAX_PX });
    expect(await exists(viewKeyOf(logo!.storageKey))).toBe(true);
    expect((await call(`/api/attachments/${logo!.id}`, { method: "DELETE", cookie: robin.cookie })).status).toBe(204);
    await vi.waitFor(async () => {
      for (const key of [logo!.storageKey, thumbKeyOf(logo!.storageKey), viewKeyOf(logo!.storageKey)]) expect(await exists(key)).toBe(false);
    }, { timeout: 10_000 });
  });

  it("leave an SVG that can't be drawn a file, never served as itself and never tried again", async () => {
    const [empty] = await attach([svgFile('width="0" height="0"', "empty.svg")]);
    await thumbnailsSettled();
    expect((await rowOf(empty!.id)).thumbhash).toBe("");
    for (const path of ["file", "thumb"]) {
      const res = await call(`/api/attachments/${empty!.id}/${path}`, { cookie: robin.cookie });
      expect(res.headers.get("content-type")).toBe("application/octet-stream");
      expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
    }
    await thumbnailsSettled();
    expect(await queueMissingPreviews()).toBe(0);
    // It would draw an empty strip: as a cover it shows none
    expect((await call(`/api/items/${itemId}`, { method: "PATCH", cookie: robin.cookie, json: { cover: { attachmentId: empty!.id } } })).status).toBe(200);
    expect((await (await call(`/api/items/${itemId}`, { cookie: robin.cookie })).json()) as { cover: unknown }).toMatchObject({ cover: null });
    expect((await call(`/api/items/${itemId}`, { method: "PATCH", cookie: robin.cookie, json: { cover: null } })).status).toBe(200);
  });
});
