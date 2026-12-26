// The last line against a disk filled on purpose or by accident (a full one stops the database, and Todoi for
// everyone). Limits per account hold what one account can store, but not how many accounts there are. While the disk
// has less than DISK_STOP free, new guest workspaces and large writes are refused; small edits, reading and deleting go
// on. Below DISK_WARN the operator is told by email, once a day. The API reads its own disk, which is the database's
// too while both run on one server; a database elsewhere needs its own watch.
import { statfs } from "node:fs/promises";
import type { MiddlewareHandler } from "hono";
import { sql } from "drizzle-orm";

import { deploymentOf } from "../shared/deployment";
import { db } from "./db";
import { jobs } from "./db/schema";
import { diskAlertEmail, sendEmail } from "./email";
import { env } from "./env";
import { fail } from "./errors";
import { enqueue } from "./jobs";

/** Shares of the disk that are free */
export const DISK_STOP = 0.1;
export const DISK_WARN = 0.2;
/** A request body past this is large: some fifteen pages of text */
export const LARGE_WRITE_BYTES = 32 * 1024;
const KEEP_MS = 10_000;

export type DiskSpace = { free: number; total: number };
export async function readDisk(): Promise<DiskSpace> {
  const s = await statfs("/");
  return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
}

/** `read` answers once per KEEP_MS; a disk that can't be read refuses nothing. */
export function diskGuard({ enabled = env.DISK_GUARD, read = readDisk, now = Date.now }: { enabled?: boolean; read?: () => Promise<DiskSpace>; now?: () => number } = {}): MiddlewareHandler {
  let at = -Infinity;
  let short: Promise<boolean> = Promise.resolve(false);
  const isShort = () => {
    if (now() - at >= KEEP_MS) {
      at = now();
      short = read().then((d) => d.free < DISK_STOP * d.total, () => false);
    }
    return short;
  };
  return async (c, next) => {
    if (!enabled || ["GET", "HEAD", "OPTIONS", "DELETE"].includes(c.req.method)) return next();
    const guest = c.req.path.endsWith("/auth/sign-in/anonymous");
    const length = c.req.header("content-length");
    // A body sent without its length could be any size.
    const large = length === undefined ? c.req.header("transfer-encoding") !== undefined : Number(length) > LARGE_WRITE_BYTES;
    if ((!guest && !large) || !(await isShort())) return next();
    c.header("Retry-After", "600");
    return fail(c, 503, guest ? "Todoi can't open new guest workspaces right now. Log in, or try again later." : "Todoi is short of space right now, so this is too large to save. Smaller changes still save. Try again later.");
  };
}

/** Queues one email a day while the disk is short. */
export async function watchDisk(): Promise<void> {
  const disk = await readDisk();
  if (disk.free >= DISK_WARN * disk.total) return;
  const day = new Date().toISOString().slice(0, 10);
  const key = `disk-alert:${day}`;
  // The key alone only holds while the job waits; a sent one is still on record.
  const { rows } = await db.execute(sql`select 1 from ${jobs} where ${jobs.key} = ${key} limit 1`);
  if (!rows.length) await enqueue("disk-alert", { ...disk, day }, { key });
}
export const deliverDiskAlert = async (d: DiskSpace & { day: string }): Promise<void> => {
  const email = diskAlertEmail({ ...d, stopped: d.free < DISK_STOP * d.total, stopAt: DISK_STOP, environment: deploymentOf(env.APP_URL), appUrl: env.APP_URL });
  for (const to of env.ADMIN_EMAILS) await sendEmail({ ...email, to });
};
