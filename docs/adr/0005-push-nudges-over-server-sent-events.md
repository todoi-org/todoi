# Changes from elsewhere arrive as nudges over Server-Sent Events

Each visible tab holds one Server-Sent Events stream. After a write commits, the server nudges the accounts that can see it: members of the projects it touched and the writer's own other devices. A nudge carries no content. The tab then fetches through its normal reads, which apply the usual access rules. Edits keep going through the outbox over plain HTTP.

The 30 s refresh misses the 2 s target (docs/adr/0001). We rejected a WebSocket carrying data both ways because the outbox, receipts and retries would have to be rebuilt on it. Refreshing every 5 s still misses the target and multiplies requests that find nothing.

## Consequences

- The server runs as one instance, so nudges travel through an in-process list of listeners. A second instance would need Postgres `LISTEN/NOTIFY` between them.
- Streams are open long-lived requests. The server closes them on shutdown, and tests can't wait for an idle network.
- Background jobs don't nudge; the regular refresh covers them.
