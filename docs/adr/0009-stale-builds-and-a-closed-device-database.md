# A stale build reloads, and the outbox must survive a closed device database

Recorded 2026-12-02. A guided test on a deployed server found two faults: an offline edit was lost, and a deploy during the test crashed an open tab. Both point at assumptions that a future reader would not question: that a missing file can fall back to the app page, and that an open IndexedDB connection stays usable.

## Status

Accepted and built.

## Decisions

| # | Decision | Chosen over |
| --- | --- | --- |
| 1 | A build file that isn't there (`/assets/`, or a script, stylesheet, source map, image, font or manifest) answers 404. On `vite:preloadError`, or a screen that fails on a module that couldn't load, the tab reloads to the new build once per 30 seconds; past that it says "Todoi was updated" with Reload | Answering every unknown path with the app page and a 200, which made an old tab's lazy import fail with "Couldn't reach Todoi. Check your connection" |
| 2 | The device outbox must not depend on a live IndexedDB connection: handle `onclose` by reopening and retrying, keep outbox entries in memory until written, let **Send now** send from memory, and request persistent storage (`navigator.storage.persist()`) | Keeping the one cached connection (only `onversionchange` handled) on best-effort storage, which lost an edit in Chrome when the `todoi-sync` database went away |
| 3 | User copy never shows a raw device-storage error, and never blames the connection for one | Passing the error text through ("Failed to execute 'transaction' on 'IDBDatabase'…") with "Please check the connection" |

Decision 2 tightens [ADR 0003](0003-device-store-one-row-per-record.md): the device store is still ours, but a write isn't safe until the server has it, so the outbox keeps a copy outside IndexedDB until then. The behaviour is described in [sync behavior](../sync.md).

## Consequences

- Deploying while people have Todoi open doesn't break lazy-loaded screens; at worst a tab reloads once.
