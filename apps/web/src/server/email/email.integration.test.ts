import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { call, confirmEmail, emailsTo, openLink, PASSWORD, signIn, signUp } from "../../../tests/integration/accounts";
import { db } from "../db";
import { groups, members, projects, users } from "../db/schema";
import { env } from "../env";

async function ownedProject(ownerId: string, name = "Website") {
  const groupId = nanoid(), projectId = nanoid();
  await db.insert(groups).values({ id: groupId, name: "Team", keyPrefix: "WEB", ownerId });
  await db.insert(projects).values({ id: projectId, groupId, name });
  await db.insert(members).values({ projectId, userId: ownerId, role: "owner" });
  return projectId;
}

describe("account emails over the API", () => {
  it("send a confirmation link at sign-up that lands on /verify-email and confirms the address", async () => {
    const person = await signUp("Robin");
    const [mail] = await emailsTo(person.email);
    expect(mail).toMatchObject({ subject: "Confirm your email for Todoi" });
    expect(mail!.text).toContain(`Confirm that ${person.email} is yours`);
    expect(mail!.link).toMatch(/\/api\/auth\/verify-email\?token=/);
    expect(new URL(mail!.link!).searchParams.get("callbackURL")).toBe(`${env.APP_URL}/verify-email`);
    const landing = await openLink(mail!.link!);
    expect(landing).toMatchObject({ status: 302, location: `${env.APP_URL}/verify-email` });
    expect((await db.select({ v: users.emailVerified }).from(users).where(eq(users.id, person.id)))[0]!.v).toBe(true);
  });

  it("send a reset link that works once, for an hour, and sets the new password", async () => {
    const person = await signUp("Reset");
    const asked = await call("/api/auth/request-password-reset", { json: { email: person.email, redirectTo: `${env.APP_URL}/reset` } });
    expect(asked.status).toBe(200);
    const mail = (await emailsTo(person.email)).find((m) => m.subject === "Reset your Todoi password");
    expect(mail?.text).toContain("The link works once and expires in 1 hour.");
    const landing = await openLink(mail!.link!);
    const target = new URL(landing.location!);
    expect(`${target.origin}${target.pathname}`).toBe(`${env.APP_URL}/reset`);
    // The address stays out of the URL; the landing card asks whose link it is.
    expect(target.searchParams.get("email")).toBeNull();
    const token = target.searchParams.get("token")!;
    const whose = await call("/api/password-reset/email", { json: { token } });
    expect(await whose.json()).toEqual({ email: person.email });
    expect((await call("/api/auth/reset-password", { json: { newPassword: "a brand new passphrase", token } })).status).toBe(200);
    await expect(signIn(person.email, PASSWORD)).rejects.toThrow();
    await expect(signIn(person.email, "a brand new passphrase")).resolves.toContain("session_token");
    expect((await call("/api/password-reset/email", { json: { token } })).status).toBe(404);
    // Used once: the link now lands on the expired card.
    expect(new URL((await openLink(mail!.link!)).location!).searchParams.get("error")).toBe("INVALID_TOKEN");
  });

  it("email an invite to an address without an account, and to an account only while Invites is on", async () => {
    const owner = await signUp("Sam Vale");
    await confirmEmail(owner);
    const projectId = await ownedProject(owner.id);
    const stranger = `${nanoid(8).toLowerCase()}@example.test`;
    const first = await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: stranger, role: "viewer" } });
    expect(first.status).toBe(201);
    const invite = (await first.json()) as { code: string; emailed: boolean };
    expect(invite.emailed).toBe(true);
    const [mail] = await emailsTo(stranger);
    expect(mail?.subject).toBe("Sam Vale invited you to “Website” on Todoi");
    expect(mail?.text).toContain("Your role in the Project: Viewer.");
    // The emailed link carries the mailbox proof that lets Accept confirm the address (services/inviteEmails.ts)
    expect(mail?.link).toMatch(new RegExp(`^${env.APP_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/i/${invite.code}\\?m=[\\w-]{22}$`));

    const colleague = await signUp("Colleague");
    expect((await call("/api/me/prefs", { method: "PATCH", cookie: colleague.cookie, json: { emailInvites: false } })).status).toBe(200);
    const quiet = await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: colleague.email.toUpperCase(), role: "editor" } });
    expect(((await quiet.json()) as { emailed: boolean }).emailed).toBe(false);
    expect((await emailsTo(colleague.email)).map((m) => m.subject)).toEqual(["Confirm your email for Todoi"]);

    await call("/api/me/prefs", { method: "PATCH", cookie: colleague.cookie, json: { emailInvites: true } });
    const loud = await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: colleague.email, role: "editor" } });
    expect(((await loud.json()) as { emailed: boolean }).emailed).toBe(true);
    expect((await emailsTo(colleague.email)).map((m) => m.subject)).toContain("Sam Vale invited you to “Website” on Todoi");

    // Email the invite unticked: the inviter sends the link themselves
    const other = `${nanoid(8).toLowerCase()}@example.test`;
    const skipped = await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: other, role: "editor", sendEmail: false } });
    expect(skipped.status).toBe(201);
    expect(((await skipped.json()) as { emailed: boolean }).emailed).toBe(false);
    expect(await emailsTo(other)).toEqual([]);

    // A link-only invite (no address) is never emailed.
    const linkOnly = await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { role: "viewer" } });
    expect(((await linkOnly.json()) as { emailed: boolean }).emailed).toBe(false);
  });
});
