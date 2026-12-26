// Completion rules, shared so the API applies them and the client predicts them identically
// (DESIGN.md › Recurring item completion, Lists & Status linking). Pure: no I/O, no zod.
import { addDays, addMonths, daysBetweenISO, parseDateValue, shiftISO, toISO, type DateInput } from "./dates";
import { isClosedStatus, type ItemStatus } from "./item-status";
import type { RepeatRule } from "./items";

/** Monday-based week index of a date (days since epoch Monday, divided by 7). */
const weekIndex = (d: Date) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000 + 3) / 7);

/** Next occurrence (ISO) after `from`, honouring interval and weekdays; null once the rule has ended. `count` = occurrences already completed. */
export function nextOccurrence(rule: RepeatRule | null | undefined, from: DateInput, count = 0): string | null {
  const d = parseDateValue(from);
  if (!rule || !d) return null;
  const n = Math.max(1, rule.interval ?? 1);
  let x = new Date(d);
  if (rule.freq === "daily") x = addDays(d, n);
  else if (rule.freq === "weekly") {
    const days = (rule.byWeekday?.length ? rule.byWeekday : [d.getDay()]).slice().sort((a, b) => a - b);
    const w0 = weekIndex(d);
    let found: Date | null = null;
    for (let i = 1; i <= 7 * n + 7 && !found; i++) {
      const c = addDays(d, i);
      if (days.includes(c.getDay()) && (weekIndex(c) - w0) % n === 0) found = c;
    }
    x = found ?? addDays(d, 7 * n);
  } else if (rule.freq === "monthly") x = addMonths(d, n);
  // Kept inside the month, so a Jan 31 or Feb 29 item does not spill into the next month.
  else if (rule.freq === "yearly") x = addMonths(d, 12 * n);
  const e = rule.ends;
  const iso = toISO(x)!;
  if (e?.type === "on" && e.date && iso > e.date) return null;
  if (e?.type === "after" && e.count && count + 1 >= e.count) return null;
  return iso;
}

/** The fields completion reads and writes. */
export interface CompletionFields {
  status: ItemStatus | null;
  priorStatus: ItemStatus | null;
  done: boolean;
  dueDate: string | null;
  /** Moves with the due, so an occurrence keeps its length */
  startDate?: string | null;
  repeatRule: RepeatRule | null;
  repeatCount: number;
}
type StatusFields = Pick<CompletionFields, "status" | "done" | "priorStatus">;

/**
 * The one status invariant: done ⇔ a closed Status (Done or Canceled). Closing (checkbox, Status, a Done or Canceled
 * list, import) remembers the open Status to reopen with, also from Done to Canceled; any other Status clears it.
 */
export function statusChange(cur: StatusFields, status: ItemStatus | null): StatusFields {
  if (isClosedStatus(status)) return { status, done: true, priorStatus: cur.done || isClosedStatus(cur.status) ? cur.priorStatus : cur.status };
  return { status, done: false, priorStatus: null };
}

/** A new item's status fields: not done, nothing to reopen to, in the given Status. */
export const initialStatus = (status: ItemStatus | null): StatusFields => statusChange({ status: null, done: false, priorStatus: null }, status);

/** Unchecking (a Done or a Canceled item): back to the remembered Status. */
export const reopen = (cur: StatusFields): StatusFields => ({ status: isClosedStatus(cur.priorStatus) ? null : cur.priorStatus, done: false, priorStatus: null });

/** One completed occurrence of a recurring item: from which due, to which (null once the rule has ended). */
export interface Occurrence {
  from: string;
  next: string | null;
  count: number;
  ended: boolean;
  /** The Subitems the move to the next due unticked (`untickForNext`), which its Undo ticks again; present when there were any */
  unticked?: string[];
}

/**
 * Checking an item done. A recurring item with a due moves to its next occurrence and stays open; on its
 * last occurrence it is done like any other item.
 */
export function complete(cur: CompletionFields): { patch: Partial<CompletionFields>; occurrence: Occurrence | null } {
  if (!cur.done && cur.repeatRule && cur.dueDate) {
    const next = nextOccurrence(cur.repeatRule, cur.dueDate, cur.repeatCount);
    const count = cur.repeatCount + 1;
    const occurrence = { from: cur.dueDate, next, count, ended: !next };
    const startDate = next && cur.startDate ? { startDate: shiftISO(cur.startDate, daysBetweenISO(cur.dueDate, next)) } : {};
    return { patch: next ? { dueDate: next, ...startDate, repeatCount: count } : { ...statusChange(cur, "DONE"), repeatCount: count }, occurrence };
  }
  return { patch: statusChange(cur, "DONE"), occurrence: null };
}

/**
 * Subitems belong to the occurrence they were ticked in: when a recurring item moves on to its next
 * due, each ticked one among `subitems` (its live descendants, every level) reopens to the Status it had, so a weekly
 * checklist starts again at "0 of 3". On the last occurrence the item is done and they stay as they are.
 */
export function untickForNext<T extends StatusFields & { id: string }>(occurrence: Occurrence | null, subitems: readonly T[]): Array<{ id: string; patch: StatusFields }> {
  if (!occurrence?.next) return [];
  return subitems.filter((s) => s.done).map((s) => ({ id: s.id, patch: reopen(s) }));
}

/** The Undo of that: a Subitem the move unticked is Done again, remembering the Status it had reopened to. */
export const retick = (cur: StatusFields): StatusFields => statusChange(cur, "DONE");

/**
 * A done / Status request applied to an item — the same function behind the API and the optimistic patch.
 * `done: true` completes (a recurring item moves on); a Status, Done included, is set as given.
 * `ifDue` is the due the request was made for: when a recurring item has already moved on from it,
 * the completion was applied before (a retry) and changes nothing.
 */
export function applyCompletion(cur: CompletionFields, { done, status, ifDue }: { done?: boolean; status?: ItemStatus | null; ifDue?: string }): { patch: Partial<CompletionFields>; occurrence: Occurrence | null } {
  if (done === true && cur.repeatRule && ifDue !== undefined && cur.dueDate !== ifDue) return { patch: {}, occurrence: null };
  // Cancel Item: closes as Canceled (a recurring item ends, not rolls on), and may move like a check (`checkedMoveTarget`).
  if (done === true && status === "CANCELED") return { patch: statusChange(cur, status), occurrence: null };
  if (done === true) return complete(cur);
  if (done === false) return { patch: status === undefined ? reopen(cur) : statusChange(cur, status), occurrence: null };
  return { patch: status === undefined ? {} : statusChange(cur, status), occurrence: null };
}

/**
 * "Status follows List": the Status a list's role gives an item moved into it from another list, or null when the move
 * leaves the Status alone (the setting off, a list without a role, the item already in that Status). The API applies it
 * to every move and the client predicts it, so the item window never shows a Status the reply is about to change.
 */
export const arrivingRole = (dest: { id: string; statusRole: ItemStatus | null }, linkStatuses: boolean | null | undefined, item: { listId: string; status: ItemStatus | null }) =>
  dest.id !== item.listId && dest.statusRole && linkStatuses && dest.statusRole !== item.status ? dest.statusRole : null;

/** What "Checked items move to Done" reads from a project: the setting, the one it follows, and the lists. */
export interface CheckedMoveProject {
  checkedMove: boolean | null;
  linkStatuses: boolean;
  /** In board order */
  lists: ReadonlyArray<{ id: string; statusRole: ItemStatus | null; hidden: boolean }>;
}
/** The setting's effective value: unset, it follows "Status follows List". */
export const movesOnCheck = (project: Pick<CheckedMoveProject, "checkedMove" | "linkStatuses">) => project.checkedMove ?? project.linkStatuses;

/**
 * Where a check or uncheck takes a project item when "Checked items move to Done" is on, or null when it stays.
 * Checked: to the first visible list with the Done role; Cancel Item (`closedAs` Canceled): to the first visible list
 * with the Canceled role, and without one it stays. Unchecked in a Done- or Canceled-role list: back to the list the
 * close moved it out of, while that list exists. Subitems stay with their item; an Inbox item has no project.
 * `item` is the state before; `done` whether the request left the item done (a recurring item that rolls on stays open).
 */
export function checkedMoveTarget(
  item: { listId: string; parentItemId: string | null; priorListId?: string | null; done: boolean },
  done: boolean,
  project: CheckedMoveProject | null | undefined,
  closedAs: ItemStatus | null = "DONE",
): string | null {
  if (!project || item.parentItemId || done === item.done || !movesOnCheck(project)) return null;
  const roleOf = (id: string) => project.lists.find((l) => l.id === id)?.statusRole ?? null;
  if (done) {
    const role = closedAs === "CANCELED" ? "CANCELED" : "DONE";
    const dest = project.lists.find((l) => l.statusRole === role && !l.hidden);
    return dest && dest.id !== item.listId ? dest.id : null;
  }
  const back = item.priorListId;
  return back && back !== item.listId && isClosedStatus(roleOf(item.listId)) && project.lists.some((l) => l.id === back) ? back : null;
}
