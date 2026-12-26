// Browser gates: every key screen in all four theme × mode scopes with
// axe, a reduced-motion check and visual-regression snapshots. Run against the dev servers
// (the dev servers are started for you when nothing listens on :5173). Specs make what they change and
// clean up after themselves, so they run in parallel. The screenshot gates
// sign in as GATE_USER, whose workspace the global setup puts back as seeded before each run.
//
// E2E_PORT (tests/e2e/port.ts) is the port the suite serves and opens the app on. Unset or 5173, a run is as it always
// was: it reuses the dev servers on :5173, or starts them, on .env's database. Any other port is a private
// run, e.g. from a second checkout while someone's dev servers keep 5173:
//   DATABASE_URL=postgres://localhost:5432/todoi_e2e PORT=3011 E2E_PORT=5181 npx playwright test
// Playwright starts this checkout's API on PORT and Vite on E2E_PORT for it, and stops them afterwards; a port that is
// already taken fails the run instead of being reused. The API gets the caller's environment, .env filling in only
// what's unset, and the run's own address as APP_URL (email links); the run refuses to start
// without a DATABASE_URL and a PORT of its own (neither .env's). Keep
// UPLOAD_DIR and EMAIL_DIR apart too when the dev servers use the same checkout.
import { defineConfig, devices } from "@playwright/test";
import { availableParallelism } from "node:os";

import { BASE_URL, checkPrivateRun, E2E_PORT, PRIVATE_RUN } from "./tests/e2e/port";

if (PRIVATE_RUN) checkPrivateRun();

// A machine with two CPUs or fewer (a small server, say) runs the browser, the dev servers and Postgres on
// the same cores: with two workers the app took 8–9 s to open an Item window, and about 100 specs ran past their waits
// (an Undo toast still saying "Undoing…" after 5 s, a page still loading at 30 s) that passed when run one at a time.
// There it runs one spec at a time with twice the waits; anywhere bigger keeps two workers and Playwright's defaults.
const SMALL_MACHINE = availableParallelism() <= 2;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  // Two at a time, one on a small machine (`--workers N` still decides): with more, specs signed in as the same seeded
  // account delete each other's Projects (archive, lifecycle, freshness).
  workers: SMALL_MACHINE ? 1 : 2,
  timeout: SMALL_MACHINE ? 60_000 : 30_000,
  // With CI=1: two retries while a few timing-sensitive specs are flaky
  // on a slower machine (the large-board re-render check, about 1 in 20 locally); a test that needed a retry is
  // reported as flaky, so it stays visible.
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: ".tmp/playwright-report" }]] : "list",
  outputDir: ".tmp/test-results",
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}-{platform}{ext}",
  expect: { timeout: SMALL_MACHINE ? 10_000 : 5_000, toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled", caret: "hide" } },
  // With CI=1 a retried test records a trace (network, console, DOM) into .tmp/test-results: what a flaky failure needs to be read.
  // Most flows start after the first visit. The appearance and invite tests use a clean browser.
  use: {
    storageState: { cookies: [], origins: [{ origin: BASE_URL, localStorage: [{ name: "td-prefs", value: JSON.stringify({ state: {}, version: 0 }) }] }] },
    trace: process.env.CI ? "on-first-retry" : "off", baseURL: BASE_URL, ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, colorScheme: "dark", timezoneId: "Europe/Brussels", locale: "en-US" },
  // The app (API + Vite), started unless already running.
  webServer: PRIVATE_RUN
    ? [
        { command: "npm run dev:api", port: Number(process.env.PORT), env: { APP_URL: BASE_URL }, reuseExistingServer: false, timeout: 120_000 },
        { command: "npm run dev:web", port: E2E_PORT, reuseExistingServer: false, timeout: 120_000 },
      ]
    : { command: "npm run dev", url: BASE_URL, reuseExistingServer: true, timeout: 120_000 },
  projects: [{ name: "chromium" }],
});
