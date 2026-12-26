// Durable workspace operations and transient mutations stay separate: only the latter need a
// leave-page warning. Server failures keep their draft in the sync queue until explicitly resolved.
import { useMutationState, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

import { ApiError } from "../data/api";
import { retrySync, useSyncState, type SyncOperation } from "../data/sync";
import { useOnline } from "../design/core/ConnectionStatus";
import { useFeedback } from "./feedback";

/** When an edit last reached the server (set by the query client's mutation cache). */
export const useLastSaved = create<{ at: string | null }>(() => ({ at: null }));
export const markSaved = () => useLastSaved.setState({ at: new Date().toISOString() });

const SLOW_SAVE_MS = 700;

export function useSaveState() {
  const qc = useQueryClient();
  const online = useOnline();
  const mutations = useMutationState({ filters: { status: "pending" }, select: (m) => m.state.isPaused });
  const transientFailed = useMutationState({ filters: { status: "error", predicate: (m) => !(m.state.error instanceof ApiError && m.state.error.operationId) }, select: (m) => m.mutationId }).length;
  const operations = useSyncState((s) => s.operations);
  const syncing = useSyncState((s) => s.saving);
  const persisting = useSyncState((s) => s.persisting);
  const transientRequests = useSyncState((s) => s.transientRequests);
  const storageError = useSyncState((s) => s.storageError);
  const lastSynced = useSyncState((s) => s.lastSynced);
  const lastSaved = useLastSaved((s) => s.at);
  const transientWaiting = mutations.filter(Boolean).length;
  const transientSaving = transientRequests;
  const waiting = operations.filter((operation) => operation.state === "pending").length;
  const failed = operations.length - waiting;
  const saving = transientSaving + Number(syncing);
  // Ordinary edits are queued and land in a blink; show only work outstanding for a noticeable amount of time.
  const outstanding = waiting + saving > 0;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!outstanding) return;
    const t = setTimeout(() => setSlow(true), SLOW_SAVE_MS);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [outstanding]);
  return {
    online,
    waiting,
    /** The queued edits worth reporting: at once while offline, online only once they're slow to land. */
    shownWaiting: online && !slow ? 0 : waiting,
    transientWaiting,
    transientFailed,
    saving,
    slowSaving: slow && saving > 0,
    failed,
    operations,
    storageError,
    lastSaved: lastSynced ?? lastSaved,
    // A durable operation is safe to leave, including during its network replay.
    unsafeToLeave: transientWaiting + transientSaving + persisting + Number(!!storageError),
    retry: () => {
      void qc.resumePausedMutations();
      void retrySync();
    },
  };
}

/** Durable queued edits survive closure; only work not yet saved locally asks before leaving. */
export function useLeaveGuard(unsaved: number) {
  useEffect(() => {
    if (!unsaved) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [unsaved]);
}

/** Offline at least this long, the edits the Outbox sends on reconnecting are reported. */
export const RECONNECT_REPORT_AFTER_MS = 60_000;

/**
 * After a spell offline of a minute or more, one toast once the Outbox has sent what waited in it: "Sent 4 edits."
 * Nothing after a shorter drop, or when nothing waited or nothing got through (edits needing review keep their own
 * notice). The pill already said "Offline · 4" and "Saving 4…"; this is the outcome, not the condition.
 */
export function useReconnectReport() {
  const online = useOnline();
  const offlineSince = useRef<number | null>(null);
  useEffect(() => {
    if (!online) {
      offlineSince.current ??= Date.now();
      return;
    }
    const since = offlineSince.current;
    offlineSince.current = null;
    if (since == null || Date.now() - since < RECONNECT_REPORT_AFTER_MS) return;
    const waiting = new Set(useSyncState.getState().operations.filter((op) => op.state === "pending").map((op) => op.id));
    if (!waiting.size) return;
    // Done once none of them waits any more: those gone from the Outbox were sent; failed ones stay in it for review.
    const settled = (operations: SyncOperation[]) => {
      if (operations.some((op) => waiting.has(op.id) && op.state === "pending")) return false;
      const sent = [...waiting].filter((id) => !operations.some((op) => op.id === id)).length;
      if (sent) useFeedback.getState().notify({ message: `Sent ${sent} edit${sent === 1 ? "" : "s"}.`, icon: "cloud-check" });
      return true;
    };
    if (settled(useSyncState.getState().operations)) return;
    const stop = useSyncState.subscribe((s, prev) => {
      if (s.operations !== prev.operations && settled(s.operations)) stop();
    });
    return stop;
  }, [online]);
}
