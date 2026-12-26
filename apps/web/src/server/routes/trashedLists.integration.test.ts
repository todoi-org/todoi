// A List deleted with its Items ("Delete them too") goes to the Trash with them:
// the Trash lists it with its Item count, Restore brings the List back in place with its Items, restoring one of its
// Items brings the List back first, and Delete forever takes the Items still in the Trash with it.
import { asc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { overlapping } from "../../../tests/integration/overlap";
import { TRASH_RETENTION_DAYS } from "../../shared/enums";
import type { DeletedList } from "../../shared/projects";
import { db } from "../db";
import { items, lists, trashedLists } from "../db/schema";
import { purgeTrash } from "../services/lifecycle";
import { destroyTrashedList } from "../services/trashedLists";

let owner: Person, other: Person, groupId: string;
beforeAll(async () => {
  [owner, other] = await Promise.all([signUp("Trash owner"), signUp("Not a member")]);
  groupId = nanoid();
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id: groupId, name: "Trash", keyPrefix: "TL" } })).status).toBe(201);
});

async function project() {
  const res = await call("/api/projects", { cookie: owner.cookie, json: { id: nanoid(), groupId, name: "Trashed lists" } });
  expect(res.status).toBe(201);
  const id = ((await res.json()) as { project: { id: string } }).project.id;
  // Start from no Lists, so each test names its own
  for (const l of await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, id))) await db.delete(lists).where(eq(lists.id, l.id));
  return id;
}
async function list(projectId: string, name: string, extra: Record<string, unknown> = {}) {
  const id = nanoid();
  expect((await call("/api/lists", { cookie: owner.cookie, json: { id, projectId, name, ...extra } })).status).toBe(201);
  return id;
}
async function item(listId: string, title: string, parentItemId?: string) {
  const id = nanoid();
  expect((await call("/api/items", { cookie: owner.cookie, json: { id, title, listId, ...(parentItemId ? { parentItemId } : {}) } })).status).toBe(201);
  return id;
}
const patch = (id: string, json: Record<string, unknown>) => call(`/api/items/${id}`, { method: "PATCH", cookie: owner.cookie, json });
const trashList = async (id: string) => {
  const res = await call(`/api/lists/${id}?withItems=true`, { method: "DELETE", cookie: owner.cookie });
  expect(res.status).toBe(200);
  return (await res.json()) as DeletedList;
};
const restoreList = (id: string, who = owner) => call(`/api/archive/lists/${id}/restore`, { method: "POST", cookie: who.cookie });
type Trash = { items: Array<{ id: string; listName: string | null; deletedAt: string | null }>; lists: Array<{ id: string; name: string; projectName: string; itemCount: number; statusRole: string | null }> };
const trash = async (projectId: string) => (await (await call(`/api/archive?projectId=${projectId}`, { cookie: owner.cookie })).json()) as Trash;
const order = async (projectId: string) => (await db.select({ id: lists.id, name: lists.name }).from(lists).where(eq(lists.projectId, projectId)).orderBy(asc(lists.position))).map((l) => l.name);
const inList = async (listId: string) => (await db.select({ id: items.id, deletedAt: items.deletedAt }).from(items).where(eq(items.listId, listId)).orderBy(asc(items.position))).map((r) => [r.id, r.deletedAt ? "trash" : "live"]);
const lastActivity = async (p: string) => ((await (await call(`/api/activity?projectId=${p}`, { cookie: owner.cookie })).json()) as Array<{ text: string }>).map((a) => a.text);

describe("a List deleted with its Items", () => {
  it("is in the Trash with its Item count, and its Items name it", async () => {
    const p = await project();
    await list(p, "To-do");
    const l = await list(p, "Garden");
    const [a, b] = [await item(l, "Seeds"), await item(l, "Soil")];
    await trashList(l);
    const t = await trash(p);
    expect(t.lists).toEqual([expect.objectContaining({ id: l, name: "Garden", projectName: "Trashed lists", itemCount: 2 })]);
    expect(t.items.filter((i) => [a, b].includes(i.id)).map((i) => i.listName)).toEqual(["Garden", "Garden"]);
  });

  it("comes back from the Trash in its place, with its settings and its Items in order", async () => {
    const p = await project();
    await list(p, "First");
    const l = await list(p, "Middle", { icon: "star" });
    await list(p, "Last");
    const [a, b] = [await item(l, "A"), await item(l, "B")];
    const sub = await item(l, "A's subitem", a);
    await db.update(lists).set({ hidden: false, color: "teal" }).where(eq(lists.id, l));
    await trashList(l);
    expect(await order(p)).toEqual(["First", "Last"]);

    expect((await restoreList(l, other)).status).toBe(403);
    const res = await restoreList(l);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { list: { id: string; name: string }; items: Array<{ id: string; listId: string; deletedAt: string | null }> };
    expect(body.list).toMatchObject({ id: l, name: "Middle", icon: "star", color: "teal" });
    expect(body.items.map((i) => i.id).sort()).toEqual([a, b, sub].sort());
    expect(await order(p)).toEqual(["First", "Middle", "Last"]);
    expect((await inList(l)).filter(([id]) => id !== sub)).toEqual([[a, "live"], [b, "live"]]);
    expect((await db.select().from(items).where(eq(items.id, sub)))[0]).toMatchObject({ listId: l, trashedListId: null });
    expect((await trash(p)).lists).toEqual([]);
    expect((await lastActivity(p))[0]).toBe("restored the List “Middle” and its 2 items");
    expect((await restoreList(l)).status).toBe(404);
  });

  it("counts on from its version however it comes back, so a browser that remembers it can still change it", async () => {
    const p = await project();
    await list(p, "Other");
    const l = await list(p, "Garden");
    const version = async () => (await db.select({ version: lists.version }).from(lists).where(eq(lists.id, l)))[0]?.version;
    const rename = async (name: string) => {
      const res = await call(`/api/lists/${l}`, { method: "PATCH", cookie: owner.cookie, json: { name }, headers: { "X-Todoi-Base-Version": String(known) } });
      expect(res.status, name).toBe(200);
      known = (await version())!;
    };
    let known = (await version())!;
    await rename("Terrace");
    // Empty, it isn't in the Trash: Undo brings it back from what the delete answered
    const deleted = (await (await call(`/api/lists/${l}`, { method: "DELETE", cookie: owner.cookie })).json()) as DeletedList;
    expect((await call("/api/lists/restore", { cookie: owner.cookie, json: { ...deleted, projectId: p } })).status).toBe(204);
    await rename("Balcony");
    const a = await item(l, "Seeds");
    const undo = await trashList(l);
    expect((await call("/api/lists/restore", { cookie: owner.cookie, json: { ...undo, projectId: p } })).status).toBe(204);
    await rename("Roof");
    await trashList(l);
    expect((await restoreList(l)).status).toBe(200);
    await rename("Garden");
    await trashList(l);
    expect((await patch(a, { deleted: false })).status).toBe(200);
    await rename("Yard");
  });

  it("comes back when one of its Items is restored, and the rest stay in the Trash under it", async () => {
    const p = await project();
    await list(p, "Other");
    const l = await list(p, "Ideas");
    const [a, b] = [await item(l, "One"), await item(l, "Two")];
    await trashList(l);
    const res = await patch(a, { deleted: false });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { listId: string }).listId).toBe(l);
    expect(await order(p)).toEqual(["Other", "Ideas"]);
    expect(await inList(l)).toEqual([[a, "live"], [b, "trash"]]);
    const t = await trash(p);
    expect(t.lists).toEqual([]);
    expect(t.items.find((i) => i.id === b)?.listName).toBe("Ideas");
    expect(await lastActivity(p)).toEqual(expect.arrayContaining(["restored the List “Ideas”", "restored “One”"]));
    // The second one goes to the List that is back, not to another
    expect((await patch(b, { deleted: false })).status).toBe(200);
    expect(await inList(l)).toEqual([[a, "live"], [b, "live"]]);
    expect(await db.select().from(lists).where(eq(lists.projectId, p))).toHaveLength(2);
  });

  it("keeps a Status role (a Canceled List on the Board) and its Items' Statuses", async () => {
    const p = await project();
    await list(p, "To-do");
    const l = await list(p, "Canceled");
    const x = await item(l, "Dropped idea");
    const before = (await db.select().from(items).where(eq(items.id, x)))[0]!;
    expect(before).toMatchObject({ status: "CANCELED", done: true });
    await trashList(l);
    expect((await trash(p)).lists[0]).toMatchObject({ statusRole: "CANCELED" });
    expect((await restoreList(l)).status).toBe(200);
    expect((await db.select().from(lists).where(eq(lists.id, l)))[0]).toMatchObject({ name: "Canceled", statusRole: "CANCELED" });
    expect((await db.select().from(items).where(eq(items.id, x)))[0]).toMatchObject({ listId: l, status: "CANCELED", done: true, deletedAt: null });
  });

  it("brings back Items that were already in the Trash into the List, still in the Trash", async () => {
    const p = await project();
    await list(p, "Other");
    const l = await list(p, "Mixed");
    const [early, late] = [await item(l, "Trashed before"), await item(l, "Live")];
    expect((await call(`/api/items/${early}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
    await trashList(l);
    // itemCount is what Restore brings back (the one in the Trash before has its own entry); trashCount what Delete forever removes
    expect((await trash(p)).lists[0]).toMatchObject({ itemCount: 1, trashCount: 2 });
    expect((await restoreList(l)).status).toBe(200);
    expect(await inList(l)).toEqual([[early, "trash"], [late, "live"]]);
  });

  it("is deleted forever with the Items still in the Trash", async () => {
    const p = await project();
    const keep = await list(p, "Keep");
    const l = await list(p, "Gone");
    const [a, b] = [await item(l, "Restored first"), await item(l, "Forever")];
    await trashList(l);
    // One comes back with the List; deleting it again leaves no List entry to delete
    await patch(a, { deleted: false });
    expect((await call(`/api/archive/lists/${l}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(404);
    // Delete again: the List and both Items; then delete forever
    await trashList(l);
    expect((await call(`/api/archive/lists/${l}`, { method: "DELETE", cookie: other.cookie })).status).toBe(403);
    expect((await call(`/api/archive/lists/${l}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
    expect(await db.select().from(items).where(eq(items.projectId, p))).toEqual([]);
    expect(await db.select().from(trashedLists).where(eq(trashedLists.id, l))).toEqual([]);
    expect(await inList(keep)).toEqual([]);
    expect(await db.select().from(items).where(eq(items.id, b))).toEqual([]);
  });

  it("leaves no Trash entry when Undo brings it back", async () => {
    const p = await project();
    await list(p, "Other");
    const l = await list(p, "Undone");
    const a = await item(l, "A");
    const deleted = await trashList(l);
    expect((await call("/api/lists/restore", { cookie: owner.cookie, json: { ...deleted, projectId: p } })).status).toBe(204);
    expect(await inList(l)).toEqual([[a, "live"]]);
    expect((await trash(p)).lists).toEqual([]);
    expect((await db.select().from(items).where(eq(items.id, a)))[0]?.trashedListId).toBeNull();
  });

  it("has no Trash entry when its Items moved to another List", async () => {
    const p = await project();
    const to = await list(p, "To");
    const l = await list(p, "From");
    await item(l, "Moves");
    expect((await call(`/api/lists/${l}?itemsTo=${to}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(200);
    expect((await trash(p)).lists).toEqual([]);
  });

  // Restoring an Item takes the Item, then its List's entry in the Trash (to bring the List back); deleting the List
  // forever took the entry, then the Items, and the two deadlocked.
  it("is deleted forever, or purged, without deadlocking with one of its Items being restored", async () => {
    for (const remove of [(id: string): Promise<unknown> => destroyTrashedList(id), (): Promise<unknown> => purgeTrash(399)]) {
      const p = await project();
      await list(p, "Other");
      const l = await list(p, "Going");
      const a = await item(l, "In it");
      await trashList(l);
      await db.update(trashedLists).set({ deletedAt: new Date(Date.now() - 400 * 86_400_000) }).where(eq(trashedLists.id, l));
      await overlapping(async (tx, overlap) => {
        await tx.select({ id: items.id }).from(items).where(eq(items.id, a)).for("update");
        await overlap();
        await tx.select({ id: trashedLists.id }).from(trashedLists).where(eq(trashedLists.id, l)).for("update");
      }, () => remove(l));
      expect(await db.select().from(trashedLists).where(eq(trashedLists.id, l))).toEqual([]);
    }
  });

  it("goes for good after the Trash's retention, its Items with it", async () => {
    const p = await project();
    await list(p, "Other");
    const l = await list(p, "Old");
    const a = await item(l, "Old item");
    await trashList(l);
    const old = new Date(Date.now() - (TRASH_RETENTION_DAYS + 1) * 86_400_000);
    await db.update(trashedLists).set({ deletedAt: old }).where(eq(trashedLists.id, l));
    await db.update(items).set({ deletedAt: old }).where(eq(items.id, a));
    expect((await purgeTrash()).lists).toBe(1);
    expect(await db.select().from(trashedLists).where(eq(trashedLists.id, l))).toEqual([]);
    expect(await db.select().from(items).where(eq(items.id, a))).toEqual([]);
  });
});

// A deleted List's Items wait in another List of the Project. When that List goes to the Trash too, each Item stays its
// own List's: Restore, an Item restored alone, Delete forever, Undo and the retention each touch only their List's Items.
describe("a List deleted while another List's Items wait in it", () => {
  const pointer = async (id: string) => (await db.select({ trashedListId: items.trashedListId }).from(items).where(eq(items.id, id)))[0]?.trashedListId;
  /** Lists "Holder", "Spare" in that order, then "First": First's Items wait in Holder once First is in the Trash, Holder's in Spare. */
  async function twoDeep() {
    const p = await project();
    const holder = await list(p, "Holder");
    const spare = await list(p, "Spare");
    const first = await list(p, "First");
    const [a1, a2] = [await item(first, "First's one"), await item(first, "First's two")];
    const b1 = await item(holder, "Holder's own");
    await trashList(first);
    expect(await inList(holder)).toEqual([[b1, "live"], [a1, "trash"], [a2, "trash"]]);
    const deleted = await trashList(holder);
    return { p, holder, spare, first, a1, a2, b1, deleted };
  }

  it("counts only its own Items in the Trash, and the waiting ones still name their List", async () => {
    const { p, holder, first, a1, a2, b1, deleted } = await twoDeep();
    expect(deleted.trashed).toEqual([b1]);
    expect(deleted.items.map((i) => i.id)).toEqual([b1, a1, a2]);
    const t = await trash(p);
    expect(t.lists.map((l) => [l.name, l.itemCount, (l as { trashCount?: number }).trashCount])).toEqual([["Holder", 1, 1], ["First", 2, 2]]);
    expect(t.items.filter((i) => [a1, a2, b1].includes(i.id)).map((i) => [i.id, i.listName]).sort()).toEqual([[a1, "First"], [a2, "First"], [b1, "Holder"]].sort());
    expect([await pointer(a1), await pointer(a2), await pointer(b1)]).toEqual([first, first, holder]);
  });

  it("restores the second List with its own Items only, and the first one afterwards with its Items in place", async () => {
    const { p, holder, spare, first, a1, a2, b1 } = await twoDeep();
    const res = await restoreList(holder);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { items: Array<{ id: string }> }).items.map((i) => i.id)).toEqual([b1]);
    expect(await inList(holder)).toEqual([[b1, "live"]]);
    expect([await pointer(a1), await pointer(a2)]).toEqual([first, first]);
    expect((await trash(p)).lists).toEqual([expect.objectContaining({ id: first, itemCount: 2 })]);
    expect((await restoreList(first)).status).toBe(200);
    expect(await order(p)).toEqual(["Holder", "Spare", "First"]);
    expect(await inList(first)).toEqual([[a1, "live"], [a2, "live"]]);
    expect(await inList(spare)).toEqual([]);
  });

  it("restores the first List before the second, each with its own Items", async () => {
    const { p, holder, first, a1, a2, b1 } = await twoDeep();
    expect((await restoreList(first)).status).toBe(200);
    expect(await inList(first)).toEqual([[a1, "live"], [a2, "live"]]);
    expect((await trash(p)).lists).toEqual([expect.objectContaining({ id: holder, itemCount: 1 })]);
    expect((await restoreList(holder)).status).toBe(200);
    expect(await inList(holder)).toEqual([[b1, "live"]]);
  });

  it("brings the first List back when one of its Items is restored alone, and leaves the second in the Trash", async () => {
    const { p, holder, first, a1, a2, b1 } = await twoDeep();
    const res = await patch(a2, { deleted: false });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { listId: string }).listId).toBe(first);
    expect(await inList(first)).toEqual([[a1, "trash"], [a2, "live"]]);
    expect((await trash(p)).lists).toEqual([expect.objectContaining({ id: holder, itemCount: 1 })]);
    expect(await pointer(b1)).toBe(holder);
    // And one of the second List's brings that List back, without the first List's Items
    expect((await patch(b1, { deleted: false })).status).toBe(200);
    expect(await inList(holder)).toEqual([[b1, "live"]]);
  });

  it("deletes forever only the List's own Items", async () => {
    const { p, holder, first, a1, a2, b1 } = await twoDeep();
    expect((await call(`/api/archive/lists/${holder}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
    expect(await db.select().from(items).where(eq(items.id, b1))).toEqual([]);
    expect((await trash(p)).lists).toEqual([expect.objectContaining({ id: first, itemCount: 2 })]);
    expect((await restoreList(first)).status).toBe(200);
    expect(await inList(first)).toEqual([[a1, "live"], [a2, "live"]]);
    // The other way round: the first List's forever leaves the second's Items
    const again = await twoDeep();
    expect((await call(`/api/archive/lists/${again.first}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
    expect(await db.select().from(items).where(eq(items.id, again.a1))).toEqual([]);
    expect((await restoreList(again.holder)).status).toBe(200);
    expect(await inList(again.holder)).toEqual([[again.b1, "live"]]);
  });

  it("keeps the first List's Items its own when Undo brings the second back", async () => {
    const { p, holder, first, a1, a2, b1, deleted } = await twoDeep();
    expect((await call("/api/lists/restore", { cookie: owner.cookie, json: { ...deleted, projectId: p } })).status).toBe(204);
    expect((await inList(holder)).filter(([, state]) => state === "live")).toEqual([[b1, "live"]]);
    expect((await trash(p)).lists).toEqual([expect.objectContaining({ id: first, itemCount: 2 })]);
    expect((await restoreList(first)).status).toBe(200);
    expect(await inList(first)).toEqual([[a1, "live"], [a2, "live"]]);
  });

  it("keeps the first List's Items when the retention removes the second List", async () => {
    const { holder, first, a1, a2, b1 } = await twoDeep();
    const old = new Date(Date.now() - (TRASH_RETENTION_DAYS + 1) * 86_400_000);
    await db.update(trashedLists).set({ deletedAt: old }).where(eq(trashedLists.id, holder));
    await db.update(items).set({ deletedAt: old }).where(eq(items.id, b1));
    expect((await purgeTrash()).lists).toBe(1);
    expect(await db.select().from(items).where(eq(items.id, b1))).toEqual([]);
    expect([await pointer(a1), await pointer(a2)]).toEqual([first, first]);
    expect((await restoreList(first)).status).toBe(200);
    expect(await inList(first)).toEqual([[a1, "live"], [a2, "live"]]);
  });

  it("leaves an archived Item of the first List alone when the second goes to the Trash with its Items", async () => {
    const p = await project();
    const holder = await list(p, "Holder");
    await list(p, "Spare");
    const first = await list(p, "First");
    const [gone, kept] = [await item(first, "Trashed"), await item(first, "Archived")];
    expect((await call(`/api/items/${gone}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
    expect((await patch(kept, { archived: true })).status).toBe(200);
    // No live Items: the List goes to the Trash with the one already there, the archived one waits in Holder
    expect((await call(`/api/lists/${first}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(200);
    const b1 = await item(holder, "Holder's own");
    const deleted = await trashList(holder);
    expect(deleted.trashed).toEqual([b1]);
    expect((await db.select().from(items).where(eq(items.id, kept)))[0]).toMatchObject({ trashedListId: first, deletedAt: null });
    expect((await restoreList(holder)).status).toBe(200);
    expect(await inList(holder)).toEqual([[b1, "live"]]);
    expect((await patch(kept, { archived: false })).status).toBe(200);
    expect((await db.select().from(items).where(eq(items.id, kept)))[0]).toMatchObject({ listId: first, archivedAt: null });
  });

  it("keeps a chain apart: the first List's Items wait in the second, the second's in the third", async () => {
    const p = await project();
    const c = await list(p, "Third");
    const d = await list(p, "Last");
    const b = await list(p, "Second");
    const a = await list(p, "First");
    // Each deleted List's Items wait in the Project's first List: First's in Third, then Second's too, then Third's all in Last
    const a1 = await item(a, "A's");
    const b1 = await item(b, "B's");
    const c1 = await item(c, "C's");
    await trashList(a);
    await trashList(b);
    await trashList(c);
    expect((await inList(d)).map(([id]) => id).sort()).toEqual([a1, b1, c1].sort());
    expect((await trash(p)).lists.map((l) => [l.name, l.itemCount])).toEqual([["Third", 1], ["Second", 1], ["First", 1]]);
    expect((await restoreList(b)).status).toBe(200);
    expect(await inList(b)).toEqual([[b1, "live"]]);
    expect((await restoreList(c)).status).toBe(200);
    expect(await inList(c)).toEqual([[c1, "live"]]);
    expect((await restoreList(a)).status).toBe(200);
    expect(await inList(a)).toEqual([[a1, "live"]]);
    expect(await inList(d)).toEqual([]);
  });
});
