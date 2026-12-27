// App-level feedback: the one Toast (undoable outcomes only) and the session undo stack behind Z.
// Every undoable mutation pushes {message, restore} here the moment it raises its toast; the Toast is
// the whole undo GUI. Spec: DESIGN.md › Toasts, Undo history.
import { create } from "zustand";

import { atBase, currentPath } from "../basePath";
import { ApiError, errorMessage } from "../data/api";
import { NO_CHANGES, type Changes } from "../data/itemChange";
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

interface FeedbackStore {
  toast: (ToastState & { key: number }) | null;
  stack: UndoEntry[];
  /** Raise a toast; with `restore` it is undoable and lands on the stack. */
  notify: (t: ToastState & { restore?: UndoEntry["restore"] }) => void;
  dismiss: () => void;
  /** Take back the toast raised with this tag, if it is still the one showing */
  dismissTagged: (tag: string) => void;
  /** Z / Ctrl+Z: remove the entry only after restoration succeeds. */
  undo: () => Promise<void>;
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
/** Undo waits for the changes made up to here; null: it doesn't wait */
let awaited: number | null = null;

export const useFeedback = create<FeedbackStore>()((set, get) => ({
  toast: null,
  stack: [],
  undoing: null,
  notify: ({ restore, ...t }) => {
    const change = changes.answered();
    if (change?.takenBack) return;
    // Made on a screen that is gone: said, but what Undo takes back here is this screen's
    const undoable = restore && !(change && change.scope !== get().scope);
    if (!undoable) return set({ toast: { ...t, key: ++seq, undo: restore ? undefined : t.undo } });
    const entry: UndoEntry = { message: t.history ?? t.message, restore, at: change?.at ?? changes.now() };
    const stack = [entry, ...get().stack].sort((a, b) => b.at - a.at).slice(0, UNDO_DEPTH);
    // A newer change has had its toast, or Undo is about to take this one back: only its place in the history is left
    const quiet = stack[0] !== entry || (awaited !== null && entry.at <= awaited);
    set({ stack, ...(quiet ? {} : { toast: { ...t, key: ++seq, undo: () => get().undo() } }) });
  },
  dismiss: () => set({ toast: null }),
  dismissTagged: (tag) => {
    if (get().toast?.tag === tag) set({ toast: null });
  },
  undo: async () => {
    if (awaited !== null || get().undoing) return;
    // The last change made is the one to undo, also while it is still being saved: not the one before it, nor one made
    // while Undo waits. Offline a change waits for the connection, so Undo doesn't wait for it.
    const { scope } = get();
    const upTo = changes.now();
    const last = navigator.onLine === false ? null : changes.waiting(upTo);
    if (last) {
      const key = ++seq;
      const ours = () => get().toast?.key === key;
      awaited = upTo;
      set({ toast: { key, message: "Undoing…", icon: "undo-2", busy: true } });
      for (const started = Date.now(); changes.waiting(upTo) && Date.now() - started < SAVING_LIMIT_MS; ) await new Promise((resolve) => setTimeout(resolve, 30));
      awaited = null;
      if (changes.waiting(upTo)) {
        if (ours()) set({ toast: { key: ++seq, message: "Your last change is still being saved. Try Undo again in a moment.", icon: "circle-alert" } });
        return;
      }
      if (ours()) set({ toast: null });
      // Another screen by now, or refused (its reason is showing): an older change isn't what Undo was for
      if (get().scope !== scope || !last.saved) return;
    }
    const entry = get().stack.find((e) => e.at <= upTo);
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
      if (get().stack.includes(entry) && get().toast?.key === toastKey) set({ toast: { key: ++seq, message: "Couldn't undo. " + errorMessage(error), icon: "circle-alert", undo: () => get().undo(), actionLabel: "Retry Undo" } });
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
    set({ scope, stack: [], undoing: null, toast: toast ? (toast.sticky ? toast : { ...toast, undo: undefined }) : null });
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
