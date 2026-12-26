// An invite to an email address is emailed to it: always when no account uses the address, and to an
// existing account only while its "Invites" email preference is on (DESIGN.md › Notifications), and only within the
// limits on invite emails (shared/inviteLimits.ts): each one sent is recorded in invite_emails. The email leaves after
// the invite is committed; a failed send is logged, still counts, and the invite link still works.
import { createHmac, timingSafeEqual } from "node:crypto";

import { and, count, eq, gt, lt, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { INVITE_ADDRESS_WINDOW_DAYS, INVITE_EMAILS_PER_ADDRESS, INVITE_EMAILS_PER_DAY, inviteNotEmailedMessage, type InviteNotEmailed } from "../../shared/inviteLimits";
import { prefsOf } from "../../shared/prefs";
import { afterCommit, db } from "../db";
import { inviteEmails, projects, users, type Member } from "../db/schema";
import { projectInviteEmail, sendEmail } from "../email";
import { env } from "../env";

export const inviteUrl = (code: string) => `${env.APP_URL}/i/${code}`;

// The emailed link carries `m`, a keyed hash of the code and the address. Only the email has it: the inviter's copy
// of the link (Share › Invites) does not. Accepting through it shows the person opened the invited mailbox, so it
// counts as confirming the address; without it the address stays unconfirmed.
const mailboxProof = (code: string, email: string) => createHmac("sha256", env.BETTER_AUTH_SECRET).update(`invite-mailbox\0${code}\0${email.trim().toLowerCase()}`).digest("base64url").slice(0, 22);
export const emailedInviteUrl = (code: string, email: string) => `${inviteUrl(code)}?m=${mailboxProof(code, email)}`;
/** True when `proof` is the emailed link's `m` for this invite's address. */
export function provesMailbox(code: string, email: string, proof: string | undefined): boolean {
  if (!proof) return false;
  const want = Buffer.from(mailboxProof(code, email));
  const got = Buffer.from(proof);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Whether the invited address already has a todoi account, told only to the emailed link (its `m` proves the
 * mailbox), so the landing offers sign-up or log-in rather than both. Null when the request can't say: an invite
 * with no address, or the inviter's copy of the link. A guest workspace isn't an account.
 */
export async function inviteeHasAccount(invite: { code: string; email: string | null }, proof: string | undefined): Promise<boolean | null> {
  if (!invite.email || !provesMailbox(invite.code, invite.email, proof)) return null;
  const [user] = await db.select({ id: users.id }).from(users).where(and(eq(sql`lower(${users.email})`, invite.email.trim().toLowerCase()), eq(users.isAnonymous, false))).limit(1);
  return !!user;
}

export async function inviteWantsEmail(address: string): Promise<boolean> {
  const [user] = await db.select({ prefs: users.prefs }).from(users).where(eq(sql`lower(${users.email})`, address.toLowerCase()));
  return !user || prefsOf(user.prefs).emailInvites;
}

interface InviteRow { id: string; code: string; projectId: string; email: string | null; role: Member["role"]; expiresAt: Date }

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Counts this invite email against the limits and records it, or says which limit it would pass. One inviter's
 * requests, and all requests to one address, take turns (advisory locks held to the transaction's end, the inviter's
 * first, so they can't deadlock), so requests at once can't both squeeze in under a limit.
 */
async function recordInviteEmail(inviterId: string, address: string, inviteId: string): Promise<InviteNotEmailed | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"invite-emails:inviter:" + inviterId}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"invite-emails:address:" + address}))`);
    const now = Date.now();
    const [byInviter] = await tx.select({ n: count() }).from(inviteEmails).where(and(eq(inviteEmails.inviterId, inviterId), gt(inviteEmails.sentAt, new Date(now - DAY_MS))));
    if ((byInviter?.n ?? 0) >= INVITE_EMAILS_PER_DAY) return "inviter-limit";
    const [toAddress] = await tx.select({ n: count() }).from(inviteEmails).where(and(eq(inviteEmails.address, address), gt(inviteEmails.sentAt, new Date(now - INVITE_ADDRESS_WINDOW_DAYS * DAY_MS))));
    if ((toAddress?.n ?? 0) >= INVITE_EMAILS_PER_ADDRESS) return "address-limit";
    await tx.insert(inviteEmails).values({ id: nanoid(), inviterId, address, inviteId, sentAt: new Date(now) });
    return null;
  });
}

/** Invite emails past the longest window (7 days) no longer count: they go, as they hold strangers' addresses. */
export async function purgeOldInviteEmails(): Promise<number> {
  return (await db.delete(inviteEmails).where(lt(inviteEmails.sentAt, new Date(Date.now() - INVITE_ADDRESS_WINDOW_DAYS * DAY_MS)))).rowCount ?? 0;
}

export interface InviteEmailOutcome {
  /** True when the invite is being emailed (the client words its toast by it) */
  emailed: boolean;
  /** Set when a limit on invite emails kept it from being emailed: why, and the words the inviter sees */
  notEmailed: { reason: InviteNotEmailed; message: string } | null;
}

/** Emails the invite when its address should get it and the limits allow; says whether it did, and why not past a limit. */
export async function emailInvite(invite: InviteRow, inviter: { userId: string; name: string; email: string }): Promise<InviteEmailOutcome> {
  const quiet: InviteEmailOutcome = { emailed: false, notEmailed: null };
  if (!invite.email || !(await inviteWantsEmail(invite.email))) return quiet;
  const [project] = await db.select({ name: projects.name }).from(projects).where(eq(projects.id, invite.projectId));
  if (!project) return quiet;
  const to = invite.email;
  const refused = await recordInviteEmail(inviter.userId, to.trim().toLowerCase(), invite.id);
  if (refused) return { emailed: false, notEmailed: { reason: refused, message: inviteNotEmailedMessage(refused) } };
  const message = projectInviteEmail({ email: to, inviterName: inviter.name, inviterEmail: inviter.email, projectName: project.name, role: invite.role, url: emailedInviteUrl(invite.code, to), expiresAt: invite.expiresAt });
  await afterCommit(() => sendEmail({ to, ...message }).catch((error: unknown) => console.error(`The invite email to ${to} wasn't sent`, error)));
  return { emailed: true, notEmailed: null };
}
