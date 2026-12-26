import { createHash } from "node:crypto";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";

import { authorizeOperationScopes, workspaceAccess } from "./access";
import { viewerOf } from "./auth";
import { db, requestTransaction } from "./db";
import { MB } from "../shared/uploads";
import { attachments, comments, items, lists, operationReceipts, type OperationScope } from "./db/schema";
import { ApiFailure, fail } from "./errors";
import { listsOfCheck, listsOfMove, takeLists } from "./services/items";
import { itemOf, itemsWithLabel, lockForRemoval, takeItems } from "./services/lifecycle";

export const WORKSPACE_RESOURCES = new Set(["groups", "projects", "lists", "items", "labels", "comments", "saved-views", "archive", "inbox", "invites", "me", "attachments"]);
const VERSION_TABLES: Record<string, string> = { groups: "groups", projects: "projects", lists: "lists", items: "items", labels: "labels", comments: "comments", "saved-views": "saved_views", attachments: "attachments" };

interface Target { table: string; id: string }

/**
 * What a change takes before the row it names, which the version check below locks: the Lists and Items that the route
 * goes on to take, in the one order every change keeps (Lists, then Items, then the Project: services/items.ts ›
 * takeLists, services/lifecycle.ts › lockForRemoval). Locked first, the row itself came before them: an Item before
 * the Lists its move, duplicate or check takes, a Project before the Lists and Items its delete or its move to another
 * Project group takes, and each could deadlock with a change that kept the order. A file, a Comment or a label came
 * before the Items its change writes to (lifecycle.ts › takeItems), and one Item of a relation before the other.
 */
async function takeBefore(c: Context, target: Target, body: Record<string, unknown>) {
  const [resource, , action] = c.req.path.replace(/^\/api\//, "").split("/");
  const listId = typeof body.listId === "string" ? body.listId : undefined;
  await db.transaction(async (tx) => {
    if (target.table === "projects" && (action === "group" || (resource === "archive" && c.req.method === "DELETE"))) {
      await lockForRemoval(tx, { lists: eq(lists.projectId, target.id), items: eq(items.projectId, target.id) });
    } else if (resource === "items" && target.table === "items") {
      if (action === "move" && listId) await takeLists(tx, await listsOfMove(tx, target.id, listId));
      else if (action === "duplicate" && listId) await takeLists(tx, [listId]);
      else if (!action && c.req.method === "PATCH" && typeof body.done === "boolean") await takeLists(tx, await listsOfCheck(tx, target.id));
      else if (action === "relations" && typeof body.targetId === "string") await takeItems(tx, inArray(items.id, [target.id, body.targetId]));
    } else if (target.table === "attachments") await takeItems(tx, itemOf(attachments, target.id));
    else if (target.table === "comments") await takeItems(tx, itemOf(comments, target.id));
    else if (target.table === "labels" && (action === "merge" || c.req.method === "DELETE")) await takeItems(tx, itemsWithLabel(target.id));
  });
}
function versionTarget(c: Context, body: Record<string, unknown>): Target | undefined {
  const [resource, id, child] = c.req.path.replace(/^\/api\//, "").split("/");
  if (resource === "archive" && (id === "items" || id === "projects") && child) return { table: id, id: child };
  const table = VERSION_TABLES[resource ?? ""];
  if (!table) return;
  if (id && id !== "import") return { table, id };
  if (typeof body.id === "string") return { table, id: body.id };
}
/**
 * A new Comment adds a row and overwrites nothing, so it is never weighed against its Item's version: two people's
 * Comments at one moment both land, and one written offline lands whatever happened to the Item meanwhile. The Item is
 * still its target (locked, its new version acknowledged), and a base version is tolerated: clients before this rule,
 * and the copies they queued, send the Item's.
 */
const addsComment = (c: Context) => c.req.method === "POST" && /^\/api\/items\/[^/]+\/comments$/.test(c.req.path);
async function targetVersion(target: Target, lock = false) {
  const result = await db.execute<{ version: number }>(sql`select version from ${sql.identifier(target.table)} where id = ${target.id} ${lock ? sql`for update` : sql``}`);
  return result.rows[0]?.version;
}

/** An operation id (X-Todoi-Operation-Id, an upload's requestId): what a replay is recognised by. */
export const OPERATION_ID = /^[A-Za-z0-9_-]{8,128}$/;
/** Holds the operation until the transaction ends (across API processes too): a concurrent copy waits for the committed receipt. */
export const lockOperation = (actorId: string, operationId: string) => db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([actorId, operationId])}, 0))`);
/** The receipt an earlier copy of the operation left, if any */
export const findReceipt = async (actorId: string, operationId: string) => (await db.select().from(operationReceipts).where(and(eq(operationReceipts.actorId, actorId), eq(operationReceipts.operationId, operationId))))[0];
/** How long a receipt can answer a replay. A copy re-sent later runs as a new write, under the same version checks. */
export const RECEIPT_RETENTION_DAYS = 30;

/** Receipts a person may keep, by the size of their bodies: the newest ones, which are those a replay asks for. */
export const RECEIPT_BYTES_PER_PERSON = 5 * MB;
/** A body this large trims at once; smaller ones wait for the pruner. */
const TRIM_AT_ONCE_BYTES = 8 * 1024;
/** Without this, saving one long description over and over would fill the disk: every save keeps its reply. */
const trimReceipts = (actorId?: string) =>
  db.execute(sql`delete from operation_receipts r using (
      select ctid as at, sum(octet_length(body)) over (partition by actor_id order by created_at desc, operation_id) as upto from operation_receipts ${actorId ? sql`where actor_id = ${actorId}` : sql``}
    ) kept where r.ctid = kept.at and kept.upto > ${RECEIPT_BYTES_PER_PERSON}`);

/** Receipts keep whole response bodies, so they are dropped once no queued copy should still be waiting on them. */
export async function pruneOperationReceipts() {
  try {
    const pruned = await db.delete(operationReceipts).where(lt(operationReceipts.createdAt, sql`now() - ${RECEIPT_RETENTION_DAYS} * interval '1 day'`));
    await trimReceipts();
    return pruned.rowCount ?? 0;
  } catch (error) {
    // Housekeeping: the next tick tries again.
    console.error("Old operation receipts could not be pruned", error);
    return 0;
  }
}

// Hono turns thrown route errors into responses within next(); throwing this forces their writes to roll back.
class RefusedMutation extends Error {}

/** Transactional, actor-scoped receipts for queued JSON workspace writes. Authorization runs on every replay. */
export const workspaceMutations: MiddlewareHandler = async (c, next) => {
  const [resource, id, action] = c.req.path.replace(/^\/api\//, "").split("/");
  const contentType = c.req.header("content-type");
  const operationId = c.req.header("X-Todoi-Operation-Id");
  const baseVersion = c.req.header("X-Todoi-Base-Version");
  const eligible = !["GET", "HEAD", "OPTIONS"].includes(c.req.method)
    && WORKSPACE_RESOURCES.has(resource ?? "")
    && !(resource === "me" && id === "tokens")
    && !(resource === "items" && action === "attachments")
    && (!contentType || contentType.includes("application/json"));
  if (!eligible || (!operationId && baseVersion === undefined)) return workspaceAccess(c, next);
  if (operationId !== undefined && !OPERATION_ID.test(operationId)) return fail(c, 400, "This operation id isn't valid");
  if (baseVersion !== undefined && (!/^[1-9]\d*$/.test(baseVersion) || !Number.isSafeInteger(Number(baseVersion)))) return fail(c, 400, "This change's saved version isn't valid");
  const viewer = viewerOf(c);
  const expectedActor = c.req.header("X-Todoi-Owner-Id");
  if (expectedActor !== undefined && expectedActor !== viewer.userId) return fail(c, 401, "Your account changed. Log in to the account that saved this change.");
  const rawBody = await c.req.text();
  const url = new URL(c.req.url);
  const fingerprint = createHash("sha256").update(JSON.stringify([c.req.method, url.pathname + url.search, rawBody])).digest("hex");
  let body: Record<string, unknown> = {};
  try { body = rawBody ? JSON.parse(rawBody) as Record<string, unknown> : {}; } catch { /* The existing route validator reports malformed input. */ }
  const target = versionTarget(c, body ?? {});

  try {
    await requestTransaction(async () => {
      if (operationId) {
        await lockOperation(viewer.userId, operationId);
        const receipt = await findReceipt(viewer.userId, operationId);
        if (receipt) {
          await authorizeOperationScopes(viewer, receipt.scopes, c.req.method === "DELETE" && resource === "archive" && id === "projects");
          try { await workspaceAccess(c, async () => {}); } catch (error) {
            // A successful hard delete removed the row; retained scopes still check today's project rights.
            if (!(c.req.method === "DELETE" && error instanceof HTTPException && error.status === 404)) throw error;
          }
          if (receipt.fingerprint !== fingerprint) throw new ApiFailure(409, "This operation id was already used for a different change");
          c.res = new Response(receipt.status === 204 ? null : receipt.body, { status: receipt.status, headers: { ...receipt.headers, "X-Todoi-Replayed": "true" } });
          return;
        }
      }
      if (operationId) await db.execute(sql`select set_config('todoi.sync_versions', '{}', true)`);
      await workspaceAccess(c, async () => {});
      if (target) await takeBefore(c, target, body ?? {});
      const before = target ? await targetVersion(target, true) : undefined;
      if (baseVersion !== undefined) {
        if (!target || before === undefined) throw new ApiFailure(409, "This content no longer exists. Your saved change has been kept.");
        if (before !== Number(baseVersion) && !addsComment(c)) throw new ApiFailure(409, "Someone else changed this content. Your saved change has been kept.");
      }
      await next();
      if (c.error || c.res.status >= 400) throw new RefusedMutation();
      const version = target ? await targetVersion(target) : undefined;
      if (version !== undefined) c.header("X-Todoi-Version", String(version));
      if (operationId) {
        const affected = await db.execute<{ versions: Record<string, { before: number; after: number }> }>(sql`select current_setting('todoi.sync_versions')::jsonb as versions`);
        const versions = affected.rows[0]?.versions ?? {};
        if (c.res.status !== 204 && c.res.headers.get("content-type")?.includes("application/json")) {
          const payload: unknown = await c.res.clone().json();
          if (payload && typeof payload === "object" && !Array.isArray(payload)) {
            c.res = new Response(JSON.stringify({ ...payload, __syncVersions: versions }), { status: c.res.status, headers: c.res.headers });
          } else c.header("X-Todoi-Affected-Versions", JSON.stringify(versions));
        } else c.header("X-Todoi-Affected-Versions", JSON.stringify(versions));
        const headers: Record<string, string> = {};
        for (const name of ["content-type", "X-Todoi-Version", "X-Todoi-Affected-Versions"]) {
          const value = c.res.headers.get(name);
          if (value !== null) headers[name] = value;
        }
        const reply = await c.res.clone().text();
        if (reply.length >= TRIM_AT_ONCE_BYTES) await trimReceipts(viewer.userId);
        await db.insert(operationReceipts).values({
          actorId: viewer.userId, operationId, fingerprint,
          status: c.res.status, body: reply, headers,
          scopes: (c.get("operationScopes") as OperationScope[] | undefined) ?? [],
        });
      }
    });
  } catch (error) {
    if (!(error instanceof RefusedMutation)) throw error;
  }
};
