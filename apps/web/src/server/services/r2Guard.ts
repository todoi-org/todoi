// The spending guard in front of Cloudflare R2, which has no hard cap of its own: every attempt is counted in Postgres
// before it is sent, and refused when it would pass this server's share of the free allowance (shared/r2Budget.ts).
// r2Uploads.ts is the only route to R2 and asks here first, retries included, so a loop stops at the limit and not at
// the invoice. A count is never given back: an attempt whose answer was lost may have been billed.
//
// What stops when:
// - Uploads: at 85% of the Class A or storage share, and while Cloudflare's own count is older than a day.
// - Background reads (previews, exports): at 85% of the Class B share, and on that same missing count.
// - What people open: only at the full Class B share, or when the whole account is 85% through its free allowance.
// - Any class past its 15-minute burst limit: held until an operator resumes it, since only a loop gets there.
// - Guests, unconfirmed accounts and visitors: at their own part of it all (GUEST_SHARE, GUEST_BURST), so that no number
//   of them can stop anyone else. Their burst window clears by itself and nobody is told.
// Deleting is free at Cloudflare and always goes through.
import { and, eq, gt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { BURST_MINUTES, dayOf, GUEST_BURST, GUEST_SHARE, periodOf, R2_FREE, R2_SHARES, R2_STOP, type R2Class, type R2Share } from "../../shared/r2Budget";
import { r2Alerts, r2Guard, r2Minutes, r2Objects, r2StorageDays, r2Usage } from "../db/schema";
import { env } from "../env";
import { ApiFailure } from "../errors";
import { GUESTS_FULL } from "../../shared/uploads";
import { storageAudience, storagePurpose, type StoragePurpose } from "./storagePurpose";

/** The guard held a request back: nothing was sent to R2. */
export class StorageRefused extends ApiFailure {
  constructor(message: string, public readonly reason: string) {
    super(503, message);
  }
}
const UPLOADS_PAUSED = "Uploads are paused right now. Everything else still saves. Try again later.";
const READS_PAUSED = "Files can't be opened right now, but nothing is lost. Try again later.";

export interface R2Budgeting {
  /** Count one attempt, or throw StorageRefused. `put`: what it stores. */
  reserve(cls: R2Class, put?: { key: string; bytes: number }): Promise<void>;
  /** A confirmed deletion: its bytes no longer count. */
  released(key: string): Promise<void>;
}

/** Cloudflare's own count is too old to go on with new uploads after this long. */
export const CHECK_STALE_MS = 24 * 3_600_000;
/** A copy leaves this part of the burst window to everyone else. */
const COPY_BURST = 0.8;

// Its own small pool: a request that already holds a connection for its transaction must never wait for another from
// the same pool, and a count must stay when that transaction rolls back.
let connection: ReturnType<typeof connect> | undefined;
function connect() {
  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 2, allowExitOnIdle: true });
  // An idle connection the server closed is replaced on the next use.
  pool.on("error", (error) => console.warn("R2 guard connection lost", error.message));
  return drizzle(pool);
}
export const guardDb = () => (connection ??= connect());

interface Options {
  bucket: string;
  share: R2Share;
  billingDay: number;
  now?: () => Date;
  /** Called once a new alert is committed, to email it at once (r2Watch.ts) */
  onAlert?: () => Promise<unknown>;
  sleep?: (ms: number) => Promise<unknown>;
}
type Verdict = { ok: true } | { ok: false; reason: string; alert?: { id: string; message: string; severity?: "warning" }; wait?: boolean };

export function r2Budgeting({ bucket, share, billingDay, now = () => new Date(), onAlert, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: Options): R2Budgeting {
  async function attempt(cls: R2Class, purpose: StoragePurpose, guest: boolean, put?: { key: string; bytes: number }): Promise<Verdict> {
    return guardDb().transaction(async (tx) => {
      await tx.insert(r2Guard).values({ bucket }).onConflictDoNothing();
      // Everyone queues here, so two requests can't both take the last one.
      const [guard] = await tx.select().from(r2Guard).where(eq(r2Guard.bucket, bucket)).for("update");
      const at = now(), period = periodOf(at, billingDay);
      // A new period starts its requests at zero; what is stored carries over.
      await tx.execute(sql`insert into ${r2Usage} (bucket, period, extra_bytes) values (${bucket}, ${period.start}, coalesce((select extra_bytes from ${r2Usage} where bucket = ${bucket} order by period desc limit 1), 0)) on conflict do nothing`);
      const [usage] = await tx.select().from(r2Usage).where(and(eq(r2Usage.bucket, bucket), eq(r2Usage.period, period.start)));
      const count = cls === "A" ? ("a" as const) : ("b" as const), guestCount = cls === "A" ? ("guestA" as const) : ("guestB" as const);

      const verdict = await (async (): Promise<Verdict> => {
        const no = (reason: string, alert?: { id: string; message: string; severity?: "warning" }): Verdict => ({ ok: false, reason, alert: alert && { ...alert, id: `${bucket}:${period.start}:${alert.id}` } });
        const held = cls === "A" ? guard!.pausedA : guard!.pausedB;
        if (held) return no(held);

        const account = guard!.account?.period === period.start ? guard!.account : null;
        const spent = account && (["a", "b"] as const).find((m) => account[m] >= R2_FREE[m] * R2_STOP);
        const full = account && Math.max(account.bytes / R2_FREE.bytes, account.gbMonths / (R2_FREE.bytes / 1e9)) >= R2_STOP;
        if (spent || full) return no("account", { id: "account:stopped", message: `The Cloudflare account has used 85% of its free R2 ${spent ? `Class ${spent.toUpperCase()} requests` : "storage"}. Every metered request from this server is stopped, downloads included.` });

        const used = usage![count] + (cls === "A" ? usage!.extraA : usage!.extraB);
        const write = cls === "A", limit = write ? share.a : share.b;
        const guestLimit = Math.floor(limit * GUEST_SHARE);
        if (guest && usage![guestCount] + 1 > guestLimit)
          return no("guests", { id: `guests:class${cls}`, severity: "warning", message: `Guests, unconfirmed accounts and visitors have used the ${guestLimit.toLocaleString("en-US")} Class ${cls} requests they share. Their ${write ? "uploads" : "downloads"} are paused until the next billing period. Everyone else's go on.` });
        // What people open may use the whole share; everything else leaves the last 15% to them.
        const most = !write && (purpose === "interactive" || purpose === "probe") ? limit : Math.floor(limit * R2_STOP);
        if (used + 1 > most) return no("share", { id: `class${cls}:${most === limit ? "spent" : "stopped"}`, message: `This server has used ${used.toLocaleString("en-US")} of its ${limit.toLocaleString("en-US")} Class ${cls} requests. ${write ? "Uploads are paused. Downloads still work." : most === limit ? "Downloads are paused too, until the next billing period." : "Previews and exports are paused. Downloads still work."}` });

        const checked = guard!.checkedAt && at.getTime() - guard!.checkedAt.getTime() < CHECK_STALE_MS;
        if (!checked && (write ? purpose !== "probe" : purpose === "background" || purpose === "copy"))
          return no("unchecked", { id: "check:stopped", message: `Cloudflare's own R2 count hasn't been read for a day${guard!.checkError ? ` (${guard!.checkError})` : ""}. Uploads and background work are paused. Downloads still work.` });

        // Whole minutes, so the window is never shorter than 15.
        const [recent] = await tx.select({ n: sql<string>`coalesce(sum(${r2Minutes[count]}), 0)`, guests: sql<string>`coalesce(sum(${r2Minutes[guestCount]}), 0)` }).from(r2Minutes).where(and(eq(r2Minutes.bucket, bucket), gt(r2Minutes.minute, new Date(at.getTime() - (BURST_MINUTES + 1) * 60_000))));
        const burst = cls === "A" ? share.burstA : share.burstB, ofGuests = Number(recent!.guests), inWindow = Number(recent!.n) - ofGuests;
        if (guest) {
          if (ofGuests + 1 > Math.floor(burst * GUEST_BURST)) return no("guests");
        } else if (purpose === "copy" && inWindow + 1 > burst * COPY_BURST) return { ok: false, reason: "burst", wait: true };
        if (!guest && inWindow + 1 > burst) return no("burst", { id: `class${cls}:burst:${at.toISOString()}`, message: `More than ${burst.toLocaleString("en-US")} Class ${cls} requests in 15 minutes, which looks like a loop. ${write ? "Uploads are" : "Downloads are"} paused until an operator resumes them.` });

        if (put) {
          const { rows } = await tx.execute<{ total: string; was: string }>(sql`select coalesce(sum(bytes), 0) as total, coalesce(sum(bytes) filter (where key = ${put.key}), 0) as was from ${r2Objects} where bucket = ${bucket}`);
          const total = Number(rows[0]!.total) + usage!.extraBytes, after = total + Math.max(0, put.bytes - Number(rows[0]!.was));
          if (after > share.bytes * R2_STOP) return no("storage", { id: "storage:stopped", message: `This server stores ${(total / 1e6).toFixed(0)} MB of its ${(share.bytes / 1e6).toFixed(0)} MB on R2. Uploads are paused at 85%. Downloads still work.` });
          await tx.insert(r2Objects).values({ bucket, ...put }).onConflictDoUpdate({ target: [r2Objects.bucket, r2Objects.key], set: { bytes: sql`greatest(${r2Objects.bytes}, excluded.bytes)` } });
          await tx.insert(r2StorageDays).values({ bucket, day: dayOf(at), bytes: after }).onConflictDoUpdate({ target: [r2StorageDays.bucket, r2StorageDays.day], set: { bytes: sql`greatest(${r2StorageDays.bytes}, excluded.bytes)` } });
        }

        return { ok: true };
      })();

      if (!verdict.ok) return verdict;
      await tx.update(r2Usage).set({ [count]: sql`${r2Usage[count]} + 1`, ...(guest ? { [guestCount]: sql`${r2Usage[guestCount]} + 1` } : {}) }).where(and(eq(r2Usage.bucket, bucket), eq(r2Usage.period, period.start)));
      await tx.insert(r2Minutes).values({ bucket, minute: new Date(Math.floor(at.getTime() / 60_000) * 60_000), [count]: 1, ...(guest ? { [guestCount]: 1 } : {}) }).onConflictDoUpdate({ target: [r2Minutes.bucket, r2Minutes.minute], set: { [count]: sql`${r2Minutes[count]} + 1`, ...(guest ? { [guestCount]: sql`${r2Minutes[guestCount]} + 1` } : {}) } });
      return verdict;
    });
  }

  /** Put a refusal down: a burst holds its class until resumed, and the owner hears of each stop once. */
  async function record(cls: R2Class, verdict: Extract<Verdict, { ok: false }>) {
    if (!verdict.alert) return;
    const { id, message, severity = "stopped" } = verdict.alert;
    const fresh = await guardDb().transaction(async (tx) => {
      if (verdict.reason === "burst") {
        const column = cls === "A" ? r2Guard.pausedA : r2Guard.pausedB;
        const held = await tx.update(r2Guard).set({ [cls === "A" ? "pausedA" : "pausedB"]: "burst", pausedAt: now() }).where(and(eq(r2Guard.bucket, bucket), sql`${column} is null`)).returning({ bucket: r2Guard.bucket });
        if (!held.length) return [];
      }
      return tx.insert(r2Alerts).values({ id, bucket, severity, message, createdAt: now() }).onConflictDoNothing().returning({ id: r2Alerts.id });
    });
    if (!fresh.length) return;
    console.error(JSON.stringify({ level: "error", msg: "R2 requests stopped", bucket, class: cls, reason: verdict.reason, detail: message }));
    // The stop holds whether or not the email leaves; the watch sends what is left.
    await onAlert?.().catch((error: unknown) => console.error("R2 alert could not be queued", error));
  }

  return {
    async reserve(cls, put) {
      const purpose = storagePurpose(), who = storageAudience();
      for (;;) {
        const verdict = await attempt(cls, purpose, who !== "account", put);
        if (verdict.ok) return;
        if (verdict.wait) {
          await sleep(15_000);
          continue;
        }
        await record(cls, verdict);
        throw new StorageRefused(cls === "B" ? READS_PAUSED : verdict.reason === "guests" && who !== "account" ? GUESTS_FULL[who] : UPLOADS_PAUSED, verdict.reason);
      }
    },
    async released(key) {
      await guardDb().delete(r2Objects).where(and(eq(r2Objects.bucket, bucket), eq(r2Objects.key, key)));
    },
  };
}

/** This server's guard, from its settings. */
export const configuredBudgeting = (r2: NonNullable<typeof env.r2>, onAlert?: () => Promise<unknown>) =>
  r2Budgeting({ bucket: r2.R2_BUCKET, share: R2_SHARES[r2.R2_SHARE], billingDay: r2.R2_BILLING_DAY, onAlert });
