// Project links (docs/links.md): every project gets a short public id, a link's slug finds its project
// under the project's read rule, and a link's item key finds the item even when it is no longer on screen.
// The read rule behind a link: Private for members, Shared for any todoi account (not guests), Public for anyone.
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, cookiesFrom, signUp, type Person } from "../../../tests/integration/accounts";
import { isProjectSlug } from "../../shared/projectLinks";
import { db } from "../db";
import { groups, items, lists, projects } from "../db/schema";

let owner: Person, stranger: Person;
let groupId: string;
beforeAll(async () => {
  [owner, stranger] = await Promise.all([signUp("Owner"), signUp("Stranger")]);
  groupId = nanoid();
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id: groupId, name: "Links", keyPrefix: "LK" } })).status).toBe(201);
});

async function project(name: string, visibility?: "shared" | "public") {
  const res = await call("/api/projects", { cookie: owner.cookie, json: { id: nanoid(), groupId, name, visibility, lists: [["To-do", "TODO"]] } });
  expect(res.status).toBe(201);
  const made = (await res.json()) as { project: { id: string; slug: string }; lists: Array<{ id: string }> };
  return { ...made.project, listId: made.lists[0]!.id };
}
async function item(p: { listId: string }, title: string) {
  const res = await call("/api/items", { cookie: owner.cookie, json: { id: nanoid(), listId: p.listId, title } });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; keyNumber: number };
}

describe("project slugs", () => {
  it("are made for every new project, by the API and by a plain insert alike", async () => {
    const made = await project("Made by the API");
    expect(isProjectSlug(made.slug)).toBe(true);
    const id = nanoid();
    const [row] = await db.insert(projects).values({ id, groupId, name: "Inserted" }).returning({ slug: projects.slug });
    expect(isProjectSlug(row!.slug)).toBe(true);
    expect(row!.slug).not.toBe(made.slug);
    // 200 at once stay distinct and well formed.
    const many = await db.insert(projects).values(Array.from({ length: 200 }, (_, i) => ({ id: nanoid(), groupId, name: `Bulk ${i}`, deletedAt: new Date() }))).returning({ slug: projects.slug });
    expect(new Set(many.map((m) => m.slug)).size).toBe(200);
    expect(many.every((m) => isProjectSlug(m.slug))).toBe(true);
  });

  it("travel with the sidebar and the project, and never change on an update", async () => {
    const made = await project("Renamed later");
    const sidebar = (await (await call("/api/groups", { cookie: owner.cookie })).json()) as Array<{ projects: Array<{ id: string; slug: string }> }>;
    expect(sidebar.flatMap((g) => g.projects).find((p) => p.id === made.id)?.slug).toBe(made.slug);
    // `slug` is not an updatable field: the request is refused or ignored, never applied.
    await call(`/api/projects/${made.id}`, { method: "PATCH", cookie: owner.cookie, json: { name: "Renamed", slug: "aaaaaaaaa2" } });
    const detail = (await (await call(`/api/projects/${made.id}`, { cookie: owner.cookie })).json()) as { name: string; slug: string };
    expect(detail).toMatchObject({ name: "Renamed", slug: made.slug });
  });

  it("find their project for those who may read it", async () => {
    const priv = await project("Private");
    const pub = await project("Public", "public");
    expect(await (await call(`/api/projects?slug=${priv.slug}`, { cookie: owner.cookie })).json()).toEqual({ id: priv.id, slug: priv.slug });
    expect((await call(`/api/projects?slug=${priv.slug}`, { cookie: stranger.cookie })).status).toBe(403);
    expect(await (await call(`/api/projects?slug=${pub.slug}`, { cookie: stranger.cookie })).json()).toEqual({ id: pub.id, slug: pub.slug });
    // A well-formed slug nobody has, and things that are not slugs at all.
    expect((await call("/api/projects?slug=aaaaaaaaa2", { cookie: owner.cookie })).status).toBe(404);
    for (const slug of ["inbox", priv.id, "EPD5VJXY38"]) expect((await call(`/api/projects?slug=${slug}`, { cookie: owner.cookie })).status).toBeGreaterThanOrEqual(400);
    expect((await call("/api/projects", { cookie: owner.cookie })).status).toBe(400);
  });
});

describe("item keys in links", () => {
  it("find the item in its project, archived or moved within the group, and nothing across groups", async () => {
    const a = await project("A");
    const b = await project("B");
    const first = await item(a, "First");
    const key = `LK-${first.keyNumber}`;
    const find = (projectId: string, k: string, cookie = owner.cookie) => call(`/api/projects/${projectId}/items/${k}`, { cookie });
    expect(await (await find(a.id, key)).json()).toEqual({ id: first.id });
    // Lower case and another prefix name the same item: numbers are unique within a Project.
    expect(await (await find(a.id, key.toLowerCase())).json()).toEqual({ id: first.id });
    expect(await (await find(a.id, `OLD-${first.keyNumber}`)).json()).toEqual({ id: first.id });
    // Archived: still found, so the link can say so.
    await db.update(items).set({ archivedAt: new Date() }).where(eq(items.id, first.id));
    expect(await (await find(a.id, key)).json()).toEqual({ id: first.id });
    // Moved to another Project of the group: its old link still finds it.
    await db.update(items).set({ archivedAt: null, projectId: b.id, listId: b.listId }).where(eq(items.id, first.id));
    expect(await (await find(a.id, key)).json()).toEqual({ id: first.id });
    // Unknown numbers, ids and nonsense name nothing.
    for (const k of ["LK-99999", first.id, "LK-0", "nonsense"]) expect((await find(a.id, k)).status).toBe(404);
    // Someone who can't read the project learns nothing.
    expect((await find(a.id, key, stranger.cookie)).status).toBe(403);

    // The same number in another group's project is another item.
    const otherGroup = nanoid(), otherProject = nanoid(), otherList = nanoid();
    await db.insert(groups).values({ id: otherGroup, name: "Elsewhere", keyPrefix: "EL", ownerId: owner.id });
    await db.insert(projects).values({ id: otherProject, groupId: otherGroup, name: "Elsewhere" });
    await db.insert(lists).values({ id: otherList, projectId: otherProject, name: "To-do" });
    await db.insert(items).values({ id: nanoid(), projectId: otherProject, listId: otherList, title: "Not this one", keyNumber: 777 });
    expect((await find(a.id, "LK-777")).status).toBe(404);
  });
});

describe("old keys (services/itemKeys.ts)", () => {
  async function group(keyPrefix: string) {
    const id = nanoid();
    expect((await call("/api/groups", { cookie: owner.cookie, json: { id, name: `Group ${keyPrefix}`, keyPrefix } })).status).toBe(201);
    return id;
  }
  async function projectIn(gid: string, name: string) {
    const res = await call("/api/projects", { cookie: owner.cookie, json: { id: nanoid(), groupId: gid, name, lists: [["To-do", "TODO"]] } });
    expect(res.status).toBe(201);
    const made = (await res.json()) as { project: { id: string; slug: string }; lists: Array<{ id: string }> };
    return { ...made.project, listId: made.lists[0]!.id };
  }
  const find = async (projectId: string, key: string) => {
    const res = await call(`/api/projects/${projectId}/items/${key}`, { cookie: owner.cookie });
    return res.status === 200 ? ((await res.json()) as { id: string }).id : res.status;
  };
  const keyOf = async (id: string) => ((await (await call(`/api/items/${id}`, { cookie: owner.cookie })).json()) as { keyNumber: number | null }).keyNumber;

  it("a Project moved to another group: its old keys still name their Items, never the Item that has the number now", async () => {
    const ka = await group("KA");
    const kb = await group("KB");
    const p = await projectIn(ka, "Moving");
    const [a, b, c] = [await item(p, "a"), await item(p, "b"), await item(p, "c")];
    expect([a.keyNumber, b.keyNumber, c.keyNumber]).toEqual([1, 2, 3]);
    // The destination group has issued 1 and 2 already, so the moved Items get 3, 4 and 5: KA-3 was c, KB-3 is a.
    const q = await projectIn(kb, "Staying");
    await item(q, "x");
    await item(q, "y");
    const moved = await call(`/api/projects/${p.id}/group`, { cookie: owner.cookie, json: { groupId: kb } });
    expect(moved.status).toBe(200);
    const { restore } = (await moved.json()) as { restore: { groupId: string; keys: Array<{ itemId: string; keyNumber: number }> } };
    expect([await keyOf(a.id), await keyOf(c.id)]).toEqual([3, 5]);

    expect(await find(p.id, "KA-3")).toBe(c.id);
    expect(await find(p.id, "ka-3")).toBe(c.id);
    expect(await find(p.id, "KA-1")).toBe(a.id);
    expect(await find(p.id, "KB-3")).toBe(a.id);
    expect(await find(p.id, "KB-9")).toBe(404);

    // Undo puts the old numbers back; the keys the move gave stay findable too.
    expect((await call(`/api/projects/${p.id}/group`, { cookie: owner.cookie, json: restore })).status).toBe(200);
    expect([await keyOf(a.id), await keyOf(c.id)]).toEqual([1, 3]);
    expect(await find(p.id, "KA-3")).toBe(c.id);
    expect(await find(p.id, "KB-3")).toBe(a.id);
    expect(await find(p.id, "KB-5")).toBe(c.id);
  });

  it("an Item moved into another group's Project: its old key in the Project it left still finds it there", async () => {
    const kc = await group("KC");
    const kd = await group("KD");
    const p = await projectIn(kc, "Left");
    const r = await projectIn(kd, "Arrived");
    await item(r, "r1");
    const traveller = await item(p, "Traveller");
    expect(traveller.keyNumber).toBe(1);
    expect((await call(`/api/items/${traveller.id}/move`, { cookie: owner.cookie, json: { listId: r.listId } })).status).toBe(200);
    expect(await keyOf(traveller.id)).toBe(2);
    expect(await find(p.id, "KC-1")).toBe(traveller.id);
    expect(await find(r.id, "KD-2")).toBe(traveller.id);
    // A number this Project never had names nothing.
    expect(await find(p.id, "KC-2")).toBe(404);
  });

  it("an Item that left and came back has a new number under the same prefix: its old key still finds it", async () => {
    const kg = await group("KG");
    const p = await projectIn(kg, "Round trip");
    const back = await item(p, "Comes back");
    expect(back.keyNumber).toBe(1);
    const inbox = ((await (await call("/api/me", { cookie: owner.cookie })).json()) as { inboxListId: string }).inboxListId;
    expect((await call(`/api/items/${back.id}/move`, { cookie: owner.cookie, json: { listId: inbox } })).status).toBe(200);
    expect(await keyOf(back.id)).toBeNull();
    expect((await call(`/api/items/${back.id}/move`, { cookie: owner.cookie, json: { listId: p.listId } })).status).toBe(200);
    expect(await keyOf(back.id)).toBe(2);
    expect(await find(p.id, "KG-1")).toBe(back.id);
    expect(await find(p.id, "KG-2")).toBe(back.id);
  });

  it("an old key whose Item is deleted forever names nothing, not the Item with that number now", async () => {
    const kh = await group("KH");
    const ki = await group("KI");
    const q = await projectIn(ki, "Counter");
    await item(q, "q1");
    await item(q, "q2");
    const p = await projectIn(kh, "Loses one");
    const first = await item(p, "First");
    await item(p, "Second");
    const third = await item(p, "Third");
    expect((await call(`/api/projects/${p.id}/group`, { cookie: owner.cookie, json: { groupId: ki } })).status).toBe(200);
    expect(await keyOf(first.id)).toBe(3);
    expect(await find(p.id, "KH-3")).toBe(third.id);
    expect((await call(`/api/archive/items/${third.id}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
    // KH-3 was "Third"; "First" has number 3 now, but the old key must not lead there.
    expect(await find(p.id, "KH-3")).toBe(404);
    expect(await find(p.id, "KI-3")).toBe(first.id);
  });

  it("a renamed prefix: today's number answers for a key no Item had before", async () => {
    const ke = await group("KE");
    const p = await projectIn(ke, "Renamed");
    const kept = await item(p, "Kept");
    expect((await call(`/api/groups/${ke}`, { method: "PATCH", cookie: owner.cookie, json: { keyPrefix: "KF" } })).status).toBe(200);
    expect(await find(p.id, `KE-${kept.keyNumber}`)).toBe(kept.id);
    expect(await find(p.id, `KF-${kept.keyNumber}`)).toBe(kept.id);
  });
});

describe("who a link opens a Project for", () => {
  it("Shared: members and any todoi account, never a guest; Public: anyone, even without a session", async () => {
    const guest = cookiesFrom(await call("/api/auth/sign-in/anonymous", { json: {} }));
    const shared = await project("Shared", "shared");
    const pub = await project("Public", "public");
    const sharedItem = await item(shared, "For accounts");
    const pubItem = await item(pub, "For everyone");
    const reads = (p: { id: string; slug: string }, itemId: string, cookie?: string) =>
      Promise.all([`/api/projects?slug=${p.slug}`, `/api/projects/${p.id}`, `/api/items?projectId=${p.id}`, `/api/items/${itemId}`].map(async (path) => (await call(path, { cookie })).status));

    expect(await reads(shared, sharedItem.id, owner.cookie)).toEqual([200, 200, 200, 200]);
    expect(await reads(shared, sharedItem.id, stranger.cookie)).toEqual([200, 200, 200, 200]);
    for (const status of await reads(shared, sharedItem.id, guest)) expect(status).toBe(403);
    for (const status of await reads(shared, sharedItem.id)) expect([401, 403]).toContain(status);
    for (const cookie of [stranger.cookie, guest, undefined]) expect(await reads(pub, pubItem.id, cookie)).toEqual([200, 200, 200, 200]);
    // Reading never lets a non-member change anything.
    expect((await call(`/api/items/${pubItem.id}`, { method: "PATCH", cookie: guest, json: { title: "Changed by a guest" } })).status).toBe(403);
  });
});
