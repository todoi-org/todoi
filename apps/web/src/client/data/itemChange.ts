// The Item and List changes on their way to the server, in the order they were made. The Undo history goes by that order,
// not by the order of the answers (app/feedback.ts). Read from TanStack Query's register of requests, so whoever makes a
// change has nothing to report.
import type { Mutation, MutationCache } from "@tanstack/react-query";

/** Marks the requests that count (mutations.ts) */
export const ITEM_CHANGE = ["item-change"] as const;

/** One change someone made: one request, or several sent in turn (a bulk move) */
export interface Change {
  /** Its place among all changes: the number of its first request */
  at: number;
  /** The screen it was made on (feedback.ts › scope) */
  scope: string;
  /** What it changed: the one Item (or List) of its first request */
  item: unknown;
  requests: number;
  /** How many of them have no answer yet */
  open: number;
  saved: boolean;
  /** An Undo put the same back while one of its requests waited, offline */
  takenBack: boolean;
  /** It is an Undo */
  undo: boolean;
}

export interface Changes {
  /** The place after everything made so far */
  now: () => number;
  /** The change whose answer is being handled right now, for the toast it raises */
  answered: () => Change | null;
  /** The newest change without its answer, of those made up to that place; an Undo is none */
  waiting: (upTo: number) => Change | null;
}
export const NO_CHANGES: Changes = { now: () => 0, answered: () => null, waiting: () => null };

const counts = (m: Mutation) => m.options.mutationKey?.[0] === ITEM_CHANGE[0];
const fieldsOf = (vars: unknown) => (vars ?? {}) as Record<string, unknown>;
/** The same Item or List, and a field both set */
const overlap = (a: Record<string, unknown>, b: Record<string, unknown>) => a.id !== undefined && a.id === b.id && Object.keys(a).some((k) => k !== "id" && k !== "quiet" && k in b);

export function followChanges(cache: MutationCache, screen: () => { scope: string; undoing: boolean }): Changes {
  const changes = new Map<number, Change>();
  let latest = 0;
  let answered: Change | null = null;
  cache.subscribe((event) => {
    if (event.type === "added") latest = event.mutation.mutationId;
    if (event.type === "removed") changes.delete(event.mutation.mutationId);
    if ((event.type !== "added" && event.type !== "updated") || !counts(event.mutation)) return;
    const { mutationId: id } = event.mutation;
    if (event.type === "added") {
      // Sent while an answer is being handled: the same change goes on, to the next Item of a selection
      const change = answered ?? { at: id, scope: screen().scope, item: undefined, requests: 0, open: 0, saved: false, takenBack: false, undo: false };
      change.requests++;
      change.open++;
      changes.set(id, change);
      return;
    }
    const change = changes.get(id);
    if (!change) return;
    const { action } = event;
    if (action.type === "pending" && change.requests === 1) change.item = fieldsOf(action.variables).id;
    // An Undo's own requests are `quiet`; the others sent while it runs are new changes
    const back = action.type === "pending" && screen().undoing ? fieldsOf(action.variables) : {};
    if (back.quiet) {
      change.undo = true;
      for (const m of cache.getAll()) if (m.mutationId < id && m.state.status === "pending" && overlap(back, fieldsOf(m.state.variables))) {
        const earlier = changes.get(m.mutationId);
        if (earlier && earlier !== change) earlier.takenBack = true;
      }
    }
    if (action.type !== "success" && action.type !== "error") return;
    change.open--;
    if (action.type === "success") change.saved = true;
    // Whoever waited for the answer runs before the next task
    answered = change;
    setTimeout(() => { if (answered === change) answered = null; }, 0);
  });
  return {
    now: () => latest + 0.5,
    answered: () => answered,
    waiting: (upTo) => {
      let newest: Change | null = null;
      for (const change of changes.values()) if (change.open > 0 && !change.undo && change.at <= upTo && change.at > (newest?.at ?? -1)) newest = change;
      return newest;
    },
  };
}
