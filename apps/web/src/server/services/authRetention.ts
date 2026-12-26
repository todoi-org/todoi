// What logging in leaves behind, kept no longer than it serves. Runs with the Trash purge (jobKinds.ts), every six hours.
import { lt, sql } from "drizzle-orm";

import { db } from "../db";
import { sessions, verifications } from "../db/schema";

/** How long the record of an ended session (its IP address and browser) stays, to look into a log-in afterwards. */
export const ENDED_SESSION_DAYS = 30;

/**
 * A session ends at log-out (Better Auth deletes it) or seven days after it was last used, and Account › Devices
 * stops listing it. ENDED_SESSION_DAYS later its record goes, except the account's newest: that one keeps when the
 * account was last active (the operator console's "last seen", purgeIdleGuests), without the IP address and browser.
 * Plain SQL: Drizzle's update would move updated_at, the very time that is kept.
 */
export async function purgeEndedSessions(): Promise<{ deleted: number; anonymised: number }> {
  const cutoff = sql`now() - ${ENDED_SESSION_DAYS} * interval '1 day'`;
  const deleted = await db.execute(sql`
    delete from ${sessions} s where s.expires_at < ${cutoff}
      and exists (select 1 from ${sessions} newer where newer.user_id = s.user_id and (newer.updated_at, newer.id) > (s.updated_at, s.id))`);
  const anonymised = await db.execute(sql`
    update ${sessions} set ip_address = null, user_agent = null
    where expires_at < ${cutoff} and (ip_address is not null or user_agent is not null)`);
  return { deleted: deleted.rowCount ?? 0, anonymised: anonymised.rowCount ?? 0 };
}

/**
 * Better Auth's one-time values (reset links, sign-in state, passkey challenges), an email change in flight
 * (emailChange.ts) and the attempt counters, failed log-ins per address among them (attempts.ts): every reader
 * treats a row past its expiry as gone, so it goes once it expires. Better Auth clears expired rows whenever it
 * looks one up; this bounds how long they stay when nobody does.
 */
export async function purgeExpiredVerifications(): Promise<number> {
  return (await db.delete(verifications).where(lt(verifications.expiresAt, sql`now()`))).rowCount ?? 0;
}
