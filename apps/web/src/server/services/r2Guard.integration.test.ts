// The R2 spending guard with tiny limits, against a bucket on loopback that counts what arrives: whatever goes wrong,
// no more requests leave than the share allows, stored bytes outlive a billing period, and the owner hears once.
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeR2 } from "../../../tests/integration/fakeR2";
import type { R2Share } from "../../shared/r2Budget";
import { GUESTS_FULL } from "../../shared/uploads";
import type { R2Settings } from "../config";
import { db, requestTransaction } from "../db";
import { jobs, r2Alerts, r2Guard, r2Minutes, r2Objects, r2StorageDays, r2Usage } from "../db/schema";
import { env } from "../env";
import { r2Budgeting, StorageRefused } from "./r2Guard";
import { r2Uploads } from "./r2Uploads";
import { acknowledgeR2Alert, cloudflareUsage, deliverR2Alerts, pauseR2, queueR2Alerts, r2Status, resumeR2, warningsOf, watchR2 } from "./r2Watch";
import { withAudience, withPurpose } from "./storagePurpose";

const sent = vi.hoisted(() => vi.fn(async (_email: { to: string; subject: string; text: string }) => {}));
vi.mock("../email", async (original) => ({ ...(await original<object>()), sendEmail: sent }));

const NOW = new Date("2026-12-23T12:00:00Z");
const SHARE: R2Share = { bytes: 1000, a: 1000, b: 1000, burstA: 1000, burstB: 1000 };
let r2: Awaited<ReturnType<typeof fakeR2>>, clock: Date;
const settings = () => ({ ...r2.settings, R2_ENDPOINT: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com", R2_SHARE: "staging", R2_BILLING_DAY: 22, CLOUDFLARE_ANALYTICS_TOKEN: "token" }) as R2Settings;
const storeWith = (share: Partial<R2Share>, onAlert?: () => Promise<unknown>) => r2Uploads(r2.settings, r2Budgeting({ bucket: "uploads", share: { ...SHARE, ...share }, billingDay: 22, now: () => clock, onAlert }));
const checked = (account: object | null = null) => db.insert(r2Guard).values({ bucket: "uploads", checkedAt: clock, account: account as never }).onConflictDoUpdate({ target: r2Guard.bucket, set: { checkedAt: clock, account: account as never } });
const refused = async (run: Promise<unknown>) => {
  const error = await run.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(StorageRefused);
  return (error as StorageRefused).reason;
};
const alerts = () => db.select().from(r2Alerts).orderBy(r2Alerts.createdAt);

beforeEach(async () => {
  clock = NOW;
  r2 = await fakeR2();
  r2.files.set("file", Buffer.from("bytes"));
  for (const table of [r2Guard, r2Usage, r2Minutes, r2Objects, r2StorageDays, r2Alerts]) await db.delete(table);
  await checked();
  sent.mockReset();
  env.R2_ALERT_EMAILS = ["owner@todoi.test", "backup@todoi.test"];
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  r2.close();
  vi.restoreAllMocks();
});

describe("the R2 spending guard", () => {
  it("lets a loop send its share and not one request more, however many run at once", async () => {
    const stores = [storeWith({ b: 20 }), storeWith({ b: 20 })];
    const results = await Promise.allSettled(Array.from({ length: 60 }, (_, i) => stores[i % 2]!.read("file")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(20);
    expect(r2.requests).toHaveLength(20);
    // A restarted process reads the same count
    expect(await refused(storeWith({ b: 20 }).read("file"))).toBe("share");
    expect(r2.requests).toHaveLength(20);
    expect(await alerts()).toHaveLength(1);
  });

  it("gives the last request to one of two that ask at the same moment", async () => {
    // Buckets that have been used before, so nothing but the guard's own lock makes the two wait for each other
    for (let round = 0; round < 40; round++) {
      const bucket = `race-${round}`, guard = r2Budgeting({ bucket, share: { ...SHARE, b: 2 }, billingDay: 22, now: () => clock });
      await guard.reserve("B");
      const results = await Promise.allSettled([guard.reserve("B"), guard.reserve("B")]);
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    }
  });

  it("counts attempts that time out or fail, so retries can't go past the limit", async () => {
    r2.faults.push(...Array.from({ length: 50 }, () => ({ method: "GET", status: 500 })));
    const store = storeWith({ b: 5 });
    await expect(store.read("file")).rejects.toThrow();
    expect(await refused(store.read("file"))).toBe("share");
    expect(r2.requests).toHaveLength(5);
  });

  it("holds a class after a burst until an operator resumes it, and leaves the other class alone", async () => {
    const store = storeWith({ burstA: 3 });
    for (const key of ["a", "b", "c"]) await store.put(key, Buffer.from("x"), false);
    expect(await refused(store.put("d", Buffer.from("x"), false))).toBe("burst");
    clock = new Date(NOW.getTime() + 60 * 60_000);
    expect(await refused(store.put("d", Buffer.from("x"), false))).toBe("burst");
    expect((await store.read("file"))?.toString()).toBe("bytes");
    expect(r2.requests.filter((r) => r.startsWith("PUT"))).toHaveLength(3);
    // What was refused doesn't count as stored
    expect((await db.select().from(r2Objects)).map((o) => o.key).sort()).toEqual(["a", "b", "c"]);
    await resumeR2("uploads", clock);
    await store.put("d", Buffer.from("x"), false);
    // The limit still holds after a resume, right away too
    clock = new Date(clock.getTime() + 1);
    await store.put("e", Buffer.from("x"), false);
    await store.put("f", Buffer.from("x"), false);
    expect(await refused(store.put("g", Buffer.from("x"), false))).toBe("burst");
    expect(await alerts()).toHaveLength(2);
  });

  it("gives what people open the last 15% of the reads, after background work has stopped", async () => {
    const store = storeWith({ b: 20 });
    const background = () => withPurpose("background", () => store.read("file"));
    for (let i = 0; i < 17; i++) await background();
    expect(await refused(background())).toBe("share");
    for (let i = 0; i < 3; i++) await store.read("file");
    expect(await refused(store.read("file"))).toBe("share");
    expect(r2.requests).toHaveLength(20);
    // Reads ran out alone: uploads go on
    await store.put("new", Buffer.from("x"), false);
  });

  it("pauses uploads at 85% of the storage, and frees bytes only once their deletion is confirmed", async () => {
    const store = storeWith({});
    await store.put("big", Buffer.alloc(800), false);
    expect(await refused(store.put("more", Buffer.alloc(51), false))).toBe("storage");
    // Replacing a file with a smaller or equal one takes nothing more
    await store.put("big", Buffer.alloc(800), true);
    r2.faults.push(...Array.from({ length: 3 }, () => ({ method: "DELETE", status: 500 })));
    await expect(store.remove("big")).rejects.toThrow();
    expect(await refused(store.put("more", Buffer.alloc(51), false))).toBe("storage");
    await store.remove("big");
    await store.put("more", Buffer.alloc(51), false);
    expect(await db.select().from(r2StorageDays)).toEqual([{ bucket: "uploads", day: "2026-12-23", bytes: 800 }]);
  });

  it("starts requests over with the billing period and carries stored bytes on", async () => {
    const store = storeWith({ b: 2 });
    await store.put("kept", Buffer.alloc(800), false);
    await store.read("file");
    await store.read("file");
    expect(await refused(store.read("file"))).toBe("share");
    clock = new Date("2027-01-21T23:59:00Z");
    expect(await refused(store.read("file"))).toBe("share");
    clock = new Date("2027-01-22T00:00:00Z");
    await checked();
    await store.read("file");
    expect(await refused(store.put("more", Buffer.alloc(51), false))).toBe("storage");
  });

  it("keeps serving files while Cloudflare's count is missing, and pauses uploads and background work", async () => {
    const store = storeWith({});
    clock = new Date(NOW.getTime() + 25 * 3_600_000);
    expect(await refused(store.put("new", Buffer.from("x"), false))).toBe("unchecked");
    expect(await refused(withPurpose("background", () => store.read("file")))).toBe("unchecked");
    expect((await store.read("file"))?.toString()).toBe("bytes");
    // A start can still test its store
    await withPurpose("probe", () => store.put("probe-1", Buffer.from("x"), false));
  });

  it("stops everything metered once the whole account is 85% through a free allowance", async () => {
    await checked({ period: "2026-12-22", a: 850_000, b: 0, bytes: 0, gbMonths: 0 });
    const store = storeWith({});
    expect(await refused(store.read("file"))).toBe("account");
    await store.remove("file");
    // Last period's numbers say nothing about this one
    await checked({ period: "2026-11-22", a: 990_000, b: 0, bytes: 0, gbMonths: 0 });
    await store.read("other");
    expect(r2.requests).toEqual(["DELETE file", "GET other"]);
  });

  it("makes a copy wait for room in the burst window instead of tripping it", async () => {
    const waits: number[] = [];
    const store = r2Uploads(r2.settings, r2Budgeting({ bucket: "uploads", share: { ...SHARE, burstA: 10 }, billingDay: 22, now: () => clock, sleep: async (ms) => { waits.push(ms); clock = new Date(clock.getTime() + 60_000); } }));
    await withPurpose("copy", async () => {
      for (let i = 0; i < 10; i++) await store.put(`f${i}`, Buffer.from("x"), false);
    });
    expect(waits.length).toBeGreaterThan(10);
    expect(await alerts()).toEqual([]);
  });

  describe("the part guests share", () => {
    const put = (store: ReturnType<typeof storeWith>, key: string) => store.put(key, Buffer.from("x"), false);

    it("pauses only guests after a burst of theirs, tells nobody, and lets them go on by itself", async () => {
      const store = storeWith({ burstA: 6 });
      for (const key of ["a", "b", "c"]) await withAudience("guest", () => put(store, key));
      const error = await withAudience("guest", () => put(store, "d")).then(() => null, (e: unknown) => e);
      expect(error).toMatchObject({ reason: "guests", message: GUESTS_FULL.guest });
      await expect(withAudience("unconfirmed", () => put(store, "d"))).rejects.toThrow(GUESTS_FULL.unconfirmed);
      // Accounts keep their whole window, whatever guests sent
      for (let i = 0; i < 6; i++) await put(store, `account-${i}`);
      expect(await alerts()).toEqual([]);
      expect((await r2Status(settings(), NOW)).paused).toMatchObject({ a: null, b: null });
      clock = new Date(NOW.getTime() + 17 * 60_000);
      await withAudience("guest", () => put(store, "d"));
    });

    it("stops guests at a fifth of the period's requests, warns once, and leaves the rest to accounts", async () => {
      const store = storeWith({ a: 20, b: 20 });
      for (let i = 0; i < 4; i++) await withAudience("guest", () => put(store, `g${i}`));
      expect(await refused(withAudience("guest", () => put(store, "g4")))).toBe("guests");
      expect(await refused(withAudience("guest", () => put(store, "g5")))).toBe("guests");
      expect((await alerts()).map((a) => a.severity)).toEqual(["warning"]);
      await put(store, "account");
      for (let i = 0; i < 4; i++) await withAudience("guest", () => store.read("file"));
      expect(await refused(withAudience("guest", () => store.read("file")))).toBe("guests");
      expect((await store.read("file"))?.toString()).toBe("bytes");
      expect((await db.select().from(r2Usage))[0]).toMatchObject({ a: 5, guestA: 4, b: 5, guestB: 4 });
    });
  });

  it("sends nothing when the count can't be kept", async () => {
    const store = r2Uploads(r2.settings, { reserve: async () => { throw Object.assign(new Error("down"), { code: "ECONNREFUSED" }); }, released: async () => {} });
    await expect(store.read("file")).rejects.toThrow("down");
    expect(r2.requests).toEqual([]);
  });
});

/** Cloudflare's GraphQL answer */
const cloudflare = (operations: Array<[string, string, number]>, storage: Array<[string, string, number]> = []) =>
  vi.fn(async () => Response.json({ data: { viewer: { accounts: [{ operations: operations.map(([bucketName, actionType, requests]) => ({ sum: { requests }, dimensions: { bucketName, actionType } })), storage: storage.map(([bucketName, date, payloadSize]) => ({ max: { payloadSize, metadataSize: 0 }, dimensions: { bucketName, date } })) }] } } })) as unknown as typeof fetch;

describe("the R2 watch", () => {
  it("adds what others sent to our own count, once, and never lets Cloudflare's lag take it back", async () => {
    const store = storeWith({});
    for (let i = 0; i < 4; i++) await store.read("file");
    await watchR2(settings(), NOW, cloudflare([["uploads", "GetObject", 10], ["uploads", "DeleteObject", 500], ["other", "ListObjects", 7]], [["uploads", "2026-12-22", 900], ["uploads", "2026-12-23", 300]]));
    let status = await r2Status(settings(), NOW);
    expect(status.meters.classB.used).toBe(10);
    expect(status.meters.storage.used).toBe(300);
    expect(status.account).toMatchObject({ a: 7, b: 10, bytes: 300 });
    for (let i = 0; i < 3; i++) await store.read("file");
    await watchR2(settings(), NOW, cloudflare([["uploads", "GetObject", 11]]));
    status = await r2Status(settings(), NOW);
    expect(status.meters.classB.used).toBe(13);
  });

  it("keeps the bytes others stored when a new period's first answer has no storage in it yet", async () => {
    await watchR2(settings(), NOW, cloudflare([], [["uploads", "2026-12-23", 420]]));
    clock = new Date("2027-01-22T00:05:00Z");
    expect((await watchR2(settings(), clock, cloudflare([["uploads", "GetObject", 1]]))).meters.storage.used).toBe(420);
    expect((await watchR2(settings(), clock, cloudflare([], [["uploads", "2027-01-22", 0]]))).meters.storage.used).toBe(0);
  });

  it("queues its email even when the refused request rolls back", async () => {
    await db.delete(jobs).where(eq(jobs.kind, "r2-alerts"));
    await expect(requestTransaction(async () => {
      await queueR2Alerts();
      throw new Error("refused");
    })).rejects.toThrow("refused");
    expect(await db.select().from(jobs).where(eq(jobs.kind, "r2-alerts"))).toHaveLength(2);
  });

  it("treats an unreadable count as unknown, not zero, and says why", async () => {
    await expect(cloudflareUsage(settings(), { start: "2026-12-22", end: "2027-01-22", days: 31, elapsed: 2 }, NOW, (async () => Response.json({ data: { viewer: { accounts: [] } } })) as unknown as typeof fetch)).rejects.toThrow("no data for this account");
    const before = (await r2Status(settings(), NOW)).check.at;
    const status = await watchR2(settings(), new Date(NOW.getTime() + 60_000), (async () => Response.json({ errors: [{ message: "not authorized" }] }, { status: 403 })) as unknown as typeof fetch);
    expect(status.check).toMatchObject({ at: before, error: expect.stringContaining("not authorized") });
  });

  it("warns at 70% and 85%, used or expected, once each per period", async () => {
    await watchR2(settings(), NOW, cloudflare([["uploads", "PutObject", 36_000]]));
    await watchR2(settings(), NOW, cloudflare([["uploads", "PutObject", 36_500]]));
    const own = (await alerts()).filter((a) => a.id.includes(":classA:"));
    expect(own.map((a) => a.severity)).toEqual(["warning"]);
    await watchR2(settings(), NOW, cloudflare([["uploads", "PutObject", 43_000]]));
    expect((await alerts()).filter((a) => a.id.startsWith("uploads:2026-12-22:classA:")).map((a) => a.severity).sort()).toEqual(["urgent", "warning"]);
    // A forecast warns and stops nothing
    expect((await r2Status(settings(), NOW)).paused).toMatchObject({ a: null, b: null });
  });

  it("pauses on a charge and tells everyone; an operator's resume isn't overruled by the next round", async () => {
    const overage = cloudflare([["other", "PutObject", 1_000_001]]);
    const status = await watchR2(settings(), NOW, overage);
    expect(status.bill.now).toBe(4.5);
    expect(status.paused).toMatchObject({ a: "overage", b: "overage" });
    await deliverR2Alerts(settings(), NOW);
    expect(sent.mock.calls.filter(([e]) => e.subject.includes("may charge")).map(([e]) => e.to)).toEqual(["owner@todoi.test", "backup@todoi.test"]);
    await resumeR2("uploads", NOW);
    expect((await watchR2(settings(), NOW, overage)).paused).toMatchObject({ a: null, b: null });
  });

  it("pauses even when the email fails, sends it later, and goes to the backup when nobody acknowledged it", async () => {
    const queued = vi.fn(async () => { throw new Error("queue down"); });
    const store = storeWith({ b: 1 }, queued);
    await store.read("file");
    expect(await refused(store.read("file"))).toBe("share");
    expect(queued).toHaveBeenCalledOnce();
    sent.mockRejectedValueOnce(new Error("mail down"));
    await expect(deliverR2Alerts(settings(), NOW)).rejects.toThrow("mail down");
    expect(await refused(store.read("file"))).toBe("share");
    await deliverR2Alerts(settings(), NOW);
    await deliverR2Alerts(settings(), NOW);
    expect(sent.mock.calls.map(([e]) => e.to)).toEqual(["owner@todoi.test", "owner@todoi.test"]);
    const later = new Date(NOW.getTime() + 16 * 60_000);
    await deliverR2Alerts(settings(), later);
    await deliverR2Alerts(settings(), later);
    expect(sent.mock.calls.at(-1)![0]).toMatchObject({ to: "backup@todoi.test", subject: expect.stringContaining("Still waiting") });
    expect(sent).toHaveBeenCalledTimes(3);
    expect(sent.mock.calls.at(-1)![0].text).toContain("Estimated bill");
  });

  it("leaves the backup alone once the owner acknowledged a stop", async () => {
    const store = storeWith({ b: 0 });
    expect(await refused(store.read("file"))).toBe("share");
    await deliverR2Alerts(settings(), NOW);
    const [alert] = await alerts();
    expect(await acknowledgeR2Alert("uploads", alert!.id)).toBe(true);
    expect(await acknowledgeR2Alert("uploads", alert!.id)).toBe(false);
    await deliverR2Alerts(settings(), new Date(NOW.getTime() + 60 * 60_000));
    expect(sent).toHaveBeenCalledOnce();
  });

  it("holds everything while an operator has it paused", async () => {
    await pauseR2("uploads", "operator");
    expect(await refused(storeWith({}).read("file"))).toBe("operator");
    expect(warningsOf(await r2Status(settings(), NOW))).toEqual([]);
    await resumeR2("uploads");
    await storeWith({}).read("file");
    expect((await db.select().from(r2Usage).where(eq(r2Usage.bucket, "uploads")))[0]).toMatchObject({ b: 1 });
  });
});
