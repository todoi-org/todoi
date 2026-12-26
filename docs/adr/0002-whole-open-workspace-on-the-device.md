# The device copy holds the whole open workspace

Each browser keeps every open project, list, item and label an account can reach, not only the views it has visited. The archive is loaded when someone opens it. This lets a view switch draw straight from the device and lets the app work fully offline, editing included. The design has to stay fast for an account with 10,000 open items.

We considered loading per view and prefetching likely next views, keeping them indefinitely. That is less to store, but views never opened on this device still wait on the network, and offline editing only reaches what happened to be fetched. We also considered switching between the two approaches by account size, which means building and testing both.

## Consequences

- The device copy can no longer forget views it hasn't seen for a few minutes.
- The server needs a way to send only what changed since the device last heard from it. Sending every scope again on each refresh does not scale to 10,000 items.
- Storage on the device must be organized so that saving one edit does not rewrite the whole workspace.
