import { and, eq, inArray, sql } from "drizzle-orm";

import { db, outsideTransaction } from "../db";
import { uploadCleanup } from "../db/schema";
import { removeUpload } from "./uploads";

/** Files removed at a time, and how long they are leased to whoever removes them. */
const BATCH = 20, LEASE_SECONDS = 300, MOST = 100;

/**
 * Remove files whose rows are gone, from a durable queue. A batch is leased in one short statement and removed with no
 * transaction open, since removing can mean a request to R2: a process that dies in between leaves the lease to run
 * out, and removing twice is harmless. Several processes can drain at once. Returns how many files went.
 */
export async function drainUploadCleanup() {
  return outsideTransaction(async () => {
    let removed = 0;
    try {
      for (let taken = 0; taken < MOST; ) {
        const leased = await db
          .update(uploadCleanup)
          // Whole milliseconds, as a Date holds them: the lease is compared below
          .set({ nextAttemptAt: sql`date_trunc('milliseconds', now()) + ${LEASE_SECONDS} * interval '1 second'` })
          .where(inArray(uploadCleanup.storageKey, sql`(select storage_key from upload_cleanup where next_attempt_at <= now() order by next_attempt_at limit ${BATCH} for update skip locked)`))
          .returning();
        if (!leased.length) break;
        taken += leased.length;
        for (const entry of leased) {
          try {
            await removeUpload(entry.storageKey);
          } catch (error) {
            const attempts = entry.attempts + 1;
            const delay = Math.min(3600, 60 * 2 ** Math.min(attempts, 6));
            await db.update(uploadCleanup).set({ attempts, nextAttemptAt: sql`now() + ${delay} * interval '1 second'` }).where(eq(uploadCleanup.storageKey, entry.storageKey));
            console.warn("Attachment cleanup will retry", entry.storageKey, error);
            continue;
          }
          // Only while the lease is still ours: a slower process may have run past it.
          await db.delete(uploadCleanup).where(and(eq(uploadCleanup.storageKey, entry.storageKey), eq(uploadCleanup.nextAttemptAt, entry.nextAttemptAt)));
          removed++;
        }
      }
    } catch (error) {
      // Cleanup failure must not turn a committed deletion into an apparent failed request.
      console.error("Attachment cleanup queue could not be drained", error);
    }
    return removed;
  });
}
