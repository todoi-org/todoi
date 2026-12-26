// A list takes its Status role from its name (docs/adr/0010): on create, on rename, until a person picks one.
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { db } from "../db";
import { groups, items, lists, projects, users } from "../db/schema";
import { createProject } from "../services/projects";
import { listsRoute } from "./projects";

const app = new Hono().route("/api/lists", listsRoute);

async function fixture() {
  const userId = nanoid(), groupId = nanoid(), projectId = nanoid();
  await db.insert(users).values({ id: userId, name: "Lists", email: `${userId}@example.test` });
  await db.insert(groups).values({ id: groupId, name: "Test", keyPrefix: "LS", ownerId: userId });
  await db.insert(projects).values({ id: projectId, groupId, name: "Lists" });
  return { userId, groupId, projectId };
}
const send = (method: string, path: string, body: unknown) => app.request(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
type Row = { id: string; name: string; statusRole: string | null; statusRolePinned: boolean };
const create = async (projectId: string, name: string, extra: Record<string, unknown> = {}) => {
  const response = await send("POST", "/api/lists", { id: nanoid(), projectId, name, ...extra });
  expect(response.status).toBe(201);
  return (await response.json()) as Row;
};
const patch = async (id: string, body: Record<string, unknown>) => {
  const response = await send("PATCH", `/api/lists/${id}`, body);
  expect(response.status).toBe(200);
  return (await response.json()) as { list: Row; rewritten: number };
};
const addItems = (projectId: string, listId: string, rows: Array<Partial<typeof items.$inferInsert>>) => db.insert(items).values(rows.map((r, i) => ({ id: nanoid(), projectId, listId, title: `item ${i}`, position: i, ...r })));
const statuses = async (listId: string) => (await db.select({ title: items.title, status: items.status, done: items.done }).from(items).where(eq(items.listId, listId)).orderBy(items.position)).map((r) => `${r.title}:${r.status}:${r.done}`);

describe("creating a list", () => {
  it("links a list named like a Status to it", async () => {
    const { projectId } = await fixture();
    expect(await create(projectId, "Done")).toMatchObject({ statusRole: "DONE", statusRolePinned: false });
    expect(await create(projectId, "🚧 In progress")).toMatchObject({ statusRole: "DOING", statusRolePinned: false });
    expect(await create(projectId, "In Review")).toMatchObject({ statusRole: "REVIEW", statusRolePinned: false });
    expect(await create(projectId, "Won't fix")).toMatchObject({ statusRole: "CANCELED", statusRolePinned: false });
    expect(await create(projectId, "List 3")).toMatchObject({ statusRole: null, statusRolePinned: false });
    expect(await create(projectId, "Groceries")).toMatchObject({ statusRole: null, statusRolePinned: false });
  });

  it("keeps a role that was given, and pins one the name disagrees with", async () => {
    const { projectId } = await fixture();
    expect(await create(projectId, "Done", { statusRole: "DONE" })).toMatchObject({ statusRole: "DONE", statusRolePinned: false });
    expect(await create(projectId, "Done", { statusRole: null })).toMatchObject({ statusRole: null, statusRolePinned: true });
    expect(await create(projectId, "Groceries", { statusRole: "DOING" })).toMatchObject({ statusRole: "DOING", statusRolePinned: true });
  });

  it("gives a new project's lists their roles the same way", async () => {
    const { userId, groupId } = await fixture();
    const { lists: made } = await createProject({ id: nanoid(), groupId, name: "Roles", lists: [["Backlog"], ["Up next"], ["Notes"], ["Shipped", "DONE"]] }, userId);
    expect(made.map((l) => [l.name, l.statusRole, l.statusRolePinned])).toEqual([["Backlog", "BACKLOG", false], ["Up next", "TODO", false], ["Notes", null, false], ["Shipped", "DONE", false]]);
  });
});

describe("renaming a list", () => {
  it("links the List Add list made once it gets a Status name (the placeholder has none)", async () => {
    const { projectId } = await fixture();
    const list = await create(projectId, "List 3");
    expect((await patch(list.id, { name: "Done" })).list).toMatchObject({ name: "Done", statusRole: "DONE", statusRolePinned: false });
  });

  it("follows the name to another Status, and keeps the role when the new name reads as none", async () => {
    const { projectId } = await fixture();
    const list = await create(projectId, "To-do");
    expect((await patch(list.id, { name: "Doing" })).list.statusRole).toBe("DOING");
    expect((await patch(list.id, { name: "Finito" })).list.statusRole).toBe("DOING");
    expect((await patch(list.id, { name: "Inactive" })).list.statusRole).toBe("DOING");
  });

  it("leaves a role a person picked alone, None included", async () => {
    const { projectId } = await fixture();
    const none = await create(projectId, "Done");
    expect((await patch(none.id, { statusRole: null })).list).toMatchObject({ statusRole: null, statusRolePinned: true });
    expect((await patch(none.id, { name: "Done ✅" })).list).toMatchObject({ statusRole: null, statusRolePinned: true });
    const picked = await create(projectId, "Stuff");
    expect((await patch(picked.id, { statusRole: "DOING" })).list).toMatchObject({ statusRole: "DOING", statusRolePinned: true });
    expect((await patch(picked.id, { name: "Done" })).list.statusRole).toBe("DOING");
  });

  it("never rewrites the List's items on its own", async () => {
    const { projectId } = await fixture();
    const list = await create(projectId, "List 2");
    await addItems(projectId, list.id, [{}, { status: "DOING" }]);
    expect(await patch(list.id, { name: "Done" })).toMatchObject({ list: { statusRole: "DONE" }, rewritten: 0 });
    expect(await statuses(list.id)).toEqual(["item 0:null:false", "item 1:DOING:false"]);
  });

  it("applies the new role to the List's items when asked, in the same request", async () => {
    const { projectId } = await fixture();
    const list = await create(projectId, "List 2");
    await addItems(projectId, list.id, [{}, { status: "DOING" }]);
    expect(await patch(list.id, { name: "Done", applyToExisting: true })).toMatchObject({ list: { statusRole: "DONE" }, rewritten: 2 });
    expect(await statuses(list.id)).toEqual(["item 0:DONE:true", "item 1:DONE:true"]);
    // A rename that changes no role rewrites nothing, asked or not
    await db.update(items).set({ status: null, done: false }).where(eq(items.listId, list.id));
    expect((await patch(list.id, { name: "Done!", applyToExisting: true })).rewritten).toBe(0);
  });

  it("never gives an Inbox a role", async () => {
    const { userId } = await fixture();
    const inbox = nanoid();
    await db.insert(lists).values({ id: inbox, userId, kind: "inbox", name: "Inbox" });
    expect((await patch(inbox, { name: "Done" })).list.statusRole).toBeNull();
  });
});
