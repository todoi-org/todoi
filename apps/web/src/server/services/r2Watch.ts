// The spending guard's other half (r2Guard.ts stops requests; this one looks ahead). Every 15 minutes: read what
// Cloudflare counted for the account and this bucket, hold it against our own count, project both to the end of the
// billing period, and email the owner at 70% and 85%. Runs whenever R2 is configured, also while uploads are still on
// disk: a leaked key costs money whether or not Todoi uses the bucket.
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";

import { BURST_MINUTES, classOf, dayOf, estimateBill, forecast, gbMonths, GUEST_SHARE, guestBytes, periodOf, R2_FREE, R2_SHARES, R2_STOP, R2_WARN, type R2Numbers, type R2Period } from "../../shared/r2Budget";
import { deploymentOf } from "../../shared/deployment";
import type { R2Settings } from "../config";
import { outsideTransaction } from "../db";
import { r2Alerts, r2Guard, r2Minutes, r2Objects, r2StorageDays, r2Usage } from "../db/schema";
import { r2AlertEmail, sendEmail } from "../email";
import { env } from "../env";
import { enqueue } from "../jobs";
import { guestUsedBytes } from "./quota";
import { CHECK_STALE_MS, guardDb } from "./r2Guard";

export const WATCH_EVERY_MS = 15 * 60_000;
/** A stop nobody acknowledged goes to the backup addresses after this long. */
const ESCALATE_MS = 15 * 60_000;
const DAY = 86_400_000;

/** Send what is waiting now; and look again when an unacknowledged stop is due for the backups. */
export function queueR2Alerts() {
  // The refused request's own transaction rolls back, and would take the email with it.
  return outsideTransaction(async () => {
    await enqueue("r2-alerts", {}, { key: "r2-alerts" });
    await enqueue("r2-alerts", {}, { key: `r2-alerts:later:${Math.floor(Date.now() / 60_000)}`, runAt: new Date(Date.now() + ESCALATE_MS + 5_000) });
  });
}

interface Reported {
  account: R2Numbers & { gbMonths: number };
  /** `bytes` is null when the answer says nothing about this bucket's storage */
  bucket: Omit<R2Numbers, "bytes"> & { bytes: number | null };
}
const QUERY = `query($account: String!, $since: Time!, $until: Time!) { viewer { accounts(filter: { accountTag: $account }) {
  operations: r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: $since, datetime_leq: $until }) { sum { requests } dimensions { bucketName actionType } }
  storage: r2StorageAdaptiveGroups(limit: 10000, filter: { datetime_geq: $since, datetime_leq: $until }) { max { payloadSize metadataSize } dimensions { bucketName date } }
} } }`;
interface Answer {
  errors?: Array<{ message: string }> | null;
  data?: { viewer: { accounts: Array<{ operations: Array<{ sum: { requests: number }; dimensions: { bucketName: string; actionType: string } }>; storage: Array<{ max: { payloadSize: number; metadataSize: number }; dimensions: { bucketName: string; date: string } }> }> } };
}

/** What Cloudflare counted this period, by its GraphQL analytics (which lag by some minutes). */
export async function cloudflareUsage(r2: Pick<R2Settings, "R2_BUCKET" | "R2_ENDPOINT" | "CLOUDFLARE_ANALYTICS_TOKEN">, period: R2Period, now: Date, send: typeof fetch = fetch): Promise<Reported> {
  const res = await send("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${r2.CLOUDFLARE_ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { account: new URL(r2.R2_ENDPOINT).hostname.split(".")[0], since: `${period.start}T00:00:00Z`, until: now.toISOString() } }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => null)) as Answer | null;
  const found = body?.data?.viewer.accounts[0];
  // An empty list is how a token without access to the account is answered: unknown, not zero.
  if (!res.ok || body?.errors?.length || !found) throw new Error(`Cloudflare's analytics answered ${res.status}: ${body?.errors?.[0]?.message ?? "no data for this account"}`);
  const account = { a: 0, b: 0 }, bucket = { a: 0, b: 0 };
  for (const { sum, dimensions } of found.operations) {
    const cls = classOf(dimensions.actionType);
    if (!cls) continue;
    const count = cls === "A" ? "a" : "b";
    account[count] += sum.requests;
    if (dimensions.bucketName === r2.R2_BUCKET) bucket[count] += sum.requests;
  }
  const days = new Map<string, number>(), ours = new Map<string, number>();
  for (const { max, dimensions } of found.storage) {
    const bytes = max.payloadSize + max.metadataSize;
    days.set(dimensions.date, (days.get(dimensions.date) ?? 0) + bytes);
    if (dimensions.bucketName === r2.R2_BUCKET) ours.set(dimensions.date, bytes);
  }
  // Only the newest day says what is stored now; a file deleted last week is gone.
  const latest = (m: Map<string, number>) => m.get([...m.keys()].sort().at(-1) ?? "") ?? 0;
  const bytes = latest(days);
  return { account: { ...account, bytes, gbMonths: gbMonths([...days].map(([day, b]) => ({ day, bytes: b })), period, bytes) }, bucket: { ...bucket, bytes: ours.size ? latest(ours) : null } };
}

/** Everything the console, the emails and the thresholds read, for this server's bucket. */
export async function r2Status(r2: R2Settings, now = new Date()) {
  const db = guardDb(), bucket = r2.R2_BUCKET, share = R2_SHARES[r2.R2_SHARE], period = periodOf(now, r2.R2_BILLING_DAY);
  const [[guard], [usage], [stored], peaks, [recent], alerts, guestsStore] = await Promise.all([
    db.select().from(r2Guard).where(eq(r2Guard.bucket, bucket)),
    db.select().from(r2Usage).where(and(eq(r2Usage.bucket, bucket), sql`${r2Usage.period} <= ${period.start}`)).orderBy(desc(r2Usage.period)).limit(1),
    db.select({ bytes: sql<string>`coalesce(sum(${r2Objects.bytes}), 0)`, files: sql<string>`count(*)` }).from(r2Objects).where(eq(r2Objects.bucket, bucket)),
    db.select({ day: r2StorageDays.day, bytes: r2StorageDays.bytes }).from(r2StorageDays).where(and(eq(r2StorageDays.bucket, bucket), gt(r2StorageDays.day, dayOf(new Date(now.getTime() - 70 * DAY))))),
    db.select({ a: sql<string>`coalesce(sum(${r2Minutes.a}), 0)`, b: sql<string>`coalesce(sum(${r2Minutes.b}), 0)`, first: sql<string | null>`min(${r2Minutes.minute})` }).from(r2Minutes).where(and(eq(r2Minutes.bucket, bucket), gt(r2Minutes.minute, new Date(now.getTime() - 7 * DAY)))),
    db.select().from(r2Alerts).where(eq(r2Alerts.bucket, bucket)).orderBy(desc(r2Alerts.createdAt)).limit(20),
    guestUsedBytes(db),
  ]);
  const current = usage?.period === period.start ? usage : null;
  const bytes = Number(stored!.bytes) + (usage?.extraBytes ?? 0);
  // The daily rate over the last week, or since the first request when that is newer (a day at least).
  const over = Math.max(1, recent!.first ? (now.getTime() - new Date(recent!.first).getTime()) / DAY : 1);
  const weekAgo = [...peaks].sort((x, y) => (x.day < y.day ? -1 : 1)).filter((p) => p.day <= dayOf(new Date(now.getTime() - 7 * DAY))).at(-1);
  const growth = weekAgo ? Math.max(0, (bytes - weekAgo.bytes) / 7) : 0;
  const meter = (used: number, limit: number, perDay: number) => ({ used, limit, projected: forecast(used, perDay, period), perDay: Math.round(perDay) });
  const meters = {
    storage: meter(bytes, share.bytes, growth),
    classA: meter((current?.a ?? 0) + (current?.extraA ?? 0), share.a, Number(recent!.a) / over),
    classB: meter((current?.b ?? 0) + (current?.extraB ?? 0), share.b, Number(recent!.b) / over),
  };
  const account = guard?.account?.period === period.start ? guard.account : null;
  const ahead = (used: number) => Math.round((used / period.elapsed) * period.days);
  const own = gbMonths(peaks, period, bytes);
  // The higher of the two counts: ours is ahead of Cloudflare's by its lag, Cloudflare's knows the other buckets.
  const most = { gbMonths: Math.max(own, account?.gbMonths ?? 0), a: Math.max(meters.classA.used, account?.a ?? 0), b: Math.max(meters.classB.used, account?.b ?? 0) };
  const end = { gbMonths: Math.max(gbMonths(peaks, period, meters.storage.projected, true), (account?.gbMonths ?? 0) + ((account?.bytes ?? 0) / 1e9 / period.days) * (period.days - period.elapsed)), a: Math.max(meters.classA.projected, ahead(account?.a ?? 0)), b: Math.max(meters.classB.projected, ahead(account?.b ?? 0)) };
  return {
    bucket, share: r2.R2_SHARE, active: env.STORAGE_DRIVER === "r2", files: Number(stored!.files), period, meters,
    /** What everyone without a confirmed account uses of the part they share (GUEST_SHARE) */
    guests: { storage: { used: guestsStore, limit: guestBytes(share) }, classA: { used: current?.guestA ?? 0, limit: Math.floor(share.a * GUEST_SHARE) }, classB: { used: current?.guestB ?? 0, limit: Math.floor(share.b * GUEST_SHARE) } },
    account: account && { bytes: account.bytes, a: account.a, b: account.b, gbMonths: account.gbMonths, projectedA: end.a, projectedB: end.b, projectedGbMonths: end.gbMonths },
    bill: { now: estimateBill(most), projected: estimateBill(end) },
    paused: { a: guard?.pausedA ?? null, b: guard?.pausedB ?? null, at: guard?.pausedAt?.toISOString() ?? null },
    check: { token: !!r2.CLOUDFLARE_ANALYTICS_TOKEN, at: guard?.checkedAt?.toISOString() ?? null, stale: !r2.CLOUDFLARE_ANALYTICS_TOKEN || !guard?.checkedAt || now.getTime() - guard.checkedAt.getTime() > CHECK_STALE_MS, error: guard?.checkError ?? null },
    alerts: alerts.map((a) => ({ id: a.id, severity: a.severity, message: a.message, at: a.createdAt.toISOString(), emailed: !!a.emailedAt, acknowledged: !!a.acknowledgedAt })),
  };
}
export type R2Status = Awaited<ReturnType<typeof r2Status>>;

const METER_NAMES = { storage: "Storage", classA: "Class A requests", classB: "Class B requests" } as const;
const show = (meter: keyof typeof METER_NAMES, n: number) => (meter === "storage" ? `${Math.round(n / 1e6).toLocaleString("en-US")} MB` : n.toLocaleString("en-US"));
const percent = (used: number, limit: number) => `${Math.round((used / limit) * 100)}%`;
/** "34,000 of 50,000 (68%), heading for 41,000 by the end of the period" */
export const meterLine = (meter: keyof typeof METER_NAMES, m: { used: number; limit: number; projected: number }) => `${show(meter, m.used)} of ${show(meter, m.limit)} (${percent(m.used, m.limit)}), heading for ${show(meter, m.projected)} by the end of the period`;

/** The warnings the numbers call for now. A forecast only warns: it stops nothing. */
export function warningsOf(s: R2Status): Array<{ id: string; severity: "warning" | "urgent" | "overage"; message: string }> {
  const found: ReturnType<typeof warningsOf> = [];
  const at = (id: string, name: string, used: number, projected: number, limit: number, line: string) => {
    const level = Math.max(used, projected) / limit;
    if (level < R2_WARN) return;
    const severity = level >= R2_STOP ? "urgent" : "warning";
    found.push({ id: `${id}:${severity}`, severity, message: `${name}: ${used / limit >= (severity === "urgent" ? R2_STOP : R2_WARN) ? "past" : "heading past"} ${severity === "urgent" ? "85%" : "70%"} of ${id.startsWith("account") ? "the free allowance" : "this server's share"}. ${line}.` });
  };
  for (const [meter, m] of Object.entries(s.meters) as Array<[keyof typeof METER_NAMES, R2Status["meters"]["storage"]]>) at(meter, METER_NAMES[meter], m.used, m.projected, m.limit, meterLine(meter, m));
  if (s.account) {
    at("account:classA", "Class A requests of the whole Cloudflare account", s.account.a, s.account.projectedA, R2_FREE.a, meterLine("classA", { used: s.account.a, projected: s.account.projectedA, limit: R2_FREE.a }));
    at("account:classB", "Class B requests of the whole Cloudflare account", s.account.b, s.account.projectedB, R2_FREE.b, meterLine("classB", { used: s.account.b, projected: s.account.projectedB, limit: R2_FREE.b }));
    at("account:storage", "Storage of the whole Cloudflare account", s.account.gbMonths, s.account.projectedGbMonths, R2_FREE.bytes / 1e9, `${s.account.gbMonths.toFixed(2)} GB-months so far, heading for ${s.account.projectedGbMonths.toFixed(2)} of 10`);
  }
  if (s.guests.storage.used >= R2_WARN * s.guests.storage.limit) found.push({ id: "guests:storage", severity: "warning", message: `Guests and unconfirmed accounts store ${show("storage", s.guests.storage.used)} of the ${show("storage", s.guests.storage.limit)} they share. Once it is full, their uploads pause; everyone else's go on.` });
  if (s.bill.now > 0) found.push({ id: "overage", severity: "overage", message: `The estimated R2 charge is already $${s.bill.now.toFixed(2)}. Every metered request from this server is paused until an operator resumes them.` });
  return found;
}

/** One round of the watch. */
export async function watchR2(r2: R2Settings, now = new Date(), send: typeof fetch = fetch): Promise<R2Status> {
  const db = guardDb(), bucket = r2.R2_BUCKET, period = periodOf(now, r2.R2_BILLING_DAY);
  await db.insert(r2Guard).values({ bucket }).onConflictDoNothing();
  if (r2.CLOUDFLARE_ANALYTICS_TOKEN) {
    try {
      const reported = await cloudflareUsage(r2, period, now, send);
      await db.transaction(async (tx) => {
        await tx.select().from(r2Guard).where(eq(r2Guard.bucket, bucket)).for("update");
        await tx.update(r2Guard).set({ account: { period: period.start, ...reported.account }, checkedAt: now, checkError: null }).where(eq(r2Guard.bucket, bucket));
        const [stored] = await tx.select({ bytes: sql<string>`coalesce(sum(${r2Objects.bytes}), 0)` }).from(r2Objects).where(eq(r2Objects.bucket, bucket));
        // No storage row yet, as just after a new period begins, is unknown: what was last seen still counts.
        const [last] = await tx.select({ extraBytes: r2Usage.extraBytes }).from(r2Usage).where(and(eq(r2Usage.bucket, bucket), sql`${r2Usage.period} <= ${period.start}`)).orderBy(desc(r2Usage.period)).limit(1);
        const extraBytes = reported.bucket.bytes === null ? (last?.extraBytes ?? 0) : Math.max(0, reported.bucket.bytes - Number(stored!.bytes));
        // Requests we never sent stay counted once seen, however far Cloudflare's count lags behind ours later.
        await tx.insert(r2Usage).values({ bucket, period: period.start, extraA: reported.bucket.a, extraB: reported.bucket.b, extraBytes }).onConflictDoUpdate({
          target: [r2Usage.bucket, r2Usage.period],
          set: { extraA: sql`greatest(${r2Usage.extraA}, ${reported.bucket.a} - ${r2Usage.a})`, extraB: sql`greatest(${r2Usage.extraB}, ${reported.bucket.b} - ${r2Usage.b})`, extraBytes },
        });
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(JSON.stringify({ level: "warn", msg: "Cloudflare's R2 usage couldn't be read", error: message }));
      await db.update(r2Guard).set({ checkError: message.slice(0, 300) }).where(eq(r2Guard.bucket, bucket));
    }
  }
  const before = await r2Status(r2, now);
  // Today's peak, on a day without an upload too.
  await db.insert(r2StorageDays).values({ bucket, day: dayOf(now), bytes: before.meters.storage.used }).onConflictDoUpdate({ target: [r2StorageDays.bucket, r2StorageDays.day], set: { bytes: sql`greatest(${r2StorageDays.bytes}, excluded.bytes)` } });
  await db.delete(r2Minutes).where(lt(r2Minutes.minute, new Date(now.getTime() - 8 * DAY)));
  const found = warningsOf(before).map((w) => ({ id: `${bucket}:${period.start}:${w.id}`, bucket, severity: w.severity, message: w.message, createdAt: now }));
  const fresh = found.length ? await db.insert(r2Alerts).values(found).onConflictDoNothing().returning({ severity: r2Alerts.severity }) : [];
  // Paused once per period: an operator who resumed after looking isn't overruled a quarter of an hour later.
  if (fresh.some((f) => f.severity === "overage")) await pauseR2(bucket, "overage", now);
  const [waiting] = await db.select({ n: sql<string>`count(*)` }).from(r2Alerts).where(and(eq(r2Alerts.bucket, bucket), isNull(r2Alerts.emailedAt)));
  if (Number(waiting!.n)) await queueR2Alerts();
  return r2Status(r2, now);
}

/** Hold every metered request, by hand or on an overage. */
export async function pauseR2(bucket: string, reason: "operator" | "overage", now = new Date()) {
  await guardDb().insert(r2Guard).values({ bucket, pausedA: reason, pausedB: reason, pausedAt: now }).onConflictDoUpdate({ target: r2Guard.bucket, set: { pausedA: reason, pausedB: reason, pausedAt: now } });
}
/** An operator looked: requests go again, within the limits, and what stopped them counts as seen. */
export async function resumeR2(bucket: string, now = new Date()) {
  await guardDb().transaction(async (tx) => {
    await tx.update(r2Guard).set({ pausedA: null, pausedB: null, pausedAt: null }).where(eq(r2Guard.bucket, bucket));
    // The window that tripped the pause would trip it again at once: the burst count starts over.
    await tx.delete(r2Minutes).where(and(eq(r2Minutes.bucket, bucket), gt(r2Minutes.minute, new Date(now.getTime() - (BURST_MINUTES + 1) * 60_000))));
    await tx.update(r2Alerts).set({ acknowledgedAt: now }).where(and(eq(r2Alerts.bucket, bucket), isNull(r2Alerts.acknowledgedAt)));
  });
}
export async function acknowledgeR2Alert(bucket: string, id: string, now = new Date()) {
  const rows = await guardDb().update(r2Alerts).set({ acknowledgedAt: now }).where(and(eq(r2Alerts.bucket, bucket), eq(r2Alerts.id, id), isNull(r2Alerts.acknowledgedAt))).returning({ id: r2Alerts.id });
  return rows.length > 0;
}

/** Email the alerts nobody was told of: the owner first, the backups too on an overage or a stop left unacknowledged. */
export async function deliverR2Alerts(r2: R2Settings, now = new Date()): Promise<number> {
  const db = guardDb(), [owner, ...backups] = env.R2_ALERT_EMAILS;
  if (!owner) {
    console.warn("R2 alerts have nobody to go to: set R2_ALERT_EMAILS");
    return 0;
  }
  const due = await db.select().from(r2Alerts).where(and(eq(r2Alerts.bucket, r2.R2_BUCKET), sql`(${r2Alerts.emailedAt} is null or (${r2Alerts.escalatedAt} is null and ${r2Alerts.acknowledgedAt} is null and ${r2Alerts.severity} = 'stopped' and ${r2Alerts.createdAt} < ${new Date(now.getTime() - ESCALATE_MS)}))`)).orderBy(r2Alerts.createdAt).limit(20);
  if (!due.length) return 0;
  const status = await r2Status(r2, now);
  let sent = 0;
  for (const alert of due) {
    const escalated = !!alert.emailedAt;
    const email = r2AlertEmail({
      severity: alert.severity, message: alert.message, at: alert.createdAt.toISOString(), bucket: alert.bucket, environment: deploymentOf(env.APP_URL), appUrl: env.APP_URL,
      meters: (Object.keys(METER_NAMES) as Array<keyof typeof METER_NAMES>).map((m) => [METER_NAMES[m], meterLine(m, status.meters[m])]),
      bill: status.bill, period: status.period, escalated,
      checked: status.check.at ? `Read ${status.check.at}${status.check.error ? `; the last try failed: ${status.check.error}` : ""}` : "Not read yet",
    });
    for (const to of escalated ? backups : alert.severity === "overage" ? [owner, ...backups] : [owner]) await sendEmail({ ...email, to });
    await db.update(r2Alerts).set(escalated ? { escalatedAt: now } : { emailedAt: now }).where(eq(r2Alerts.id, alert.id));
    sent++;
  }
  return sent;
}
