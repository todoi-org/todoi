import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { nanoid } from "nanoid";
import { describe, expect, it, vi } from "vitest";

import type { Viewer } from "./auth";
import { db } from "./db";
import { activity, attachments, comments, groups, itemAssignees, itemLabels, itemRelations, itemWatchers, invites, items, labels, lists, members, operationReceipts, projects, users } from "./db/schema";
import { commentsRoute, itemContentRoute, labelsRoute } from "./routes/content";
import { itemsRoute } from "./routes/items";
import { attachmentsRoute } from "./routes/attachments";
import { archiveRoute, projectsRoute } from "./routes/projects";
import { destroyItem } from "./services/lifecycle";
import { readUpload, saveUpload } from "./services/uploads";
import { onError, fail } from "./errors";
import { pruneOperationReceipts, RECEIPT_RETENTION_DAYS, workspaceMutations } from "./sync";

vi.mock("./auth", () => ({
  inboxFor: (id: string) => { if (notificationFailure.userId === id) throw new Error("Intentional notification delivery failure"); return Promise.resolve(viewers.get(id)!.inboxListId); },
  viewerOf: (c: { get: (name: string) => unknown }) => c.get("viewer"),
  maybeViewer: (c: { get: (name: string) => unknown }) => c.get("viewer"),
}));
const notificationFailure = vi.hoisted(() => ({ userId: "" }));
const viewers = new Map<string, { userId: string; inboxListId: string; name: string; email: string; isAnonymous: boolean }>();
const app = new Hono<{ Variables: { viewer: Viewer | undefined } }>()
  .use("*", async (c, next) => { c.set("viewer", viewers.get(c.req.header("X-Test-Actor")!)); await next(); })
  .use("*", workspaceMutations)
  .route("/api/items", itemsRoute)
  .route("/api/items", itemContentRoute)
  .route("/api/comments", commentsRoute)
  .route("/api/labels", labelsRoute)
  .route("/api/attachments", attachmentsRoute)
  .route("/api/archive", archiveRoute)
  .route("/api/projects", projectsRoute)
  .post("/api/items/:id/refuse-after-delete", async (c) => {
    await destroyItem(c.req.param("id"));
    return fail(c, 400, "Refused after delete");
  })
  .post("/api/items/:id/refuse-after-writes", async (c) => {
    await db.transaction(async (tx) => {
      await tx.update(items).set({ title: "Must roll back" }).where(eq(items.id, c.req.param("id")));
      // Calls through db inside a nested transaction must use that same savepoint, too.
      await db.insert(comments).values({ id: nanoid(), itemId: c.req.param("id"), authorId: c.req.header("X-Test-Actor")!, body: "Must roll back" });
    });
    return fail(c, 400, "Refused after writes");
  })
  .post("/api/items/:id/error-after-writes", async (c) => {
    await db.update(items).set({ title: "Must roll back" }).where(eq(items.id, c.req.param("id")));
    throw new Error("Intentional rollback test");
  })
  .onError(onError);

async function fixture() {
  const actor = nanoid(), other = nanoid(), group = nanoid(), project = nanoid(), list = nanoid(), inbox = nanoid(), otherInbox = nanoid(), item = nanoid();
  await db.insert(users).values([{ id: actor, name: "Writer", email: `${actor}@example.test` }, { id: other, name: "Watcher", email: `${other}@example.test` }]);
  await db.insert(groups).values({ id: group, name: "Sync", keyPrefix: "SYNC", ownerId: actor });
  await db.insert(projects).values({ id: project, groupId: group, name: "Sync" });
  await db.insert(lists).values([{ id: list, projectId: project, name: "To do" }, { id: inbox, kind: "inbox", userId: actor, name: "Inbox" }, { id: otherInbox, kind: "inbox", userId: other, name: "Inbox" }]);
  await db.insert(members).values([{ projectId: project, userId: actor, role: "owner" }, { projectId: project, userId: other, role: "editor" }]);
  await db.insert(items).values({ id: item, projectId: project, listId: list, title: "Original", createdBy: actor });
  await db.insert(itemWatchers).values({ itemId: item, userId: other });
  viewers.set(actor, { userId: actor, inboxListId: inbox, name: "Writer", email: `${actor}@example.test`, isAnonymous: false });
  viewers.set(other, { userId: other, inboxListId: otherInbox, name: "Watcher", email: `${other}@example.test`, isAnonymous: false });
  return { actor, other, project, list, inbox, otherInbox, item };
}
const send = (actor: string, path: string, method: string, body?: unknown, operationId = nanoid(), version?: number) => app.request(`/api${path}`, {
  method, headers: { "content-type": "application/json", "X-Test-Actor": actor, "X-Todoi-Operation-Id": operationId, ...(version === undefined ? {} : { "X-Todoi-Base-Version": String(version) }) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const receipt = (actor: string, operationId: string) => db.select().from(operationReceipts).where(and(eq(operationReceipts.actorId, actor), eq(operationReceipts.operationId, operationId)));
const versionOf = async (id: string) => (await db.select({ version: items.version }).from(items).where(eq(items.id, id)))[0]!.version;

describe("workspace operation receipts", () => {
  it("replays a lost create response exactly once, including activity, assignment notifications and key counters", async () => {
    const f = await fixture(), operation = nanoid(), id = nanoid();
    const input = { id, title: "Queued task", listId: f.list, assigneeIds: [f.other] };
    const first = await send(f.actor, "/items", "POST", input, operation);
    const firstBody = await first.text();
    expect(first.status).toBe(201);
    const second = await send(f.actor, "/items", "POST", input, operation);
    expect(second.status).toBe(201);
    expect(await second.text()).toBe(firstBody);
    expect(second.headers.get("X-Todoi-Replayed")).toBe("true");
    expect(second.headers.get("X-Todoi-Version")).toBe(String(await versionOf(id)));
    expect(await db.select().from(items).where(eq(items.id, id))).toHaveLength(1);
    expect(await db.select().from(items).where(eq(items.listId, f.otherInbox))).toHaveLength(1);
    expect(await db.select().from(activity).where(eq(activity.itemId, id))).toHaveLength(1);
    expect(await receipt(f.actor, operation)).toHaveLength(1);
  });

  it("serializes concurrent duplicate comments and their notification/activity side effects", async () => {
    const f = await fixture(), operation = nanoid(), id = nanoid();
    const responses = await Promise.all(Array.from({ length: 6 }, () => send(f.actor, `/items/${f.item}/comments`, "POST", { id, body: "Saved comment" }, operation)));
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    const bodies = await Promise.all(responses.map((r) => r.text()));
    expect(new Set(bodies).size).toBe(1);
    expect(await db.select().from(comments).where(eq(comments.itemId, f.item))).toHaveLength(1);
    expect(await db.select().from(activity).where(eq(activity.itemId, f.item))).toHaveLength(1);
    expect(await db.select().from(items).where(eq(items.listId, f.otherInbox))).toHaveLength(1);
    expect(await receipt(f.actor, operation)).toHaveLength(1);
  });

  it("rejects reused operation ids for different bodies and scopes receipts to the actor", async () => {
    const f = await fixture(), operation = nanoid();
    expect((await send(f.actor, `/items/${f.item}`, "PATCH", { title: "First" }, operation)).status).toBe(200);
    expect((await send(f.actor, `/items/${f.item}`, "PATCH", { title: "Second" }, operation)).status).toBe(409);
    expect((await send(f.other, `/items/${f.item}`, "PATCH", { title: "Other actor" }, operation)).status).toBe(200);
    expect(await receipt(f.actor, operation)).toHaveLength(1);
    expect(await receipt(f.other, operation)).toHaveLength(1);
  });

  it("checks present permissions before returning a previously committed receipt", async () => {
    const f = await fixture(), operation = nanoid();
    expect((await send(f.other, `/items/${f.item}`, "PATCH", { title: "Allowed then" }, operation)).status).toBe(200);
    await db.delete(members).where(and(eq(members.projectId, f.project), eq(members.userId, f.other)));
    expect((await send(f.other, `/items/${f.item}`, "PATCH", { title: "Allowed then" }, operation)).status).toBe(403);
  });

  it("acknowledges hard deletes using retained scope but refuses the replay after permission loss", async () => {
    const f = await fixture(), create = await send(f.other, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "Delete me" });
    const comment = await create.json() as { id: string }, operation = nanoid();
    expect((await send(f.other, `/comments/${comment.id}`, "DELETE", undefined, operation)).status).toBe(204);
    expect((await send(f.other, `/comments/${comment.id}`, "DELETE", undefined, operation)).status).toBe(204);
    await db.delete(members).where(and(eq(members.projectId, f.project), eq(members.userId, f.other)));
    expect((await send(f.other, `/comments/${comment.id}`, "DELETE", undefined, operation)).status).toBe(403);
  });

  it("rolls back nested writes and saves no receipt when a route refuses or throws after writing", async () => {
    const f = await fixture();
    for (const [action, status] of [["refuse-after-writes", 400], ["error-after-writes", 500]] as const) {
      const operation = nanoid();
      expect((await send(f.actor, `/items/${f.item}/${action}`, "POST", {}, operation)).status).toBe(status);
      expect((await db.select().from(items).where(eq(items.id, f.item)))[0]?.title).toBe("Original");
      expect(await db.select().from(comments).where(eq(comments.itemId, f.item))).toHaveLength(0);
      expect(await receipt(f.actor, operation)).toHaveLength(0);
    }
  });

  it("rolls back item, activity, key counter and receipt when notification delivery fails", async () => {
    const f = await fixture(), operation = nanoid(), id = nanoid();
    notificationFailure.userId = f.other;
    const response = await send(f.actor, "/items", "POST", { id, title: "Retry later", listId: f.list, assigneeIds: [f.other] }, operation);
    notificationFailure.userId = "";
    expect(response.status).toBe(500);
    expect(await db.select().from(items).where(eq(items.id, id))).toHaveLength(0);
    expect(await db.select().from(activity).where(eq(activity.itemId, id))).toHaveLength(0);
    expect(await receipt(f.actor, operation)).toHaveLength(0);
    expect((await send(f.actor, "/items", "POST", { id, title: "Retry later", listId: f.list, assigneeIds: [f.other] }, operation)).status).toBe(201);
  });

  it("uses locked versions to preserve stale edits and acknowledge subsequent same-entity edits", async () => {
    const f = await fixture(), base = await versionOf(f.item), operation = nanoid();
    const first = await send(f.actor, `/items/${f.item}`, "PATCH", { description: "Mine" }, operation, base);
    expect(first.status).toBe(200);
    const acknowledged = Number(first.headers.get("X-Todoi-Version"));
    expect(acknowledged).toBeGreaterThan(base);
    // Replaying the acknowledged operation ignores its now-old precondition.
    expect((await send(f.actor, `/items/${f.item}`, "PATCH", { description: "Mine" }, operation, base)).status).toBe(200);
    const staleId = nanoid(), stale = await send(f.other, `/items/${f.item}`, "PATCH", { description: "Unsent text" }, staleId, base);
    expect(stale.status).toBe(409);
    expect((await stale.json() as { error: string }).error).toContain("saved change has been kept");
    expect(await receipt(f.other, staleId)).toHaveLength(0);
    expect((await send(f.actor, `/items/${f.item}`, "PATCH", { title: "Next queued edit" }, nanoid(), acknowledged)).status).toBe(200);
  });

  it("refuses queued writes when the active session differs from the owner who saved them", async () => {
    const f = await fixture(), operation = nanoid();
    const response = await app.request(`/api/items/${f.item}`, { method: "PATCH", headers: { "content-type": "application/json", "X-Test-Actor": f.other, "X-Todoi-Owner-Id": f.actor, "X-Todoi-Operation-Id": operation }, body: JSON.stringify({ title: "Wrong account" }) });
    expect(response.status).toBe(401);
    expect((await db.select().from(items).where(eq(items.id, f.item)))[0]?.title).toBe("Original");
    expect(await receipt(f.actor, operation)).toHaveLength(0);
    expect(await receipt(f.other, operation)).toHaveLength(0);
  });

  it("deduplicates attachment metadata and deletion while cleaning files only after commit", async () => {
    const f = await fixture(), id = nanoid(), storageKey = await saveUpload(Buffer.from("Attached bytes"));
    await db.insert(attachments).values({ id, itemId: f.item, name: "original.txt", storageKey, uploadedBy: f.actor });
    const renameOp = nanoid(), renamed = await send(f.actor, `/attachments/${id}`, "PATCH", { name: "renamed.txt" }, renameOp, 1);
    expect(renamed.status).toBe(200);
    expect(renamed.headers.get("X-Todoi-Version")).toBe("2");
    expect((await send(f.actor, `/attachments/${id}`, "PATCH", { name: "renamed.txt" }, renameOp, 1)).status).toBe(200);
    const refused = await send(f.actor, `/items/${f.item}/refuse-after-delete`, "POST", {});
    expect(refused.status).toBe(400);
    expect(await db.select().from(attachments).where(eq(attachments.id, id))).toHaveLength(1);
    expect((await readUpload(storageKey))?.toString()).toBe("Attached bytes");
    const deleteOp = nanoid();
    expect((await send(f.actor, `/attachments/${id}`, "DELETE", undefined, deleteOp, 2)).status).toBe(204);
    expect(await readUpload(storageKey)).toBeNull();
    expect((await send(f.actor, `/attachments/${id}`, "DELETE", undefined, deleteOp, 2)).status).toBe(204);
  });

  it("allows only one concurrent edit against the same base version", async () => {
    const f = await fixture(), base = await versionOf(f.item);
    const responses = await Promise.all([
      send(f.actor, `/items/${f.item}`, "PATCH", { description: "Device one" }, nanoid(), base),
      send(f.other, `/items/${f.item}`, "PATCH", { description: "Device two" }, nanoid(), base),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await db.select().from(items).where(eq(items.id, f.item)))[0]?.description).toMatch(/^Device (one|two)$/);
  });

  // a Comment sent with the Item's version was refused once anyone else had touched the Item (a teammate's
  // Comment at the same moment, or one made while this device was offline), and the Comments behind it waited unsent.
  it("takes a new Comment whatever version of its Item the device sends: a stale one, none, or two at the same moment", async () => {
    const f = await fixture(), base = await versionOf(f.item);
    expect((await send(f.other, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "While the writer was offline" }, nanoid(), base)).status).toBe(201);
    expect(await versionOf(f.item)).toBeGreaterThan(base);
    const stale = await send(f.actor, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "Written offline" }, nanoid(), base);
    expect(stale.status).toBe(201);
    // The Item is still what the answer acknowledges: the device's next edit of it starts from this version.
    expect(Number(stale.headers.get("X-Todoi-Version"))).toBe(await versionOf(f.item));
    const now = await versionOf(f.item);
    const together = await Promise.all([
      send(f.actor, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "At the same moment, one" }, nanoid(), now),
      send(f.other, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "At the same moment, two" }, nanoid(), now),
      send(f.actor, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "At the same moment, no version" }),
    ]);
    expect(together.map((r) => r.status)).toEqual([201, 201, 201]);
    expect((await db.select({ body: comments.body }).from(comments).where(eq(comments.itemId, f.item))).map((c) => c.body).sort()).toEqual(["At the same moment, no version", "At the same moment, one", "At the same moment, two", "While the writer was offline", "Written offline"]);
    // An edit of the Item is still weighed: these Comments moved its version on.
    expect((await send(f.actor, `/items/${f.item}`, "PATCH", { title: "Stale rename" }, nanoid(), now)).status).toBe(409);
  });

  it("still refuses a new Comment from someone without access, from a viewer and on an Item that is gone", async () => {
    const f = await fixture(), base = await versionOf(f.item), outsider = nanoid(), outsiderInbox = nanoid();
    await db.insert(users).values({ id: outsider, name: "Outsider", email: `${outsider}@example.test` });
    await db.insert(lists).values({ id: outsiderInbox, kind: "inbox", userId: outsider, name: "Inbox" });
    viewers.set(outsider, { userId: outsider, inboxListId: outsiderInbox, name: "Outsider", email: `${outsider}@example.test`, isAnonymous: false });
    expect([403, 404]).toContain((await send(outsider, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "Not a member" }, nanoid(), base)).status);
    await db.update(members).set({ role: "viewer" }).where(and(eq(members.projectId, f.project), eq(members.userId, f.other)));
    expect((await send(f.other, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "Only reads" }, nanoid(), base)).status).toBe(403);
    for (const version of [undefined, base]) expect((await send(f.actor, `/items/${nanoid()}/comments`, "POST", { id: nanoid(), body: "No such Item" }, nanoid(), version)).status).toBe(404);
    expect(await db.select().from(comments).where(eq(comments.itemId, f.item))).toHaveLength(0);
  });

  // members-menu.spec.ts, e2e: a role change or an invite link just before made the Project's next change a conflict
  it("takes a Project's change from a device that hasn't read it since a member or an invite changed, but not since someone edited it", async () => {
    const f = await fixture();
    const projectVersion = async () => (await db.select({ version: projects.version }).from(projects).where(eq(projects.id, f.project)))[0]!.version;
    const seen = await projectVersion();
    const code = nanoid(), joiner = nanoid();
    await db.update(members).set({ role: "viewer" }).where(and(eq(members.projectId, f.project), eq(members.userId, f.other)));
    await db.insert(invites).values({ id: nanoid(), code, projectId: f.project, role: "editor", invitedBy: f.actor, expiresAt: new Date(Date.now() + 86_400_000) });
    await db.update(invites).set({ revokedAt: new Date() }).where(eq(invites.code, code));
    await db.insert(users).values({ id: joiner, name: "Joiner", email: `${joiner}@example.test` });
    await db.insert(members).values({ projectId: f.project, userId: joiner, role: "viewer" });
    await db.delete(members).where(and(eq(members.projectId, f.project), eq(members.userId, joiner)));
    const path = `/projects/${f.project}`;
    const shared = await send(f.actor, path, "PATCH", { visibility: "public" }, nanoid(), seen);
    expect([shared.status, shared.headers.get("X-Todoi-Version")]).toEqual([200, String(seen + 1)]);
    // An edit of the Project itself still counts, also one in the same transaction after a member's change.
    await db.transaction(async (tx) => {
      await tx.update(members).set({ role: "editor" }).where(and(eq(members.projectId, f.project), eq(members.userId, f.other)));
      await tx.update(projects).set({ name: "Renamed elsewhere" }).where(eq(projects.id, f.project));
    });
    expect((await send(f.actor, path, "PATCH", { visibility: "private" }, nanoid(), seen + 1)).status).toBe(409);
    expect((await send(f.actor, path, "PATCH", { visibility: "private" }, nanoid(), seen + 2)).status).toBe(200);
  });

  it("acknowledges versions of related peers touched by a move without masking prior remote edits", async () => {
    const source = await fixture(), destination = await fixture(), peer = nanoid();
    await db.insert(members).values({ projectId: destination.project, userId: source.actor, role: "editor" });
    await db.insert(items).values({ id: peer, projectId: source.project, listId: source.list, title: "Related peer", position: 1 });
    await db.insert(itemRelations).values({ itemId: source.item, targetId: peer, type: "related" });
    const baseline = await versionOf(peer), operation = nanoid();
    const input = { listId: destination.list, position: 0 };
    const moved = await send(source.actor, `/items/${source.item}/move`, "POST", input, operation, await versionOf(source.item));
    expect(moved.status).toBe(200);
    const result = await moved.json() as { __syncVersions: Record<string, { before: number; after: number }> };
    const acknowledged = result.__syncVersions[`items/${peer}`]!;
    expect(acknowledged.before).toBe(baseline);
    expect(acknowledged.after).toBe(await versionOf(peer));
    expect(acknowledged.after).toBeGreaterThan(baseline);
    expect((await send(source.actor, `/items/${peer}/move`, "POST", input, nanoid(), baseline)).status).toBe(409);
    expect((await send(source.actor, `/items/${peer}/move`, "POST", input, nanoid(), acknowledged.after)).status).toBe(200);
    const replayed = await send(source.actor, `/items/${source.item}/move`, "POST", input, operation);
    expect((await replayed.json() as typeof result).__syncVersions).toEqual(result.__syncVersions);

    const remote = await fixture(), remotePeer = nanoid();
    await db.insert(members).values({ projectId: destination.project, userId: remote.actor, role: "editor" });
    await db.insert(items).values({ id: remotePeer, projectId: remote.project, listId: remote.list, title: "Remote peer", position: 1 });
    await db.insert(itemRelations).values({ itemId: remote.item, targetId: remotePeer, type: "related" });
    const staleBase = await versionOf(remotePeer);
    await db.update(items).set({ description: "Another device's new text" }).where(eq(items.id, remotePeer));
    const remoteMove = await send(remote.actor, `/items/${remote.item}/move`, "POST", input, nanoid(), await versionOf(remote.item));
    expect(remoteMove.status).toBe(200);
    const remoteVersions = (await remoteMove.json() as typeof result).__syncVersions[`items/${remotePeer}`]!;
    expect(remoteVersions.before).toBeGreaterThan(staleBase);
    expect((await send(remote.actor, `/items/${remotePeer}/move`, "POST", input, nanoid(), staleBase)).status).toBe(409);
    expect((await db.select().from(items).where(eq(items.id, remotePeer)))[0]?.description).toBe("Another device's new text");
  });

  it("acknowledges affected peer versions on bodyless permanent deletes and preserves earlier remote conflicts", async () => {
    const f = await fixture(), peer = nanoid(), operation = nanoid();
    await db.insert(items).values({ id: peer, projectId: f.project, listId: f.list, title: "Delete next", position: 1 });
    await db.insert(itemRelations).values({ itemId: f.item, targetId: peer, type: "related" });
    const baseline = await versionOf(peer);
    const response = await send(f.actor, `/archive/items/${f.item}`, "DELETE", undefined, operation, await versionOf(f.item));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    const header = response.headers.get("X-Todoi-Affected-Versions")!;
    const affected = JSON.parse(header) as Record<string, { before: number; after: number }>;
    expect(affected[`items/${peer}`]).toEqual({ before: baseline, after: await versionOf(peer) });
    const replayed = await send(f.actor, `/archive/items/${f.item}`, "DELETE", undefined, operation);
    expect(replayed.status).toBe(204);
    expect(replayed.headers.get("X-Todoi-Affected-Versions")).toBe(header);
    expect((await send(f.actor, `/archive/items/${peer}`, "DELETE", undefined, nanoid(), baseline)).status).toBe(409);
    expect((await send(f.actor, `/archive/items/${peer}`, "DELETE", undefined, nanoid(), affected[`items/${peer}`]!.after)).status).toBe(204);

    const remote = await fixture(), remotePeer = nanoid();
    await db.insert(items).values({ id: remotePeer, projectId: remote.project, listId: remote.list, title: "Changed elsewhere", position: 1 });
    await db.insert(itemRelations).values({ itemId: remote.item, targetId: remotePeer, type: "related" });
    const stale = await versionOf(remotePeer);
    await db.update(items).set({ description: "Preserve another device's text" }).where(eq(items.id, remotePeer));
    const removed = await send(remote.actor, `/archive/items/${remote.item}`, "DELETE", undefined, nanoid(), await versionOf(remote.item));
    expect(removed.status).toBe(204);
    const remoteAffected = JSON.parse(removed.headers.get("X-Todoi-Affected-Versions")!) as typeof affected;
    expect(remoteAffected[`items/${remotePeer}`]!.before).toBeGreaterThan(stale);
    expect((await send(remote.actor, `/archive/items/${remotePeer}`, "DELETE", undefined, nanoid(), stale)).status).toBe(409);
    expect((await db.select().from(items).where(eq(items.id, remotePeer)))[0]?.description).toBe("Preserve another device's text");
  });

  it("returns canonical item relations on patches and moved families before another snapshot read", async () => {
    const source = await fixture(), destination = await fixture(), label = nanoid(), child = nanoid();
    await db.insert(members).values({ projectId: destination.project, userId: source.actor, role: "editor" });
    await db.insert(labels).values({ id: label, projectId: source.project, name: "Carry label", color: "blue" });
    await db.insert(items).values({ id: child, projectId: source.project, listId: source.list, title: "Child", parentItemId: source.item });
    await db.insert(itemLabels).values([{ itemId: source.item, labelId: label }, { itemId: child, labelId: label }]);
    await db.insert(itemAssignees).values([{ itemId: source.item, userId: source.other }, { itemId: child, userId: source.other }]);
    const patched = await send(source.actor, `/items/${source.item}`, "PATCH", { description: "Confirmed note" }, nanoid(), await versionOf(source.item));
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ labelIds: [label], assigneeIds: [source.other], attachmentCount: 0 });
    const moved = await send(source.actor, `/items/${source.item}/move`, "POST", { listId: destination.list }, nanoid(), await versionOf(source.item));
    expect(moved.status).toBe(200);
    const reply = await moved.json() as { item: { id: string; labelIds: string[]; assigneeIds: string[]; attachmentCount: number }; items: Array<{ id: string; projectId: string; version: number; labelIds: string[]; assigneeIds: string[]; attachmentCount: number }> };
    expect(reply.items.map((item) => item.id).sort()).toEqual([source.item, child].sort());
    for (const item of reply.items) {
      expect(item.projectId).toBe(destination.project);
      expect(item.assigneeIds).toEqual([]);
      expect(item.labelIds).toHaveLength(1);
      expect(item.labelIds).not.toContain(label);
      expect(item.attachmentCount).toBe(0);
      expect(item.version).toBe(await versionOf(item.id));
    }
    expect(reply.item).toEqual(reply.items.find((item) => item.id === source.item));
  });

  it("bumps item detail versions and exposes the new version for relationship writes", async () => {
    const f = await fixture(), base = await versionOf(f.item);
    const labelId = nanoid();
    await db.insert(labels).values({ id: labelId, projectId: f.project, name: "Label", color: "blue" });
    const response = await send(f.actor, `/items/${f.item}/labels`, "PUT", { labelIds: [labelId] }, nanoid(), base);
    expect(response.status).toBe(200);
    const after = Number(response.headers.get("X-Todoi-Version"));
    expect(after).toBeGreaterThan(base);
    expect((await send(f.actor, `/items/${f.item}/assignees`, "PUT", { userIds: [] }, nanoid(), after)).status).toBe(200);
    const latest = await versionOf(f.item);
    expect((await send(f.actor, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "Parent version" }, nanoid(), latest)).status).toBe(201);
    expect(await versionOf(f.item)).toBeGreaterThan(latest);
  });

  it("guards comment and label edits and allows legacy writes without operation/precondition headers", async () => {
    const f = await fixture(), created = await send(f.actor, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "Original" });
    const comment = await created.json() as { id: string; version: number };
    expect((await send(f.actor, `/comments/${comment.id}`, "PATCH", { body: "Updated" }, nanoid(), comment.version)).status).toBe(200);
    expect((await send(f.actor, `/comments/${comment.id}`, "PATCH", { body: "Stale" }, nanoid(), comment.version)).status).toBe(409);
    const labelId = nanoid();
    await db.insert(labels).values({ id: labelId, projectId: f.project, name: "Original", color: "blue" });
    expect((await send(f.actor, `/labels/${labelId}`, "PATCH", { name: "Updated" }, nanoid(), 1)).status).toBe(200);
    expect((await send(f.actor, `/labels/${labelId}`, "PATCH", { name: "Stale" }, nanoid(), 1)).status).toBe(409);
    expect((await app.request(`/api/items/${f.item}`, { method: "PATCH", headers: { "content-type": "application/json", "X-Test-Actor": f.actor }, body: JSON.stringify({ title: "Legacy client" }) })).status).toBe(200);
  });

  it("prunes receipts past their retention; a copy re-sent later is a new write under the same version check", async () => {
    const f = await fixture(), base = await versionOf(f.item), old = nanoid(), recent = nanoid();
    expect((await send(f.actor, `/items/${f.item}`, "PATCH", { description: "Mine" }, old, base)).status).toBe(200);
    expect((await send(f.actor, `/items/${f.item}/comments`, "POST", { id: nanoid(), body: "Recent" }, recent)).status).toBe(201);
    const age = (operationId: string, days: number) => db.update(operationReceipts).set({ createdAt: sql`now() - ${days} * interval '1 day'` }).where(eq(operationReceipts.operationId, operationId));
    await age(old, RECEIPT_RETENTION_DAYS + 1);
    await age(recent, RECEIPT_RETENTION_DAYS - 1);
    expect(await pruneOperationReceipts()).toBe(1);
    expect(await receipt(f.actor, old)).toHaveLength(0);
    expect(await receipt(f.actor, recent)).toHaveLength(1);
    // Without its receipt the old copy no longer replays: its base version is stale now, so the edit is kept, not repeated.
    expect((await send(f.actor, `/items/${f.item}`, "PATCH", { description: "Mine" }, old, base)).status).toBe(409);
  });
});

// The Undo of adding an Item removes it for good, with its Log entries, while nobody else has a stake in it.
describe("undoing an Item's creation", () => {
  const added = async (actor: string, list: string, title = "New Item") => {
    const id = nanoid();
    expect((await send(actor, "/items", "POST", { id, title, listId: list })).status).toBe(201);
    return id;
  };
  const undo = (actor: string, id: string, operation = nanoid()) => send(actor, `/items/${id}/creation`, "DELETE", undefined, operation);
  const logOf = async (id: string) => (await db.select({ text: activity.text }).from(activity).where(eq(activity.itemId, id))).map((r) => r.text).sort();

  it("removes a fresh Item and its Log entries for good, and a lost response replays as the same answer", async () => {
    const f = await fixture(), operation = nanoid();
    const id = await added(f.actor, f.list);
    // Named straight away, as the calendar asks; the maker's own edits don't keep it.
    expect((await send(f.actor, `/items/${id}`, "PATCH", { title: "Call the dealer", priority: "HIGH" })).status).toBe(200);
    expect((await send(f.actor, `/items/${id}/watch`, "PUT", { watching: true })).status).toBe(200);
    expect(await logOf(id)).toEqual(["added “Call the dealer” to To do"]);
    const other = nanoid();
    await db.insert(activity).values({ id: other, projectId: f.project, itemId: f.item, actorId: f.actor, type: "item", text: "an unrelated entry" });
    const response = await undo(f.actor, id, operation);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ purged: true });
    expect(await db.select().from(items).where(eq(items.id, id))).toEqual([]);
    expect(await logOf(id)).toEqual([]);
    expect(await db.select().from(activity).where(eq(activity.id, other))).toHaveLength(1);
    const replayed = await undo(f.actor, id, operation);
    expect(replayed.status).toBe(200);
    expect(replayed.headers.get("X-Todoi-Replayed")).toBe("true");
    expect(await replayed.json()).toMatchObject({ purged: true });
    expect((await undo(f.actor, nanoid())).status).toBe(404);
  });

  it("moves it to the Trash instead, Log kept, once someone else made it, worked on it or heard of it, or it gathered anything", async () => {
    const f = await fixture();
    const cases: Array<[string, (id: string) => unknown, string?]> = [
      ["made by someone else", async () => undefined, f.other],
      ["another member's Log entry", (id) => send(f.other, `/items/${id}`, "PATCH", { title: "Renamed by Watcher" })],
      ["a Comment, even the maker's", (id) => send(f.actor, `/items/${id}/comments`, "POST", { id: nanoid(), body: "Note to self" })],
      ["a Subitem", (id) => send(f.actor, "/items", "POST", { id: nanoid(), title: "Sub", listId: f.list, parentItemId: id })],
      ["a link to another Item", (id) => send(f.actor, `/items/${id}/relations`, "POST", { targetId: f.item, type: "related" })],
      ["another watcher", (id) => send(f.other, `/items/${id}/watch`, "PUT", { watching: true })],
      // Assigned and unassigned again: the notification (and its email) went out all the same.
      ["a notification in someone's Inbox", async (id) => {
        await send(f.actor, `/items/${id}/assignees`, "PUT", { userIds: [f.other] });
        await send(f.actor, `/items/${id}/assignees`, "PUT", { userIds: [] });
      }],
    ];
    for (const [why, touch, maker = f.actor] of cases) {
      const id = await added(maker, f.list, why);
      await touch(id);
      const before = await logOf(id);
      const response = await undo(f.actor, id);
      expect(response.status, why).toBe(200);
      expect(await response.json(), why).toMatchObject({ purged: false });
      const [row] = await db.select().from(items).where(eq(items.id, id));
      expect(row?.deletedAt, why).toBeTruthy();
      expect(await logOf(id), why).toEqual([...before, `deleted “${row!.title}”`].sort());
    }
  });
});
