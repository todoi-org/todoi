import { existsSync, readFileSync } from "node:fs";

import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";

import { appDocument } from "./src/server/appPage.ts";
import type { SignUpMode } from "./src/shared/accountLinks.ts";
import { basePathOf } from "./src/shared/basePath.ts";

/**
 * The commit being built: BUILD_SHA when set, otherwise read from the repository's .git (two folders up) without the git binary (the Docker
 * build stage has none; .dockerignore lets .git/HEAD and the refs into the context for this).
 */
function commitSha(): string {
  if (process.env.BUILD_SHA) return process.env.BUILD_SHA;
  try {
    const head = readFileSync("../../.git/HEAD", "utf8").trim();
    if (!head.startsWith("ref: ")) return head;
    const ref = head.slice(5);
    if (existsSync(`../../.git/${ref}`)) return readFileSync(`../../.git/${ref}`, "utf8").trim();
    const packed = readFileSync("../../.git/packed-refs", "utf8").split("\n").find((line) => line.endsWith(` ${ref}`));
    return packed?.split(" ")[0] ?? "unknown";
  } catch {
    return "unknown";
  }
}

export default defineConfig(({ mode, isSsrBuild }) => {
  // The API's own PORT (.env, or the shell's, which wins), so both dev servers agree on it.
  const env = loadEnv(mode, process.cwd(), "");
  const apiPort = env.PORT || "3000";
  // The path the app runs under, from the APP_URL the server gets (src/shared/basePath.ts): "" at the root of a site.
  const basePath = env.APP_URL ? basePathOf(env.APP_URL) : "";
  // Development: the page carries the API's SIGN_UP as the built server's does (src/server/appPage.ts › appDocument).
  const signUp = (["invite", "closed"] as const).find((m) => m === env.SIGN_UP) ?? ("open" satisfies SignUpMode);
  // A browser-test run on a port of its own (E2E_PORT, playwright.config.ts) is served there or fails, never on the
  // next free port, and keeps its own dependency cache: two dev servers re-bundling one node_modules/.vite (a
  // worktree's node_modules can be a link to the main checkout's) swap the files under each other's open pages.
  const port = Number(process.env.E2E_PORT) || 5173;
  const privateRun = port !== 5173;
  return {
    // The API, and the operator's storage command that ships beside it (src/server/storage.ts)
    build: isSsrBuild ? { rollupOptions: { input: { index: "src/server/index.ts", storage: "src/server/storage.ts" } } } : undefined,
    base: `${basePath}/`,
    cacheDir: privateRun ? `.tmp/vite-${port}` : undefined,
    plugins: [
      react(),
      { name: "todoi:sign-up", apply: "serve", transformIndexHtml: (html) => appDocument(html, signUp) },
      // Opening the app with no connection (docs/adr/0006): a service worker keeps the built app's files on the
      // device. Pages still come from the server first, so it keeps deciding the page's headers and which release
      // runs; only when the server can't be reached does the kept app answer. API data stays out of
      // it: the device copy holds that (data/sync.ts). Install details: public/manifest.webmanifest.
      VitePWA({
        manifest: false,
        registerType: "autoUpdate",
        injectRegister: "script",
        workbox: {
          globPatterns: ["index.html", "assets/**/*.{js,css,woff2}", "icons/*.png", "favicon/*"],
          navigateFallback: null,
          // `/` is the server's to answer, with this release's page and headers; Workbox's default directory index would
          // serve the precached shell instead. index.html stays the offline fallback below.
          directoryIndex: "",
          runtimeCaching: [
            {
              urlPattern: ({ request, url }) => request.mode === "navigate" && !url.pathname.includes("/api/"),
              handler: "NetworkOnly",
              options: { precacheFallback: { fallbackURL: "index.html" } },
            },
          ],
        },
      }),
    ],
    // src/shared/build.ts: one stamp for the client and the server bundle (`npm run build` runs both).
    define: { __TODOI_BUILD__: JSON.stringify({ sha: commitSha(), builtAt: new Date().toISOString() }) },
    server: {
      port,
      strictPort: privateRun,
      proxy: {
        // The Hono API runs as its own process during development (see `npm run dev:api`).
        [`${basePath}/api`]: `http://localhost:${apiPort}`,
      },
    },
  };
});
