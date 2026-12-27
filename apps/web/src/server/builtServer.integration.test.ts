// The server as `npm run build:server` leaves it, with sample data on an empty database: what someone trying Todoi
// starts. The other tests run the sources, so a file the build forgets to copy only shows here.
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { DEV_USER } from "../shared/devUser";

// Inside the checkout, so the built server finds node_modules; not dist-server, which someone may be running.
let out: string;
const admin = new Client({ connectionString: process.env.DATABASE_URL });
const cleanups: Array<() => Promise<unknown>> = [];

beforeAll(async () => {
  await admin.connect();
  await mkdir(".tmp", { recursive: true });
  out = resolve(await mkdtemp(join(".tmp", "built-server-")));
  await promisify(execFile)("npm", ["run", "build:server"], { env: { ...process.env, NODE_ENV: "production", SERVER_OUT: out } });
}, 120_000);

afterAll(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
  await admin.end();
  await rm(out, { recursive: true, force: true });
});

const freePort = () =>
  new Promise<number>((done, fail) => {
    const probe = createServer().once("error", fail).listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });

/** Starts the built server on an empty database of its own, and waits until it answers. */
async function start(basePath = "") {
  const database = `todoi_test_${randomUUID().replaceAll("-", "")}`;
  await admin.query(`CREATE DATABASE "${database}"`);
  cleanups.push(() => admin.query(`DROP DATABASE "${database}" WITH (FORCE)`));
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = `/${database}`;
  const port = await freePort();
  const origin = `http://localhost:${port}`;
  const app = `${origin}${basePath}`;
  const server = spawn(process.execPath, [join(out, "index.js")], {
    env: { ...process.env, NODE_ENV: "development", DATABASE_URL: url.href, PORT: String(port), APP_URL: app, CLIENT_DIR: "", MIGRATE_ON_START: "true", SEED_ON_START: "true" },
  });
  let log = "";
  server.stdout.on("data", (chunk) => (log += chunk));
  server.stderr.on("data", (chunk) => (log += chunk));
  const exited = new Promise<void>((done) => server.once("exit", () => done()));
  cleanups.push(async () => {
    server.kill("SIGKILL");
    await exited;
  });
  await expect
    .poll(async () => {
      if (server.exitCode !== null) return `exited with ${server.exitCode}:\n${log}`;
      return fetch(`${app}/api/health`).then((r) => r.status, () => "no answer yet");
    }, { timeout: 60_000, interval: 200 })
    .toBe(200);
  return { origin, app, url: url.href, log: () => log };
}

async function photos(url: string) {
  const db = new Client({ connectionString: url });
  await db.connect();
  const { rows } = await db.query<{ id: string; name: string }>("select id, name from attachments order by name");
  await db.end();
  return rows;
}

it("starts with sample data, logs in and serves a sample photo", async () => {
  const { origin, url } = await start();
  const login = await fetch(`${origin}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify(DEV_USER),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const found = await photos(url);
  expect(found.length).toBeGreaterThan(0);
  const photo = await fetch(`${origin}/api/attachments/${found[0]!.id}/file`, { headers: { cookie } });
  expect(photo.status).toBe(200);
  expect(photo.headers.get("content-type")).toContain("image/png");
  expect((await photo.arrayBuffer()).byteLength).toBeGreaterThan(1000);
}, 90_000);

it("runs under the path in APP_URL", async () => {
  const { origin, app, url } = await start("/tools/todoi");
  const login = await fetch(`${app}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(DEV_USER) });
  expect(login.status).toBe(200);
  // Every cookie stays under the path, away from the rest of the site.
  const cookies = login.headers.getSetCookie();
  expect(cookies.length).toBeGreaterThan(0);
  for (const cookie of cookies) expect(cookie).toMatch(/; Path=\/tools\/todoi(;|$)/i);
  const cookie = cookies.map((c) => c.split(";")[0]).join("; ");
  const photo = await fetch(`${app}/api/attachments/${(await photos(url))[0]!.id}/file`, { headers: { cookie } });
  expect(photo.status).toBe(200);
  const v1 = (await fetch(`${app}/api/v1`).then((r) => r.json())) as { openapi: string };
  expect(v1.openapi).toBe(`${app}/api/v1/openapi.json`);
  const contract = (await fetch(v1.openapi).then((r) => r.json())) as { servers: Array<{ url: string }> };
  expect(contract.servers[0]!.url).toBe(`${app}/api/v1`);
  // The image's health check asks without the path.
  expect((await fetch(`${origin}/api/health`)).status).toBe(200);
}, 90_000);

it("starts without a sample photo that is missing", async () => {
  await rm(join(out, "seed-assets", "white-helicopter.png"));
  const { url, log } = await start();
  expect(log()).toContain("Sample photo white-helicopter.png is missing");
  const names = (await photos(url)).map((p) => p.name);
  expect(names).toContain("black-helicopter.png");
  expect(names).not.toContain("white-helicopter.png");
}, 90_000);
