// Before every browser run: the screenshot gates' workspace (GATE_USER) goes back to exactly what the seed
// makes, in the database the API under test uses (DATABASE_URL from the environment, else .env, as `npm run dev:api`
// reads it). Playwright starts the dev servers before this runs, and the API migrates and seeds as it boots
// (src/server/index.ts), so this waits until the API answers: touching a fresh database (CI's) earlier races that boot.
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

import { BASE_URL, checkPrivateRun, E2E_PORT, PRIVATE_RUN } from "./port";

const API = `${BASE_URL}/api/health`;
// Vite binds "localhost" to one family only (::1 on macOS, 127.0.0.1 in some Linux containers), and Node's fetch
// may pick the other: ask both.
const HOSTS = [`http://127.0.0.1:${E2E_PORT}/api/health`, `http://[::1]:${E2E_PORT}/api/health`];

async function apiReady(timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const ok = (await Promise.all(HOSTS.map((url) => fetch(url).then((r) => r.ok, () => false)))).some(Boolean);
    if (ok) return;
    if (Date.now() > until) throw new Error(`The API under test didn't answer ${API} within ${timeoutMs / 1000}s`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

export default async function globalSetup() {
  // A private run resets its own database, never .env's (port.ts); loadEnvFile only fills in what the caller left unset.
  if (PRIVATE_RUN) checkPrivateRun();
  if (existsSync(".env")) loadEnvFile(".env");
  await apiReady();
  const { resetGateWorkspace } = await import("../../src/server/seed");
  const { db } = await import("../../src/server/db");
  try {
    await resetGateWorkspace();
  } finally {
    await db.$client.end();
  }
}
