// The daily usage watch (services/usageWatch.ts): one row per registered account and UTC day, flags near a limit and on
// fast growth, the digest only for accounts newly flagged (and only once a day), 90 days kept, and the console's list.
import { and, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, confirmEmail, emailsTo, signUp, type Person } from "../../../tests/integration/accounts";
import { MB } from "../../shared/uploads";
import { db } from "../db";
import { accountUsage, groups, lists, members, projects, users } from "../db/schema";
import { env } from "../env";
import { deliverUsageDigest, newFlags, recordDailyUsage, usageDay, usageFlags } from "./usageWatch";

const DAY = 86_400_000;
const today = usageDay(new Date());
const yesterday = usageDay(new Date(Date.now() - DAY));

describe("the flags", () => {
  it("flag 80% of a limit and growth of more than 20% of one since the previous row", () => {
    const quiet = { projects: 5, items: 100, attachmentBytes: 0 };
    expect(usageFlags(quiet, null)).toEqual([]);
    expect(usageFlags({ projects: 800, items: 80_000, attachmentBytes: 160 * MB }, null)).toEqual(["projects-near-limit", "items-near-limit", "storage-near-limit"]);
    expect(usageFlags({ projects: 799, items: 79_999, attachmentBytes: 160 * MB - 1 }, null)).toEqual([]);
    // 20% of an account's limits is 200 projects, 20,000 items, 40 MB. Exactly that much is not more.
    expect(usageFlags({ projects: 205, items: 20_100, attachmentBytes: 0 }, { projects: 5, items: 99, attachmentBytes: 0 })).toEqual(["items-growth"]);
    expect(usageFlags({ projects: 206, items: 100, attachmentBytes: 41 * MB }, { projects: 5, items: 100, attachmentBytes: 0 })).toEqual(["projects-growth", "storage-growth"]);
  });

  it("are news when growth, or nearness the previous row didn't have", () => {
    expect(newFlags(["items-near-limit", "items-growth"], ["items-near-limit"])).toEqual(["items-growth"]);
    expect(newFlags(["items-near-limit"], ["items-near-limit"])).toEqual([]);
    expect(newFlags(["items-near-limit"], null)).toEqual(["items-near-limit"]);
  });
});

/** An account made before today (the watch leaves accounts made today for tomorrow) with `items` Items in a Project it owns. */
async function account(name: string, itemCount: number): Promise<Person> {
  const person = await signUp(name);
  await db.update(users).set({ createdAt: new Date(Date.now() - 3 * DAY) }).where(eq(users.id, person.id));
  if (itemCount) {
    const groupId = nanoid(), projectId = nanoid(), listId = nanoid();
    await db.insert(groups).values({ id: groupId, name: "Usage", keyPrefix: "US", ownerId: person.id });
    await db.insert(projects).values({ id: projectId, groupId, name: "Usage" });
    await db.insert(lists).values({ id: listId, projectId, name: "To-do" });
    await db.insert(members).values({ projectId, userId: person.id, role: "owner" });
    await db.execute(sql`insert into items (id, project_id, list_id, title) select substr(md5(random()::text), 1, 21), ${projectId}, ${listId}, 'Usage' from generate_series(1, ${itemCount})`);
  }
  return person;
}
const rowOf = async (person: Person, day = today) => (await db.select().from(accountUsage).where(and(eq(accountUsage.userId, person.id), eq(accountUsage.day, day))))[0];

describe("the daily run", () => {
  let near: Person, grown: Person, still: Person, quiet: Person, newcomer: Person, guestId: string;
  const queued: Array<{ day: string; accounts: string[] }> = [];
  const queue = async (day: string, accounts: string[]) => void queued.push({ day, accounts });
  beforeAll(async () => {
    [near, grown, still, quiet] = await Promise.all([account("Near", 80_000), account("Grown", 25_000), account("Still near", 85_000), account("Quiet", 3)]);
    newcomer = await signUp("Made today");
    // Yesterday: Grown had 100 Items; Still near was near already (no news today); Quiet was quiet.
    await db.insert(accountUsage).values([
      { userId: grown.id, day: yesterday, projects: 1, items: 100, attachmentBytes: 0 },
      { userId: still.id, day: yesterday, projects: 1, items: 84_000, attachmentBytes: 0, flags: ["items-near-limit"] },
      { userId: quiet.id, day: yesterday, projects: 1, items: 3, attachmentBytes: 0 },
      // Older than 90 days: swept.
      { userId: quiet.id, day: usageDay(new Date(Date.now() - 91 * DAY)), projects: 0, items: 0, attachmentBytes: 0 },
    ]);
    guestId = (await db.select({ id: users.id }).from(users).where(eq(users.isAnonymous, true)).limit(1))[0]?.id ?? "";
  });

  it("writes one row per account made before today, flags it, and queues the digest of the newly flagged", async () => {
    const done = await recordDailyUsage(new Date(), queue);
    expect(await rowOf(near)).toMatchObject({ items: 80_000, projects: 1, flags: ["items-near-limit"] });
    expect(await rowOf(grown)).toMatchObject({ items: 25_000, flags: ["items-growth"] });
    expect(await rowOf(still)).toMatchObject({ items: 85_000, flags: ["items-near-limit"] });
    expect(await rowOf(quiet)).toMatchObject({ items: 3, flags: [] });
    expect(await rowOf(newcomer)).toBeUndefined();
    if (guestId) expect(await db.select().from(accountUsage).where(eq(accountUsage.userId, guestId))).toEqual([]);
    expect(queued).toEqual([{ day: today, accounts: expect.arrayContaining([near.id, grown.id]) }]);
    expect(queued[0]!.accounts).not.toContain(still.id);
    expect(done.newlyFlagged.sort()).toEqual([near.id, grown.id].sort());
    expect(await db.select().from(accountUsage).where(eq(accountUsage.userId, quiet.id))).toHaveLength(2);
  });

  it("does nothing more that day: no rows, no second digest", async () => {
    const again = await recordDailyUsage(new Date(), queue);
    expect(again).toMatchObject({ recorded: 0, newlyFlagged: [] });
    expect(queued).toHaveLength(1);
  });

  it("emails the digest to the operators, and sends nothing for accounts no longer flagged", async () => {
    expect(await deliverUsageDigest(today, [near.id, grown.id])).toBe(true);
    const [mail] = await emailsTo(env.ADMIN_EMAILS[0]!);
    expect(mail!.subject).toBe(`[Usage local] 2 accounts newly flagged on ${today}`);
    expect(mail!.text).toContain(`Near <${near.email}>: items-near-limit · 80,000 of 100,000 items · 1 of 1,000 projects · 0 MB of 200 MB attachments`);
    expect(mail!.text).toContain(`Grown <${grown.email}>: items-growth · 25,000 of 100,000 items (+24,900)`);
    expect(await deliverUsageDigest(today, [quiet.id])).toBe(false);
    expect(await emailsTo(env.ADMIN_EMAILS[0]!)).toHaveLength(1);
  });

  it("lists the latest day's flagged accounts in the operator console, for operators only", async () => {
    const operator = await signUp("Usage operator");
    await confirmEmail(operator);
    env.ADMIN_EMAILS = [operator.email];
    const res = await call("/api/admin/usage", { cookie: operator.cookie });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { day: string; accounts: Array<{ userId: string; flags: string[]; items: number; limits: { items: number }; previous: { items: number } | null }> };
    expect(body.day).toBe(today);
    expect(body.accounts.map((a) => a.userId).sort()).toEqual([near.id, grown.id, still.id].sort());
    expect(body.accounts.find((a) => a.userId === grown.id)).toMatchObject({ flags: ["items-growth"], items: 25_000, limits: { items: 100_000 }, previous: { items: 100 } });
    expect((await call("/api/admin/usage", { cookie: near.cookie })).status).toBe(403);
  });
});
