# The change feed numbers transactions when they commit, not rows when they are written

Rows record the transaction that last wrote them (`change_xid`). A deferred constraint trigger gives each transaction one number from `feed_commits` at commit time, under an advisory lock held only for the commit itself. A device's cursor is a `feed_commits` number. The feed returns the rows whose transaction has a number above it.

The obvious design is a sequence column stamped on each row as it's written, and it loses changes. Numbers are taken in write order, but transactions commit in their own order. A slow transaction holding number 10 can commit after a fast one with number 11 has already been read, and a device that moved its cursor to 11 never sees 10. Taking the number at commit, one transaction at a time, makes number order commit order. A global lock held for whole transactions would also work, but it would serialize every write, including long imports.

## Consequences

- Measured on 2026-12-01 against the same API without the feed, over 200 sequential renames and 4 writers × 50 renames: no difference beyond run-to-run noise (median 4.1–5.3 ms against 4.3 ms per write).
- `change_xid` lives only in SQL (the baseline migration), not in `schema.ts`, so API rows and the client's types don't carry it.
- A test (`services/feed.integration.test.ts`) holds a slow transaction open across a read and checks that its change still arrives. Keep it if this mechanism changes.
