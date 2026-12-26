# A service worker keeps the app's files, but pages still come from the server first

A service worker (built by `vite-plugin-pwa`) keeps the built app's files on the device, so the app opens with no connection and shows the device copy. Every page load still goes to the network first. The kept copy of the app answers only when the server can't be reached. API data is never cached by the worker: the device copy owns it (docs/adr/0003).

Answering page loads from the kept copy first would save about one round trip on a return visit. We didn't, because the server builds each page response: it sets the security headers, marks the server's sign-up mode on the page and serves the current release. A cache-first worker would show a stale or wrong page until it updated itself.

## Consequences

- Measured on 2026-12-01 with the server down: a reload shows the workspace in 50–80 ms instead of the browser's error page. Online reloads cost about 15 ms more (the worker starting).
- Workbox's navigation preload made online reloads about 200 ms slower with this setup, because the page was fetched twice. It stays off.
- `vite-plugin-pwa` brings `workbox-build` and about 500 build-time packages. Nothing of it ships except the generated worker. It needed `--legacy-peer-deps` to install because of an npm bug; a clean `npm ci` works.
- Workbox answers `/` from its precache by default (`directoryIndex: "index.html"`), before any network rule, which would bypass the server for that one address. The worker is built with `directoryIndex: ""`, so `/` goes to the server like every other page; `index.html` stays the offline fallback.
