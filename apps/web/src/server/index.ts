import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Hono, type Context } from "hono";

import { app } from "./app";
import { auth } from "./auth";
import { routePath } from "./apiV1";
import { contentSecurityPolicy, cspHeader } from "./csp";
import { db } from "./db";
import { emailTransport } from "./email";
import { env } from "./env";
import { notFound, onError } from "./errors";
import { closeEventStreams } from "./events";
import { appDocument, builtFor, isBuildFile } from "./appPage";
import { BASE_PATH } from "./basePath";
import { setEmailHome } from "./email/templates";
import { startJobs } from "./jobKinds";
import { linkPreviewImages, previewPage, previewTags, withPreviewTags, GENERIC } from "./linkPreview";
import { SCHEMA_PATHS, schemaAccess, schemaMissing } from "./schemaFiles";
import { setSchemaOrigin } from "../shared/projectDoc/file";
import { seedIfEmpty } from "./seed";
import { openUploadStore } from "./services/uploads";

console.log(`Upload storage: ${env.STORAGE_DRIVER} (${env.storageSource})`);

// Development runs pending migrations on boot so the API and the schema never drift; production
// applies them explicitly with `npm run db:migrate` (or sets MIGRATE_ON_START=true).
if (env.MIGRATE_ON_START) {
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("Migrations applied");
}
// Before anything reads, writes or cleans up a file: this is the store the database's files are in, and it works.
try {
  await openUploadStore();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
if (env.SEED_ON_START) await seedIfEmpty();
// Project files this server writes name the schema it serves itself (/schema/project-v1.json).
setSchemaOrigin(env.APP_URL);
setEmailHome(env.APP_URL);
// Background work (the Trash purge, upload cleanup, receipt pruning) runs on the durable job queue.
const stopJobs = await startJobs();
// Where this server's emails go, once at start (email/transport.ts › emailTransport); production warns when they aren't sent.
const mail = emailTransport(env);
if (mail.sending) console.log(`Email: sending through ${mail.label} as ${env.EMAIL_FROM}`);
else (env.DEV ? console.log : console.warn)(`Email: not sending, each email is written to ${env.EMAIL_DIR} (${mail.reason})`);

// The API under /api; in production also the built client (CLIENT_DIR), with every other path answered
// by index.html so `/` and a deep link (/epd5vjxy38, /inbox) open the app. Development serves the client with Vite.
const server = new Hono({ getPath: routePath });
// A deployment that isn't for search engines (NOINDEX, on by default with SIGN_UP=invite) says so on every response.
if (env.NOINDEX) {
  server.use("*", async (c, next) => {
    await next();
    c.header("X-Robots-Tag", "noindex, nofollow");
  });
}
// Crawlers get an answer either way: the app's page isn't a robots.txt.
server.get("/robots.txt", (c) => c.text(env.NOINDEX ? "User-agent: *\nDisallow: /\n" : "User-agent: *\nAllow: /\n"));
server.route("/", app);
// The path itself, typed without its last slash: the installed app and its offline copy cover what is below it.
if (BASE_PATH) server.use("/", async (c, next) => (new URL(c.req.url).pathname === BASE_PATH ? c.redirect(`${BASE_PATH}/${new URL(c.req.url).search}`) : next()));
const isApi = (path: string) => path === "/api" || path.startsWith("/api/");
if (env.CLIENT_DIR) {
  const index = join(env.CLIENT_DIR, "index.html");
  if (!existsSync(index)) {
    console.error(`Todoi can't start: ${index} is missing. Run \`npm run build\` first, or set CLIENT_DIR= to serve the API only.`);
    process.exit(1);
  }
  if (!builtFor(readFileSync(index, "utf8"), BASE_PATH)) {
    console.error(`Todoi can't start: ${index} was built for another path than APP_URL's (${BASE_PATH || "/"}). Run \`npm run build\` with the same APP_URL; for Docker, pass it as a build argument.`);
    process.exit(1);
  }
  // Every page the client serves carries the Content-Security-Policy (csp.ts; CSP=report-only only reports).
  // The app's document says how sign-up stands here (appPage.ts › appDocument).
  // The app's document carries link-preview tags (linkPreview.ts): todoi's own, or an invite's or a public Project's.
  const appBare = appDocument(readFileSync(index, "utf8"), env.SIGN_UP);
  const sessionCookie = (await auth.$context).authCookies.sessionToken.name;
  const appPage = withPreviewTags(appBare, previewTags(GENERIC, env.APP_URL));
  const previewed = previewPage(appBare, env.APP_URL, sessionCookie);
  const policy = contentSecurityPolicy(appPage, BASE_PATH);
  const header = cspHeader(env.CSP);
  server.use("*", async (c, next) => {
    await next();
    if (!isApi(c.req.path) && c.res.headers.get("Content-Type")?.startsWith("text/html")) c.header(header, policy);
  });
  const page = (c: Context) => {
    c.header("Cache-Control", "no-cache");
    return c.html(appPage);
  };
  server.get("/", page);
  server.get("/index.html", page);
  // Link previews' cards, before the build files: their paths end in .png
  server.route("/", linkPreviewImages);
  server.use(SCHEMA_PATHS, schemaAccess);
  // Hashed build assets never change; index.html and deep links revalidate so a deploy shows at once.
  const files = serveStatic({ root: env.CLIENT_DIR, onFound: (path, c) => c.header("Cache-Control", path.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache") });
  server.use("*", async (c, next) => (isApi(c.req.path) ? next() : files(c, next)));
  server.get(SCHEMA_PATHS, schemaMissing);
  // A build file that isn't there (an old build's chunk, after a deploy) is a 404; any other path is the app.
  server.get("*", async (c, next) => {
    if (isApi(c.req.path)) return next();
    if (!isBuildFile(c.req.path)) {
      c.header("Cache-Control", "no-cache");
      return c.html(await previewed(c));
    }
    c.header("Cache-Control", "no-store");
    return c.text("Not found", 404);
  });
}
server.onError(onError).notFound(notFound);

const http = serve({ fetch: server.fetch, port: env.PORT }, (info) => {
  console.log(`API listening on http://localhost:${info.port}/api${env.CLIENT_DIR ? ` (serving ${env.CLIENT_DIR}/)` : ""}`);
});

// A deploy or restart sends SIGTERM: stop taking connections, let open requests finish, close the pool.
let closing = false;
function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  console.log(`${signal}: finishing open requests, then exiting`);
  stopJobs();
  closeEventStreams();
  setTimeout(() => {
    console.error("Shutdown took longer than 10s; exiting anyway");
    process.exit(1);
  }, 10_000).unref();
  http.close(() => void db.$client.end().finally(() => process.exit(0)));
}
process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
