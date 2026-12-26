// Deleting a list: an empty one just goes; one with items says where they go (another list of the
// project, or the Trash), Undo puts the List and its items back, and only the project's editors may.

import { asc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import type { DeletedList, DeleteListReport } from "../../shared/projects";
import { db } from "../db";
import { items, lists, members, projects } from "../db/schema";

let owner: Person, other: Person, groupId: string;
beforeAll(async () => {
  [owner, other] = await Promise.all([signUp("List owner"), signUp("Someone else")]);
  groupId = nanoid();
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id: groupId, name: "Lists", keyPrefix: "LD" } })).status).toBe(201);
});

async function project() {
  const res = await call("/api/projects", { cookie: owner.cookie, json: { id: nanoid(), groupId, name: "Delete lists" } });
  expect(res.status).toBe(201);
  return ((await res.json()) as { project: { id: string } }).project.id;
}
async function list(projectId: string, name: string) {
  const id = nanoid();
  expect((await call("/api/lists", { cookie: owner.cookie, json: { id, projectId, name } })).status).toBe(201);
  return id;
}
async function item(listId: string, title: string, parentItemId?: string) {
  const id = nanoid();
  expect((await call("/api/items", { cookie: owner.cookie, json: { id, title, listId, ...(parentItemId ? { parentItemId } : {}) } })).status).toBe(201);
  return id;
}
const remove = (id: string, query = "", who = owner) => call(`/api/lists/${id}${query}`, { method: "DELETE", cookie: who.cookie });
const rows = (listId: string) => db.select({ id: items.id, deletedAt: items.deletedAt, parent: items.parentItemId }).from(items).where(eq(items.listId, listId)).orderBy(asc(items.position));
const exists = async (id: string) => (await db.select({ id: lists.id }).from(lists).where(eq(lists.id, id))).length > 0;

describe("deleting a list", () => {
  it("deletes an empty list without asking, and only for the project's editors", async () => {
    const p = await project();
    const l = await list(p, "Empty");
    expect((await remove(l, "", other)).status).toBe(403);
    const res = await remove(l);
    expect(res.status).toBe(200);
    expect(((await res.json()) as DeletedList).items).toEqual([]);
    expect(await exists(l)).toBe(false);
  });

  it("refuses a list with items until it is told where they go", async () => {
    const p = await project();
    const l = await list(p, "Busy");
    await item(l, "Still here");
    const res = await remove(l);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toContain("has 1 item");
    expect(await exists(l)).toBe(true);
  });

  it("only removes an unchanged, unreferenced List when undoing creation", async () => {
    const p = await project();
    const empty = await list(p, "New empty List");
    const used = await list(p, "Later used");
    const renamed = await list(p, "Later edited");
    const moved = await item(used, "Returns on uncheck");
    await db.update(items).set({ listId: renamed, priorListId: used }).where(eq(items.id, moved));
    await db.update(lists).set({ name: "Edited List" }).where(eq(lists.id, renamed));
    const query = "?unusedAtVersion=1";
    expect((await remove(empty, query)).status).toBe(200);
    expect((await remove(used, query)).status).toBe(409);
    await db.update(items).set({ listId: used, priorListId: null }).where(eq(items.id, moved));
    expect((await remove(renamed, query)).status).toBe(409);
  });

  it("moves its items, subitems too, after the other list's own and in their order", async () => {
    const p = await project();
    const [from, to] = [await list(p, "From"), await list(p, "To")];
    const there = await item(to, "Already there");
    const [a, b] = [await item(from, "A"), await item(from, "B")];
    const sub = await item(from, "A's subitem", a);
    expect((await remove(from, `?itemsTo=${to}`)).status).toBe(200);
    const moved = await rows(to);
    expect(moved.filter((r) => !r.parent).map((r) => r.id)).toEqual([there, a, b]);
    expect(moved.some((r) => r.id === sub)).toBe(true);
  });

  it("refuses a destination outside the project", async () => {
    const [p, q] = [await project(), await project()];
    const l = await list(p, "Here");
    await item(l, "Item");
    const elsewhere = await list(q, "Elsewhere");
    expect((await remove(l, `?itemsTo=${elsewhere}`)).status).toBe(400);
    expect((await remove(l, `?itemsTo=${l}`)).status).toBe(400);
  });

  it("sends its items to the Trash with it, and Undo brings the List and its items back in place", async () => {
    const p = await project();
    const [keep, l] = [await list(p, "Keep"), await list(p, "Going")];
    const [a, b] = [await item(l, "A"), await item(l, "B")];
    const res = await remove(l, "?withItems=true");
    expect(res.status).toBe(200);
    const deleted = (await res.json()) as DeletedList;
    expect(deleted.trashed.sort()).toEqual([a, b].sort());
    expect(await exists(l)).toBe(false);
    // They wait in the Trash on the first other list, so restoring one from the Trash works too
    expect((await rows(keep)).every((r) => r.deletedAt)).toBe(true);

    expect((await call("/api/lists/restore", { cookie: other.cookie, json: { ...deleted, projectId: p } })).status).toBe(403);
    expect((await call("/api/lists/restore", { cookie: owner.cookie, json: { ...deleted, projectId: p } })).status).toBe(204);
    expect((await rows(l)).map((r) => [r.id, r.deletedAt])).toEqual([[a, null], [b, null]]);
    expect((await call("/api/lists/restore", { cookie: owner.cookie, json: { ...deleted, projectId: p } })).status).toBe(409);
  });

  describe("with archived Items", () => {
    const archive = async (id: string) => expect((await call(`/api/items/${id}`, { method: "PATCH", cookie: owner.cookie, json: { archived: true } })).status).toBe(200);
    const lastActivity = async (p: string) => ((await (await call(`/api/activity?projectId=${p}`, { cookie: owner.cookie })).json()) as Array<{ text: string }>)[0]?.text;
    const counts = async (p: string) => ((await (await call(`/api/projects/${p}`, { cookie: owner.cookie })).json()) as { lists: Array<{ id: string; count: number; archived: number }> }).lists;

    it("counts them per List, and takes them to the Trash with \"Delete them too\"", async () => {
      const p = await project();
      const [, l] = [await list(p, "Keep"), await list(p, "Going")];
      const [a, b] = [await item(l, "Live"), await item(l, "Shelved")];
      await archive(b);
      expect((await counts(p)).find((x) => x.id === l)).toMatchObject({ count: 1, archived: 1 });
      const res = await remove(l, "?withItems=true");
      expect(res.status).toBe(200);
      const body = (await res.json()) as DeletedList & DeleteListReport;
      expect(body.trashed.sort()).toEqual([a, b].sort());
      expect(body).toMatchObject({ moved: 0, archived: 1, movedTo: null });
      expect(await lastActivity(p)).toBe("deleted the List “Going” and its 2 items (1 archived)");
    });

    it("moves them with the live ones and says so", async () => {
      const p = await project();
      const [to, l] = [await list(p, "To"), await list(p, "From")];
      await item(l, "Live");
      await archive(await item(l, "Shelved"));
      const body = (await (await remove(l, `?itemsTo=${to}`)).json()) as DeleteListReport;
      expect(body).toEqual(expect.objectContaining({ moved: 2, archived: 1, movedTo: to }));
      expect(await lastActivity(p)).toBe("deleted the List “From” and moved its 2 items (1 archived) to “To”");
    });

    it("names archived Items that move from a List with no live ones", async () => {
      const p = await project();
      const [first, l] = [await list(p, "First"), await list(p, "Old")];
      await archive(await item(l, "Shelved"));
      const body = (await (await remove(l)).json()) as DeleteListReport;
      expect(body).toEqual(expect.objectContaining({ moved: 1, archived: 1, movedTo: first }));
      expect(await lastActivity(p)).toBe("deleted the List “Old” and moved its 1 archived item to “First”");
    });
  });

  it("keeps the project's only list while it still holds archived items", async () => {
    const p = await project();
    const only = (await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, p)))[0]?.id ?? (await list(p, "Only"));
    for (const extra of (await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, p))).filter((x) => x.id !== only)) await remove(extra.id, "?withItems=true");
    const archived = await item(only, "Archived");
    await db.update(items).set({ archivedAt: new Date() }).where(eq(items.id, archived));
    expect((await remove(only)).status).toBe(409);
    expect(await exists(only)).toBe(true);
  });
});

describe("reordering lists", () => {
  const order = async (projectId: string) => (await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, projectId)).orderBy(asc(lists.position))).map((l) => l.id);

  it("puts the lists in the order named, the rest after them as they were, for the project's editors only", async () => {
    const p = await project();
    const before = await order(p);
    const [a, b, c] = [await list(p, "A"), await list(p, "B"), await list(p, "C")];
    expect((await call("/api/lists/order", { cookie: other.cookie, json: { projectId: p, ids: [c, b, a] } })).status).toBe(403);
    const res = await call("/api/lists/order", { cookie: owner.cookie, json: { projectId: p, ids: [c, a] } });
    expect(res.status).toBe(200);
    expect(await order(p)).toEqual([c, a, ...before, b]);
    expect(((await res.json()) as { ids: string[] }).ids).toEqual([c, a, ...before, b]);
  });

  it("ignores lists of another project", async () => {
    const [p, q] = [await project(), await project()];
    const mine = await list(p, "Mine");
    const theirs = await list(q, "Theirs");
    const before = await order(p);
    expect((await call("/api/lists/order", { cookie: owner.cookie, json: { projectId: p, ids: [theirs] } })).status).toBe(400);
    expect((await call("/api/lists/order", { cookie: owner.cookie, json: { projectId: p, ids: [theirs, mine] } })).status).toBe(200);
    expect((await order(p))[0]).toBe(mine);
    expect(await order(p)).toHaveLength(before.length);
  });
});

describe("a list's icon color", () => {
  it("is saved, cleared, refused outside the palette, and comes back with the list on Undo", async () => {
    const p = await project();
    const l = await list(p, "Ideas");
    const patch = (json: Record<string, unknown>) => call(`/api/lists/${l}`, { method: "PATCH", cookie: owner.cookie, json });
    const color = async () => (await db.select({ color: lists.color }).from(lists).where(eq(lists.id, l)))[0]?.color;
    expect((await patch({ color: "teal" })).status).toBe(200);
    expect(await color()).toBe("teal");
    expect((await patch({ color: "chartreuse" })).status).toBe(400);
    expect(await color()).toBe("teal");
    // Undo of Delete list hands the color back
    const deleted = (await (await remove(l)).json()) as DeletedList;
    expect(deleted.list.color).toBe("teal");
    expect((await call("/api/lists/restore", { cookie: owner.cookie, json: { ...deleted, projectId: p } })).status).toBeLessThan(300);
    expect(await color()).toBe("teal");
    expect((await patch({ color: null })).status).toBe(200);
    expect(await color()).toBeNull();
  });
});

describe("a project's icon color", () => {
  it("takes the icon colors lists use, reads an old yellow as amber, and refuses anything else", async () => {
    const id = nanoid();
    expect((await call("/api/projects", { cookie: owner.cookie, json: { id, groupId, name: "Colors", color: "lime" } })).status).toBe(201);
    const color = async () => (await db.select({ color: projects.color }).from(projects).where(eq(projects.id, id)))[0]?.color;
    const patch = (json: Record<string, unknown>) => call(`/api/projects/${id}`, { method: "PATCH", cookie: owner.cookie, json });
    expect(await color()).toBe("lime");
    expect((await patch({ color: "violet" })).status).toBe(200);
    expect(await color()).toBe("violet");
    // An older client still sending a label color
    expect((await patch({ color: "yellow" })).status).toBe(200);
    expect(await color()).toBe("amber");
    expect((await patch({ color: "chartreuse" })).status).toBe(400);
    expect(await color()).toBe("amber");
    expect((await patch({ color: null })).status).toBe(200);
    expect(await color()).toBeNull();
  });

  it("is the owner's or an admin's to change, as its icon is: an Editor gets 403 for either and nothing changes", async () => {
    const id = nanoid();
    expect((await call("/api/projects", { cookie: owner.cookie, json: { id, groupId, name: "Not yours", icon: "rocket", color: "teal" } })).status).toBe(201);
    await db.insert(members).values({ projectId: id, userId: other.id, role: "editor" });
    const look = async () => (await db.select({ icon: projects.icon, color: projects.color }).from(projects).where(eq(projects.id, id)))[0];
    const patch = (json: Record<string, unknown>) => call(`/api/projects/${id}`, { method: "PATCH", cookie: other.cookie, json });
    // The Editor can open the Project, so the refusals below are about changing it
    expect((await call(`/api/projects/${id}`, { cookie: other.cookie })).status).toBe(200);
    expect((await patch({ icon: "star" })).status).toBe(403);
    expect((await patch({ color: "violet" })).status).toBe(403);
    expect((await patch({ color: null })).status).toBe(403);
    expect(await look()).toEqual({ icon: "rocket", color: "teal" });
  });

});
