// Every kind of background job and every schedule, in one place. Started by src/server/index.ts.
import { deliverDiskAlert, watchDisk, type DiskSpace } from "./diskGuard";
import { env } from "./env";
import { defineJob, enqueue, every, pruneJobs, startWorker } from "./jobs";
import { purgeEndedSessions, purgeExpiredVerifications } from "./services/authRetention";
import { pruneErrorGroups } from "./services/errorTracking";
import { compactTextUsage } from "./services/accountLimits";
import { purgeIdleGuests } from "./services/guests";
import { purgeOldInviteEmails } from "./services/inviteEmails";
import { purgeTrash } from "./services/lifecycle";
import { measureDerivedBytes, queueMissingPreviews } from "./services/thumbnails";
import { deliverR2Alerts, watchR2, WATCH_EVERY_MS } from "./services/r2Watch";
import { drainUploadCleanup } from "./services/uploadCleanup";
import { deliverUsageDigest, recordDailyUsage } from "./services/usageWatch";
import { pruneOperationReceipts } from "./sync";
import { pruneFeed } from "./services/feed";

const MINUTE = 60_000;

/** The daily usage watch's email of the accounts newly flagged on `day` (services/usageWatch.ts). Retried while the mail service refuses. */
export const enqueueUsageDigest = (day: string, accounts: string[]) => enqueue("usage-digest", { day, accounts }, { key: `usage-digest:${day}` });

export function defineJobs() {
  defineJob("trash-purge", {
    // A flood of guest workspaces takes a while to delete.
    timeoutMs: 30 * MINUTE,
    run: async () => {
      const gone = await purgeTrash();
      if (gone.items || gone.projects || gone.lists) console.log(JSON.stringify({ level: "info", msg: "trash purged", ...gone }));
      const guests = await purgeIdleGuests();
      if (guests.removed || guests.kept) console.log(JSON.stringify({ level: "info", msg: "idle guest workspaces purged", ...guests }));
      const sessionRecords = await purgeEndedSessions();
      const verificationRows = await purgeExpiredVerifications();
      if (sessionRecords.deleted || sessionRecords.anonymised || verificationRows) console.log(JSON.stringify({ level: "info", msg: "ended sessions and expired verifications purged", ...sessionRecords, verifications: verificationRows }));
      const inviteEmailRows = await purgeOldInviteEmails();
      if (inviteEmailRows) console.log(JSON.stringify({ level: "info", msg: "old invite email records purged", rows: inviteEmailRows }));
      await pruneJobs();
      await pruneErrorGroups();
    },
  });
  // Hourly; the day's rows are written by its first run (services/usageWatch.ts), so later ones find nothing to do.
  defineJob("usage-watch", {
    timeoutMs: 30 * MINUTE,
    run: async () => {
      const done = await recordDailyUsage(new Date(), enqueueUsageDigest);
      if (done.recorded) console.log(JSON.stringify({ level: "info", msg: "daily usage recorded", day: done.day, recorded: done.recorded, flagged: done.flagged, newlyFlagged: done.newlyFlagged.length }));
    },
  });
  defineJob<{ day: string; accounts: string[] }>("usage-digest", { maxAttempts: 8, run: async ({ day, accounts }) => void (await deliverUsageDigest(day, accounts)) });
  // Cloudflare R2's usage against this server's share, and the emails about it (services/r2Watch.ts).
  defineJob("r2-watch", { run: async () => void (env.r2 && (await watchR2(env.r2))) });
  defineJob("r2-alerts", { maxAttempts: 8, run: async () => void (env.r2 && (await deliverR2Alerts(env.r2))) });
  defineJob("upload-cleanup", { run: async () => void (await drainUploadCleanup()) });
  defineJob("receipts-prune", { run: async () => void (await pruneOperationReceipts()) });
  defineJob("text-usage-fold", { run: compactTextUsage });
  // The disk's free space, and one email a day while it is short (diskGuard.ts).
  defineJob("disk-watch", { run: watchDisk });
  defineJob<DiskSpace & { day: string }>("disk-alert", { maxAttempts: 8, run: deliverDiskAlert });
  defineJob("feed-prune", { run: async () => void (await pruneFeed()) });
  // Images still without a preview (services/thumbnails.ts): those from before previews, made a batch at a time.
  defineJob("image-previews", {
    run: async () => {
      // Rows from before derived files counted toward the quota : what theirs take, read from disk
      const measured = await measureDerivedBytes();
      if (measured) console.log(JSON.stringify({ level: "info", msg: "derived file sizes measured", measured }));
      const queued = await queueMissingPreviews();
      if (queued) console.log(JSON.stringify({ level: "info", msg: "image previews queued", queued }));
    },
  });
}

/** Register the kinds, make sure every schedule exists, start this process's worker. Returns stop(). */
export async function startJobs(): Promise<() => void> {
  defineJobs();
  await Promise.all([every("upload-cleanup", MINUTE), every("receipts-prune", 10 * MINUTE), every("text-usage-fold", 10 * MINUTE), ...(env.DISK_GUARD ? [every("disk-watch", 10 * MINUTE)] : []), every("feed-prune", 10 * MINUTE), every("image-previews", 30 * MINUTE), every("trash-purge", 6 * 60 * MINUTE), every("usage-watch", 60 * MINUTE), ...(env.r2 ? [every("r2-watch", WATCH_EVERY_MS)] : [])]);
  return startWorker();
}
