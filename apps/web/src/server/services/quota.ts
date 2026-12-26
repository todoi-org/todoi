// The attachment quota: what a person's uploads take, the images made from them included, and how much more fits.
// Its own file so that both sides of it reach it: storing a file (attachments.ts) and making its images (thumbnails.ts),
// which attachments.ts queues.
import { eq, sql } from "drizzle-orm";

import { guestBytes, R2_SHARES } from "../../shared/r2Budget";
import { accountTier, type AccountTier } from "../../shared/enums";
import { GUESTS_FULL, UPLOAD_LIMITS, type UploadLimits } from "../../shared/uploads";
import { db, type Tx } from "../db";
import { attachments, users } from "../db/schema";
import { env } from "../env";
import { audienceOf, type StorageAudience } from "./storagePurpose";

/**
 * Attachment bytes stored as this person's uploads, with the images made from them (thumbnails.ts: what they take, or
 * what is reserved for them until they are made).
 */
export const usedBytes = async (tx: Tx | typeof db, userId: string) =>
  Number(
    (
      await tx.execute<{ n: string }>(
        sql`select coalesce(sum(${attachments.size} + coalesce(${attachments.derivedBytes}, 0)), 0) as n from ${attachments} where ${attachments.uploadedBy} = ${userId}`,
      )
    ).rows[0]?.n ?? 0,
  );

/** Hold this person's quota still until the transaction ends: two uploads (or a restore) at once can't both squeeze in. */
export const lockQuota = (tx: Tx, userId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"attachment-quota:" + userId}))`);

/** Whose part of the server's room this person's files take (storagePurpose.ts). */
export async function audienceOfUser(tx: Tx | typeof db, userId: string): Promise<StorageAudience> {
  const [u] = await tx.select({ isAnonymous: users.isAnonymous, emailVerified: users.emailVerified }).from(users).where(eq(users.id, userId));
  return audienceOf(u);
}

/** The room for files everyone without a confirmed account shares; the same on a server that keeps them on its disk. */
export const guestRoom = () => guestBytes(R2_SHARES[env.r2?.R2_SHARE ?? "production"]);
/** What of it is taken. Counted from the rows, so files leave it when a guest signs up or an address is confirmed. */
export const guestUsedBytes = async (tx: Pick<typeof db, "execute">) =>
  Number(
    (
      await tx.execute<{ n: string }>(sql`
        select coalesce(sum(f.size + coalesce(f.derived_bytes, 0)), 0) as n
        from attachments f
        join users u on u.id = f.uploaded_by where u.is_anonymous or not u.email_verified`)
    ).rows[0]?.n ?? 0,
  );
/**
 * Why `bytes` more from this person don't fit the part guests and unconfirmed accounts share; null when they do, or for
 * anyone else. With `lock` (in the transaction that adds the rows, after lockQuota), two at once can't both squeeze in.
 */
export async function guestsFull(tx: Tx | typeof db, userId: string, bytes: number, { lock = false } = {}): Promise<string | null> {
  const who = await audienceOfUser(tx, userId);
  if (who === "account") return null;
  if (lock) await tx.execute(sql`select pg_advisory_xact_lock(hashtext('guest-files'))`);
  return (await guestUsedBytes(tx)) + bytes > guestRoom() ? GUESTS_FULL[who] : null;
}

/** Whose limits an upload by this person has: their workspace kind. */
export async function uploaderLimits(tx: Tx | typeof db, userId: string): Promise<{ tier: AccountTier; limits: UploadLimits }> {
  const [u] = await tx.select({ isAnonymous: users.isAnonymous }).from(users).where(eq(users.id, userId));
  // A person who is gone uploads nothing more than a guest could.
  const tier = u ? accountTier(u) : "guest";
  return { tier, limits: UPLOAD_LIMITS[tier] };
}

/**
 * The most the images made from an upload (thumbnails.ts) may take without taking its uploader past their quota: what
 * its row counts for them already (derived_bytes: what was reserved, or what they took before, for ones made again)
 * and whatever the quota has free besides: never less than the former, so a full quota still lets them take what it
 * counts for them.
 * Null when no row names an uploader (removed meanwhile, or one that names none): no quota to keep.
 */
export async function derivedRoom(storageKey: string): Promise<number | null> {
  const { rows } = await db.execute<{ uploader: string | null; counted: number | null }>(
    sql`select ${attachments.uploadedBy} as uploader, ${attachments.derivedBytes} as counted from ${attachments} where ${attachments.storageKey} = ${storageKey}`,
  );
  let room: number | null = null;
  // One row as a rule; with more, the tightest
  for (const { uploader, counted } of rows) {
    if (!uploader) continue;
    const { limits } = await uploaderLimits(db, uploader);
    const free = Math.max(0, limits.quotaBytes - (await usedBytes(db, uploader)));
    room = Math.min(room ?? Infinity, Number(counted ?? 0) + free);
  }
  return room;
}
