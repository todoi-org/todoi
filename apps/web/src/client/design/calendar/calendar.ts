// Calendar model — pure helpers shared by the grid, the day list and the year view. Items land on
// their due day; an item with a start and a due at least a day apart is a span. Open items without a
// due date sit in the "No date" tray beside the Month and Week grids. Spec: DESIGN.md › Views › Calendar.
import { addDays, addMonths, daysBetween, daysBetweenISO, parseDateValue, sameDay, toISO } from "../core/dates";
import { nextOccurrence, type RepeatRule } from "../core/repeat";

export type { DateInput } from "../core/dates";
export { addDays, daysBetween, daysBetweenISO, parseDateValue, sameDay, toISO };

export interface CalendarLabel {
  color: string;
  text?: string;
}
export interface CalendarItem {
  id: string;
  title: string;
  itemId?: string;
  labels?: CalendarLabel[];
  done?: boolean;
  /** Closed as Canceled: a neutral cross instead of the green check */
  canceled?: boolean;
  due?: string | null;
  /** The due time ("HH:MM"): chips show it and a day lists timed Items in time order */
  time?: string | null;
  start?: string | null;
  /** Its repeat rule, and how many occurrences are completed: `withUpcoming` reads the next dates from them */
  repeat?: RepeatRule | null;
  repeatCount?: number;
  /** A preview of a repeating Item on a later date (`withUpcoming`): it opens the Item, and can't be dragged or ticked */
  upcoming?: boolean;
  /** The item's list, after the key on a "No date" tray row */
  listName?: string;
  /** The ListRow fields the day list shows */
  priority?: "Urgent" | "High" | "Medium" | "Low";
  assignees?: Array<{ name: string; src?: string; color?: string }>;
  subitems?: Array<{ id: string; title: string; itemId?: string; done: boolean }>;
  attachments?: number;
  dueState?: "default" | "overdue" | "complete";
  /** It waits on another Item that is still open: the hint of its red ban ("Blocked by HE-115 · …") */
  blocked?: string;
}

/** dataTransfer type a "No date" tray row adds to its drag: a day takes it as "set the due date", the tray ignores it. */
export const TRAY_DRAG_TYPE = "application/x-td-undated";
/** dataTransfer type a grid chip or span bar adds to its drag: the tray takes it as "clear the due date". */
export const CHIP_DRAG_TYPE = "application/x-td-calendar-item";

/** Has no due date (start-only items count as undated) */
export const isUndated = (it: Pick<CalendarItem, "due">): boolean => !parseDateValue(it.due);

export type CalendarPeriod = "day" | "week" | "month" | "year";

/** Monday-based by default (weekStartsOn 1); 0 for Sunday. */
export const startOfWeek = (d: Date, ws = 1): Date => addDays(d, -((d.getDay() - ws + 7) % 7));

/** A start before the due: drawn as a bar across the days. Counted in calendar days, so a DST night does not shorten it. */
export const isSpan = (it: Pick<CalendarItem, "start" | "due">): boolean => {
  const st = parseDateValue(it.start), due = parseDateValue(it.due);
  return !!(st && due && daysBetween(st, due) >= 1);
};

export const coversDay = (it: Pick<CalendarItem, "start" | "due">, d: Date): boolean => {
  const due = parseDateValue(it.due);
  return isSpan(it) ? d >= parseDateValue(it.start)! && d <= due! : sameDay(due, d);
};

/** The weeks a period shows: one for "week", every week touching the month for "month". */
export function weeksFor(date: Date, period: "week" | "month", ws = 1): Date[][] {
  if (period === "week") {
    const a = startOfWeek(date, ws);
    return [Array.from({ length: 7 }, (_, i) => addDays(a, i))];
  }
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  let cur = startOfWeek(new Date(date.getFullYear(), date.getMonth(), 1), ws);
  const out: Date[][] = [];
  do {
    out.push(Array.from({ length: 7 }, (_, i) => addDays(cur, i)));
    cur = addDays(cur, 7);
  } while (cur <= last);
  return out;
}

/** The first and last day a period shows, a month's days of its neighbours included. */
export function periodRange(date: Date, period: CalendarPeriod, ws = 1): [from: Date, to: Date] {
  if (period === "day") return [date, date];
  if (period === "year") return [new Date(date.getFullYear(), 0, 1), new Date(date.getFullYear(), 11, 31)];
  const weeks = weeksFor(date, period, ws);
  return [weeks[0]![0]!, weeks.at(-1)![6]!];
}

/**
 * The Items plus a preview of each open repeating one on its later dates between two days (ISO), by the rule that
 * ticking it follows. None before today: an overdue Item's missed dates stay empty. A preview is one day, its due.
 */
export function withUpcoming(items: CalendarItem[], from: string, to: string, today: string): CalendarItem[] {
  const first = from > today ? from : today;
  const previews: CalendarItem[] = [];
  for (const it of items) {
    if (!it.repeat || it.done) continue;
    let count = it.repeatCount ?? 0;
    for (let due = nextOccurrence(it.repeat, it.due, count); due && due <= to; due = nextOccurrence(it.repeat, due, ++count))
      // What belongs to the current occurrence (its Subitems' ticks, overdue, blocked) says nothing about a later one.
      if (due >= first) previews.push({ ...it, due, start: null, upcoming: true, subitems: undefined, dueState: undefined, blocked: undefined });
  }
  return previews.length ? [...items, ...previews] : items;
}

/** Overdue first, then open, then done, then previews of a repeat — the chip order inside a day. */
export const rankChip = (it: Pick<CalendarItem, "done" | "due" | "upcoming">, today: Date): number => {
  const due = parseDateValue(it.due);
  if (it.upcoming) return 3;
  if (it.done) return 2;
  if (due && due < today) return 0;
  return 1;
};

export interface SpanPlacement {
  it: CalendarItem;
  st: Date;
  due: Date;
  lane: number;
  /** Column range inside the week, 0–6 */
  c1: number;
  c2: number;
  /** Continues from the previous / into the next week */
  contL: boolean;
  contR: boolean;
}

/** Lay a week's spans into lanes (first fit); longer spans first so they stay on top. */
export function placeSpans(spans: Array<{ it: CalendarItem; st: Date; due: Date }>, days: Date[]): SpanPlacement[] {
  const a = days[0]!, b = days[6]!;
  const rows: Array<Array<{ st: Date; due: Date }>> = [];
  const out: SpanPlacement[] = [];
  for (const s of spans) {
    if (s.due < a || s.st > b) continue;
    let lane = 0;
    while ((rows[lane] ?? []).some((x) => !(s.due < x.st || s.st > x.due))) lane++;
    (rows[lane] = rows[lane] ?? []).push(s);
    out.push({ ...s, lane, c1: Math.max(0, daysBetween(a, s.st)), c2: Math.min(6, daysBetween(a, s.due)), contL: s.st < a, contR: s.due > b });
  }
  return out;
}

/** Shift a cursor date by n periods. */
export function shiftPeriod(c: Date, period: CalendarPeriod, n: number): Date {
  if (period === "month") return new Date(c.getFullYear(), c.getMonth() + n, Math.min(c.getDate(), 28));
  if (period === "week") return addDays(c, 7 * n);
  if (period === "day") return addDays(c, n);
  return addMonths(c, 12 * n);
}

// One formatter per shape, made once (as core/dates.ts does): `toLocaleDateString` builds a new formatter on every call,
// and a month's grid formats each of its 42 days twice, which was a tenth of a switch to the Calendar.
const FORMATS = new Map<string, Intl.DateTimeFormat>();
/** `x.toLocaleDateString("en-US", o)`, from a kept formatter */
export function formatDay(x: Date, o: Intl.DateTimeFormatOptions): string {
  const k = JSON.stringify(o);
  let fmt = FORMATS.get(k);
  if (!fmt) FORMATS.set(k, (fmt = new Intl.DateTimeFormat("en-US", o)));
  return fmt.format(x);
}
const f = formatDay;

/** The header title for a period: "September 2026", "Sep 7 – 13, 2026", "Monday, September 7, 2026", "2026". */
export function periodTitle(cursor: Date, period: CalendarPeriod, ws = 1): string {
  if (period === "year") return String(cursor.getFullYear());
  if (period === "day") return f(cursor, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  if (period === "week") {
    const a = startOfWeek(cursor, ws), b = addDays(a, 6);
    if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${f(a, { month: "short", day: "numeric" })} – ${b.getDate()}, ${b.getFullYear()}`;
    if (a.getFullYear() === b.getFullYear()) return `${f(a, { month: "short", day: "numeric" })} – ${f(b, { month: "short", day: "numeric" })}, ${b.getFullYear()}`;
    return `${f(a, { month: "short", day: "numeric", year: "numeric" })} – ${f(b, { month: "short", day: "numeric", year: "numeric" })}`;
  }
  return f(cursor, { month: "long", year: "numeric" });
}
