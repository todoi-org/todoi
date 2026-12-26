# Devices catch up through a workspace-wide change feed

Every write stamps the rows it touches with a rising change number and leaves a marker for deletions. A device keeps the number it last saw and asks the server for everything it can see that changed after it. A new device first downloads the whole open workspace in pages. This replaces downloading whole scopes on every refresh, which does not scale to an account with 10,000 open items (docs/adr/0002).

Per-row versions alone can't answer "what changed since?". Per-project change stamps were considered: much less server work, but one changed item would re-download its whole project. They remain a possible stepping stone.

## Consequences

- A migration adds the change numbers and the deletion markers. Losing access to a project must reach the device as a change too, so it can drop that project's rows.
- Push nudges (docs/adr/0005) start by triggering scope refreshes and switch to fetching from the feed once it exists.
- Deletion markers are kept for 30 days, the same as operation receipts. A device away longer downloads the workspace again; its outbox is never lost.
- After its own edit is confirmed, a device catches up through the feed instead of downloading its scopes again. Search results, which aren't rows on the device, still come from the server.
- Besides nudges, a device catches up on focus, on reconnect, after its stream drops, and every 60 s while visible.
