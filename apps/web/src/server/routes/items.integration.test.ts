import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { nanoid } from "nanoid";
import { describe, expect, it, vi } from "vitest";

import { db } from "../db";
import { activity, groups, itemLabels, itemRelations, items, labels, lists, members, projects, users } from "../db/schema";
import { itemContentRoute } from "./content";
import { itemsRoute } from "./items";

const viewer = vi.hoisted(() => ({ userId: "", inboxListId: "" }));
vi.mock("../auth", () => ({ viewerOf: () => viewer, maybeViewer: () => viewer }));
// The Item window's details live beside the Items (app.ts mounts both on /api/items).
const app = new Hono().route("/api/items", itemsRoute).route("/api/items", itemContentRoute);

async function fixture() {
  const userId = nanoid(), groupId = nanoid(), projectId = nanoid(), todo = nanoid(), done = nanoid(), inbox = nanoid();
  await db.insert(users).values({ id: userId, name: "Quick add", email: `${userId}@example.test` });
  await db.insert(groups).values({ id: groupId, name: "Test", keyPrefix: "QA", ownerId: userId });
  await db.insert(projects).values({ id: projectId, groupId, name: "Quick add" });
  await db.insert(lists).values([
    { id: todo, projectId, name: "To-do", statusRole: "TODO" },
    { id: done, projectId, name: "Done", statusRole: "DONE", position: 1 },
    { id: inbox, userId, kind: "inbox", name: "Inbox" },
  ]);
  Object.assign(viewer, { userId, inboxListId: inbox });
  return { todo, done, inbox, projectId };
}

const add = async (title: string, body: Record<string, unknown> = {}) => {
  const response = await app.request("/api/items", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: nanoid(), title, ...body }) });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; position: number; status: string | null; done: boolean };
};
const order = async (listId: string) => (await db.select({ title: items.title, position: items.position }).from(items).where(eq(items.listId, listId)).orderBy(asc(items.position))).map((r) => `${r.title}@${r.position}`);

describe("creating items", () => {
  it("honors top and bottom in empty and populated lists", async () => {
    const f = await fixture();
    await add("first", { listId: f.todo, position: "top" });
    await add("second", { listId: f.todo });
    await add("third", { listId: f.todo, position: "top" });
    await add("fourth", { listId: f.todo, position: "bottom" });
    expect(await order(f.todo)).toEqual(["third@0", "first@1", "second@2", "fourth@3"]);
    expect(await add("inbox top", { position: "top" })).toMatchObject({ position: 0 });
    await add("inbox below");
    await add("inbox new top", { position: "top" });
    expect(await order(f.inbox)).toEqual(["inbox new top@0", "inbox top@1", "inbox below@2"]);
  });

  it("gives an Item the labels named with it: an existing one in any case, else a new one", async () => {
    const f = await fixture();
    const existing = nanoid();
    await db.insert(labels).values({ id: existing, projectId: f.projectId, name: "Logistics", color: "teal" });
    const fresh = nanoid();
    const made = await add("Book the hangar", { listId: f.todo, newLabels: [{ id: nanoid(), name: "logistics", color: "red" }, { id: fresh, name: "Fuel", color: "blue" }] }) as unknown as { id: string; labelIds: string[] };
    expect(made.labelIds).toEqual([existing, fresh]);
    const rows = await db.select({ name: labels.name, color: labels.color }).from(labels).where(eq(labels.projectId, f.projectId)).orderBy(asc(labels.name));
    expect(rows).toEqual([{ name: "Fuel", color: "blue" }, { name: "Logistics", color: "teal" }]);
    expect((await db.select().from(itemLabels).where(eq(itemLabels.itemId, made.id))).map((l) => l.labelId).sort()).toEqual([existing, fresh].sort());
    // A second Item naming the same new label gets the same one, not a copy.
    const again = await add("Refuel", { listId: f.todo, newLabels: [{ id: nanoid(), name: "FUEL", color: "pink" }] }) as unknown as { labelIds: string[] };
    expect(again.labelIds).toEqual([fresh]);
    // The Inbox has no labels: the names are left out and the Item is still made.
    expect(await add("Inbox note", { newLabels: [{ id: nanoid(), name: "Ideas", color: "teal" }] })).toMatchObject({ labelIds: [] });
  });

  it("takes the Status from the List's role", async () => {
    const f = await fixture();
    expect(await add("in done", { listId: f.done, position: "top" })).toMatchObject({ status: "DONE", done: true, position: 0 });
    expect(await add("given status", { listId: f.done, status: "DOING" })).toMatchObject({ status: "DOING", done: false });
  });

  it("gives simultaneous additions their own places", async () => {
    const f = await fixture();
    await add("existing", { listId: f.todo });
    await Promise.all(Array.from({ length: 5 }, (_, i) => add(`top ${i}`, { listId: f.todo, position: "top" })));
    await Promise.all(Array.from({ length: 3 }, (_, i) => add(`end ${i}`, { listId: f.todo })));
    const positions = (await order(f.todo)).map((r) => Number(r.split("@")[1]));
    expect(positions).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await order(f.todo))[5]).toBe("existing@5");
  });
});

describe("making an item a subitem", () => {
  const patch = (id: string, body: Record<string, unknown>) => app.request(`/api/items/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  it("never nests a third level: no subitem as the parent, no item that already has subitems, not itself", async () => {
    const f = await fixture();
    const parent = await add("parent", { listId: f.todo });
    const child = await add("child", { listId: f.todo });
    const other = await add("other", { listId: f.todo });
    expect((await patch(child.id, { parentItemId: parent.id })).status).toBe(200);
    // the parent now has a subitem: it can't become one
    expect((await patch(parent.id, { parentItemId: other.id })).status).toBe(409);
    // a subitem can't hold one
    expect((await patch(other.id, { parentItemId: child.id })).status).toBe(409);
    expect((await patch(other.id, { parentItemId: other.id })).status).toBe(400);
    const [row] = await db.select({ parentItemId: items.parentItemId }).from(items).where(eq(items.id, other.id));
    expect(row!.parentItemId).toBeNull();
  });
});

// Renames and description edits leave a trace in the Log; a quick follow-up folds into the entry before it.
describe("logging edits", () => {
  const patch = (id: string, body: Record<string, unknown>) => app.request(`/api/items/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const log = async (itemId: string) => (await db.select({ text: activity.text }).from(activity).where(and(eq(activity.itemId, itemId), eq(activity.type, "item"))).orderBy(asc(activity.createdAt))).map((r) => r.text);

  it("logs a rename once, folding a quick second rename, and drops it when renamed back", async () => {
    const f = await fixture();
    const made = await add("Book the hangar", { listId: f.todo });
    // Added a while ago: a rename now is its own entry, not folded into "added" (see the next-but-one test)
    await db.update(activity).set({ createdAt: new Date(Date.now() - 10 * 60_000) }).where(eq(activity.itemId, made.id));
    const before = (await log(made.id)).length;
    expect((await patch(made.id, { title: "Book the big hangar" })).status).toBe(200);
    expect((await log(made.id)).slice(before)).toEqual(["renamed “Book the hangar” to “Book the big hangar”"]);
    await patch(made.id, { title: "Book hangar 2" });
    expect((await log(made.id)).slice(before)).toEqual(["renamed “Book the hangar” to “Book hangar 2”"]);
    await patch(made.id, { title: "Book the hangar" });
    expect((await log(made.id)).slice(before)).toEqual([]);
  });

  it("logs a description edit once per few minutes, and says when it was removed", async () => {
    const f = await fixture();
    const made = await add("Refuel", { listId: f.todo });
    const before = (await log(made.id)).length;
    await patch(made.id, { description: "Jet A-1, 400 litres" });
    await patch(made.id, { description: "Jet A-1, 450 litres" });
    expect((await log(made.id)).slice(before)).toEqual(["edited the description of “Refuel”"]);
    await patch(made.id, { description: "" });
    expect((await log(made.id)).slice(before)).toEqual(["removed the description of “Refuel”"]);
    // Another kind of entry in between starts a new one.
    await patch(made.id, { title: "Refuel the H145" });
    await patch(made.id, { description: "Jet A-1" });
    expect((await log(made.id)).slice(before)).toEqual(["removed the description of “Refuel”", "renamed “Refuel” to “Refuel the H145”", "edited the description of “Refuel the H145”"]);
  });

  it("folds a quick rename after adding into the added entry", async () => {
    const f = await fixture();
    const made = await add("New Item", { listId: f.todo });
    await patch(made.id, { title: "Call the Bergen dealer" });
    expect(await log(made.id)).toEqual(["added “Call the Bergen dealer” to To-do"]);
  });

  it("logs nothing for a patch that changes nothing it logs", async () => {
    const f = await fixture();
    const made = await add("Check the tyres", { listId: f.todo });
    const before = (await log(made.id)).length;
    await patch(made.id, { title: "Check the tyres", priority: null, dueDate: null, startDate: "2026-12-01" });
    expect((await log(made.id)).slice(before)).toEqual([]);
  });
});

describe("blockers on every Item", () => {
  type Listed = { id: string; title: string; blockedBy: string[]; blockedElsewhere: number };
  const listed = async (query: string) => {
    const response = await app.request(`/api/items?${query}`);
    expect(response.status).toBe(200);
    const text = await response.text();
    return { rows: JSON.parse(text) as Listed[], text };
  };

  it("names the blockers in the Item's own Project, done or not, and only counts open ones the viewer can't read", async () => {
    const f = await fixture();
    // Someone else's private Project, which the viewer can't read
    const stranger = nanoid(), theirGroup = nanoid(), theirs = nanoid(), theirList = nanoid();
    await db.insert(users).values({ id: stranger, name: "Stranger", email: `${stranger}@example.test` });
    await db.insert(groups).values({ id: theirGroup, name: "Theirs", keyPrefix: "ZZ", ownerId: stranger });
    await db.insert(projects).values({ id: theirs, groupId: theirGroup, name: "Secret" });
    await db.insert(lists).values({ id: theirList, projectId: theirs, name: "To-do" });
    const id = () => nanoid();
    const quote = id(), finished = id(), trashed = id(), renew = id(), waits = id(), outside = id(), outsideDone = id(), free = id();
    await db.insert(items).values([
      { id: quote, projectId: f.projectId, listId: f.todo, title: "Prepare the helicopter quote", keyNumber: 115 },
      { id: finished, projectId: f.projectId, listId: f.done, title: "Book the hangar", keyNumber: 116, done: true },
      { id: trashed, projectId: f.projectId, listId: f.todo, title: "Old plan", keyNumber: 117, deletedAt: new Date() },
      { id: renew, projectId: f.projectId, listId: f.todo, title: "Renew the airworthiness certificate", keyNumber: 120 },
      { id: waits, projectId: f.projectId, listId: f.todo, title: "Waits on the done and the trashed", keyNumber: 121 },
      { id: free, projectId: f.projectId, listId: f.todo, title: "Free", keyNumber: 122 },
      { id: outside, projectId: theirs, listId: theirList, title: "Secret supplier deal", keyNumber: 9 },
      { id: outsideDone, projectId: theirs, listId: theirList, title: "Secret finished deal", keyNumber: 10, done: true },
    ]);
    // Relations join one Project (access.ts); the cross-Project ones stand for older or imported data
    await db.insert(itemRelations).values([
      { itemId: renew, targetId: quote, type: "blocked_by" },
      { itemId: renew, targetId: outside, type: "blocked_by" },
      { itemId: renew, targetId: outsideDone, type: "blocked_by" },
      { itemId: renew, targetId: free, type: "related" },
      { itemId: waits, targetId: finished, type: "blocked_by" },
      { itemId: waits, targetId: trashed, type: "blocked_by" },
    ]);
    const { rows, text } = await listed(`projectId=${f.projectId}`);
    const by = (itemId: string) => rows.find((r) => r.id === itemId)!;
    expect(by(renew)).toMatchObject({ blockedBy: [quote], blockedElsewhere: 1 });
    // A done or trashed blocker stays listed: the views read its state from their own rows (a restore blocks again)
    expect([...by(waits).blockedBy].sort()).toEqual([finished, trashed].sort());
    expect(by(waits).blockedElsewhere).toBe(0);
    expect(by(quote)).toMatchObject({ blockedBy: [], blockedElsewhere: 0 });
    expect(by(free)).toMatchObject({ blockedBy: [], blockedElsewhere: 0 });
    // Nothing of the unreadable Project travels: no id, no title
    for (const secret of [outside, outsideDone, "Secret supplier deal", "Secret finished deal"]) expect(text).not.toContain(secret);
    // One Item by id carries the same
    const one = (await (await app.request(`/api/items/${renew}`)).json()) as Listed;
    expect(one).toMatchObject({ blockedBy: [quote], blockedElsewhere: 1 });
    // Completing the outside blocker stops counting it; trashing it too
    await db.update(items).set({ done: true }).where(eq(items.id, outside));
    expect((await listed(`projectId=${f.projectId}`)).rows.find((r) => r.id === renew)).toMatchObject({ blockedBy: [quote], blockedElsewhere: 0 });
  });

  it("tells the Item window which related Items are archived or in the Trash, their parent's state included", async () => {
    const f = await fixture();
    const id = () => nanoid();
    const waits = id(), open = id(), archived = id(), trashed = id(), parent = id(), child = id(), shelf = id(), shelved = id();
    // The window names only related Items the viewer can read: a member's
    await db.insert(members).values({ projectId: f.projectId, userId: viewer.userId, role: "owner" });
    await db.insert(items).values([
      { id: waits, projectId: f.projectId, listId: f.todo, title: "Renew the certificate", keyNumber: 130 },
      { id: open, projectId: f.projectId, listId: f.todo, title: "Prepare the quote", keyNumber: 131 },
      { id: archived, projectId: f.projectId, listId: f.todo, title: "Book the hangar", keyNumber: 132, archivedAt: new Date() },
      { id: trashed, projectId: f.projectId, listId: f.todo, title: "Old plan", keyNumber: 133, deletedAt: new Date() },
      { id: parent, projectId: f.projectId, listId: f.todo, title: "Trashed parent", keyNumber: 134, deletedAt: new Date() },
      { id: child, projectId: f.projectId, listId: f.todo, parentItemId: parent, title: "Its Subitem", keyNumber: 135 },
      { id: shelf, projectId: f.projectId, listId: f.todo, title: "Archived parent", keyNumber: 136, archivedAt: new Date() },
      { id: shelved, projectId: f.projectId, listId: f.todo, parentItemId: shelf, title: "Its live Subitem", keyNumber: 137 },
    ]);
    await db.insert(itemRelations).values([open, archived, trashed, child, shelved].map((targetId) => ({ itemId: waits, targetId, type: "blocked_by" as const })));
    const response = await app.request(`/api/items/${waits}/details`);
    expect(response.status).toBe(200);
    const { relations } = (await response.json()) as { relations: Array<{ type: string; item: { id: string; state: string } }> };
    const stateOf = new Map(relations.map((r) => [r.item.id, r.item.state]));
    expect(Object.fromEntries([open, archived, trashed, child, shelved].map((x) => [x, stateOf.get(x)]))).toEqual({ [open]: "live", [archived]: "archived", [trashed]: "deleted", [child]: "deleted", [shelved]: "archived" });
  });

  it("names Inbox blockers in the same Inbox", async () => {
    const f = await fixture();
    const first = nanoid(), second = nanoid();
    await db.insert(items).values([
      { id: first, listId: f.inbox, title: "Call the broker" },
      { id: second, listId: f.inbox, title: "Sign the lease" },
    ]);
    await db.insert(itemRelations).values({ itemId: second, targetId: first, type: "blocked_by" });
    const { rows } = await listed("");
    expect(rows.find((r) => r.id === second)).toMatchObject({ blockedBy: [first], blockedElsewhere: 0 });
  });
});

describe("the activity of field edits", () => {
  const send = (path: string, method: string, body: unknown) => app.request(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const logOf = async (id: string) => (await db.select({ text: activity.text }).from(activity).where(eq(activity.itemId, id)).orderBy(asc(activity.createdAt))).map((l) => l.text);

  it("logs priority, due date and an open Status pick, a quick follow-up folding into the line before", async () => {
    const f = await fixture();
    const { id } = await add("Book the hangar", { listId: f.todo });
    // Set right after adding, a field is part of the "added" entry
    expect((await send(`/api/items/${id}`, "PATCH", { priority: "LOW" })).status).toBe(200);
    expect(await logOf(id)).toEqual(["added “Book the hangar” to To-do"]);
    await db.update(activity).set({ createdAt: new Date(Date.now() - 10 * 60_000) }).where(eq(activity.itemId, id));
    expect((await send(`/api/items/${id}`, "PATCH", { priority: "HIGH" })).status).toBe(200);
    expect((await send(`/api/items/${id}`, "PATCH", { priority: "URGENT" })).status).toBe(200);
    await send(`/api/items/${id}`, "PATCH", { dueDate: "2026-12-18" });
    await send(`/api/items/${id}`, "PATCH", { status: "REVIEW" });
    // Closing has its own line, not a Status one
    await send(`/api/items/${id}`, "PATCH", { done: true });
    const log = await logOf(id);
    expect(log).toEqual([
      "added “Book the hangar” to To-do",
      "set the priority of “Book the hangar” to Urgent",
      "set the due date of “Book the hangar” to Dec 18, 2026",
      "set the Status of “Book the hangar” to Review",
      "completed “Book the hangar” — moved from To-do to Done",
    ]);
    await send(`/api/items/${id}`, "PATCH", { priority: null, dueDate: null });
    expect((await logOf(id)).slice(-2)).toEqual(["cleared the priority of “Book the hangar”", "cleared the due date of “Book the hangar”"]);
  });

  it("logs who was assigned and unassigned", async () => {
    const f = await fixture();
    const sam = nanoid(), robin = nanoid();
    await db.insert(users).values([{ id: sam, name: "Sam", email: `${sam}@example.test` }, { id: robin, name: "Robin", email: `${robin}@example.test` }]);
    await db.insert(members).values([{ projectId: f.projectId, userId: sam, role: "editor" }, { projectId: f.projectId, userId: robin, role: "editor" }]);
    const { id } = await add("Book the hangar", { listId: f.todo });
    await send(`/api/items/${id}/assignees`, "PUT", { userIds: [sam, robin] });
    await send(`/api/items/${id}/assignees`, "PUT", { userIds: [robin] });
    await send(`/api/items/${id}/assignees`, "PUT", { userIds: [robin] });
    await send(`/api/items/${id}/assignees`, "PUT", { userIds: [sam] });
    expect((await logOf(id)).slice(1)).toEqual(["assigned “Book the hangar” to Sam and Robin", "unassigned Sam from “Book the hangar”", "assigned “Book the hangar” to Sam and unassigned Robin"]);
  });
});
