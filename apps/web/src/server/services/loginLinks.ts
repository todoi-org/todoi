// Log in by email ("Email me a link instead" on the log-in page): Better Auth's magic-link plugin, log-in only.
// The link goes to an existing account only (an unknown address gets nothing, as with a password reset, so the
// answer never says whether an account exists) and opens /login-link?token=…, whose page spends the token with a
// script. Mail scanners that fetch every link in an email (Outlook's Safe Links, say) only load that page, so the
// link still works when its owner clicks it. Tokens are stored hashed, work once and expire in LOGIN_LINK_MINUTES.
//
// Opening a link proves the mailbox, so an account whose address wasn't confirmed yet becomes confirmed, and
// Better Auth drops whatever it gained before that proof: its password, its sessions. Someone who signed up with
// another person's address can't keep a way back in once the address's owner logs in by email. This also drops
// the account's passkeys and API tokens, the other ways back in that Better Auth doesn't know about.
import { createHash } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";

import { innerPath } from "../../shared/innerPath";
import { db } from "../db";
import { apiTokens, passkeys, users, verifications } from "../db/schema";
import { env } from "../env";

/** How a link's token is stored (Better Auth's `storeToken`): a database copy can't be used as a link. */
export const hashLoginToken = (token: string) => createHash("sha256").update(token).digest("base64url");

/** The emailed link: the log-in-link page, carrying the token and an in-app `next` from the log-in page. */
export function loginLinkUrl(token: string, callbackURL: string | undefined): string {
  const url = new URL(`${env.APP_URL}/login-link`);
  url.searchParams.set("token", token);
  const next = innerPath(callbackURL, "/");
  if (next !== "/") url.searchParams.set("next", next);
  return url.toString();
}

/**
 * The account a link may be sent to: a registered one (not a guest's) with this address, and not suspended
 * (services/suspension.ts). The answer to the person asking is the same either way, so it doesn't tell the account's state.
 */
export async function loginLinkAccount(email: string): Promise<{ id: string; email: string } | null> {
  const [row] = await db.select({ id: users.id, email: users.email, isAnonymous: users.isAnonymous, suspendedAt: users.suspendedAt }).from(users).where(eq(users.email, email.trim().toLowerCase()));
  return row && !row.isAnonymous && !row.suspendedAt ? { id: row.id, email: row.email } : null;
}

/** The address a live login link (not used up, not expired) was sent to, lowercased; null for any other token. */
async function linkEmail(token: string): Promise<string | null> {
  const [link] = await db
    .select({ value: verifications.value })
    .from(verifications)
    .where(and(eq(verifications.identifier, `magic-link:${hashLoginToken(token)}`), gt(verifications.expiresAt, new Date())));
  if (!link) return null;
  try {
    const email = (JSON.parse(link.value) as { email?: unknown }).email;
    return typeof email === "string" ? email.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Whether a live login link is for a suspended account (services/suspension.ts), sent before the suspension: it is
 * refused before Better Auth confirms the address or the account loses any way in, so lifting the suspension finds it as it was.
 */
export async function linkForSuspended(token: string): Promise<boolean> {
  const email = await linkEmail(token);
  if (!email) return false;
  const [user] = await db.select({ suspendedAt: users.suspendedAt }).from(users).where(eq(users.email, email));
  return !!user?.suspendedAt;
}

/**
 * Before a link logs in: if it is for an account whose address isn't confirmed yet, drop the account's passkeys
 * and API tokens (Better Auth then drops its password and sessions and confirms the address). A link that is
 * used up, expired or unknown changes nothing; Better Auth refuses it.
 */
export async function dropUnprovenAccess(token: string): Promise<void> {
  const email = await linkEmail(token);
  if (!email) return;
  const [user] = await db.select({ id: users.id }).from(users).where(and(eq(users.email, email), eq(users.emailVerified, false)));
  if (!user) return;
  await db.transaction(async (tx) => {
    await tx.delete(passkeys).where(eq(passkeys.userId, user.id));
    await tx.update(apiTokens).set({ revokedAt: new Date() }).where(and(eq(apiTokens.userId, user.id), isNull(apiTokens.revokedAt)));
  });
}
