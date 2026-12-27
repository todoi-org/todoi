// What API v1 adds around the app's own routes (apiV1.ts), for people and scripts that know only what the app shows:
// - GET /api/v1 explains itself: the docs, the contract and, with a token, who it acts for.
// - An Item's key works wherever its id does (/items/MP-102/comments): the key is looked up among the caller's own
//   Projects and the request runs again with the id, as the same caller.
// - Item replies carry `key` (MP-102) and `url` (its link in the app), the two things a person reads.
// None of it changes what a token may do: the request after a key lookup is checked like any other.
import { docsUrl } from "../shared/docs";
import { eq, inArray } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";

import { maybeViewer } from "./auth";
import { relayed, V1_CONTRACT, V1_PREFIX, viaV1 } from "./apiV1";
import { BASE_PATH } from "./basePath";
import { db } from "./db";
import { apiTokens, groups, projects } from "./db/schema";
import { env } from "./env";
import { fail } from "./errors";
import { itemIdForKey } from "./services/itemKeys";

/** GET /api/v1: where to read, what to call, and who the token is. */
export async function v1Index(c: Context) {
  const base = `${env.APP_URL}${V1_PREFIX}`;
  const links = { docs: docsUrl("api"), openapi: `${base}${V1_CONTRACT}` };
  const viewer = maybeViewer(c);
  if (!viewer?.grant) return c.json({ api: "Todoi API v1", ...links, token: null, start: "Send your API token as Authorization: Bearer tdi_…. Create one in Account › API tokens." });
  const tokenId = c.get("tokenId") as string | undefined;
  const [token] = tokenId ? await db.select({ name: apiTokens.name, expiresAt: apiTokens.expiresAt }).from(apiTokens).where(eq(apiTokens.id, tokenId)) : [];
  const ids = viewer.grant.projectIds;
  const named = ids?.length ? await db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, ids)) : [];
  return c.json({
    api: "Todoi API v1",
    ...links,
    you: { name: viewer.name, email: viewer.email },
    token: { name: token?.name ?? null, access: viewer.grant.access, projects: ids ? named : "all Projects and the Inbox", expiresAt: token?.expiresAt.toISOString() ?? null },
    start: `${base}/groups lists your Project groups and their Projects.`,
  });
}

// ── Keys in paths ────────────────────────────────────────────────────────────

const KEYED = /^\/api\/items\/([A-Za-z0-9]{2,5}-[1-9]\d{0,8})(\/.*)?$/;

type Relay = (request: Request, c: Context) => Promise<Response>;
let relay: Relay | undefined;
/** How a resolved request runs again: through the whole app (app.ts sets it, once the app exists). */
export const relayThrough = (run: Relay) => { relay = run; };

/** /api/v1/items/MP-102/… → the same request with the Item's id. */
export const v1Keys: MiddlewareHandler = async (c, next) => {
  const match = viaV1(c) ? KEYED.exec(c.req.path) : null;
  const viewer = match && maybeViewer(c);
  if (!match || !viewer) return next();
  const key = match[1]!.toUpperCase();
  const id = await itemIdForKey(viewer, key);
  if (id === "ambiguous") return fail(c, 409, `${key} names Items in more than one of your Projects. Use the Item's id instead.`);
  if (!id) return fail(c, 404, `No Item with the key ${key} in your Projects. GET ${V1_PREFIX}/search?q=${key} finds Items by key or title.`);
  const url = new URL(c.req.url);
  url.pathname = `${BASE_PATH}${V1_PREFIX}/items/${id}${match[2] ?? ""}`;
  const method = c.req.method;
  const request = new Request(url, { method, headers: c.req.raw.headers, body: method === "GET" || method === "HEAD" ? undefined : await c.req.arrayBuffer() });
  relayed.add(request);
  return relay!(request, c);
};

// ── Keys and links in Item replies ───────────────────────────────────────────

type Row = Record<string, unknown>;
const isItem = (o: Row) => typeof o.id === "string" && typeof o.title === "string" && "keyNumber" in o && "listId" in o && "projectId" in o;

/** Every Item-shaped object in a reply, at any depth */
function itemsIn(value: unknown, out: Row[] = [], depth = 0): Row[] {
  if (!value || typeof value !== "object" || depth > 6) return out;
  if (Array.isArray(value)) { for (const v of value) itemsIn(v, out, depth + 1); return out; }
  const o = value as Row;
  if (isItem(o)) out.push(o);
  for (const v of Object.values(o)) if (v && typeof v === "object") itemsIn(v, out, depth + 1);
  return out;
}

/** Adds `key` and `url` to the Items in a v1 JSON reply, and leaves out the sync bookkeeping the app's devices read. */
export const v1Decorate: MiddlewareHandler = async (c, next) => {
  await next();
  if (!viaV1(c) || c.res.status >= 300 || !c.res.headers.get("content-type")?.includes("application/json")) return;
  const text = await c.res.clone().text();
  if (!text.includes("keyNumber") && !text.includes("__syncVersions")) return;
  let body: unknown;
  try { body = JSON.parse(text); } catch { return; }
  if (body && typeof body === "object" && !Array.isArray(body)) delete (body as Row).__syncVersions;
  const found = itemsIn(body);
  const ids = [...new Set(found.map((o) => o.projectId).filter((p): p is string => typeof p === "string"))];
  const places = new Map(
    (ids.length ? await db.select({ id: projects.id, slug: projects.slug, keyPrefix: groups.keyPrefix }).from(projects).innerJoin(groups, eq(groups.id, projects.groupId)).where(inArray(projects.id, ids)) : []).map((p) => [p.id, p]),
  );
  for (const o of found) {
    const place = typeof o.projectId === "string" ? places.get(o.projectId) : undefined;
    const key = place && typeof o.keyNumber === "number" ? `${place.keyPrefix}-${o.keyNumber}` : null;
    o.key = key;
    // Its attachment links, as PATCH takes them (`links`)
    o.links = (o.syncExtra as { attachments?: unknown[] } | null | undefined)?.attachments ?? [];
    o.url = place ? `${env.APP_URL}/${place.slug}?item=${key ?? o.id}` : `${env.APP_URL}/inbox?item=${o.id}`;
  }
  const headers = new Headers(c.res.headers);
  headers.delete("content-length");
  c.res = new Response(JSON.stringify(body), { status: c.res.status, headers });
};
