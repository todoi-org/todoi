# The device copy keeps one row per record, and screens still read through TanStack Query

The device copy moves from one IndexedDB record per account, rewritten whole on every save, to IndexedDB stores with one row per record: items, projects, lists, labels, the outbox and the sync state. We write this module ourselves rather than adopt a wrapper or a sync framework. Screens keep their TanStack Query hooks, whose scopes are answered from these stores, so the outbox, receipts, versions and conflict review stay as they are.

## Considered options

- **Dexie**: the same layout with less code, but a new dependency where IndexedDB is already used directly.
- **A sync framework** (Replicache/Zero, ElectricSQL, PowerSync, TanStack DB): would replace the outbox, receipts and conflict review we already have and test, and some tie us to their server or a hosted service.
- **Live queries on a local store** in place of TanStack Query: finer-grained updates, but every screen and every optimistic edit would be rewritten.

## Consequences

- Saving an edit writes only the rows it touched. Measured on 2026-12-01: one Undo step made about ten saves of the whole record. A first step stores one row per API reply plus a small row for the outbox and bookkeeping. With 10,000 items on the device (6 MB), one tick in a small project went from 1.06–1.40 s of main-thread blocking to 0.21–0.28 s at 4× CPU, because a save no longer reads the whole record back. Then each item of a project's or the Inbox's list got its own row, and each acknowledgement its own row: one tick in a 2,000-item project went from writing 1.55 MB to a constant 32 KB, no longer growing with the project or with the day's edits. Main-thread time was already low and stayed so.
- The storage module stays small and self-contained, so a wrapped app could swap it for SQLite.
- Upgrading moves the old record's outbox over as it is and drops its cached views, which the first download replaces.
- The first download fetches the view being opened first and the rest of the open workspace in pages in the background, showing its progress in Storage & sync. Until it finishes, a project not yet downloaded loads as before.
- Archived items are fetched when opened and kept only until the tab closes, so the store holds just the open workspace.
