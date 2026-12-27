// App-level feedback: the one Toast (undoable outcomes only) and the session undo stack behind Z.
// Every undoable mutation pushes {message, restore} here the moment it raises its toast; the Toast is
// the whole undo GUI. Spec: DESIGN.md › Toasts, Undo history.
import { create } from "zustand";

import { atBase, currentPath } from "../basePath";
import { ApiError, errorMessage } from "../data/api";
import { NO_CHANGES, type Change, type Changes } from "../data/itemChange";
import { copyText } from "../design/core/clipboard";
import type { IconName } from "../design/core/Icon";
import { UNDO_DEPTH, undoneMessage, type UndoEntry } from "../design/core/undoStack";

export interface ToastState {
  message: string;
  icon?: IconName;
  meta?: string;
  /** Present on undoable outcomes */
  undo?: () => void;
  /** What the undo stack calls this outcome when `message` carries extra detail @default message */
  history?: string;
  /** Label of the action button @default "Undo" */
  actionLabel?: string;
  /** The action is not an undo (e.g. Retry), so the toast does not offer it under Z */
  standalone?: boolean;
  /** Work in progress ("Undoing…"): it stays until its outcome replaces it, however long that takes */
  busy?: boolean;
  /** A condition that still holds (a paused sync): it stays until dismissed or replaced, not for the usual few seconds */
  sticky?: boolean;
  /** Who raised it, so they can take it back when the condition ends (`dismissTagged`) */
  tag?: string;
  /** A second action: the way to where the outcome went ("Show Archive"); it dismisses the toast */
  link?: { label: string; onClick: () => void };
  /** The outcome sends the person to another screen (a Project archived from its own settings): it keeps its Undo
   *  through that one change of screen */
  carry?: boolean;
}

type ShownToast = ToastState & { key: number; /** What its Undo takes back */ entry?: UndoEntry };

interface FeedbackStore {
  toast: ShownToast | null;
  /** An outcome saved after a newer change had its toast: told once that one has gone */
  later: ShownToast | null;
  stack: UndoEntry[];
  /** Raise a toast; with `restore` it is undoable and lands on the stack. */
  notify: (t: ToastState & { restore?: UndoEntry["restore"] }) => void;
  dismiss: () => void;
  /** Take back the toast raised with this tag, if it is still the one showing */
  dismissTagged: (tag: string) => void;
  /** Z / Ctrl+Z, or the button of a toast, which passes its own entry: removed only after restoration succeeds. */
  undo: (offered?: UndoEntry, retry?: boolean) => Promise<void>;
  undoing: UndoEntry | null;
  /** The screen the history belongs to (project id or path); changing it clears the stack. */
  scope: string;
  setScope: (scope: string) => void;
  /** A quiet outcome for screen readers only (a same-list reorder); `key` makes a repeat announce again. */
  announcement: { text: string; key: number } | null;
  announce: (text: string) => void;
}

let seq = 0;

/** The changes on their way to the server, in the order they were made. Set by the query client, which imports this module. */
let changes: Changes = NO_CHANGES;
export const undoInOrderOf = (made: Changes) => void (changes = made);
/** How long Undo waits for an answer before it says so instead */
const SAVING_LIMIT_MS = 10_000;
/** Undo was asked, and waits for the one before it or for its change to be saved */
let waiting = false;
let awaited: Change | null = null;
const moment = () => new Promise((resolve) => setTimeout(resolve, 30));
const offline = () => navigator.onLine === false;
/** A toast with an Undo that can still be used: a late outcome waits for it */
const offers = (t: ShownToast | null) => !!t?.undo && !t.sticky;

export const useFeedback = create<FeedbackStore>()((set, get) => ({
  toast: null,
  later: null,
  stack: [],
  undoing: null,
  notify: ({ restore, ...t }) => {
    const change = changes.answered();
    // Undone before it was saved. A change to several Items still stands for the others.
    if (change?.takenBack && change.requests === 1) return;
    const toast: ShownToast = { ...t, key: ++seq };
    if (!restore) return set({ toast });
    // Made on a screen that is gone: said, but what Undo takes back here is this screen's
    if (change && change.scope !== get().scope) return set(waiting || offers(get().toast) ? { later: { ...toast, undo: undefined } } : { toast: { ...toast, undo: undefined } });
    const entry: UndoEntry = { message: t.history ?? t.message, restore, at: change?.at ?? changes.now(), item: change?.requests === 1 ? change.item : undefined };
    const stack = [entry, ...get().stack].sort((a, b) => b.at - a.at).slice(0, UNDO_DEPTH);
    // Behind ten newer ones it has no place left
    const shown = stack.includes(entry) ? { ...toast, undo: () => get().undo(entry), entry } : { ...toast, undo: undefined };
    set(waiting || (stack[0] !== entry && offers(get().toast)) ? { stack, later: change && change === awaited ? (get().later ?? shown) : shown } : { stack, toast: shown });
  },
  dismiss: () => {
    // Undone meanwhile, or being undone: nothing left to tell
    const { later, stack, undoing } = get();
    set({ toast: later && (!later.entry || (stack.includes(later.entry) && later.entry !== undoing)) ? later : null, later: null });
  },
  dismissTagged: (tag) => {
    if (get().toast?.tag === tag) get().dismiss();
  },
  undo: async (offered, retry) => {
    const { scope, toast, undoing } = get();
    // One at a time. What the toast offers while one is running comes after it.
    if (waiting || (undoing && !toast?.undo)) return;
    const stack = get().stack.filter((e) => e !== undoing);
    const said = offered ?? toast?.entry;
    let entry = said && stack.includes(said) ? said : stack[0];
    // The last change made is the one to undo, also while it is still being saved: not the one before it, nor one made
    // while Undo waits. Offline a change waits for the connection, so Undo doesn't wait for it.
    const upTo = changes.now();
    const unsaved = offline() ? null : changes.waiting(upTo);
    // A button takes back what its toast says, or the newer change to that same Item
    const other = !!offered && entry === offered && (retry || unsaved?.item === undefined || unsaved.item !== offered.item);
    const last = unsaved && !other && !(stack[0] && stack[0].at > unsaved.at) ? unsaved : null;
    if (undoing || last) {
      const key = ++seq;
      const ours = () => get().toast?.key === key;
      const here = () => get().scope === scope;
      // Refused, or saved with its Undo. Saved without one, the last change that has one follows.
      const settled = () => !last || !changes.waiting(upTo) || (last.open === 0 && (!last.saved || get().stack.some((e) => e.at === last.at)));
      waiting = true;
      awaited = last;
      set({ toast: { key, message: "Undoing…", icon: "undo-2", busy: true } });
      const busy = () => !!get().undoing || !settled();
      for (const started = Date.now(); busy() && !offline() && here() && Date.now() - started < SAVING_LIMIT_MS; ) await moment();
      waiting = false;
      awaited = null;
      // Another screen by now, or refused (its reason is showing): an older change isn't what Undo was for
      if (!here() || (last && !busy() && !last.saved)) return void (ours() && get().dismiss());
      if (busy()) return void (ours() && set({ toast: { key: ++seq, message: `Your last ${get().undoing ? "Undo" : "change"} is still being saved. Try Undo again in a moment.`, icon: "circle-alert" } }));
      if (last) entry = get().stack.find((e) => (offered ? e.at === last.at && e.item === offered.item : e.at <= upTo)) ?? entry;
      if (!entry && ours()) get().dismiss();
    }
    if (!entry) return;
    const toastKey = ++seq;
    set({ undoing: entry, toast: { key: toastKey, message: "Undoing…", icon: "undo-2", busy: true } });
    try {
      const result = await entry.restore();
      // A newer outcome or navigation may have arrived while the request was pending.
      if (!get().stack.includes(entry)) return;
      const rest = get().stack.filter((e) => e !== entry);
      set({ stack: rest });
      if (get().toast?.key === toastKey) set({ toast: { key: ++seq, message: undoneMessage(entry, result), icon: "undo-2", meta: rest.length ? `${rest.length} more` : undefined, undo: rest.length ? () => get().undo() : undefined, actionLabel: rest.length ? "Undo more" : undefined } });
    } catch (error) {
      if (!get().stack.includes(entry)) return;
      const failed: ShownToast = { key: ++seq, message: "Couldn't undo. " + errorMessage(error), icon: "circle-alert", undo: () => get().undo(entry, true), actionLabel: "Retry Undo", entry };
      set(get().toast && get().toast?.key !== toastKey ? { later: failed } : { toast: failed });
    } finally {
      if (get().undoing === entry) set({ undoing: null });
    }
  },
  announcement: null,
  announce: (text) => set({ announcement: { text, key: ++seq } }),
  scope: "",
  setScope: (scope) => {
    if (scope === get().scope) return;
    const toast = get().undoing ? null : get().toast;
    // A carried outcome keeps its entry (the newest) and its Undo for this one change of screen.
    if (toast?.carry && toast.undo) return set({ scope, stack: get().stack.slice(0, 1), undoing: null, toast: { ...toast, carry: false } });
    // A sticky toast's action isn't an undo on this screen's stack (a paused sync's Resolve): whoever raised it takes it back.
    const said = (t: ShownToast | null) => t && { ...t, undo: undefined, entry: undefined };
    const shown = toast?.sticky ? toast : said(toast);
    const later = said(get().later);
    set({ scope, stack: [], undoing: null, toast: shown ?? later, later: shown ? later : null });
  },
}));

/**
 * Explain a request that failed: the server's reason (with a reference for server faults), and a way
 * forward where there is one, e.g. Log in when the session has ended. The query client calls this for
 * every failed mutation unless the call passed `quiet` because it shows the reason next to its own draft.
 */
export function notifyFailure(err: unknown, prefix = "") {
  const signedOut = err instanceof ApiError && err.status === 401;
  // A refused change with a Project's visibility waiting behind it: both fail with these words, said once (data/sync.ts › adopt).
  const held = err instanceof ApiError ? err.fields.heldVisibility : undefined;
  if (held && useFeedback.getState().toast?.message === held) return;
  useFeedback.getState().notify({
    message: held ?? prefix + errorMessage(err),
    icon: "circle-alert",
    ...(signedOut ? { undo: () => location.assign(atBase(`/login?next=${encodeURIComponent(currentPath())}`)), actionLabel: "Log in", standalone: true } : {}),
  });
}

/** Copy, and say "Copied …" only once the clipboard has it; a refusal says so instead. */
export async function copyAndNotify(text: string, message: string) {
  const ok = await copyText(text);
  useFeedback.getState().notify(ok ? { message, icon: "link" } : { message: "Couldn't copy. Your browser blocked the clipboard.", icon: "circle-alert" });
}

/** 'Pricing page: do we show…' — a title in a toast, quoted and clipped. */
export { quote } from "../design/core/text";
