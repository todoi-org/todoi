// The port the browser tests open the app on (E2E_PORT, playwright.config.ts) and what a run on a port of its own needs.
// Unset or 5173, the dev servers' port: Playwright reuses the dev servers there or starts them, as it always has. Any
// other port is a private run, e.g. from a second checkout while someone's dev servers keep 5173: Playwright starts that
// checkout's own API and Vite for it, and the run must never reach the dev servers' API or database.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

/** The app dev server's port (vite.config.ts), and the suite's unless E2E_PORT names another */
export const DEV_PORT = 5173;

function portIn(name: string, value: string | undefined): number | undefined {
  if (!value) return undefined;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error(`${name} must be a port number, not "${value}"`);
  return port;
}

export const E2E_PORT = portIn("E2E_PORT", process.env.E2E_PORT) ?? DEV_PORT;
export const PRIVATE_RUN = E2E_PORT !== DEV_PORT;
/** Where the suite opens the app (its `baseURL`) */
export const BASE_URL = `http://localhost:${E2E_PORT}`;

/** A database's identity in a connection URL: host (any loopback name as localhost), port and name */
function database(url: string) {
  try {
    const u = new URL(url);
    return `${["", "127.0.0.1", "[::1]"].includes(u.hostname) ? "localhost" : u.hostname}:${u.port || "5432"}${u.pathname}`;
  } catch {
    return url;
  }
}

/**
 * Before a private run starts anything (playwright.config.ts, and the global setup again): the caller's environment
 * must give it a database and an API port of its own, neither of them the dev servers' (.env). The API it starts and
 * the global setup read .env as well (`--env-file`, `loadEnvFile`), but neither replaces a variable that is already
 * set, even to an empty value, so the caller's win. Without them the run would migrate and seed the dev database and
 * reset GATE_USER's workspace in it, or proxy to the dev API.
 */
export function checkPrivateRun(env: NodeJS.ProcessEnv = process.env) {
  const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
  const dev = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
  const devApiPort = portIn("PORT in .env", dev.PORT) ?? 3000;
  const apiPort = portIn("PORT", env.PORT);
  const problems: string[] = [];
  if (!env.DATABASE_URL) problems.push("DATABASE_URL is unset: give the run a database of its own");
  else if (dev.DATABASE_URL && database(env.DATABASE_URL) === database(dev.DATABASE_URL)) problems.push(`DATABASE_URL names the dev servers' database (${database(dev.DATABASE_URL)}, .env)`);
  if (apiPort === undefined) problems.push("PORT is unset: give the run's API a port of its own");
  else if (apiPort === devApiPort) problems.push(`PORT ${apiPort} is the dev API's (.env)`);
  else if (apiPort === E2E_PORT || apiPort === DEV_PORT) problems.push(`PORT ${apiPort} is a Vite port`);
  if (problems.length) {
    throw new Error(
      `E2E_PORT=${E2E_PORT} runs the suite on an API and a Vite of its own, started from this checkout. Set in the environment:\n` +
        problems.map((p) => `  - ${p}\n`).join("") +
        `For example: DATABASE_URL=postgres://localhost:5432/todoi_e2e PORT=3011 E2E_PORT=5181 npx playwright test`,
    );
  }
}
