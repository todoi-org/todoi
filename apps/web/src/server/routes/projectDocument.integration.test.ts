// The whole Project as a project file holds it (GET /api/projects/:id/document), for the Export menu's downloads:
// read without writing, with uploaded files as links back to todoi and each row's file id.
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { importedCommentBody } from "../../shared/import";
import type { ProjectDoc } from "../../shared/projectDoc/model";
import { db } from "../db";
import { fileIdFor } from "../services/projectDoc";
import { attachments, comments, items, lists } from "../db/schema";
import { env } from "../env";

let owner: Person, stranger: Person;
let groupId: string;
beforeAll(async () => {
  [owner, stranger] = await Promise.all([signUp("Owner"), signUp("Stranger")]);
  groupId = nanoid();
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id: groupId, name: "Docs", keyPrefix: "DOC" } })).status).toBe(201);
});

async function project(visibility?: "public") {
  const res = await call("/api/projects", { cookie: owner.cookie, json: { id: nanoid(), groupId, name: "Website", visibility, lists: [["To-do", "TODO"], ["Later", null]] } });
  expect(res.status).toBe(201);
  const made = (await res.json()) as { project: { id: string }; lists: Array<{ id: string }> };
  return { id: made.project.id, todo: made.lists[0]!.id, later: made.lists[1]!.id };
}
async function item(listId: string, title: string, over: Record<string, unknown> = {}) {
  const res = await call("/api/items", { cookie: owner.cookie, json: { id: nanoid(), listId, title, ...over } });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; keyNumber: number };
}

describe("a Project's document", () => {
  it("holds the whole Project with Comments, attachments as links back here, and each row's file id, without writing", async () => {
    const p = await project();
    const a = await item(p.todo, "Ship it");
    const sub = await item(p.todo, "Crop", { parentItemId: a.id });
    const done = await item(p.later, "Book the venue");
    await call(`/api/items/${done.id}`, { method: "PATCH", cookie: owner.cookie, json: { done: true } });
    await db.update(lists).set({ hidden: true }).where(eq(lists.id, p.later));
    await db.insert(comments).values([{ id: nanoid(), itemId: a.id, authorId: owner.id, body: "Looks good" }, { id: nanoid(), itemId: sub.id, authorId: owner.id, body: "Cropped" }]);
    const file = nanoid();
    await db.insert(attachments).values({ id: file, itemId: a.id, name: "hero.png", mime: "image/png", storageKey: "x" });
    const versions = async () => (await db.select({ id: items.id, version: items.version }).from(items).where(eq(items.projectId, p.id))).map((r) => `${r.id}:${r.version}`).sort();
    const before = await versions();

    const res = await call(`/api/projects/${p.id}/document`, { cookie: owner.cookie });
    expect(res.status).toBe(200);
    const { doc, fileIds } = (await res.json()) as { doc: ProjectDoc; fileIds: Record<string, string> };
    expect(doc).toMatchObject({ title: "Website", uuid: p.id, scope: "project" });
    expect(doc.lists.map((l) => [l.name, l.items.map((i) => i.title)])).toEqual([["To-do", ["Ship it"]], ["Later", ["Book the venue"]]]);
    const [ship] = doc.lists[0]!.items;
    expect(ship).toMatchObject({ id: fileIds[a.id], key: `DOC-${a.keyNumber}`, comments: [{ text: "Looks good" }], attachments: [{ label: "hero.png", url: new URL(`/api/attachments/${file}/file`, env.APP_URL).href, image: true }] });
    expect(ship!.subitems).toMatchObject([{ id: fileIds[sub.id], title: "Crop", comments: [{ text: "Cropped" }] }]);
    expect(doc.lists[1]).toMatchObject({ id: fileIds[p.later], items: [{ id: fileIds[done.id], done: true }] });
    expect(Object.values(fileIds).every((id) => /^[a-z0-9]{7}$/.test(id))).toBe(true);
    expect(await versions()).toEqual(before);
  });

  it("keeps a file's Comment author as written", async () => {
    const p = await project();
    const a = await item(p.todo, "Ship it");
    const origin = { author: "Ann Lee", at: "2026-09-20 14:30", text: "From the file" };
    await db.insert(comments).values({ id: nanoid(), itemId: a.id, authorId: owner.id, body: importedCommentBody(origin), fileOrigin: { ...origin, depth: 1 } });
    const { doc } = (await (await call(`/api/projects/${p.id}/document`, { cookie: owner.cookie })).json()) as { doc: ProjectDoc };
    const ship = doc.lists[0]!.items[0]!;
    expect(ship.comments).toMatchObject([{ author: "Ann Lee", text: "From the file" }]);
  });

  it("names a row without a file id of its own the same way on every read", async () => {
    const p = await project();
    const [a, b, c] = [await item(p.todo, "Has its own"), await item(p.todo, "Repeats it"), await item(p.todo, "Has none")];
    const [own] = await db.select({ externalId: items.externalId }).from(items).where(eq(items.id, a.id));
    await db.update(items).set({ externalId: own!.externalId }).where(eq(items.id, b.id));
    await db.update(items).set({ externalId: null }).where(eq(items.id, c.id));
    await db.update(lists).set({ externalId: null }).where(eq(lists.id, p.later));

    const read = async () => ((await (await call(`/api/projects/${p.id}/document`, { cookie: owner.cookie })).json()) as { fileIds: Record<string, string> }).fileIds;
    const first = await read();
    expect(await read()).toEqual(first);
    expect(first[a.id]).toBe(own!.externalId);
    expect(first[b.id]).toBe(fileIdFor(b.id));
    expect(first[c.id]).toBe(fileIdFor(c.id));
    expect(first[p.later]).toBe(fileIdFor(p.later));
    expect(new Set(Object.values(first)).size).toBe(Object.keys(first).length);
    // A download writes nothing: the rows are as they were.
    const stored = async () => new Map((await db.select({ id: items.id, externalId: items.externalId }).from(items).where(eq(items.projectId, p.id))).map((r) => [r.id, r.externalId]));
    expect((await stored()).get(c.id)).toBeNull();

  });

  it("steps past a derived file id another row already has", async () => {
    const p = await project();
    const [a, b] = [await item(p.todo, "Holds the derived id"), await item(p.todo, "Would derive it")];
    await db.update(items).set({ externalId: fileIdFor(b.id) }).where(eq(items.id, a.id));
    await db.update(items).set({ externalId: null }).where(eq(items.id, b.id));
    const { fileIds } = (await (await call(`/api/projects/${p.id}/document`, { cookie: owner.cookie })).json()) as { fileIds: Record<string, string> };
    expect(fileIds[a.id]).toBe(fileIdFor(b.id));
    expect(fileIds[b.id]).toBe(fileIdFor(b.id, 1));
  });

  it("follows the Project's read rule", async () => {
    const hidden = await project();
    expect((await call(`/api/projects/${hidden.id}/document`, { cookie: stranger.cookie })).status).toBeGreaterThanOrEqual(403);
    const open = await project("public");
    await item(open.todo, "Public work");
    const res = await call(`/api/projects/${open.id}/document`, { cookie: stranger.cookie });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { doc: ProjectDoc }).doc.lists[0]!.items[0]!.title).toBe("Public work");
  });
});
