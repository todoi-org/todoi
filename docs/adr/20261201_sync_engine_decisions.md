# Sync engine decisions, 2026-12-01

On 2026-12-01 we reviewed whether todoi's sync engine could make the app feel native, and rebuilt it in measured steps. The review ran in four rounds of questions, and the answers are recorded here. Every change was A/B tested, original against changed, before it was kept. This record summarizes the decisions; each hard-to-reverse one also has its own record, linked below. The architecture overview is in the [docs/sync.md](../sync.md), and the words are in [GLOSSARY.md](../../GLOSSARY.md).

## Status

Accepted and built (main, 2026-12-01).

## Decisions

| # | Decision | Chosen over | Record |
| --- | --- | --- | --- |
| 1 | Measure native feel against four numbers: next frame for a seen view (100 ms otherwise), next frame for own edits, last-known workspace in under 1 s on return, other devices' changes within about 2 s | Looser targets (100 ms everywhere, 10 s from other devices) | [0001](0001-native-feel-targets.md) |
| 2 | Keep the whole open workspace on each device; the archive only when opened, and only for the session | Per-view loading with prefetching; a hybrid by account size | [0002](0002-whole-open-workspace-on-the-device.md) |
| 3 | Our own IndexedDB stores, one row per record (account bookkeeping, replies, items, acknowledgements); screens keep TanStack Query | Dexie; a sync framework (Replicache/Zero, ElectricSQL, PowerSync, TanStack DB); live queries replacing TanStack Query | [0003](0003-device-store-one-row-per-record.md) |
| 4 | A workspace-wide change feed: devices catch up on what changed since their cursor, after their own edits too | Per-project change stamps; downloading whole scopes on every refresh | [0004](0004-workspace-change-feed.md) |
| 5 | Changes from elsewhere arrive as content-free nudges over Server-Sent Events; a refresh every 60 s and on reconnect is the safety net | WebSocket carrying data both ways; refreshing every 5 s | [0005](0005-push-nudges-over-server-sent-events.md) |
| 6 | A service worker keeps the built app so it opens offline; pages still come from the network first | A cache-first app shell; a hand-written worker | [0006](0006-service-worker-network-first-pages.md) |
| 7 | The feed numbers transactions when they commit (a deferred trigger under a commit-time lock), not rows when written | A sequence stamped at write time, which loses slow transactions' changes | [0007](0007-change-feed-numbers-transactions-at-commit.md) |
| 8 | Long lists (more than 150 rows; projects of up to ~1,500 items expected) draw only the rows near the screen, with todoi's own Ctrl/⌘F find | Drawing every row and making rows cheaper | below |
| 9 | Quick wins first (push nudges, offline app), then the foundation (store, feed, whole workspace), then long lists | Foundation first | below |
| 10 | An upgrade keeps the outbox and drops cached views, which download again | Converting cached views into rows | below |

Decisions 8 to 10 are easy to reverse and have no record of their own. Long lists: `design/list/VirtualRows.tsx` and `ListFind.tsx`; the threshold is `VIRTUAL_FROM`.

## What the measurements changed

Several first designs were wrong, and only the A/B tests showed it:

- **The Undo "stall" (round 1) wasn't a hang.** The "Undoing…" toast timed out after 5 s, and a slower Undo then had nowhere to show its result. A busy toast now stays until its result replaces it.
- **Relaxed disk durability gained nothing,** so it was dropped. The cost was reading and rewriting one whole record about ten times per step, and that led to decision 3.
- **The development build made rendering look about 5× slower.** Every number above comes from production builds.
- **Workbox navigation preload made online reloads about 200 ms slower,** because the page was fetched twice, so it stays off.
- **A reconnect refresh never fired at first:** a proxy's 502 makes the browser give up on a stream for good. The client now reopens it itself.
- **Nudging the writer's own browser made it refresh everything twice,** so a device cookie leaves that browser out.
- **A lost-access purge also cleared every activity and search result,** so it now runs only for projects the device actually holds.
- **Keeping archive replies out of storage also broke instant updates after Delete forever.** They now stay in the tab's memory instead.
- **A refresh during a comment send could swallow the next Enter.** The bug was older than the review; push nudges made it frequent.

## Consequences

- Measured results: another device's edit shows in about 0.5 s on a deployed server (24.5 s before); a project never opened on this device opens in about 25 ms (about 285 ms before); a tick in a 2,000-item project writes 32 KB to the device (1.55 MB before); a 2,000-item list switches in 23–59 ms on a desktop and 64–111 ms at 4× CPU (137–168 and 473–546 ms before).
- The change feed and IndexedDB version 3 are in place. Older device copies upgrade on first load and keep their outbox.
- New dependencies: `vite-plugin-pwa`, with workbox at build time only, and `@tanstack/react-virtual`.
- Still open: the calendar takes about 200 ms on a slow phone with thousands of dated items, and nudges travel in memory, so a second server instance would need Postgres `LISTEN/NOTIFY` between instances.
