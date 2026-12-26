import { describe, expect, it } from "vitest";

import { classOf, estimateBill, gbMonths, periodOf, R2_FREE, R2_SHARES } from "./r2Budget";

const at = (iso: string) => new Date(iso);

describe("the R2 budget", () => {
  it("estimates the bill as Cloudflare does: nothing inside the allowance, then whole units", () => {
    expect(estimateBill({ gbMonths: 10, a: 1_000_000, b: 10_000_000 })).toBe(0);
    expect(estimateBill({ gbMonths: 0, a: 1_000_001, b: 0 })).toBe(4.5);
    // The guide's loop: 24 million Class A calls
    expect(estimateBill({ gbMonths: 0, a: 24_000_000, b: 0 })).toBe(103.5);
    expect(estimateBill({ gbMonths: 11.1, a: 0, b: 10_000_001 })).toBeCloseTo(2 * 0.0185 + 0.36);
  });

  it("leaves 15% of every allowance to nobody", () => {
    for (const m of ["bytes", "a", "b"] as const) expect(R2_SHARES.staging[m] + R2_SHARES.production[m]).toBeLessThanOrEqual(R2_FREE[m] * 0.85);
  });

  it("follows Cloudflare's billing day over months and years", () => {
    expect(periodOf(at("2026-12-22T00:00:00Z"), 22)).toEqual({ start: "2026-12-22", end: "2027-01-22", days: 31, elapsed: 1 });
    expect(periodOf(at("2027-01-21T23:59:59Z"), 22)).toMatchObject({ start: "2026-12-22", elapsed: 31 });
    expect(periodOf(at("2027-03-01T12:00:00Z"), 28)).toMatchObject({ start: "2027-02-28", days: 28, elapsed: 2 });
  });

  it("averages daily peaks: 6 GB for 20 days and 9 GB for 10 is 7 GB-months", () => {
    const period = { start: "2026-09-01", end: "2026-10-01", days: 30, elapsed: 30 };
    expect(gbMonths([{ day: "2026-09-01", bytes: 6e9 }, { day: "2026-09-21", bytes: 9e9 }], period, 0)).toBeCloseTo(7);
    // What was there before the period counts from its first day
    expect(gbMonths([{ day: "2026-08-20", bytes: 3e9 }], period, 0)).toBeCloseTo(3);
    expect(gbMonths([], { ...period, elapsed: 10 }, 3e9, true)).toBeCloseTo((3 + 60) / 30);
  });

  it("bills an operation it doesn't know as the dearer class", () => {
    expect([classOf("DeleteObject"), classOf("GetObject"), classOf("PutObject"), classOf("SomethingNew")]).toEqual([null, "B", "A", "A"]);
  });
});
