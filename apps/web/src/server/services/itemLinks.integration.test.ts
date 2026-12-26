// Attachment links: set as a whole list on the Item, kept beside what an imported file says, logged, copied and exported.
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { MAX_LINKS_PER_ITEM, TOO_MANY_LINKS } from "../../shared/attachmentLinks";
import { db } from "../db";
import { activity, groups, items, lists, members, projects } from "../db/schema";
import { duplicateItem } from "./items";

let robin: Person, viewer: Person;
const ids = { group: nanoid(), project: nanoid(), list: nanoid() };
beforeAll(async () => {
  [robin, viewer] = await Promise.all([signUp("Robin"), signUp("Vic")]);
  await db.insert(groups).values({ id: ids.group, name: "Links", keyPrefix: "LK", ownerId: robin.id });
  await db.insert(projects).values({ id: ids.project, groupId: ids.group, name: "Planning", visibility: "shared" });
  await db.insert(lists).values({ id: ids.list, projectId: ids.project, name: "Doing", position: 0 });
  await db.insert(members).values([{ projectId: ids.project, userId: robin.id, role: "owner" }, { projectId: ids.project, userId: viewer.id, role: "viewer" }]);
});
const add = async (title: string) => {
  const id = nanoid();
  expect((await call("/api/items", { cookie: robin.cookie, json: { id, title, listId: ids.list } })).status).toBe(201);
  return id;
};
const patch = (id: string, json: unknown, who = robin) => call(`/api/items/${id}`, { method: "PATCH", cookie: who.cookie, json });
const rowOf = async (id: string) => (await db.select().from(items).where(eq(items.id, id)))[0]!;
const logOf = async (id: string) => (await db.select().from(activity).where(eq(activity.itemId, id)).orderBy(activity.createdAt)).map((a) => a.text).filter((t) => !t.startsWith("added "));
const drive = { label: "Rotor video", url: "https://drive.google.com/file/d/1/view" };

describe("an Item's links", () => {
  it("are attached, renamed and removed, each logged once, and leave nothing behind", async () => {
    const id = await add("Inspect the rotor");
    expect((await patch(id, { links: [drive] })).status).toBe(200);
    expect((await rowOf(id)).syncExtra).toEqual({ attachments: [{ ...drive, image: false }] });
    expect((await patch(id, { links: [{ ...drive, label: "Rotor film" }] })).status).toBe(200);
    expect((await patch(id, { links: [] })).status).toBe(200);
    expect((await rowOf(id)).syncExtra).toBeNull();
    expect(await logOf(id)).toEqual(["attached the link “Rotor video” to “Inspect the rotor”", "removed the link “Rotor film” from “Inspect the rotor”"]);
  });

  it("keep what an imported file said about the Item and its other links, with a cover and a creator set in the same edit", async () => {
    const id = await add("Imported");
    const spec = { label: "Spec", url: "docs/spec.pdf", image: false, cover: true, caption: "Page 2" };
    await db.update(items).set({ syncExtra: { fields: { ref: "A-7" }, attachments: [spec] } }).where(eq(items.id, id));
    expect((await patch(id, { links: [spec, drive], cover: { color: "blue" }, creator: { name: "Zoe" } })).status).toBe(200);
    expect((await rowOf(id)).syncExtra).toEqual({ fields: { ref: "A-7", author: "Zoe" }, attachments: [{ label: "Spec", url: "docs/spec.pdf", image: false, caption: "Page 2" }, { ...drive, image: false }] });
    // Every link gone and the creator taken back in one edit: only the file's own field stays.
    expect((await patch(id, { links: [], creator: null })).status).toBe(200);
    expect((await rowOf(id)).syncExtra).toEqual({ fields: { ref: "A-7" } });
  });

  it("stop at the most an Item holds, but more from a file can still be renamed and removed", async () => {
    const id = await add("Many");
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `Link ${i}`, url: `https://example.com/${i}`, image: false }));
    const refused = await patch(id, { links: many(MAX_LINKS_PER_ITEM + 1) });
    expect([refused.status, ((await refused.json()) as { error: string }).error]).toEqual([400, TOO_MANY_LINKS]);
    await db.update(items).set({ syncExtra: { attachments: many(MAX_LINKS_PER_ITEM + 5) } }).where(eq(items.id, id));
    expect((await patch(id, { links: many(MAX_LINKS_PER_ITEM + 4) })).status).toBe(200);
  });

  it("are refused from a Viewer, and when they aren't one line", async () => {
    const id = await add("Locked");
    expect((await patch(id, { links: [drive] }, viewer)).status).toBe(403);
    expect((await patch(id, { links: [{ label: "Two\nlines", url: drive.url }] })).status).toBe(400);
    expect((await patch(id, { links: [{ label: "", url: " " }] })).status).toBe(400);
    expect((await rowOf(id)).syncExtra).toBeNull();
  });

  it("go with a copy, while a path into the repository stays with the original", async () => {
    const id = await add("Original"), copy = nanoid();
    await db.update(items).set({ syncExtra: { fields: { ref: "A-7" }, attachments: [{ ...drive, image: false, id: "x1" }, { label: "Spec", url: "docs/spec.pdf", image: false }] } }).where(eq(items.id, id));
    const made = await duplicateItem(id, { id: copy, listId: ids.list }, robin.id);
    expect(made?.report.left.attachments).toBe(1);
    expect((await rowOf(copy)).syncExtra).toEqual({ attachments: [{ ...drive, image: false }] });
  });

  it("are written in the Project's file", async () => {
    const id = await add("Exported");
    await patch(id, { links: [drive] });
    const { doc } = (await (await call(`/api/projects/${ids.project}/document`, { cookie: robin.cookie })).json()) as { doc: { lists: Array<{ items: Array<{ title: string; attachments: unknown[] }> }> } };
    expect(doc.lists[0]!.items.find((i) => i.title === "Exported")!.attachments).toEqual([{ ...drive, image: false }]);
  });
});
