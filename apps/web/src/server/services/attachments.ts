// Storing attachments: validate everything first, then write the bytes and record every row in one transaction,
// so a batch either attaches all its files or none and leaves no orphan bytes behind. The limits are the uploader's
// (shared/uploads.ts: a guest workspace or an account); the quota is checked again under a lock.
import type { AccountTier } from "../../shared/enums";
import { inArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { blockedAttachmentName as blockedAsNamed, blockedMessage, executableBytes, MAX_FILES_PER_UPLOAD, quotaMessage, showsAsImage, safeAttachmentName as safeName, tooLargeMessage, UPLOAD_LIMITS } from "../../shared/uploads";
import { afterCommit, afterRollback, db, outsideTransaction, type Tx } from "../db";
import { attachments, items, uploadCleanup } from "../db/schema";
import { logActivity, quote } from "./activity";
import { takeItems } from "./lifecycle";
import { guestsFull, lockQuota, uploaderLimits, usedBytes } from "./quota";
import { reservedDerivedBytes, thumbnailSoon } from "./thumbnails";
import { drainUploadCleanup } from "./uploadCleanup";
import { saveUpload } from "./uploads";

export { blockedAsNamed, lockQuota, safeName, uploaderLimits, usedBytes };

/** A batch the API refuses as a whole; nothing was stored. */
export class UploadRejected extends Error {
  constructor(message: string, readonly status: 400 | 403 | 413 | 415) {
    super(message);
  }
}

/** What storing these bytes counts toward the quota: the file, and what is reserved for the images made from it (reservedDerivedBytes). */
export const countedBytes = (bytes: Uint8Array) => bytes.byteLength + reservedDerivedBytes(bytes);

export interface NewAttachment {
  itemId: string;
  name: string;
  bytes: Uint8Array;
  mime: string | null;
}

/**
 * Write the bytes, then the rows in one transaction that checks the uploader's quota again under a lock (two
 * uploads at once can't both squeeze in). `inTx` runs in that transaction with the rows made. Throws UploadRejected over
 * quota or for an app, installer or script (callers say so per file first); nothing is kept then.
 */
export async function saveAttachments<T>(uploader: { userId: string; tier: AccountTier }, entries: NewAttachment[], inTx: (tx: Tx, made: Array<typeof attachments.$inferSelect>) => Promise<T>): Promise<T> {
  const blocked = entries.find((e) => blockedAsNamed(e.name) || executableBytes(e.bytes));
  if (blocked) throw new UploadRejected(blockedMessage(blocked.name), 415);
  const quota = UPLOAD_LIMITS[uploader.tier].quotaBytes;
  const total = entries.reduce((n, e) => n + countedBytes(e.bytes), 0);
  // Lease the keys on the cleanup queue first: if the process dies between writing bytes and
  // committing their rows, the queue removes the bytes once the lease expires.
  const keys = entries.map(() => nanoid());
  await outsideTransaction(async () => db.insert(uploadCleanup).values(keys.map((storageKey) => ({ storageKey, nextAttemptAt: sql`now() + interval '1 hour'` }))));
  const release = () => outsideTransaction(async () => {
    await db.update(uploadCleanup).set({ nextAttemptAt: sql`now()` }).where(inArray(uploadCleanup.storageKey, keys)).catch(() => undefined);
    await drainUploadCleanup();
  });
  try {
    for (const [i, e] of entries.entries()) await saveUpload(e.bytes, keys[i]);
    const saved = await db.transaction(async (tx) => {
      // The Items before their files and before the quota: API v1's upload holds its Item when it comes here (itemFiles.ts)
      await takeItems(tx, inArray(items.id, entries.map((e) => e.itemId)));
      await lockQuota(tx, uploader.userId);
      if ((await usedBytes(tx, uploader.userId)) + total > quota) throw new UploadRejected(quotaMessage(uploader.tier), 403);
      const full = await guestsFull(tx, uploader.userId, total, { lock: true });
      if (full) throw new UploadRejected(full, 403);
      const made = await tx
        .insert(attachments)
        .values(
          entries.map((e, i) => ({
            id: nanoid(),
            itemId: e.itemId,
            name: safeName(e.name),
            size: e.bytes.byteLength,
            mime: e.mime,
            storageKey: keys[i]!,
            uploadedBy: uploader.userId,
            // Counted until its images are made (thumbnails.ts), so a flood of uploads can't outrun the quota
            derivedBytes: reservedDerivedBytes(e.bytes),
          })),
        )
        .returning();
      await tx.delete(uploadCleanup).where(inArray(uploadCleanup.storageKey, keys));
      return inTx(tx, made);
    });
    afterRollback(release);
    // The images' thumbnails and previews (an SVG's drawing), once their rows are in (services/thumbnails.ts); the response doesn't wait for them.
    const images = keys.filter((_, i) => showsAsImage(entries[i]!.bytes));
    if (images.length) await afterCommit(async () => thumbnailSoon(images, { uploader: uploader.userId }));
    return saved;
  } catch (error) {
    // Nothing was committed: end the lease now so the written bytes go immediately.
    await release();
    throw error;
  }
}

export async function storeAttachments(item: { id: string; projectId: string | null; title: string }, files: File[], uploader: { userId: string }) {
  if (!files.length) throw new UploadRejected("No files", 400);
  if (files.length > MAX_FILES_PER_UPLOAD) throw new UploadRejected(`Upload at most ${MAX_FILES_PER_UPLOAD} files at a time`, 413);
  // By name before reading any bytes; saveAttachments looks at the bytes too.
  const named = files.find((f) => blockedAsNamed(f.name));
  if (named) throw new UploadRejected(blockedMessage(named.name), 415);
  const { tier, limits } = await uploaderLimits(db, uploader.userId);
  const tooLarge = files.find((f) => f.size > limits.maxFileBytes);
  if (tooLarge) throw new UploadRejected(tooLargeMessage(tooLarge.name, tier), 413);
  const entries = await Promise.all(files.map(async (f) => ({ itemId: item.id, name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), mime: f.type || null })));
  // Checked again under a lock; this early check avoids writing bytes that cannot be kept.
  const total = entries.reduce((n, e) => n + countedBytes(e.bytes), 0);
  if ((await usedBytes(db, uploader.userId)) + total > limits.quotaBytes) throw new UploadRejected(quotaMessage(tier), 403);
  const full = await guestsFull(db, uploader.userId, total);
  if (full) throw new UploadRejected(full, 403);
  return saveAttachments({ userId: uploader.userId, tier }, entries, async (tx, made) => {
    await logActivity(tx, { projectId: item.projectId, actorId: uploader.userId, type: "item", text: `attached ${made.length === 1 ? quote(made[0]!.name) : `${made.length} files`} to ${quote(item.title)}`, itemId: item.id });
    return made;
  });
}
