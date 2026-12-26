// Films the pictures in the repository's README: see README.md beside this file.
import { chromium } from "@playwright/test";
import { nanoid } from "nanoid";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import sharp from "sharp";

import { film } from "./film.mjs";
import { BORDER, gif } from "./gif.mjs";

const APP = fileURLToPath(new URL("../..", import.meta.url));
const IMAGES = join(APP, "../../docs/images");
const PG = process.env.PG_URL ?? "postgres://localhost:5432";
const PORT = String(Number(process.env.RECORD_PORT ?? 3467));
/** Both are this run's own (its port is in the name), made again for every take and removed at the end */
const DATABASE = `todoi_readme_images_${PORT}`;
const WORK = join(APP, `.tmp/readme-images-${PORT}`);
const ORIGIN = `http://localhost:${PORT}`;
/** The sample account (src/shared/devUser.ts, src/server/auth.ts) and its teammate (src/server/seed.ts) */
const ACCOUNT = { email: "info@todoi.org", password: "todoi-dev-password" };
const SAM = "seed_user_sam_000000a";
/** About as wide as a README on GitHub, so text shows at its own size; the three Lists fill it exactly */
const FILM_SIZE = { width: 876, height: 640 };

// ---------------------------------------------------------------------------------------------- the app

async function sql(database, text, values) {
  const client = new Client({ connectionString: `${PG}/${database}` });
  await client.connect();
  try {
    return (await client.query(text, values)).rows;
  } finally {
    await client.end();
  }
}

let server;
async function stopApp() {
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  server = undefined;
  await sql("postgres", `drop database if exists ${DATABASE} with (force)`);
}

/** The app with its sample workspace, as new */
async function startApp() {
  await stopApp();
  await sql("postgres", `create database ${DATABASE}`);
  rmSync(join(WORK, "uploads"), { recursive: true, force: true });
  server = spawn(process.execPath, ["--import", "tsx", "src/server/index.ts"], {
    cwd: APP,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, NODE_ENV: "development", STORAGE_DRIVER: "local", CLIENT_DIR: join(WORK, "client"), DATABASE_URL: `${PG}/${DATABASE}`, PORT, APP_URL: ORIGIN, MIGRATE_ON_START: "true", SEED_ON_START: "true", UPLOAD_DIR: join(WORK, "uploads"), EMAIL_DIR: join(WORK, "emails"), EMAIL_SEND: "" },
  });
  for (let tries = 0; tries < 60; tries++) {
    if (server.exitCode !== null) throw new Error("The app stopped while starting");
    if (await fetch(`${ORIGIN}/api/health`).then((r) => r.ok, () => false)) return;
    await sleep(500);
  }
  throw new Error("The app did not start");
}

/** A signed-in browser, in the Rounded theme without shortcut hints */
async function visit(mode, size) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ baseURL: ORIGIN, viewport: size, deviceScaleFactor: 2, colorScheme: mode, locale: "en-US", timezoneId: "Europe/Brussels", serviceWorkers: "block" });
  const page = await context.newPage();
  const api = async (method, path, body) => {
    const r = await page.request.fetch(path, { method, headers: { origin: ORIGIN }, ...body });
    if (!r.ok()) throw new Error(`${method} ${path}: ${r.status()} ${await r.text()}`);
    return r.json().catch(() => null);
  };
  await api("POST", "/api/auth/sign-in/email", { data: ACCOUNT });
  await api("PATCH", "/api/me/prefs", { data: { appearance: { theme: "rounded", mode, themePrefs: { rounded: { suggestShortcuts: false, colorizeColumns: true } } } } });
  const projects = (await api("GET", "/api/groups")).flatMap((g) => g.projects);
  return { browser, page, api, project: (name) => projects.find((p) => p.name === name) };
}

const view = (page, name) => page.locator(`.td-subnav-seg[data-tip="${name}"]`);
const cardOf = (page, title) => page.locator(".td-card", { hasText: title });

// ---------------------------------------------------------------------------------------------- the pictures

/** The top image: the sample's main Project in the Board view */
async function board(mode) {
  const { browser, page, project } = await visit(mode, { width: 1360, height: 800 });
  try {
    await page.goto(`/${project("Helicopters Europe website").slug}`);
    await view(page, "Board").click();
    await cardOf(page, "Collect photos").waitFor();
    // Once more, so no card has the focus
    await page.reload();
    await cardOf(page, "Collect photos").waitFor();
    await page.waitForTimeout(2000);
    const picture = sharp(await page.screenshot());
    const { width, height } = await picture.metadata();
    const edge = Buffer.from(`<svg width="${width}" height="${height}"><rect x="1.5" y="1.5" width="${width - 3}" height="${height - 3}" fill="none" stroke="#${BORDER[mode]}" stroke-width="3"/></svg>`);
    await picture.composite([{ input: edge }]).webp({ quality: 88, effort: 6, smartSubsample: true }).toFile(join(IMAGES, `board-${mode}.webp`));
  } finally {
    await browser.close();
  }
}

/** The sample's empty Project gets three Lists and a few Items to start from */
async function fillTradeShow({ api, project }) {
  const { id: projectId, slug } = project("Trade show 2027");
  await sql(DATABASE, "insert into members (project_id, user_id, role) values ($1, $2, 'editor')", [projectId, SAM]);
  await sql(DATABASE, "delete from lists where project_id = $1", [projectId]);
  const lists = {};
  for (const name of ["To-do", "Doing", "Done"]) {
    lists[name] = nanoid();
    await api("POST", "/api/lists", { data: { id: lists[name], projectId, name } });
  }
  const me = (await api("GET", "/api/auth/get-session")).user.id;
  const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const label = (name, color) => [{ id: nanoid(), name, color }];
  const add = async (list, title, fields) => {
    const id = nanoid();
    await api("POST", "/api/items", { data: { id, listId: lists[list], title, ...fields } });
    return id;
  };
  await add("To-do", "Reserve a stand near the entrance", { newLabels: label("stand", "blue"), priority: "MEDIUM", assigneeIds: [me], dueDate: inDays(12) });
  await add("To-do", "Book a hotel for the team", { newLabels: label("travel", "teal"), assigneeIds: [SAM], dueDate: inDays(19) });
  const helicopter = await add("Doing", "Choose a helicopter", { newLabels: label("stand", "blue"), assigneeIds: [me], dueDate: inDays(3) });
  await add("Done", "Pick the dates", { assigneeIds: [SAM] });
  await add("Doing", "Design the price list", { newLabels: label("design", "pink"), assigneeIds: [SAM] });
  const buffer = readFileSync(join(APP, "src/server/seed-assets/silver-helicopter.png"));
  const [photo] = await api("POST", `/api/items/${helicopter}/attachments`, { multipart: { file: { name: "silver-helicopter.png", mimeType: "image/png", buffer } } });
  await api("PATCH", `/api/items/${helicopter}`, { data: { cover: { attachmentId: photo.id } } });
  return slug;
}

/** Quick add in one line, an Item ticked to Done, a card dragged on the Board */
async function quickAdd(visitor, dir) {
  const { page } = visitor;
  await page.goto(`/${await fillTradeShow(visitor)}`);
  const row = (title) => page.locator(".td-list-row", { hasText: title });
  // The Board once before, so its photo is there when the film gets to it
  await row("Choose a helicopter").waitFor();
  await view(page, "Board").click();
  await page.waitForTimeout(1500);
  await view(page, "List").click();
  await page.waitForTimeout(1200);

  const f = await film(page, dir, { x: 430, y: 262 });
  await f.hold(900);
  await f.click(page.locator(".td-list-section-add").first(), { x: 60 });
  await f.move({ x: f.pos.x + 330, y: f.pos.y + 62 }, 300);
  await f.type("Order the banner");
  await f.run(200);
  for (const part of [" #design", " @sam", " !high", " due mon"]) {
    await f.type(part);
    await f.run(260);
  }
  await f.hold(1100);
  await page.keyboard.press("Enter");
  await f.run(300);
  await page.keyboard.press("Escape");
  await f.run(300);
  await f.hold(700);

  const box = row("Choose a helicopter").locator(".td-check");
  await f.move(await f.on(box));
  await f.run(250);
  await f.click(box);
  await f.run(800);
  await f.move({ x: f.pos.x + 190, y: f.pos.y - 70 }, 500);
  await f.hold(1100);

  await f.click(view(page, "Board"));
  await f.run(400);
  await f.hold(700);
  await f.drag(cardOf(page, "Order the banner"), await f.on(cardOf(page, "Design the price list"), { x: 150, y: 12 }));
  await f.move({ x: f.pos.x + 60, y: 400 }, 600);
  await f.hold(2300);
  return f.save();
}

/** An Item of the sample workspace gets another cover, a Subitem and a Comment */
async function item({ page, project }, dir) {
  await page.goto(`/${project("Helicopters Europe website").slug}`);
  await view(page, "Board").click();
  const card = cardOf(page, "Collect photos from the two dealers");
  const cover = page.getByRole("button", { name: /image cover/i });
  // Every photo once before, so none appears late on film
  await card.waitFor();
  const address = page.url();
  await card.click();
  await cover.click();
  await page.waitForTimeout(1200);
  await page.goto(address);
  await card.waitFor();
  await page.waitForTimeout(1500);
  await card.evaluate((el) => {
    const list = el.closest(".td-list-column-cards");
    list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - 120;
  });
  await page.waitForTimeout(500);

  const f = await film(page, dir, { x: 150, y: 570 });
  const body = page.locator(".td-modal-viewport");
  await f.hold(900);
  await f.click(card, { x: 110, y: 45 });
  await f.raise();
  await f.run(400);
  await f.hold(800);

  await f.click(cover, { x: 60 });
  await f.raise();
  await f.run(300);
  await f.hold(400);
  await f.click(page.locator(".td-cover-picker").getByRole("button", { name: "black-helicopter.png" }));
  await f.run(500);
  if (await page.locator(".td-cover-picker").count()) await page.keyboard.press("Escape");
  await f.run(250);
  await f.hold(700);

  await f.click(page.locator(".td-checklist-add"), { x: 70 });
  await f.move({ x: f.pos.x + 330, y: f.pos.y + 75 }, 300);
  await f.type("Ask Antwerp for more photos");
  await f.run(200);
  await page.keyboard.press("Enter");
  await f.run(300);
  await f.hold(500);

  await f.scrollDown(body, 500);
  await f.click(page.getByPlaceholder("Write a Comment…"), { x: 120 });
  await f.move({ x: 740, y: f.pos.y - 30 }, 450);
  await f.scrollDown(body, 150);
  await f.type("@sa");
  await f.run(350);
  await page.keyboard.press("Enter");
  await f.run(200);
  await f.type("the black one for the banner?");
  await f.run(250);
  await f.hold(400);
  await page.keyboard.press("Enter");
  await f.run(300);
  await f.scrollDown(body, 400);
  await f.hold(1300);

  for (let tries = 0; tries < 4 && (await page.locator(".td-modal").count()); tries++) {
    await page.keyboard.press("Escape");
    await f.run(250);
  }
  await f.run(300);
  await f.move({ x: 150, y: 570 }, 600);
  await f.hold(2300);
  return f.save();
}

async function animation(name, story, mode) {
  const visitor = await visit(mode, FILM_SIZE);
  const dir = join(WORK, `${name}-${mode}`);
  let seconds;
  try {
    seconds = await story(visitor, dir);
  } catch (error) {
    await visitor.page.screenshot({ path: join(WORK, "failed.png") }).catch(() => undefined);
    throw error;
  } finally {
    await visitor.browser.close();
  }
  const master = join(dir, "film.gif");
  gif(dir, master, mode);
  // As a WebP it is about half the size. Dark stays lossless: lossy leaves blotches on its flat colors.
  const out = join(IMAGES, `${name}-${mode}.webp`);
  execFileSync("gif2webp", ["-quiet", ...(mode === "light" ? ["-mixed", "-q", "75"] : []), "-m", "6", "-min_size", master, "-o", out]);
  console.log(`${name}-${mode}.webp: ${seconds.toFixed(1)} s, ${(statSync(out).size / 1e6).toFixed(1)} MB`);
}

// ---------------------------------------------------------------------------------------------- the run

const PICTURES = {
  board: async (mode) => {
    await board(mode);
    console.log(`board-${mode}.webp`);
  },
  "quick-add": (mode) => animation("quick-add", quickAdd, mode),
  item: (mode) => animation("item", item, mode),
};
const names = process.argv.slice(2);
const unknown = names.filter((name) => !Object.hasOwn(PICTURES, name));
if (unknown.length) throw new Error(`No picture named ${unknown.join(", ")}: choose from ${Object.keys(PICTURES).join(", ")}`);
if (await fetch(ORIGIN).then(() => true, () => false)) throw new Error(`Port ${PORT} is taken: set RECORD_PORT`);

mkdirSync(WORK, { recursive: true });
execFileSync(process.execPath, [fileURLToPath(new URL("../../bin/vite.js", import.meta.resolve("vite"))), "build", "--outDir", join(WORK, "client"), "--emptyOutDir", "--logLevel", "error"], { cwd: APP, stdio: "inherit" });
let finished = false;
try {
  for (const name of names.length ? names : Object.keys(PICTURES)) {
    for (const mode of ["light", "dark"]) {
      await startApp();
      await PICTURES[name](mode);
    }
  }
  finished = true;
} finally {
  await stopApp();
  // What a failed run filmed stays, to look at: failed.png is where it stopped
  if (finished) rmSync(WORK, { recursive: true, force: true });
}
