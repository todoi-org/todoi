// Operator suspension (services/suspension.ts): an operator suspends an account and lifts it; meanwhile the account's
// sessions are refused at once (the cookie cache too), and so are log-ins, API tokens and its calendar feed. A
// password reset sends nothing and answers the same. Others in its shared
// Projects carry on, and lifting the suspension lets the person log in again.
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, confirmEmail, emailsTo, signIn, signUp, type Person } from "../../../tests/integration/accounts";
import { ACCOUNT_SUSPENDED, SUSPENDED_MESSAGE } from "../../shared/accountLinks";
import { db } from "../db";
import { members, sessions, users } from "../db/schema";
import { env } from "../env";
import { currentFeed } from "./calendarFeed";

let operator: Person, otherOperator: Person, member: Person;
beforeAll(async () => {
  [operator, otherOperator, member] = await Promise.all([signUp("Operator"), signUp("Other operator"), signUp("Member")]);
  await confirmEmail(operator);
  env.ADMIN_EMAILS = [operator.email, otherOperator.email];
});

const suspend = (id: string, reason: unknown = "Sent spam invites", cookie = operator.cookie) => call(`/api/admin/accounts/${id}/suspension`, { cookie, json: { reason } });
const lift = (id: string, cookie = operator.cookie) => call(`/api/admin/accounts/${id}/suspension`, { cookie, method: "DELETE" });
async function refusedAsSuspended(res: Response) {
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ error: SUSPENDED_MESSAGE, code: "forbidden", fields: { account: ACCOUNT_SUSPENDED } });
}
async function token(person: Person): Promise<string> {
  const res = await call("/api/me/tokens", { cookie: person.cookie, json: { name: "Agent", access: "write" } });
  expect(res.status).toBe(201);
  return ((await res.json()) as { secret: string }).secret;
}

describe("suspending an account", () => {
  it("is for operators, needs a reason, and never reaches an operator's account or a guest workspace", async () => {
    const person = await signUp("Suspect");
    expect((await suspend(person.id, "Spam", member.cookie)).status).toBe(403);
    expect((await suspend(person.id, "  ")).status).toBe(400);
    expect((await suspend(person.id, "x".repeat(501))).status).toBe(400);
    const self = await suspend(operator.id);
    expect(self.status).toBe(400);
    expect((await self.json()).error).toBe("You can't suspend your own account");
    expect((await suspend(otherOperator.id)).status).toBe(400);
    const guestId = nanoid();
    await db.insert(users).values({ id: guestId, name: "Guest", email: `${guestId}@guest.test`, isAnonymous: true });
    expect((await suspend(guestId)).status).toBe(404);
    expect((await suspend("no-such-account")).status).toBe(404);
    expect((await lift(person.id)).status).toBe(404);
  });

  it("ends every session at once, the cookie cache's too, and lists the account as suspended", async () => {
    const person = await signUp("Spammer");
    const laptop = await signIn(person.email);
    expect((await call("/api/me", { cookie: person.cookie })).status).toBe(200);
    expect((await call("/api/me", { cookie: laptop })).status).toBe(200);

    expect((await suspend(person.id, "  Sent 300 invites to strangers  ")).status).toBe(204);
    expect(await db.select().from(sessions).where(eq(sessions.userId, person.id))).toEqual([]);
    // Both browsers still hold Better Auth's 60-second cookie cache: the next request is refused all the same.
    await refusedAsSuspended(await call("/api/me", { cookie: person.cookie }));
    await refusedAsSuspended(await call("/api/groups", { cookie: laptop }));
    await refusedAsSuspended(await call("/api/items", { cookie: laptop, json: { id: nanoid(), title: "One more" } }));
    // A second suspension doesn't replace the first one's reason.
    expect((await suspend(person.id, "Another reason")).status).toBe(404);

    const listed = await (await call("/api/admin/accounts?suspended=true", { cookie: operator.cookie })).json();
    expect(listed.accounts).toContainEqual(expect.objectContaining({ id: person.id, suspendedAt: expect.any(String), suspendedReason: "Sent 300 invites to strangers", suspendedBy: operator.email }));
    expect(listed.accounts.every((a: { suspendedAt: string | null }) => a.suspendedAt)).toBe(true);
    const found = await (await call(`/api/admin/accounts?q=${encodeURIComponent(member.email)}`, { cookie: operator.cookie })).json();
    expect(found.accounts).toEqual([expect.objectContaining({ id: member.id, suspendedAt: null, suspendedReason: null, suspendedBy: null })]);
  });

  it("refuses a log-in with the right password with its own message, without counting it as a failed attempt", async () => {
    const person = await signUp("Locked out");
    expect((await suspend(person.id)).status).toBe(204);
    // A wrong password says only that, so the answer doesn't tell an account's state to someone without it.
    const wrong = await call("/api/auth/sign-in/email", { json: { email: person.email, password: "not the password" } });
    expect(wrong.status).toBe(401);
    expect(JSON.stringify(await wrong.json())).not.toContain(ACCOUNT_SUSPENDED);
    // More refusals than the per-account limit (SIGN_IN_TRIES): none counts, so it never turns into "too many".
    for (let i = 0; i < 11; i++) {
      const res = await call("/api/auth/sign-in/email", { json: { email: person.email, password: "integration-password" } });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: ACCOUNT_SUSPENDED, message: SUSPENDED_MESSAGE });
      expect(res.headers.getSetCookie().some((c) => /session_token=[^;]/.test(c))).toBe(false);
    }
    expect(await db.select().from(sessions).where(eq(sessions.userId, person.id))).toEqual([]);

    expect((await lift(person.id)).status).toBe(204);
    const cookie = await signIn(person.email);
    expect((await call("/api/me", { cookie })).status).toBe(200);
    const [row] = await db.select({ at: users.suspendedAt, reason: users.suspendedReason, by: users.suspendedBy }).from(users).where(eq(users.id, person.id));
    expect(row).toEqual({ at: null, reason: null, by: null });
  });

  it("sends no reset email to a suspended account, and answers as for any other", async () => {
    const [person, control] = await Promise.all([signUp("Reset while suspended"), signUp("Reset control")]);
    expect((await suspend(person.id)).status).toBe(204);
    const ask = (email: string) => call("/api/auth/request-password-reset", { json: { email, redirectTo: "/reset" } });
    const [suspended, active] = await Promise.all([ask(person.email), ask(control.email)]);
    expect(suspended.status).toBe(active.status);
    expect(await suspended.json()).toEqual(await active.json());
    expect((await emailsTo(person.email)).filter((m) => m.subject === "Reset your Todoi password")).toEqual([]);
    expect((await emailsTo(control.email)).filter((m) => m.subject === "Reset your Todoi password")).toHaveLength(1);
  });

  it("sends no login link to a suspended account, and answers as for any other", async () => {
    const [person, control] = await Promise.all([signUp("Link while suspended"), signUp("Link control")]);
    expect((await suspend(person.id)).status).toBe(204);
    const ask = (email: string) => call("/api/auth/sign-in/magic-link", { json: { email } });
    const [suspended, active] = await Promise.all([ask(person.email), ask(control.email)]);
    expect(suspended.status).toBe(active.status);
    expect(await suspended.json()).toEqual(await active.json());
    expect((await emailsTo(person.email)).filter((m) => m.subject === "Your Todoi login link")).toEqual([]);
    expect((await emailsTo(control.email)).filter((m) => m.subject === "Your Todoi login link")).toHaveLength(1);
  });

  it("refuses the account's API tokens, and its calendar feed as an unknown link, until lifted", async () => {
    const person = await signUp("Script owner");
    const secret = await token(person);
    const feed = new URL((await currentFeed(person.id)).url);
    const bearer = { authorization: `Bearer ${secret}` };
    expect((await call("/api/v1/groups", { headers: bearer })).status).toBe(200);
    expect((await call(feed.pathname)).status).toBe(200);

    expect((await suspend(person.id)).status).toBe(204);
    await refusedAsSuspended(await call("/api/v1/groups", { headers: bearer }));
    const unknown = await call(`/api/feeds/calendar/${"x".repeat(43)}.ics`);
    const refused = await call(feed.pathname);
    expect(refused.status).toBe(404);
    expect({ ...(await refused.json()), requestId: "" }).toEqual({ ...(await unknown.json()), requestId: "" });

    expect((await lift(person.id)).status).toBe(204);
    expect((await call("/api/v1/groups", { headers: bearer })).status).toBe(200);
    expect((await call(feed.pathname)).status).toBe(200);
  });

  it("leaves shared Projects to the others, with the account still a member", async () => {
    const person = await signUp("Shared suspect");
    const groupId = nanoid(), projectId = nanoid();
    expect((await call("/api/groups", { cookie: member.cookie, json: { id: groupId, name: "Team", keyPrefix: "SUS" } })).status).toBe(201);
    const created = await call("/api/projects", { cookie: member.cookie, json: { id: projectId, groupId, name: "Shared", lists: [["To do"]] } });
    const listId = ((await created.json()) as { lists: Array<{ id: string }> }).lists[0]!.id;
    await db.insert(members).values({ projectId, userId: person.id, role: "editor" });
    expect((await suspend(person.id)).status).toBe(204);
    expect((await call(`/api/projects/${projectId}`, { cookie: member.cookie })).status).toBe(200);
    expect((await call("/api/items", { cookie: member.cookie, json: { id: nanoid(), title: "Still working", listId } })).status).toBe(201);
    expect(await db.select({ userId: members.userId }).from(members).where(eq(members.projectId, projectId))).toContainEqual({ userId: person.id });
  });
});
