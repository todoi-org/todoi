import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { call, confirmEmail, emailsTo, signUp } from "../../../tests/integration/accounts";
import { EMAIL_UNCONFIRMED } from "../../shared/accountLinks";
import { verifyLanding } from "../auth";
import { requireConfirmedEmail } from "./confirmedEmail";
import { db } from "../db";
import { groups, members, projects, users } from "../db/schema";
import { env } from "../env";

async function ownedProject(ownerId: string) {
  const groupId = nanoid(), projectId = nanoid();
  await db.insert(groups).values({ id: groupId, name: "Team", keyPrefix: "CE", ownerId });
  await db.insert(projects).values({ id: projectId, groupId, name: "Confirmed" });
  await db.insert(members).values({ projectId, userId: ownerId, role: "owner" });
  return projectId;
}

describe("work that relies on owning the sign-in address", () => {
  it("lets someone invite people once their address is confirmed", async () => {
    const owner = await signUp("Owner");
    const projectId = await ownedProject(owner.id);
    const refused = await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: "friend@example.test", role: "editor" } });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "forbidden", fields: { confirmEmail: EMAIL_UNCONFIRMED } });
    await confirmEmail(owner);
    expect((await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: "friend@example.test", role: "editor" } })).status).toBe(201);
  });

  it("keeps an invite sent to an address for that address's confirmed owner", async () => {
    const owner = await signUp("Owner");
    await confirmEmail(owner);
    const projectId = await ownedProject(owner.id);
    const teammate = `${nanoid(8).toLowerCase()}@example.test`;
    const invite = (await (await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: teammate, role: "editor" } })).json()) as { code: string };
    // Someone signs up with the teammate's address before the teammate does: the seat isn't theirs to take.
    const squatter = await signUp("Squatter", teammate);
    const refused = await call(`/api/invites/${invite.code}/accept`, { cookie: squatter.cookie, json: {} });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ fields: { confirmEmail: EMAIL_UNCONFIRMED } });
    expect(await db.select().from(members).where(eq(members.userId, squatter.id))).toHaveLength(0);
    // Whoever really reads that inbox opens the link and joins.
    await confirmEmail(squatter);
    expect((await call(`/api/invites/${invite.code}/accept`, { cookie: squatter.cookie, json: {} })).status).toBe(200);
  });

  it("counts accepting through the emailed invite link as confirming the address", async () => {
    const owner = await signUp("Owner");
    await confirmEmail(owner);
    const projectId = await ownedProject(owner.id);
    const teammate = `${nanoid(8).toLowerCase()}@example.test`;
    const created = (await (await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: teammate, role: "editor" } })).json()) as { code: string; url: string };
    // The inviter's copy of the link has no proof of the mailbox; the email's link does.
    expect(new URL(created.url).searchParams.has("m")).toBe(false);
    const [mail] = await emailsTo(teammate);
    const emailed = new URL(mail!.link!);
    expect(emailed.pathname).toBe(`/i/${created.code}`);
    const m = emailed.searchParams.get("m")!;
    expect(m).toBeTruthy();
    const invitee = await signUp("Invitee", teammate);
    const verified = async () => (await db.select({ v: users.emailVerified }).from(users).where(eq(users.id, invitee.id)))[0]!.v;
    expect(await verified()).toBe(false);
    // A wrong or another invite's proof still meets the rule.
    expect((await call(`/api/invites/${created.code}/accept?m=${"x".repeat(m.length)}`, { cookie: invitee.cookie, json: {} })).status).toBe(403);
    const accepted = await call(`/api/invites/${created.code}/accept?m=${encodeURIComponent(m)}`, { cookie: invitee.cookie, json: {} });
    expect(accepted.status).toBe(200);
    expect(await db.select().from(members).where(eq(members.userId, invitee.id))).toHaveLength(1);
    expect(await verified()).toBe(true);
    // Confirmed now, so work behind the rule opens up.
    await expect(requireConfirmedEmail({ userId: invitee.id, email: teammate }, "invite people")).resolves.toBeUndefined();
  });

  it("tells only the emailed link whether the invited address has an account yet", async () => {
    const owner = await signUp("Owner");
    await confirmEmail(owner);
    const projectId = await ownedProject(owner.id);
    const teammate = `${nanoid(8).toLowerCase()}@example.test`;
    const created = (await (await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: teammate, role: "editor" } })).json()) as { code: string };
    const m = new URL((await emailsTo(teammate))[0]!.link!).searchParams.get("m")!;
    const hasAccount = async (query: string) => ((await (await call(`/api/invites/${created.code}${query}`)).json()) as { hasAccount: boolean | null }).hasAccount;
    // The inviter's copy of the link, or a made-up proof, learns nothing about the address.
    expect(await hasAccount("")).toBeNull();
    expect(await hasAccount(`?m=${"x".repeat(m.length)}`)).toBeNull();
    expect(await hasAccount(`?m=${encodeURIComponent(m)}`)).toBe(false);
    await signUp("Invitee", teammate.toUpperCase());
    expect(await hasAccount(`?m=${encodeURIComponent(m)}`)).toBe(true);
  });

  it("doesn't let the emailed proof confirm a different account's address", async () => {
    const owner = await signUp("Owner");
    await confirmEmail(owner);
    const projectId = await ownedProject(owner.id);
    const teammate = `${nanoid(8).toLowerCase()}@example.test`;
    const created = (await (await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: teammate, role: "editor" } })).json()) as { code: string };
    const m = new URL((await emailsTo(teammate))[0]!.link!).searchParams.get("m")!;
    const other = await signUp("Other");
    const refused = await call(`/api/invites/${created.code}/accept?m=${encodeURIComponent(m)}`, { cookie: other.cookie, json: {} });
    expect(refused.status).toBe(403);
    expect((await db.select({ v: users.emailVerified }).from(users).where(eq(users.id, other.id)))[0]!.v).toBe(false);
  });

  it("doesn't ask for a confirmed address to join through a link-only invite", async () => {
    const owner = await signUp("Owner");
    await confirmEmail(owner);
    const projectId = await ownedProject(owner.id);
    const invite = (await (await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { role: "viewer" } })).json()) as { code: string };
    const guest = await signUp("Link holder");
    expect((await call(`/api/invites/${invite.code}/accept`, { cookie: guest.cookie, json: {} })).status).toBe(200);
  });

  it("brings a confirmation link back to the page that asked, only within the app", () => {
    expect(verifyLanding(null)).toBe(`${env.APP_URL}/verify-email`);
    expect(verifyLanding("/verify-email?next=%2Fi%2Fabc")).toBe(`${env.APP_URL}/verify-email?next=%2Fi%2Fabc`);
    expect(verifyLanding(`${env.APP_URL}/verify-email?next=/p/x`)).toBe(`${env.APP_URL}/verify-email?next=%2Fp%2Fx`);
    for (const hostile of ["/verify-email?next=//evil.test", "/verify-email?next=https://evil.test", "/verify-email?next=/\\evil.test", "https://evil.test/x"]) {
      expect(verifyLanding(hostile)).toBe(`${env.APP_URL}/verify-email`);
    }
  });
});
