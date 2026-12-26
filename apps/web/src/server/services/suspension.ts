// Operator suspension: while an operator looks into abuse, an account can't log in,
// use an API token, or serve its calendar feed. Nothing is
// deleted and memberships stay, so others in shared Projects carry on and lifting the suspension restores everything:
// the person logs in again. The account's sessions end when it is suspended; a browser that still holds the 60-second
// cookie cache is refused by auth.ts › authMiddleware, which reads the flag in the query that finds the Inbox.
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { Context } from "hono";

import { ACCOUNT_SUSPENDED, SUSPENDED_MESSAGE } from "../../shared/accountLinks";
import { db } from "../db";
import { sessions, users } from "../db/schema";
import { fail } from "../errors";

/** The longest reason an operator writes (internal: never shown to the person) */
export const MAX_SUSPENSION_REASON = 500;

export async function isSuspended(userId: string): Promise<boolean> {
  const [row] = await db.select({ at: users.suspendedAt }).from(users).where(eq(users.id, userId));
  return !!row?.at;
}

/** The refusal every request of a suspended account gets: the client shows its suspended page on `fields.account`. */
export const refuseSuspended = (c: Context) => fail(c, 403, SUSPENDED_MESSAGE, { fields: { account: ACCOUNT_SUSPENDED } });

/**
 * Suspend a registered account and end its sessions. Null when there is no such account, it is a guest workspace, or it
 * is suspended already (the first reason stands).
 */
export async function suspendAccount(userId: string, operatorId: string, reason: string): Promise<{ email: string } | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({ suspendedAt: new Date(), suspendedReason: reason, suspendedBy: operatorId, updatedAt: new Date() })
      .where(and(eq(users.id, userId), eq(users.isAnonymous, false), isNull(users.suspendedAt)))
      .returning({ email: users.email });
    if (row) await tx.delete(sessions).where(eq(sessions.userId, userId));
    return row ?? null;
  });
}

/** Lift a suspension: the person logs in again. Null when the account isn't suspended. */
export async function liftSuspension(userId: string): Promise<{ email: string } | null> {
  const [row] = await db
    .update(users)
    .set({ suspendedAt: null, suspendedReason: null, suspendedBy: null, updatedAt: new Date() })
    .where(and(eq(users.id, userId), isNotNull(users.suspendedAt)))
    .returning({ email: users.email });
  return row ?? null;
}
