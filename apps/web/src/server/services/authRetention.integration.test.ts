import { inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { db } from "../db";
import { sessions, users, verifications } from "../db/schema";
import { ENDED_SESSION_DAYS, purgeEndedSessions, purgeExpiredVerifications } from "./authRetention";

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

async function account(): Promise<string> {
  const id = nanoid();
  await db.insert(users).values({ id, name: id, email: `${id}@example.test` });
  return id;
}

/** A session last used `usedDaysAgo` days ago, which ends seven days after that, as Better Auth's do */
async function session(userId: string, usedDaysAgo: number): Promise<string> {
  const id = nanoid();
  await db.insert(sessions).values({ id, userId, token: nanoid(32), ipAddress: "203.0.113.7", userAgent: "Firefox on Linux", createdAt: daysAgo(usedDaysAgo + 1), updatedAt: daysAgo(usedDaysAgo), expiresAt: daysAgo(usedDaysAgo - 7) });
  return id;
}

const rowsOf = async (ids: string[]) => Object.fromEntries((await db.select().from(sessions).where(inArray(sessions.id, ids))).map((s) => [s.id, s]));

describe("purging what logging in leaves behind", () => {
  it(`forgets a session ${ENDED_SESSION_DAYS} days after it ended, except the account's newest, which keeps only when it was used`, async () => {
    const [away, back, gone] = [await account(), await account(), await account()];
    const longGone = ENDED_SESSION_DAYS + 7 + 10;
    // Away for good: two old sessions; the newer one says when the account was last active.
    const awayOld = await session(away, longGone + 5);
    const awayNewest = await session(away, longGone);
    // Back since: an old ended session, one that ended last week, and the live one.
    const backOld = await session(back, longGone);
    const backRecent = await session(back, 10);
    const backLive = await session(back, 0);
    // One session, long ended.
    const goneOnly = await session(gone, longGone);
    const before = await rowsOf([awayNewest, goneOnly]);

    expect(await purgeEndedSessions()).toEqual({ deleted: 2, anonymised: 2 });

    const after = await rowsOf([awayOld, awayNewest, backOld, backRecent, backLive, goneOnly]);
    expect(Object.keys(after).sort()).toEqual([awayNewest, backRecent, backLive, goneOnly].sort());
    for (const id of [awayNewest, goneOnly]) {
      expect(after[id]).toMatchObject({ ipAddress: null, userAgent: null, updatedAt: before[id]!.updatedAt, expiresAt: before[id]!.expiresAt });
    }
    // Ended less than ENDED_SESSION_DAYS ago, or live: kept whole.
    for (const id of [backRecent, backLive]) expect(after[id]).toMatchObject({ ipAddress: "203.0.113.7", userAgent: "Firefox on Linux" });

    // Nothing more to do on the next run.
    expect(await purgeEndedSessions()).toEqual({ deleted: 0, anonymised: 0 });
  });

  it("deletes expired one-time values and attempt counters, and keeps the ones still running", async () => {
    const row = (identifier: string, expiresAt: Date) => ({ id: nanoid(), identifier, value: "3", expiresAt });
    const expired = [row(`sign-in-tries:${nanoid()}@example.test`, new Date(Date.now() - 60_000)), row(`reset-password:${nanoid()}`, daysAgo(2))];
    const running = [row(`sign-in-tries:${nanoid()}@example.test`, new Date(Date.now() + 10 * 60_000)), row(`email-change:${nanoid()}`, new Date(Date.now() + DAY))];
    await db.insert(verifications).values([...expired, ...running]);

    expect(await purgeExpiredVerifications()).toBe(2);
    const left = await db.select({ id: verifications.id }).from(verifications).where(inArray(verifications.id, [...expired, ...running].map((r) => r.id)));
    expect(left.map((r) => r.id).sort()).toEqual(running.map((r) => r.id).sort());
  });
});
