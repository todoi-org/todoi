// Seeing changes made elsewhere without a reload (DESIGN.md › Data freshness). Another tab of this browser
// says when it saved something (BroadcastChannel), and other devices' and people's changes arrive as a nudge
// from the server while the tab is visible (docs/adr/0005); either way this tab refreshes what is on screen
// within a moment. What nudges miss is covered by refreshing when a dropped stream reconnects, refetching stale
// queries on focus, and a poll every 60 seconds while visible (most writes made outside a request don't nudge; an image's preview does). The RPC transport overlays
// durable local operations onto incoming snapshots, so refreshes can proceed while unrelated edits wait to sync.
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect } from "react";

import { atBase } from "../basePath";
import { nameDevice } from "./cookiePrefs";
import { invalidate, ITEM_DEPENDENTS, NOT_ROWS } from "../data/mutations";
import { catchUp } from "../data/sync";
import type { GroupWithProjects } from "../data/api";
import { keys, projectsOf } from "../data/queries";

export const POLL_MS = 60_000;
/** Shared data a screen may show: items, projects, labels and what item changes affect. */
const SHARED: readonly QueryKey[] = [["items"], ["project"], ["labels"], ["saved-views"], ["me"], ...ITEM_DEPENDENTS];

const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("todoi-changes");

/** Tell this browser's other tabs that the server confirmed a change (the MutationCache calls it). */
export function announceChange() {
  channel?.postMessage("changed");
}

export function useFreshness(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    // Rows come through the change feed (docs/adr/0004); the rest, or everything when the feed can't be reached,
    // refreshes whole.
    const refresh = () => {
      if (!navigator.onLine) return;
      void catchUp().then((ok) => {
        if (!ok) return invalidate(qc, SHARED);
        // The feed covers the account's own projects (the sidebar's). One only read (public, shared) refreshes whole.
        const mine = new Set(projectsOf(qc.getQueryData<GroupWithProjects[]>(keys.groups)).map((p) => p.id));
        const foreign = (key: QueryKey) => {
          const id = key[0] === "items" ? (key[1] as { projectId?: string } | undefined)?.projectId : key[0] === "project" || key[0] === "labels" ? key[1] : undefined;
          return typeof id === "string" && !mine.has(id);
        };
        void qc.invalidateQueries({ predicate: (query) => foreign(query.queryKey) });
        return invalidate(qc, [["saved-views"], ["me"], ...NOT_ROWS]);
      });
    };
    // Another tab saved: refresh even while hidden, so switching to this tab shows it at once.
    let burst: ReturnType<typeof setTimeout> | undefined;
    const onMessage = () => {
      clearTimeout(burst);
      burst = setTimeout(refresh, 200);
    };
    channel?.addEventListener("message", onMessage);
    // One stream per visible tab: hidden tabs catch up on focus, and don't hold a connection meanwhile.
    let events: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    // The server greets every connection. A greeting after a drop means changes may have gone unnudged meanwhile.
    let dropped = false;
    const follow = () => {
      clearTimeout(retry);
      if (document.visibilityState !== "visible") {
        events?.close();
        events = null;
      } else if (!events && typeof EventSource !== "undefined") {
        const source = new EventSource(atBase("/api/events"));
        events = source;
        source.addEventListener("change", onMessage);
        source.addEventListener("ready", () => {
          if (dropped) onMessage();
          dropped = false;
        });
        source.addEventListener("error", () => {
          dropped = true;
          // A browser retries a broken connection by itself, but gives up for good on an error status (a proxy's
          // 502 while the server restarts): then start over.
          if (source.readyState !== EventSource.CLOSED || events !== source) return;
          events = null;
          retry = setTimeout(follow, 2000);
        });
      }
    };
    nameDevice();
    follow();
    document.addEventListener("visibilitychange", follow);
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);
    return () => {
      clearTimeout(burst);
      clearTimeout(retry);
      clearInterval(poll);
      channel?.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", follow);
      events?.close();
    };
  }, [enabled, qc]);
}
