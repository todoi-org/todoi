// The daily usage watch (shared/accountLimits.ts): once a UTC day, what each account holds (Projects, Items, attachment
// bytes) is written to account_usage, flagged when it is near a limit (80% or more) or grew by more than 20% of a limit
// since the account's previous row. The operator console lists the latest day's flagged accounts (routes/admin.ts), and
// the operators (ADMIN_EMAILS) get one short email of the accounts newly flagged that day, none when there are none. Rows are
// kept 90 days. The job (jobKinds.ts › "usage-watch") runs hourly and does the day's work once: an account gets its row
// on the first run of the day; one made that day waits for the next, so later runs find nothing to do.
import { sql } from "drizzle-orm";

import { ACCOUNT_LIMITS } from "../../shared/accountLimits";
import { deploymentOf } from "../../shared/deployment";
import { UPLOAD_LIMITS } from "../../shared/uploads";
import { db } from "../db";
import { accountUsage } from "../db/schema";
import { sendEmail, usageDigestEmail, type FlaggedAccountLine } from "../email";
import { env } from "../env";

export const USAGE_FLAGS = ["projects-near-limit", "items-near-limit", "storage-near-limit", "projects-growth", "items-growth", "storage-growth"] as const;
export type UsageFlag = (typeof USAGE_FLAGS)[number];
/** At or above this share of a limit, an account is near it. */
export const NEAR_LIMIT = 0.8;
/** Grown by more than this share of a limit since the previous row. */
export const GROWTH = 0.2;
export const USAGE_RETENTION_DAYS = 90;

export interface UsageNumbers {
  projects: number;
  items: number;
  attachmentBytes: number;
}
/** The three limits an account's numbers are held against: Projects, Items and the attachment quota. */
export const usageLimits = (): UsageNumbers => ({ projects: ACCOUNT_LIMITS.account.projects, items: ACCOUNT_LIMITS.account.items, attachmentBytes: UPLOAD_LIMITS.account.quotaBytes });
const KINDS = [["projects", "projects"], ["items", "items"], ["attachmentBytes", "storage"]] as const;

/** Why the watch flags these numbers, against the limits and the previous row's numbers (none: no growth flags). */
export function usageFlags(now: UsageNumbers, previous: UsageNumbers | null): UsageFlag[] {
  const limits = usageLimits();
  const near = KINDS.filter(([k]) => now[k] >= NEAR_LIMIT * limits[k]).map(([, name]) => `${name}-near-limit` as const);
  const grew = previous ? KINDS.filter(([k]) => now[k] - previous[k] > GROWTH * limits[k]).map(([, name]) => `${name}-growth` as const) : [];
  return [...near, ...grew];
}

/** The flags that are news today: growth always (it is today's), nearness when the previous row didn't have it. */
export const newFlags = (flags: readonly string[], previous: readonly string[] | null) => flags.filter((f) => f.endsWith("-growth") || !previous?.includes(f));

/** The UTC day of `now`, "2026-12-17". */
export const usageDay = (now: Date) => now.toISOString().slice(0, 10);

/**
 * Write today's row for every registered account made before today that has none yet, and queue the digest of those
 * newly flagged (`queueDigest`: the job's enqueue, so the email retries on its own). Returns what it wrote.
 */
export async function recordDailyUsage(now: Date, queueDigest: (day: string, accounts: string[]) => Promise<unknown>): Promise<{ day: string; recorded: number; flagged: number; newlyFlagged: string[] }> {
  const day = usageDay(now);
  // The counts are the caps' own SQL functions (todoi_account_* in drizzle/), so the watch and the refusals never disagree.
  const { rows } = await db.execute<{ id: string; projects: number; items: number; bytes: string; prev_projects: number | null; prev_items: number | null; prev_bytes: string | null; prev_flags: string[] | null }>(sql`
    select u.id, todoi_account_projects(u.id) as projects, todoi_account_items(u.id) as items,
      coalesce((select sum(a.size + coalesce(a.derived_bytes, 0)) from attachments a where a.uploaded_by = u.id), 0) as bytes,
      p.projects as prev_projects, p.items as prev_items, p.attachment_bytes as prev_bytes, p.flags as prev_flags
    from users u
    left join lateral (select * from account_usage x where x.user_id = u.id and x.day < ${day}::date order by x.day desc limit 1) p on true
    where not u.is_anonymous and u.created_at < ${day}::date
      and not exists (select 1 from account_usage t where t.user_id = u.id and t.day = ${day}::date)`);
  const values = rows.map((r) => {
    const numbers = { projects: Number(r.projects), items: Number(r.items), attachmentBytes: Number(r.bytes) };
    const previous = r.prev_projects === null ? null : { projects: Number(r.prev_projects), items: Number(r.prev_items), attachmentBytes: Number(r.prev_bytes) };
    const flags = usageFlags(numbers, previous);
    return { row: { userId: r.id, day, ...numbers, flags }, news: newFlags(flags, previous ? (r.prev_flags ?? []) : null) };
  });
  const written = new Set<string>();
  for (let i = 0; i < values.length; i += 1000) {
    const batch = values.slice(i, i + 1000).map((v) => v.row);
    for (const { userId } of await db.insert(accountUsage).values(batch).onConflictDoNothing().returning({ userId: accountUsage.userId })) written.add(userId);
  }
  const newlyFlagged = values.filter((v) => v.news.length && written.has(v.row.userId)).map((v) => v.row.userId);
  if (newlyFlagged.length) await queueDigest(day, newlyFlagged);
  await db.execute(sql`delete from ${accountUsage} where ${accountUsage.day} < ${day}::date - ${USAGE_RETENTION_DAYS}::integer`);
  return { day, recorded: written.size, flagged: values.filter((v) => v.row.flags.length && written.has(v.row.userId)).length, newlyFlagged };
}

/** One flagged account as the console and the digest show it: who, the numbers against the limits, and why. */
export interface FlaggedAccount extends UsageNumbers {
  userId: string;
  name: string;
  email: string;
  day: string;
  flags: string[];
  limits: UsageNumbers;
  /** The previous row's numbers, when there is one */
  previous: UsageNumbers | null;
}

/** The flagged accounts of `day` (default: the latest day the watch wrote), most flags first; `only` narrows to some accounts. */
export async function flaggedAccounts(opts: { day?: string; only?: string[] } = {}): Promise<{ day: string | null; accounts: FlaggedAccount[] }> {
  const day = opts.day ?? (await db.execute<{ day: string | null }>(sql`select max(day)::text as day from account_usage`)).rows[0]?.day ?? null;
  if (!day || (opts.only && !opts.only.length)) return { day, accounts: [] };
  const { rows } = await db.execute<{ user_id: string; name: string; email: string; projects: number; items: number; attachment_bytes: string; flags: string[]; prev_projects: number | null; prev_items: number | null; prev_bytes: string | null }>(sql`
    select a.user_id, u.name, u.email, a.projects, a.items, a.attachment_bytes, a.flags,
      p.projects as prev_projects, p.items as prev_items, p.attachment_bytes as prev_bytes
    from account_usage a join users u on u.id = a.user_id
    left join lateral (select * from account_usage x where x.user_id = a.user_id and x.day < a.day order by x.day desc limit 1) p on true
    where a.day = ${day}::date and cardinality(a.flags) > 0 ${opts.only ? sql`and a.user_id in (${sql.join(opts.only.map((id) => sql`${id}`), sql`, `)})` : sql``}
    order by cardinality(a.flags) desc, a.items desc
    limit 200`);
  return {
    day,
    accounts: rows.map((r) => ({
      userId: r.user_id,
      name: r.name,
      email: r.email,
      day,
      projects: Number(r.projects),
      items: Number(r.items),
      attachmentBytes: Number(r.attachment_bytes),
      flags: r.flags,
      limits: usageLimits(),
      previous: r.prev_projects === null ? null : { projects: Number(r.prev_projects), items: Number(r.prev_items), attachmentBytes: Number(r.prev_bytes) },
    })),
  };
}

/** The digest email of the accounts newly flagged on `day`: sent to the operators (ADMIN_EMAILS); nothing when none is still flagged. */
export async function deliverUsageDigest(day: string, accountIds: string[]): Promise<boolean> {
  const { accounts } = await flaggedAccounts({ day, only: accountIds });
  if (!accounts.length) return false;
  const lines: FlaggedAccountLine[] = accounts.map((a) => ({ name: a.name, email: a.email, flags: a.flags, numbers: { projects: a.projects, items: a.items, attachmentBytes: a.attachmentBytes }, limits: a.limits, previous: a.previous }));
  const email = usageDigestEmail({ day, environment: deploymentOf(env.APP_URL), appUrl: env.APP_URL, accounts: lines });
  for (const to of env.ADMIN_EMAILS) await sendEmail({ ...email, to });
  return true;
}
