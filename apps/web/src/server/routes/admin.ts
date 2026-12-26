// The operator console's API, for confirmed accounts listed in ADMIN_EMAILS: an overview
// (accounts, content, the job queue, grouped errors), the account list, confirming an
// account's address by hand, the outbox of unsent emails, marking an error resolved and retrying a failed job,
// and the accounts the daily usage watch flagged. And /api/errors, where the browser
// reports what broke there.
// Suspending an account and lifting it (services/suspension.ts) sit at the end of the chain.
import { and, count, desc, eq, ilike, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";

import { viewerOf } from "../auth";
import { db } from "../db";
import { errorGroups, items, jobs, members, projects, sessions, users } from "../db/schema";
import { env } from "../env";
import { fail, validate } from "../errors";
import { emailTransport, writtenEmails } from "../email";
import { emailConfirmed } from "../services/confirmedEmail";
import { pagePathGroup, recordError } from "../services/errorTracking";
import { flaggedAccounts } from "../services/usageWatch";
import { acknowledgeR2Alert, pauseR2, r2Status, resumeR2 } from "../services/r2Watch";
import { liftSuspension, MAX_SUSPENSION_REASON, suspendAccount } from "../services/suspension";
import { nudge } from "../events";

const suspender = alias(users, "suspender");

/** Whether this person may open the operator console: a confirmed address listed in ADMIN_EMAILS. */
export async function isOperator(viewer: { userId: string; email: string; isAnonymous?: boolean } | null | undefined): Promise<boolean> {
  if (!viewer || viewer.isAnonymous || !env.ADMIN_EMAILS.includes(viewer.email.toLowerCase())) return false;
  return emailConfirmed(viewer.userId);
}

const operatorsOnly: MiddlewareHandler = async (c, next) => {
  if (!(await isOperator(viewerOf(c)))) return fail(c, 403, "This page is for Todoi's operators");
  await next();
};

const n = (v: unknown) => Number(v ?? 0);

export const adminRoute = new Hono()
  .use("*", operatorsOnly)
  .get("/overview", async (c) => {
    const week = sql`now() - interval '7 days'`;
    const [[acct], [content], jobStates, failedJobs, [overdueJobs], errors] = await Promise.all([
      db.select({ total: count(), guests: sql<number>`count(*) filter (where ${users.isAnonymous})`, verified: sql<number>`count(*) filter (where ${users.emailVerified})`, new7d: sql<number>`count(*) filter (where ${users.createdAt} > ${week})`, active7d: sql<number>`(select count(distinct ${sessions.userId}) from ${sessions} where ${sessions.updatedAt} > ${week})` }).from(users),
      db.select({ projects: sql<number>`(select count(*) from ${projects} where ${projects.deletedAt} is null)`, items: sql<number>`(select count(*) from ${items} where ${items.deletedAt} is null)` }).from(sql`(select 1) as one`),
      db.select({ state: jobs.state, n: count() }).from(jobs).groupBy(jobs.state),
      db.select({ id: jobs.id, kind: jobs.kind, attempts: jobs.attempts, lastError: jobs.lastError, finishedAt: jobs.finishedAt }).from(jobs).where(eq(jobs.state, "failed")).orderBy(desc(jobs.finishedAt)).limit(20),
      db.select({ n: count() }).from(jobs).where(and(eq(jobs.state, "queued"), lt(jobs.runAt, sql`now() - interval '5 minutes'`))),
      db.select().from(errorGroups).orderBy(sql`${errorGroups.resolvedAt} is not null`, desc(errorGroups.lastSeen)).limit(50),
    ]);
    const states = Object.fromEntries(jobStates.map((j) => [j.state, j.n]));
    return c.json({
      accounts: { total: n(acct?.total), registered: n(acct?.total) - n(acct?.guests), guests: n(acct?.guests), verified: n(acct?.verified), new7d: n(acct?.new7d), active7d: n(acct?.active7d) },
      content: { projects: n(content?.projects), items: n(content?.items) },
      jobs: { queued: n(states.queued), running: n(states.running), failed: n(states.failed), overdue: n(overdueJobs?.n), recentFailures: failedJobs.map((j) => ({ ...j, finishedAt: j.finishedAt?.toISOString() ?? null })) },
      errors: errors.map((e) => ({ ...e, firstSeen: e.firstSeen.toISOString(), lastSeen: e.lastSeen.toISOString(), resolvedAt: e.resolvedAt?.toISOString() ?? null })),
    });
  })
  // `suspended`: only suspended accounts, most recently suspended first.
  .get("/accounts", validate("query", z.object({ q: z.string().max(200).optional(), suspended: z.enum(["true"]).optional() })), async (c) => {
    const q = c.req.valid("query").q?.trim();
    const suspended = !!c.req.valid("query").suspended;
    const rows = await db
      .select({ id: users.id, name: users.name, email: users.email, guest: users.isAnonymous, verified: users.emailVerified, createdAt: users.createdAt, projects: sql<number>`(select count(*) from ${members} where ${members.userId} = ${users.id})`, lastSeen: sql<string | null>`(select max(${sessions.updatedAt}) from ${sessions} where ${sessions.userId} = ${users.id})`, suspendedAt: users.suspendedAt, suspendedReason: users.suspendedReason, suspendedBy: suspender.email })
      .from(users)
      .leftJoin(suspender, eq(suspender.id, users.suspendedBy))
      .where(and(q ? or(ilike(users.email, `%${q}%`), ilike(users.name, `%${q}%`)) : eq(users.isAnonymous, false), suspended ? isNotNull(users.suspendedAt) : undefined))
      .orderBy(suspended ? desc(users.suspendedAt) : desc(users.createdAt))
      .limit(50);
    return c.json({ accounts: rows.map((r) => ({ ...r, projects: n(r.projects), createdAt: r.createdAt.toISOString(), lastSeen: r.lastSeen ? new Date(r.lastSeen).toISOString() : null, suspendedAt: r.suspendedAt?.toISOString() ?? null })) });
  })
  .post("/errors/:fingerprint/resolve", validate("param", z.object({ fingerprint: z.string().regex(/^[0-9a-f]{32}$/) })), async (c) => {
    const [row] = await db.update(errorGroups).set({ resolvedAt: new Date() }).where(and(eq(errorGroups.fingerprint, c.req.valid("param").fingerprint), isNull(errorGroups.resolvedAt))).returning({ fingerprint: errorGroups.fingerprint });
    return row ? c.body(null, 204) : fail(c, 404, "That error is already resolved or gone");
  })
  // The outbox: while this server doesn't send (no mail service set up, or development without EMAIL_SEND), an operator
  // passes a tester their link by hand. `reason` says why nothing is sent.
  .get("/emails", async (c) => {
    const mail = emailTransport(env);
    return c.json(mail.sending ? { ...mail, emails: [] } : { ...mail, emails: await writtenEmails(env.EMAIL_DIR, env.APP_URL) });
  })
  // While email can't be delivered (no mail service set up yet), an operator who knows the person vouches for
  // the address instead of a confirmation link: what waits for a confirmed address (inviting, joining by address) unlocks.
  .post("/accounts/:id/confirm-email", validate("param", z.object({ id: z.string().min(1).max(64) })), async (c) => {
    const [row] = await db.update(users).set({ emailVerified: true, updatedAt: new Date() }).where(and(eq(users.id, c.req.valid("param").id), eq(users.isAnonymous, false), eq(users.emailVerified, false))).returning({ email: users.email });
    if (!row) return fail(c, 404, "That account is already confirmed, or is a guest workspace");
    console.log(JSON.stringify({ level: "info", at: new Date().toISOString(), event: "email-confirmed-by-operator", operator: viewerOf(c).userId, user: c.req.valid("param").id }));
    return c.body(null, 204);
  })
  .post("/jobs/:id/retry", validate("param", z.object({ id: z.string().min(1).max(64) })), async (c) => {
    const [row] = await db.update(jobs).set({ state: "queued", attempts: 0, runAt: new Date(), finishedAt: null, lastError: null }).where(and(eq(jobs.id, c.req.valid("param").id), eq(jobs.state, "failed"))).returning({ id: jobs.id });
    return row ? c.body(null, 204) : fail(c, 404, "That job isn't waiting for a retry");
  })
  // The daily usage watch (services/usageWatch.ts): the accounts it flagged on the latest day it ran, with their
  // numbers against the limits and the day before's.
  .get("/usage", async (c) => c.json(await flaggedAccounts()))
  // Cloudflare R2 against this server's share of the free allowance (services/r2Watch.ts); null when it isn't set up.
  .get("/r2", async (c) => c.json({ r2: env.r2 ? await r2Status(env.r2) : null }))
  // Hold every metered request, or let them go again within the limits after looking at what stopped them.
  .post("/r2/pause", validate("json", z.object({ paused: z.boolean() })), async (c) => {
    if (!env.r2) return fail(c, 404, "Cloudflare R2 isn't set up on this server");
    const { paused } = c.req.valid("json");
    await (paused ? pauseR2(env.r2.R2_BUCKET, "operator") : resumeR2(env.r2.R2_BUCKET));
    console.log(JSON.stringify({ level: "info", at: new Date().toISOString(), event: paused ? "r2-paused-by-operator" : "r2-resumed-by-operator", operator: viewerOf(c).userId }));
    return c.body(null, 204);
  })
  .post("/r2/alerts/acknowledge", validate("json", z.object({ id: z.string().min(1).max(300) })), async (c) => {
    if (!env.r2 || !(await acknowledgeR2Alert(env.r2.R2_BUCKET, c.req.valid("json").id))) return fail(c, 404, "That alert is already acknowledged");
    return c.body(null, 204);
  })
  // Suspend an account while looking into abuse (services/suspension.ts): its sessions end, its open tabs are nudged
  // so their next request shows the suspended page. Not an operator's own account or another operator's.
  .post("/accounts/:id/suspension", validate("param", z.object({ id: z.string().min(1).max(64) })), validate("json", z.object({ reason: z.string().trim().min(1, "Write why, for the other operators").max(MAX_SUSPENSION_REASON, `Keep the reason under ${MAX_SUSPENSION_REASON} characters`) })), async (c) => {
    const { id } = c.req.valid("param");
    const { reason } = c.req.valid("json");
    const operator = viewerOf(c).userId;
    if (id === operator) return fail(c, 400, "You can't suspend your own account");
    const [target] = await db.select({ email: users.email }).from(users).where(eq(users.id, id));
    if (target && env.ADMIN_EMAILS.includes(target.email.toLowerCase())) return fail(c, 400, "Operators can't be suspended. Take the address out of ADMIN_EMAILS first");
    const row = await suspendAccount(id, operator, reason);
    if (!row) return fail(c, 404, "That account is gone, already suspended, or a guest workspace");
    nudge([id]);
    console.log(JSON.stringify({ level: "info", at: new Date().toISOString(), event: "account-suspended-by-operator", operator, user: id, reason }));
    return c.body(null, 204);
  })
  .delete("/accounts/:id/suspension", validate("param", z.object({ id: z.string().min(1).max(64) })), async (c) => {
    const { id } = c.req.valid("param");
    if (!(await liftSuspension(id))) return fail(c, 404, "That account isn't suspended");
    console.log(JSON.stringify({ level: "info", at: new Date().toISOString(), event: "account-suspension-lifted-by-operator", operator: viewerOf(c).userId, user: id }));
    return c.body(null, 204);
  });

/** POST /api/errors — what broke in the browser: grouped with the server's (no request body or page content is kept). */
export const clientErrorsRoute = new Hono().post(
  "/",
  // Every field is capped by the schema (the body was already parsed by the access check).
  validate("json", z.object({ kind: z.string().max(80).default("Error"), message: z.string().min(1).max(500), stack: z.string().max(4000).optional(), path: z.string().max(300) })),
  async (c) => {
    const e = c.req.valid("json");
    const v = viewerOf(c);
    // Ids in the page path would split one problem into many.
    const where = pagePathGroup(e.path);
    await recordError({ source: "client", kind: e.kind, message: e.message, where, userId: v.userId, stack: e.stack });
    return c.body(null, 204);
  },
);
