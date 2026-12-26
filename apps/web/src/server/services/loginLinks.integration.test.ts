import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it, vi } from "vitest";

import { call, confirmEmail, cookiesFrom, emailsTo, PASSWORD, signIn, signUp } from "../../../tests/integration/accounts";
import { ACCOUNT_SUSPENDED } from "../../shared/accountLinks";
import { db } from "../db";
import { apiTokens, passkeys, sessions, users } from "../db/schema";
import { env } from "../env";

/** Switched on, the next email fails the way an unreachable Resend does. */
const outage = vi.hoisted(() => ({ on: false }));
vi.mock("../email", async (importOriginal) => {
  const real = await importOriginal<typeof import("../email")>();
  return {
    ...real,
    sendEmail: async (email: Parameters<typeof real.sendEmail>[0]) => {
      if (outage.on) throw new real.EmailNotSent("the mail service didn't answer");
      return real.sendEmail(email);
    },
  };
});

const SUBJECT = "Your Todoi login link";
const ask = (email: string, callbackURL?: string) => call("/api/auth/sign-in/magic-link", { json: { email, ...(callbackURL ? { callbackURL } : {}) } });
const loginLinks = async (email: string) => (await emailsTo(email)).filter((m) => m.subject === SUBJECT);
/** What the /login-link page does with the token: verify without a callbackURL, so the answer is JSON (or a redirect when it fails). */
const spend = (token: string, cookie?: string) => call(`/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`, { cookie });
const tokenOf = (link: string) => new URL(link).searchParams.get("token")!;

describe("login links", () => {
  it("email an account a link to /login-link that logs in once, on any device", async () => {
    const person = await signUp("Link");
    await confirmEmail(person);
    expect((await ask(person.email.toUpperCase(), "/i/abc?m=x")).status).toBe(200);
    const [mail] = await loginLinks(person.email);
    expect(mail?.text).toContain(`Use this link to log in as ${person.email}. No password needed.`);
    expect(mail?.text).toContain("The link works once and expires in 15 minutes.");
    const link = new URL(mail!.link!);
    expect(`${link.origin}${link.pathname}`).toBe(`${env.APP_URL}/login-link`);
    expect(link.searchParams.get("next")).toBe("/i/abc?m=x");
    expect(mail!.html).toContain(`href="${mail!.link!.replaceAll("&", "&amp;")}"`);

    // Opened in a fresh browser: a session for the account, and the password still works afterwards.
    const res = await spend(tokenOf(mail!.link!));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { user: { email: string } }).user.email).toBe(person.email);
    const me = await call("/api/me", { cookie: cookiesFrom(res) });
    expect(((await me.json()) as { email: string }).email).toBe(person.email);
    await expect(signIn(person.email)).resolves.toContain("session_token");

    // Used once: a second open is refused, as Better Auth's redirect with the error code.
    const again = await spend(tokenOf(mail!.link!));
    expect(again.status).toBe(302);
    expect(new URL(again.headers.get("location")!).searchParams.get("error")).toBe("INVALID_TOKEN");
  });

  it("keep tokens out of the database and stop working after 15 minutes", async () => {
    const person = await signUp("Expiry");
    await ask(person.email);
    const token = tokenOf((await loginLinks(person.email))[0]!.link!);
    const rows = await db.$client.query<{ identifier: string; expires_at: Date }>("select identifier, expires_at from verifications where identifier like 'magic-link:%'");
    expect(rows.rows.some((r) => r.identifier.includes(token))).toBe(false);
    const row = rows.rows.at(-1)!;
    expect(row.expires_at.getTime() - Date.now()).toBeGreaterThan(14 * 60_000);
    expect(row.expires_at.getTime() - Date.now()).toBeLessThanOrEqual(15 * 60_000);
    await db.$client.query("update verifications set expires_at = now() - interval '1 second' where identifier = $1", [row.identifier]);
    expect((await spend(token)).status).toBe(302);
  });

  it("say why on the card when the mail service fails, instead of a bare server error", async () => {
    const person = await signUp("Outage");
    outage.on = true;
    try {
      const res = await ask(person.email);
      expect(res.status).toBe(502);
      expect(((await res.json()) as { message: string }).message).toBe("Couldn't send the login link: the mail service didn't answer. Try again, or log in with your password.");
    } finally {
      outage.on = false;
    }
  });

  it("send nothing to an address without an account, and answer the same", async () => {
    const nobody = `${nanoid(10).toLowerCase()}@example.test`;
    const res = await ask(nobody);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: true });
    expect(await emailsTo(nobody)).toEqual([]);
    expect((await db.select().from(users).where(eq(users.email, nobody))).length).toBe(0);
  });

  it("keep only in-app paths as the link's next", async () => {
    const person = await signUp("Next");
    await ask(person.email, "//evil.test/x");
    await ask(person.email, "https://evil.test/");
    for (const mail of await loginLinks(person.email)) expect(new URL(mail.link!).searchParams.get("next")).toBeNull();
  });

  it("move a guest's workspace into the account it logs in to", async () => {
    const guest = await call("/api/auth/sign-in/anonymous", { json: {} });
    const guestCookie = cookiesFrom(guest);
    const guestId = ((await guest.json()) as { user: { id: string } }).user.id;
    const person = await signUp("Guest later");
    await ask(person.email);
    const res = await spend(tokenOf((await loginLinks(person.email))[0]!.link!), guestCookie);
    expect(res.status).toBe(200);
    expect((await db.select().from(users).where(eq(users.id, guestId))).length).toBe(0);
  });

  it("confirm an unconfirmed address and drop every way in it had before: password, sessions, passkeys, API tokens", async () => {
    // Someone signed up with another person's address and set up their own ways back in.
    const squatter = await signUp("Squatter");
    await db.insert(passkeys).values({ id: nanoid(), userId: squatter.id, publicKey: "pk", credentialID: nanoid(), counter: 0, deviceType: "singleDevice", backedUp: false });
    await db.insert(apiTokens).values({ id: nanoid(), userId: squatter.id, name: "Mine", prefix: "tdi_abcd", hash: nanoid(), expiresAt: new Date(Date.now() + 86_400_000) });
    // The address's owner logs in by email.
    await ask(squatter.email);
    const res = await spend(tokenOf((await loginLinks(squatter.email))[0]!.link!));
    expect(res.status).toBe(200);
    const [user] = await db.select({ v: users.emailVerified }).from(users).where(eq(users.id, squatter.id));
    expect(user!.v).toBe(true);
    await expect(signIn(squatter.email, PASSWORD)).rejects.toThrow();
    expect(await db.select().from(passkeys).where(eq(passkeys.userId, squatter.id))).toEqual([]);
    expect((await db.select({ r: apiTokens.revokedAt }).from(apiTokens).where(eq(apiTokens.userId, squatter.id))).every((t) => t.r)).toBe(true);
    // Only the new session is left.
    const left = await db.select({ token: sessions.token }).from(sessions).where(eq(sessions.userId, squatter.id));
    expect(left).toHaveLength(1);
    // The squatter's own session token (not its 60-second cookie cache) no longer opens the account.
    const stale = squatter.cookie.split("; ").filter((c) => !c.includes("session_data")).join("; ");
    expect(await (await call("/api/me", { cookie: stale })).json()).not.toMatchObject({ id: squatter.id });
  });

  it("sent before a suspension: refused as suspended, and the account keeps its password, passkeys and unconfirmed address", async () => {
    const person = await signUp("Suspended later");
    await db.insert(passkeys).values({ id: nanoid(), userId: person.id, publicKey: "pk", credentialID: nanoid(), counter: 0, deviceType: "singleDevice", backedUp: false });
    await ask(person.email);
    const token = tokenOf((await loginLinks(person.email))[0]!.link!);
    await db.update(users).set({ suspendedAt: new Date(), suspendedReason: "Test" }).where(eq(users.id, person.id));
    const res = await spend(token);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: ACCOUNT_SUSPENDED });
    const [user] = await db.select({ v: users.emailVerified }).from(users).where(eq(users.id, person.id));
    expect(user!.v).toBe(false);
    expect(await db.select().from(passkeys).where(eq(passkeys.userId, person.id))).toHaveLength(1);
    expect(await db.select().from(sessions).where(eq(sessions.userId, person.id))).not.toHaveLength(0);
    // Lifted: the password still works.
    await db.update(users).set({ suspendedAt: null, suspendedReason: null }).where(eq(users.id, person.id));
    await expect(signIn(person.email, PASSWORD)).resolves.toContain("session_token");
  });
});
