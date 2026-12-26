// The limits on invite emails (shared/inviteLimits.ts) over the API: per inviter in 24 hours, per address in
// 7 days whoever invites, both holding for requests at once; past either the invite is made and not emailed. The record
// is swept after 7 days (account deletion keeps the inviter's without their name: accountDeletion.integration.test.ts).
import { and, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { call, confirmEmail, emailsTo, signUp, type Person } from "../../../tests/integration/accounts";
import { INVITE_EMAILS_PER_ADDRESS, INVITE_EMAILS_PER_DAY, inviteNotEmailedMessage } from "../../shared/inviteLimits";
import { db } from "../db";
import { groups, inviteEmails, invites, members, projects } from "../db/schema";
import { purgeOldInviteEmails } from "./inviteEmails";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);
const address = () => `${nanoid(10).toLowerCase()}@example.test`;

async function inviter(name = "Inviter"): Promise<Person & { projectId: string }> {
  const person = await signUp(name);
  await confirmEmail(person);
  const groupId = nanoid(), projectId = nanoid();
  await db.insert(groups).values({ id: groupId, name: "Team", keyPrefix: "INV", ownerId: person.id });
  await db.insert(projects).values({ id: projectId, groupId, name: "Website" });
  await db.insert(members).values({ projectId, userId: person.id, role: "owner" });
  return { ...person, projectId };
}

interface Created { code: string; emailed: boolean; notEmailed: { reason: string; message: string } | null }
async function invite(from: Person & { projectId: string }, email: string, extra: Record<string, unknown> = {}): Promise<Created> {
  const res = await call(`/api/projects/${from.projectId}/invites`, { cookie: from.cookie, json: { email, role: "editor", ...extra } });
  expect(res.status).toBe(201);
  return (await res.json()) as Created;
}

/** Earlier invite emails, as if sent `age` ago */
const seed = (inviterId: string | null, addresses: string[], age: number) =>
  db.insert(inviteEmails).values(addresses.map((a) => ({ id: nanoid(), inviterId, address: a, sentAt: ago(age) })));

const sentBy = async (inviterId: string) => (await db.select({ id: inviteEmails.id }).from(inviteEmails).where(eq(inviteEmails.inviterId, inviterId))).length;

describe("limits on invite emails", () => {
  it("stop emailing an inviter's invites past the number for 24 hours, and still make the invite", async () => {
    const busy = await inviter();
    // One short of the number in the last day, and more that are older than 24 hours and no longer count
    await seed(busy.id, Array.from({ length: INVITE_EMAILS_PER_DAY - 1 }, address), HOUR);
    await seed(busy.id, Array.from({ length: 5 }, address), DAY + HOUR);

    const last = address();
    expect(await invite(busy, last)).toMatchObject({ emailed: true, notEmailed: null });
    expect(await emailsTo(last)).toHaveLength(1);

    const over = address();
    const refused = await invite(busy, over);
    expect(refused).toMatchObject({ emailed: false, notEmailed: { reason: "inviter-limit", message: inviteNotEmailedMessage("inviter-limit") } });
    expect(await emailsTo(over)).toHaveLength(0);
    // The invite was made; its link is the inviter's to send
    const [made] = await db.select().from(invites).where(eq(invites.code, refused.code));
    expect(made).toMatchObject({ email: over, invitedBy: busy.id, revokedAt: null });
    expect(await sentBy(busy.id)).toBe(INVITE_EMAILS_PER_DAY + 5);

    // A day on, the window has moved past them
    await db.update(inviteEmails).set({ sentAt: ago(DAY + HOUR) }).where(eq(inviteEmails.inviterId, busy.id));
    expect(await invite(busy, address())).toMatchObject({ emailed: true });
  });

  it("stop emailing one address past 3 invite emails in 7 days, from all inviters together", async () => {
    const [sam, kim] = await Promise.all([inviter("Sam"), inviter("Kim")]);
    const target = address();
    await seed(sam.id, [target], 6 * DAY + 23 * HOUR);
    await seed(null, [target], 2 * DAY);
    // Any case of the address is the same address
    expect(await invite(kim, target.toUpperCase())).toMatchObject({ emailed: true });

    const refused = await invite(kim, target);
    expect(refused).toMatchObject({ emailed: false, notEmailed: { reason: "address-limit", message: "This address got several invite emails from Todoi in the last 7 days." } });
    expect(await emailsTo(target)).toHaveLength(0);
    expect(await emailsTo(target.toUpperCase())).toHaveLength(1);

    // The oldest leaves the 7 days: room for one more
    await db.update(inviteEmails).set({ sentAt: ago(7 * DAY + HOUR) }).where(and(eq(inviteEmails.address, target), eq(inviteEmails.inviterId, sam.id)));
    expect(await invite(sam, target)).toMatchObject({ emailed: true });
    expect(await invite(sam, target)).toMatchObject({ emailed: false, notEmailed: { reason: "address-limit" } });
  });

  it("count only invite emails sent: not unticked ones, link-only invites or accounts with Invites off", async () => {
    const owner = await inviter();
    const colleague = await signUp("Colleague");
    expect((await call("/api/me/prefs", { method: "PATCH", cookie: colleague.cookie, json: { emailInvites: false } })).status).toBe(200);
    expect(await invite(owner, colleague.email)).toMatchObject({ emailed: false, notEmailed: null });
    expect(await invite(owner, address(), { sendEmail: false })).toMatchObject({ emailed: false, notEmailed: null });
    const linkOnly = await call(`/api/projects/${owner.projectId}/invites`, { cookie: owner.cookie, json: { role: "viewer" } });
    expect(await linkOnly.json()).toMatchObject({ emailed: false, notEmailed: null });
    expect(await sentBy(owner.id)).toBe(0);
  });

  it("hold both limits for requests at once", async () => {
    const busy = await inviter();
    const results = await Promise.all(Array.from({ length: INVITE_EMAILS_PER_DAY + 5 }, () => invite(busy, address())));
    expect(results.filter((r) => r.emailed)).toHaveLength(INVITE_EMAILS_PER_DAY);
    expect(results.filter((r) => r.notEmailed?.reason === "inviter-limit")).toHaveLength(5);
    expect(await sentBy(busy.id)).toBe(INVITE_EMAILS_PER_DAY);

    const people = await Promise.all([inviter("A"), inviter("B"), inviter("C")]);
    const target = address();
    const toOne = await Promise.all(people.flatMap((p) => [invite(p, target), invite(p, target)]));
    expect(toOne.filter((r) => r.emailed)).toHaveLength(INVITE_EMAILS_PER_ADDRESS);
    expect(toOne.filter((r) => r.notEmailed?.reason === "address-limit")).toHaveLength(6 - INVITE_EMAILS_PER_ADDRESS);
    expect(await emailsTo(target)).toHaveLength(INVITE_EMAILS_PER_ADDRESS);
  });

  it("sweep records older than 7 days", async () => {
    const owner = await inviter();
    const [old, recent] = [address(), address()];
    await seed(owner.id, [old], 7 * DAY + HOUR);
    await seed(owner.id, [recent], 6 * DAY);
    expect(await purgeOldInviteEmails()).toBeGreaterThanOrEqual(1);
    expect((await db.select({ address: inviteEmails.address }).from(inviteEmails).where(inArray(inviteEmails.address, [old, recent]))).map((r) => r.address)).toEqual([recent]);
  });
});
