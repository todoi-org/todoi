// Correcting who created an Item: the API's rules, what stays as recorded, and what a copy, a guest's log-in and an
// export keep.
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { db } from "../db";
import { activity, groups, items, lists, members, projects } from "../db/schema";

let robin: Person, martin: Person, viewer: Person, outsider: Person;
const ids = { group: nanoid(), project: nanoid(), list: nanoid() };
beforeAll(async () => {
  [robin, martin, viewer, outsider] = await Promise.all([signUp("Robin"), signUp("Martin"), signUp("Vic"), signUp("Out")]);
  await db.insert(groups).values({ id: ids.group, name: "Creators", keyPrefix: "CR", ownerId: robin.id });
  await db.insert(projects).values({ id: ids.project, groupId: ids.group, name: "Planning", visibility: "shared" });
  await db.insert(lists).values({ id: ids.list, projectId: ids.project, name: "Doing", position: 0 });
  await db.insert(members).values([[robin, "owner"], [martin, "editor"], [viewer, "viewer"]].map(([p, role]) => ({ projectId: ids.project, userId: (p as Person).id, role: role as "owner" })));
});
const add = async (title: string) => {
  const id = nanoid();
  expect((await call("/api/items", { cookie: robin.cookie, json: { id, title, listId: ids.list } })).status).toBe(201);
  return id;
};
const patch = (id: string, creator: unknown, who = robin) => call(`/api/items/${id}`, { method: "PATCH", cookie: who.cookie, json: { creator } });
const rowOf = async (id: string) => (await db.select().from(items).where(eq(items.id, id)))[0]!;

describe("an Item's creator", () => {
  it("is corrected beside the record, with who did it, and written as the file's author", async () => {
    const id = await add("Outreach post");
    const res = await patch(id, { userId: robin.id, agent: "Claude" }, martin);
    expect(res.status).toBe(200);
    expect(await rowOf(id)).toMatchObject({ createdBy: robin.id, creator: { userId: robin.id, agent: "Claude", edit: { by: martin.id, at: expect.any(String) } }, syncExtra: { fields: { author: "Robin with Claude" } } });
    // The Log keeps its one line as it was.
    expect((await db.select().from(activity).where(eq(activity.itemId, id))).map((a) => [a.actorId, a.via, a.text])).toEqual([[robin.id, null, "added “Outreach post” to Doing"]]);
    const details = await (await call(`/api/items/${id}/details`, { cookie: viewer.cookie })).json();
    expect(details.creation.added).toMatchObject({ actorId: robin.id, text: "added “Outreach post” to Doing" });
    expect(details.creation.people.map((p: { id: string }) => p.id).sort()).toEqual([robin.id, martin.id].sort());

    expect((await patch(id, null)).status).toBe(200);
    expect(await rowOf(id)).toMatchObject({ creator: null, syncExtra: null });
  });

  it("leaves the Item's other custom fields alone", async () => {
    const id = await add("With fields");
    await db.update(items).set({ syncExtra: { fields: { sprint: "12" }, assignees: ["Zoe"] } }).where(eq(items.id, id));
    await patch(id, { agent: "Hermes" });
    expect((await rowOf(id)).syncExtra).toEqual({ fields: { sprint: "12", author: "agent Hermes" }, assignees: ["Zoe"] });
    await patch(id, null);
    expect((await rowOf(id)).syncExtra).toEqual({ fields: { sprint: "12" }, assignees: ["Zoe"] });
  });

  it("refuses strangers, nobody, readers and the Inbox", async () => {
    const id = await add("Guarded");
    expect((await patch(id, { userId: outsider.id })).status).toBe(400);
    expect((await patch(id, {})).status).toBe(400);
    expect((await patch(id, { agent: "Claude" }, viewer)).status).toBe(403);
    expect((await patch(id, { agent: "Claude" }, outsider)).status).toBeGreaterThanOrEqual(403);
    expect((await rowOf(id)).creator).toBeNull();
    const inbox = nanoid();
    const { inboxListId } = (await (await call("/api/me", { cookie: robin.cookie })).json()) as { inboxListId?: string };
    const [own] = inboxListId ? [{ id: inboxListId }] : await db.select({ id: lists.id }).from(lists).where(eq(lists.userId, robin.id));
    expect((await call("/api/items", { cookie: robin.cookie, json: { id: inbox, title: "Mine", listId: own!.id } })).status).toBe(201);
    expect((await patch(inbox, { agent: "Claude" })).status).toBe(400);
  });

  it("isn't copied: whoever copies an Item made the copy", async () => {
    const id = await add("Original"), copy = nanoid();
    await patch(id, { agent: "Claude" });
    expect((await call(`/api/items/${id}/duplicate`, { cookie: martin.cookie, json: { id: copy, listId: ids.list } })).status).toBe(201);
    expect(await rowOf(copy)).toMatchObject({ createdBy: martin.id, creator: null, syncExtra: null });
  });

  it("goes to the Trash, not away, when adding is undone after someone else corrected it", async () => {
    const [mine, theirs] = [await add("Mine"), await add("Theirs")];
    await patch(mine, { agent: "Claude" });
    await patch(theirs, { agent: "Claude" }, martin);
    const undo = async (id: string) => (await call(`/api/items/${id}/creation`, { method: "DELETE", cookie: robin.cookie })).json();
    expect(await undo(mine)).toEqual({ purged: true });
    expect(await undo(theirs)).toEqual({ purged: false });
  });
});
