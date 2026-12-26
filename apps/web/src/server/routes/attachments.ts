// Attachments: files on an item; the bytes go through services/uploads. Spec: DESIGN.md › Attachments.
import { asc, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

import { blockedRenameMessage, formatLimit, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_NAME_LENGTH, MAX_UPLOAD_REQUEST_BYTES, svgImage } from "../../shared/uploads";
import { workspaceAccess } from "../access";
import { viaV1 } from "../apiV1";
import { attachItemFile, uploadInput, selectCover, setItemCover } from "../services/itemFiles";
import { viewerOf } from "../auth";
import { afterCommit, db } from "../db";
import { attachments, items } from "../db/schema";
import { createHash } from "node:crypto";

import { attachmentHeaders, unchangedThumbnail } from "../services/attachmentResponse";
import { blockedAsNamed, safeName, storeAttachments, UploadRejected } from "../services/attachments";
import { itemOf, takeItems } from "../services/lifecycle";
import { isStoredSvg, storedThumbnail, storedView, thumbnailFirst, thumbnailSoon } from "../services/thumbnails";
import { openUpload } from "../services/uploads";
import { drainUploadCleanup } from "../services/uploadCleanup";
import { fail, validate } from "../errors";

const idParam = validate("param", z.object({ id: z.string().min(1).max(64) }));
/** Recheck workspace access once the guarded write has locked the Item. */
const accessOf = (c: Context) => () => workspaceAccess(c, async () => {});
/** A guarded attach answers 201, or 200 with X-Todoi-Replayed for a retry of a finished request. */
const attached = (c: Context, result: { replayed: boolean }) => {
  if (result.replayed) c.header("X-Todoi-Replayed", "true");
  return c.json(result, result.replayed ? 200 : 201);
};
/** A file's name for an image made from it (a thumbnail, an SVG's drawing): "logo.svg" → "logo.webp" */
const webpName = (name: string) => name.replace(/(\.[^.]*)?$/, ".webp");

export const itemAttachmentsRoute = new Hono()
  .post("/:id/cover", idParam, validate("json", selectCover), async (c) =>
    c.json(await setItemCover(c.req.valid("param").id, c.req.valid("json"), viewerOf(c).userId, accessOf(c))))
  .get("/:id/attachments", idParam, async (c) => {
    const rows = await db.select().from(attachments).where(eq(attachments.itemId, c.req.valid("param").id)).orderBy(asc(attachments.createdAt));
    return c.json(rows);
  })
  // multipart/form-data with one or more `files`; all are attached or none. The size bound (the largest file any
  // account allows) applies before the body is read, so an oversized request is never buffered; the uploader's own
  // limits apply once the files are known (services/attachments.ts).
  .post(
    "/:id/attachments",
    idParam,
    bodyLimit({ maxSize: MAX_UPLOAD_REQUEST_BYTES, onError: (c) => fail(c, 413, `Files larger than ${formatLimit(MAX_ATTACHMENT_BYTES)} can't be attached`) }),
    async (c) => {
      const { id } = c.req.valid("param");
      const viewer = viewerOf(c);
      const [item] = await db.select().from(items).where(eq(items.id, id));
      if (!item) return fail(c, 404, "Not found");
      const body = await c.req.parseBody({ all: true });
      try {
        if (viaV1(c)) return attached(c, await attachItemFile(id, uploadInput(body), viewer.userId, accessOf(c)));
        const raw = body["files"] ?? body["file"];
        const files = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((f): f is File => f instanceof File);
        return c.json(await storeAttachments(item, files, viewer), 201);
      } catch (error) {
        if (error instanceof UploadRejected) return fail(c, error.status, error.message);
        throw error;
      }
    },
  );

export const attachmentsRoute = new Hono()
  .get("/:id/file", idParam, async (c) => {
    const [row] = await db.select().from(attachments).where(eq(attachments.id, c.req.valid("param").id));
    if (!row) return fail(c, 404, "Not found");
    const file = await openUpload(row.storageKey);
    if (!file) return fail(c, 404, "File missing");
    const download = c.req.query("download") != null;
    // An SVG is never served as itself, which a browser opening it would run: shown (the Lightbox, Open), it is its
    // drawing (services/svgDrawing.ts), waited for when it isn't made yet. Downloaded, or with no drawing, it is the file.
    if (!download && row.thumbhash !== "" && svgImage(file.head)) {
      if (!(await storedThumbnail(row.storageKey))) await thumbnailFirst(row.storageKey, { withPreview: row.thumbhash === null, uploader: row.uploadedBy });
      const drawing = (await storedView(row.storageKey)) ?? (await storedThumbnail(row.storageKey));
      if (drawing) {
        await file.stream.cancel();
        return c.body(drawing as Uint8Array<ArrayBuffer>, 200, attachmentHeaders(drawing.subarray(0, 16), drawing.byteLength, webpName(row.name), false));
      }
    }
    return c.body(file.stream, 200, attachmentHeaders(file.head, file.size, row.name, download));
  })
  // The image's thumbnail (services/thumbnails.ts) under the same access as the file, for covers and attachment
  // tiles. Until it has one (an image from before thumbnails, or a file that can't have one) the file answers itself,
  // as /file does, and an image's thumbnail is queued: this request never waits for one to be made. An SVG has no
  // original that could stand in: the request waits for its drawing, made next of its uploader's (a moment; at most SVG_WAIT_MS).
  .get("/:id/thumb", idParam, async (c) => {
    const [row] = await db.select().from(attachments).where(eq(attachments.id, c.req.valid("param").id));
    if (!row) return fail(c, 404, "Not found");
    // Names the bytes (a replaced file gets a new key) without telling where they are stored.
    const etag = `"${createHash("sha256").update(row.storageKey).digest("base64url").slice(0, 22)}"`;
    const matches = !!c.req.header("if-none-match")?.split(/\s*,\s*/).includes(etag);
    // The browser's copy is still right: the access check above has passed again, and the row says the thumbnail is
    // made, so it isn't even read (on R2 each read is a billed request).
    if (matches && row.thumbhash && row.focus !== null) return c.body(null, 304, unchangedThumbnail(etag));
    let thumb = await storedThumbnail(row.storageKey);
    if (!thumb && row.thumbhash !== "" && (await isStoredSvg(row.storageKey))) {
      await thumbnailFirst(row.storageKey, { withPreview: row.thumbhash === null, uploader: row.uploadedBy });
      thumb = await storedThumbnail(row.storageKey);
    }
    // An image from before previews, or before a focus came with them: its preview is made from this thumbnail, in the background.
    if (thumb && (row.thumbhash === null || (row.thumbhash !== "" && row.focus === null))) thumbnailSoon([row.storageKey], { uploader: row.uploadedBy });
    if (thumb) {
      if (matches) return c.body(null, 304, unchangedThumbnail(etag));
      return c.body(thumb as Uint8Array<ArrayBuffer>, 200, attachmentHeaders(thumb.subarray(0, 16), thumb.byteLength, webpName(row.name), false, etag));
    }
    // A file found to have no image ("") isn't tried again: neither the backfill nor this request asks twice.
    if (row.thumbhash !== "") thumbnailSoon([row.storageKey], { withPreview: row.thumbhash === null, uploader: row.uploadedBy });
    const file = await openUpload(row.storageKey);
    if (!file) return fail(c, 404, "File missing");
    return c.body(file.stream, 200, attachmentHeaders(file.head, file.size, row.name, false));
  })
  .patch("/:id", idParam, validate("json", z.object({ name: z.string().trim().min(1).max(MAX_ATTACHMENT_NAME_LENGTH) })), async (c) => {
    const { name } = c.req.valid("json");
    // A file can't take an app's, installer's or script's name: it would open as one once downloaded.
    if (blockedAsNamed(name)) return fail(c, 422, blockedRenameMessage(name));
    const { id } = c.req.valid("param");
    const [row] = await db.transaction(async (tx) => {
      await takeItems(tx, itemOf(attachments, id));
      return tx.update(attachments).set({ name: safeName(name) }).where(eq(attachments.id, id)).returning();
    });
    return row ? c.json(row) : fail(c, 404, "Not found");
  })
  .delete("/:id", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const row = await db.transaction(async (tx) => {
      await takeItems(tx, itemOf(attachments, id));
      const [removed] = await tx.delete(attachments).where(eq(attachments.id, id)).returning();
      if (!removed) return;
      const [item] = await tx.select({ id: items.id, cover: items.cover }).from(items).where(eq(items.id, removed.itemId));
      if (item?.cover?.attachmentId === removed.id) await tx.update(items).set({ cover: null }).where(eq(items.id, item.id));
      return removed;
    });
    if (!row) return fail(c, 404, "Not found");
    await afterCommit(drainUploadCleanup);
    return c.body(null, 204);
  });
