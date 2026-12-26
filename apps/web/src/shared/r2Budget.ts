// What Todoi may use of Cloudflare R2.
// R2 has no hard spending cap, so the paid allowance is $0 and each server stops itself inside its own share of the
// free allowance. Pure: the guard (server/services/r2Guard.ts) applies these numbers, the watch and the console show them.

export type R2Class = "A" | "B";
export type R2Meter = "storage" | "classA" | "classB";
export interface R2Numbers {
  bytes: number;
  a: number;
  b: number;
}
export interface R2Share extends R2Numbers {
  /** Most attempts in any rolling 15 minutes */
  burstA: number;
  burstB: number;
}

/** Free each billing period, for the whole Cloudflare account (R2 Standard) */
export const R2_FREE: R2Numbers = { bytes: 10e9, a: 1_000_000, b: 10_000_000 };
/** Each server's share: 80% and 5%. The other 15% stays unused, for reporting delays, stray calls and recovery. */
export const R2_SHARES: Record<"staging" | "production", R2Share> = {
  staging: { bytes: 0.5e9, a: 50_000, b: 500_000, burstA: 100, burstB: 1_000 },
  production: { bytes: 8e9, a: 800_000, b: 8_000_000, burstA: 1_000, burstB: 10_000 },
};
export const R2_WARN = 0.7;
export const R2_STOP = 0.85;
export const BURST_MINUTES = 15;
/**
 * What everyone without a confirmed account may use together: guest workspaces, accounts whose email address
 * isn't confirmed, and visitors. Anyone can make those by the thousand, so they get a part of a server's space and monthly
 * requests, and a burst window of their own: used up, only they wait, and the window clears by itself.
 */
export const GUEST_SHARE = 0.2;
export const GUEST_BURST = 0.5;
/** Of the space there is before uploads stop for everyone */
export const guestBytes = (share: R2Share) => Math.floor(share.bytes * R2_STOP * GUEST_SHARE);

/** Dollars per GB-month and per million requests above the free allowance (the storage rate from 2027) */
const RATES = { storage: 0.0185, a: 4.5, b: 0.36 };

/** What Cloudflare would charge: each meter's excess rounded up to a whole billing unit, as Cloudflare does. */
export function estimateBill(used: { gbMonths: number; a: number; b: number }): number {
  // A hair of tolerance: 10.000000001 GB-months from adding floats isn't an eleventh.
  const units = (n: number, free: number, unit: number) => Math.max(0, Math.ceil((n - free) / unit - 1e-9));
  return units(used.gbMonths, R2_FREE.bytes / 1e9, 1) * RATES.storage + units(used.a, R2_FREE.a, 1e6) * RATES.a + units(used.b, R2_FREE.b, 1e6) * RATES.b;
}

const DAY = 86_400_000;
export const dayOf = (at: Date) => at.toISOString().slice(0, 10);
export interface R2Period {
  /** "2026-12-22", UTC, which also names the period */
  start: string;
  /** The first day of the next one */
  end: string;
  days: number;
  /** Days begun so far, today included */
  elapsed: number;
}

/** The billing period `now` falls in, for a cycle that renews on `billingDay` (1 to 28) of each month, UTC. */
export function periodOf(now: Date, billingDay: number): R2Period {
  const month = now.getUTCMonth() - (now.getUTCDate() < billingDay ? 1 : 0);
  const start = Date.UTC(now.getUTCFullYear(), month, billingDay), end = Date.UTC(now.getUTCFullYear(), month + 1, billingDay);
  return { start: dayOf(new Date(start)), end: dayOf(new Date(end)), days: Math.round((end - start) / DAY), elapsed: Math.floor((now.getTime() - start) / DAY) + 1 };
}

/** Where a count ends up at the recent daily rate. */
export const forecast = (used: number, perDay: number, period: R2Period) => Math.round(used + perDay * (period.days - period.elapsed));

/** GB-months: the average of daily peaks over the period, with a day that wrote nothing carrying the last peak on. */
export function gbMonths(peaks: ReadonlyArray<{ day: string; bytes: number }>, period: R2Period, current: number, projected = false): number {
  const byDay = new Map(peaks.map((p) => [p.day, p.bytes]));
  // What was stored when the period began: the newest peak before it.
  let last = peaks.filter((p) => p.day < period.start).sort((x, y) => (x.day < y.day ? 1 : -1))[0]?.bytes ?? 0;
  let sum = 0;
  for (let i = 0; i < period.elapsed; i++) {
    last = byDay.get(dayOf(new Date(Date.parse(period.start) + i * DAY))) ?? last;
    if (i === period.elapsed - 1) last = Math.max(last, current);
    sum += last;
  }
  if (projected) sum += current * (period.days - period.elapsed);
  return sum / period.days / 1e9;
}

const FREE_OPS = new Set(["DeleteObject", "DeleteObjects", "DeleteBucket", "AbortMultipartUpload"]);
const CLASS_B = new Set(["HeadBucket", "HeadObject", "GetObject", "UsageSummary", "GetBucketEncryption", "GetBucketLocation", "GetBucketCors", "GetBucketLifecycleConfiguration"]);
/** The class Cloudflare bills an operation as; one its price list doesn't name counts as the dearer A. */
export const classOf = (operation: string): R2Class | null => (FREE_OPS.has(operation) ? null : CLASS_B.has(operation) ? "B" : "A");
