import { describe, expect, it } from "vitest";

import { coversDay, formatDay, isSpan, periodRange, periodTitle, placeSpans, rankChip, shiftPeriod, toISO, weeksFor, withUpcoming, type CalendarItem } from "./calendar";

const d = (s: string) => new Date(s + "T00:00:00");

describe("calendar model", () => {
  it("formats days as toLocaleDateString does, from kept formatters", () => {
    const shapes: Intl.DateTimeFormatOptions[] = [{ weekday: "short" }, { weekday: "long", month: "long", day: "numeric", year: "numeric" }, { month: "short", day: "numeric" }, { month: "long", day: "numeric" }];
    for (const day of [d("2026-09-01"), d("2026-12-31"), d("2027-02-28")]) for (const o of shapes) expect(formatDay(day, o)).toBe(day.toLocaleDateString("en-US", o));
  });
  it("builds Monday-based weeks covering the month", () => {
    const weeks = weeksFor(d("2026-09-15"), "month");
    expect(weeks[0]![0]!.getDay()).toBe(1);
    expect(weeks[0]![0]).toEqual(d("2026-08-31"));
    expect(weeks.at(-1)![6]).toEqual(d("2026-10-04"));
    expect(weeksFor(d("2026-09-15"), "week")).toHaveLength(1);
  });
  it("spans need a start and a due at least a day apart", () => {
    expect(isSpan({ start: "2026-09-01", due: "2026-09-03" })).toBe(true);
    expect(isSpan({ start: "2026-09-01", due: "2026-09-01" })).toBe(false);
    expect(coversDay({ start: "2026-09-01", due: "2026-09-03" }, d("2026-09-02"))).toBe(true);
    expect(coversDay({ due: "2026-09-03" }, d("2026-09-02"))).toBe(false);
  });
  it("lays overlapping spans into lanes and clips them to the week", () => {
    const days = weeksFor(d("2026-09-07"), "week")[0]!;
    const mk = (id: string, s: string, e: string) => ({ it: { id, title: id }, st: d(s), due: d(e) });
    const placed = placeSpans([mk("a", "2026-09-05", "2026-09-09"), mk("b", "2026-09-08", "2026-09-10"), mk("c", "2026-09-11", "2026-09-20")], days);
    expect(placed.map((p) => [p.it.id, p.lane, p.c1, p.c2, p.contL, p.contR])).toEqual([
      ["a", 0, 0, 2, true, false],
      ["b", 1, 1, 3, false, false],
      ["c", 0, 4, 6, false, true],
    ]);
  });
  it("ranks overdue before open before done, shifts periods and titles them", () => {
    const today = d("2026-09-10");
    expect(rankChip({ due: "2026-09-01" }, today)).toBe(0);
    expect(rankChip({ due: "2026-09-20" }, today)).toBe(1);
    expect(rankChip({ due: "2026-09-01", done: true }, today)).toBe(2);
    expect(shiftPeriod(d("2026-01-31"), "month", 1).getMonth()).toBe(1);
    expect(periodTitle(d("2026-09-10"), "month")).toBe("September 2026");
    expect(periodTitle(d("2026-09-10"), "week")).toBe("Sep 7 – 13, 2026");
    expect(periodTitle(d("2026-12-30"), "week")).toBe("Dec 28, 2026 – Jan 3, 2027");
  });
});

describe("previews of a repeating Item", () => {
  const weekly: CalendarItem = { id: "w", title: "Weekly report", due: "2026-09-10", repeat: { freq: "weekly" } };
  const previews = (item: CalendarItem, from: string, to: string, today = "2026-09-10") => withUpcoming([item], from, to, today).filter((x) => x.upcoming).map((x) => x.due);

  it("land on the later dates inside the range, after the Item itself", () => {
    const all = withUpcoming([weekly], "2026-08-31", "2026-10-04", "2026-09-10");
    expect(all[0]).toBe(weekly);
    expect(all.slice(1).map((x) => [x.id, x.due, x.upcoming])).toEqual([["w", "2026-09-17", true], ["w", "2026-09-24", true], ["w", "2026-10-01", true]]);
    // A range that starts later is reached from the due date, so the rhythm holds.
    expect(previews(weekly, "2026-11-01", "2026-11-15")).toEqual(["2026-11-05", "2026-11-12"]);
  });
  it("follow the rule's weekdays, interval and end", () => {
    expect(previews({ ...weekly, repeat: { freq: "weekly", interval: 2, byWeekday: [1, 4] } }, "2026-09-01", "2026-09-30")).toEqual(["2026-09-21", "2026-09-24"]);
    expect(previews({ ...weekly, repeat: { freq: "weekly", ends: { type: "on", date: "2026-09-20" } } }, "2026-09-01", "2026-09-30")).toEqual(["2026-09-17"]);
    // 3 times, of which one is completed: the current date and one more.
    expect(previews({ ...weekly, repeat: { freq: "weekly", ends: { type: "after", count: 3 } }, repeatCount: 1 }, "2026-09-01", "2026-09-30")).toEqual(["2026-09-17"]);
  });
  it("leave an overdue Item's missed dates empty", () => {
    expect(previews({ ...weekly, due: "2026-08-20" }, "2026-08-01", "2026-09-20")).toEqual(["2026-09-10", "2026-09-17"]);
  });
  it("carry nothing of the current occurrence, and rank last in a day", () => {
    const [, next] = withUpcoming([{ ...weekly, start: "2026-09-08", dueState: "overdue", blocked: "Blocked", subitems: [{ id: "s", title: "Step", done: true }] }], "2026-09-11", "2026-09-17", "2026-09-10");
    expect(next).toMatchObject({ due: "2026-09-17", start: null, dueState: undefined, blocked: undefined, subitems: undefined });
    expect(rankChip(next!, d("2026-09-10"))).toBe(3);
  });
  it("skip closed Items, Items that don't repeat and Items without a due date", () => {
    const items: CalendarItem[] = [{ ...weekly, done: true }, { ...weekly, repeat: null }, { ...weekly, due: null }];
    expect(withUpcoming(items, "2026-09-01", "2026-09-30", "2026-09-10")).toBe(items);
  });
  it("cover the days each period shows", () => {
    const range = (period: Parameters<typeof periodRange>[1]) => periodRange(d("2026-09-15"), period).map((x) => toISO(x));
    expect(range("day")).toEqual(["2026-09-15", "2026-09-15"]);
    expect(range("week")).toEqual(["2026-09-14", "2026-09-20"]);
    expect(range("month")).toEqual(["2026-08-31", "2026-10-04"]);
    expect(range("year")).toEqual(["2026-01-01", "2026-12-31"]);
  });
});
