// Push nudges (docs/adr/0005). Each visible tab holds one Server-Sent Events stream; after a workspace write
// commits, the accounts that can see it get a nudge. A nudge says only "something you can see changed": the
// tab refreshes through its normal reads, which apply the usual access rules. The writer's own browser is left
// out: its tabs already refresh after their own writes and tell each other (BroadcastChannel). One server
// instance, so the listeners live in memory; a second instance would need Postgres LISTEN/NOTIFY between them.
import { eq, inArray, or } from "drizzle-orm";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { streamSSE, type SSEStreamingApi } from "hono/streaming";

import { maybeViewer, viewerOf } from "./auth";
import { db } from "./db";
import { items, lists, members, projects, type OperationScope } from "./db/schema";
import { WORKSPACE_RESOURCES } from "./sync";
import { DEVICE_COOKIE } from "../shared/device";

/** Below the 100 s a proxy (Cloudflare) waits on a silent response before closing it */
const KEEP_ALIVE_MS = 25_000;
interface Listener { device: string | undefined; notify: () => void }
const listeners = new Map<string, Set<Listener>>();
const streams = new Set<SSEStreamingApi>();

/** The browser a request comes from (DEVICE_COOKIE); absent for API tokens and old clients. */
const deviceOf = (c: Context) => getCookie(c, DEVICE_COOKIE);

function listen(userId: string, listener: Listener) {
  const own = listeners.get(userId) ?? new Set();
  own.add(listener);
  listeners.set(userId, own);
  return () => {
    own.delete(listener);
    if (!own.size) listeners.delete(userId);
  };
}

export function nudge(userIds: Iterable<string>, exceptDevice?: string) {
  for (const id of userIds) for (const listener of listeners.get(id) ?? []) if (!exceptDevice || listener.device !== exceptDevice) listener.notify();
}

/** Who can see what a write touched: the members of its projects, or of a group's projects, and the writer. */
export async function audienceOf(actorId: string, scopes: OperationScope[]): Promise<Set<string>> {
  const audience = new Set([actorId]);
  const projectIds = scopes.filter((s) => s.kind === "project").map((s) => s.id);
  const groupIds = scopes.filter((s) => s.kind === "group").map((s) => s.id);
  if (projectIds.length || groupIds.length) {
    const rows = await db
      .selectDistinct({ userId: members.userId })
      .from(members)
      .innerJoin(projects, eq(projects.id, members.projectId))
      .where(or(projectIds.length ? inArray(members.projectId, projectIds) : undefined, groupIds.length ? inArray(projects.groupId, groupIds) : undefined));
    for (const row of rows) audience.add(row.userId);
  }
  return audience;
}

/**
 * After a write made outside any request to rows on these Items (an image's preview, services/thumbnails.ts): whoever can
 * see them now, in every browser, since no tab made the write. A Project's members; for an Item in an Inbox, its owner
 * (not whoever attached the file: the Item may have moved since).
 */
export async function nudgeItemViewers(itemIds: string[]): Promise<void> {
  if (!listeners.size || !itemIds.length) return;
  const homes = await db.selectDistinct({ projectId: items.projectId, inboxOf: lists.userId }).from(items).innerJoin(lists, eq(lists.id, items.listId)).where(inArray(items.id, [...new Set(itemIds)]));
  const audience = new Set<string>();
  const projectIds = [...new Set(homes.flatMap((h) => (h.projectId ? [h.projectId] : [])))];
  if (projectIds.length) for (const row of await db.selectDistinct({ userId: members.userId }).from(members).where(inArray(members.projectId, projectIds))) audience.add(row.userId);
  for (const home of homes) if (!home.projectId && home.inboxOf) audience.add(home.inboxOf);
  nudge(audience);
}

/**
 * Outside workspaceMutations, so it runs once the write's transaction has committed. A replayed receipt changed
 * nothing, and nobody listening means nothing to look up.
 */
export const nudgeAfterWrite: MiddlewareHandler = async (c, next) => {
  await next();
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method) || c.res.status >= 400 || c.res.headers.has("X-Todoi-Replayed") || !listeners.size) return;
  if (!WORKSPACE_RESOURCES.has(c.req.path.replace(/^\/api\//, "").split("/")[0] ?? "")) return;
  const viewer = maybeViewer(c);
  const scopes = c.get("operationScopes") as OperationScope[] | undefined;
  if (!viewer || !scopes) return;
  const device = deviceOf(c);
  void audienceOf(viewer.userId, scopes).then((audience) => nudge(audience, device)).catch((error: unknown) => console.error("Couldn't nudge other devices after a write", error));
};

// GET /api/events — this session's nudges: `change` when something it can see changed, a comment line to keep
// the connection open in between.
export const eventsRoute = new Hono().get("/", (c) => {
  const { userId } = viewerOf(c);
  c.header("Cache-Control", "no-cache, no-transform");
  c.header("X-Accel-Buffering", "no");
  return streamSSE(c, async (stream) => {
    let changed = false;
    let wake: (() => void) | undefined;
    const stop = listen(userId, { device: deviceOf(c), notify: () => {
      changed = true;
      wake?.();
    } });
    streams.add(stream);
    const end = () => {
      stop();
      streams.delete(stream);
    };
    stream.onAbort(() => {
      end();
      wake?.();
    });
    // `retry`: a dropped stream reconnects after 2 s (browsers default to about 3).
    await stream.writeSSE({ event: "ready", data: "", retry: 2000 });
    while (!stream.aborted && !stream.closed) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, KEEP_ALIVE_MS);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
        if (changed) wake();
      });
      if (stream.aborted || stream.closed) break;
      // Writes that land together become one nudge.
      if (changed) {
        changed = false;
        await stream.writeSSE({ event: "change", data: "" });
      } else await stream.write(": keep-alive\n\n");
    }
    end();
  });
});

/** A deploy waits for open requests to finish; streams never would. */
export function closeEventStreams() {
  for (const stream of streams) void stream.close();
}
