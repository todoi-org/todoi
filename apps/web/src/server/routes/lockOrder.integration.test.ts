// The app's own saves (queued, with an operation id) run in one transaction that locks the row they name before the
// route runs (sync.ts › workspaceMutations). That lock came before the Lists a move, a duplicate or a check takes, and
// before the Lists and Items a Project's delete or its move to another Project group takes, which undid the order the
// services keep (services/lockOrder.integration.test.ts). These go through the API as the app does.
//
// Below them, two requests that each are complete on their own: what a commit takes (the change feed's lock, then an
// account's: todoi_check_account_cap), and what hangs off an Item (its files, Comments, relations, labels), taken after the Item.
import { eq, inArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { overlapping, queued } from "../../../tests/integration/overlap";
import { app } from "../app";
import { db, type Tx } from "../db";
import { activity, attachments, itemLabels, items, lists, members, projects } from "../db/schema";
import { env } from "../env";
import { attachItemFile } from "../services/itemFiles";
import { lockQuota } from "../services/quota";
import { thumbnailSoon, thumbnailsSettled } from "../services/thumbnails";

let owner: Person, groupId: string, otherGroup: string;
beforeAll(async () => {
  owner = await signUp("Lock order");
  [groupId, otherGroup] = [nanoid(), nanoid()];
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id: groupId, name: "Here", keyPrefix: "LQ" } })).status).toBe(201);
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id: otherGroup, name: "There", keyPrefix: "LR" } })).status).toBe(201);
});

/** A save as the app sends it */
const save = async (method: string, path: string, json?: unknown) => call(path, { method, cookie: owner.cookie, json, headers: { "X-Todoi-Operation-Id": nanoid(16) } });

async function fixture() {
  const projectId = nanoid(), todo = nanoid(), done = nanoid();
  expect((await call("/api/projects", { cookie: owner.cookie, json: { id: projectId, groupId, name: "Lock order" } })).status).toBe(201);
  for (const l of await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, projectId))) await db.delete(lists).where(eq(lists.id, l.id));
  await db.update(projects).set({ checkedMove: true }).where(eq(projects.id, projectId));
  await db.insert(lists).values([
    { id: todo, projectId, name: "To-do", statusRole: "TODO", position: 0 },
    { id: done, projectId, name: "Done", statusRole: "DONE", position: 1 },
  ]);
  const first = nanoid(), second = nanoid(), closed = nanoid(), closedToo = nanoid();
  await db.insert(items).values([
    { id: first, projectId, listId: todo, title: "First", status: "TODO", position: 0 },
    { id: second, projectId, listId: todo, title: "Second", status: "TODO", position: 1 },
    // Places with gaps, as a List has after Items left it: the next arrival renumbers them
    { id: closed, projectId, listId: done, title: "Closed", status: "DONE", done: true, position: 5 },
    { id: closedToo, projectId, listId: done, title: "Closed too", status: "DONE", done: true, position: 7 },
  ]);
  return { projectId, todo, done, first, second, closed };
}
type Fixture = Awaited<ReturnType<typeof fixture>> & { handed?: string };
const take = (tx: Tx, id: string) => tx.select({ id: items.id }).from(items).where(eq(items.id, id)).for("update");
/** A delete of the Project under way: its Lists, then (below) its Items one after the other */
const deleting = (tx: Tx, f: Fixture) => tx.select({ id: lists.id }).from(lists).where(eq(lists.projectId, f.projectId)).orderBy(lists.id).for("no key update");
const placeOf = async (id: string) => (await db.select({ listId: items.listId }).from(items).where(eq(items.id, id)))[0]?.listId;

describe("a saved change and a delete of its Project", () => {
  it("a check, a move and a duplicate wait for the delete before they hold their Item", async () => {
    const copy = nanoid();
    const changes: Array<[string, (f: Fixture) => Promise<Response>, (f: Fixture) => Promise<void>]> = [
      ["check", (f) => save("PATCH", `/api/items/${f.first}`, { done: true }), async (f) => expect(await placeOf(f.first)).toBe(f.done)],
      ["move", (f) => save("POST", `/api/items/${f.first}/move`, { listId: f.done, position: 0 }), async (f) => expect(await placeOf(f.first)).toBe(f.done)],
      ["duplicate", (f) => save("POST", `/api/items/${f.first}/duplicate`, { id: copy, listId: f.todo }), async (f) => expect(await placeOf(copy)).toBe(f.todo)],
    ];
    for (const [name, change, landed] of changes) {
      const f = await fixture();
      const res = await overlapping(async (tx, overlap) => {
        await deleting(tx, f);
        await take(tx, f.closed);
        await overlap();
        await take(tx, f.first);
      }, () => change(f));
      expect([name, res.status]).toEqual([name, name === "duplicate" ? 201 : 200]);
      await landed(f);
    }
  });
});

describe("a saved change of a whole Project and an edit of one of its Items", () => {
  const editing = (f: Fixture) => async (tx: Tx, overlap: () => Promise<void>) => {
    await take(tx, f.first);
    await overlap();
    await tx.insert(activity).values({ id: nanoid(), projectId: f.projectId, itemId: f.first, type: "item", text: "Edited meanwhile" });
  };
  it("Delete forever waits for the edit", async () => {
    const f = await fixture();
    expect((await call(`/api/projects/${f.projectId}`, { method: "DELETE", cookie: owner.cookie })).ok).toBe(true);
    const res = await overlapping(editing(f), () => save("DELETE", `/api/archive/projects/${f.projectId}`));
    expect(res.status).toBe(204);
    expect(await db.select().from(projects).where(eq(projects.id, f.projectId))).toEqual([]);
  });
  it("a move to another Project group waits for the edit", async () => {
    const f = await fixture();
    const res = await overlapping(editing(f), () => save("POST", `/api/projects/${f.projectId}/group`, { groupId: otherGroup }));
    expect(res.status).toBe(200);
    expect((await db.select({ groupId: projects.groupId }).from(projects).where(eq(projects.id, f.projectId)))[0]?.groupId).toBe(otherGroup);
  });
});

/** What the API says of a deadlock (errors.ts), as of a change someone else really made: here nobody did */
const NOBODYS_CONFLICT = "Someone else changed this at the same moment. Try again.";
/** The status a request got; a deadlock fails the test, whichever of the two Postgres ended */
const settled = async (request: Promise<Response>) => {
  const res = await request;
  if (res.status >= 400) expect(await res.text()).not.toContain(NOBODYS_CONFLICT);
  return res.status;
};
/** The same change from outside the app (API v1): without an operation id, so each statement or route on its own */
const plain = async (method: string, path: string, json?: unknown) => call(path, { method, cookie: owner.cookie, json });

describe("two commits at once", () => {
  const holdFeed = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('todoi.feed', 0))`);

  // Each counts something of one account (Items, text: the caps in drizzle/). The Project handed over is someone else's.
  const commits: Record<string, (f: Fixture) => Promise<Response>> = {
    "an Item added to a Project": (f) => save("POST", "/api/items", { id: nanoid(), title: "One of two", listId: f.todo }),
    "an Item added to the Inbox": () => save("POST", "/api/items", { id: nanoid(), title: "One of two" }),
    "an Item edited": (f) => save("PATCH", `/api/items/${f.first}`, { description: "A few more words ".repeat(20) }),
    "a Comment": (f) => save("POST", `/api/items/${f.second}/comments`, { id: nanoid(), body: "One of two" }),
    "a Project taken over": async (f) => call(`/api/projects/${f.handed}/ownership`, { cookie: sam.cookie, json: { userId: owner.id } }),
  };
  let sam: Person;
  beforeAll(async () => void (sam = await signUp("Sam")));
  async function withHanded() {
    const [groupOfSam, handed] = [nanoid(), nanoid()];
    expect((await call("/api/groups", { cookie: sam.cookie, json: { id: groupOfSam, name: "Sam's", keyPrefix: "SM" } })).status).toBe(201);
    expect((await call("/api/projects", { cookie: sam.cookie, json: { id: handed, groupId: groupOfSam, name: "Handed over" } })).status).toBe(201);
    await db.insert(members).values({ projectId: handed, userId: owner.id, role: "editor" });
    return { ...(await fixture()), handed };
  }
  const names = Object.keys(commits);
  it.each(names.flatMap((one) => names.filter((other) => other !== one).map((other) => [one, other] as const)))("%s and, a moment later, %s both go through", async (one, other) => {
    const f = await withHanded();
    for (const status of await queued(holdFeed, () => settled(commits[one]!(f)), () => settled(commits[other]!(f)))) expect(status).toBeLessThan(300);
  });

  it("two that count the same two accounts in opposite order both go through", async () => {
    const [one, two] = [await fixture(), await fixture()];
    const [ann, ben] = await Promise.all([signUp("Ann"), signUp("Ben")]);
    // Both accounts' locks let go at once: each commit then has its first account and asks for its second
    const holdBoth = async (tx: Tx) => {
      for (const { id } of [ann, ben]) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"account-projects:" + id}))`);
    };
    const join = ({ projectId }: Fixture, ...people: Person[]) => async () => void (await db.insert(members).values(people.map(({ id: userId }) => ({ projectId, userId, role: "viewer" as const }))));
    await queued(holdBoth, join(one, ann, ben), join(two, ben, ann));
    expect(await db.select().from(members).where(sql`${members.userId} in (${ann.id}, ${ben.id})`)).toHaveLength(4);
  });
});

describe("what hangs off an Item is taken after it", () => {
  async function attach(itemId: string) {
    const form = new FormData();
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 40, b: 40 } } }).png().toBuffer();
    form.append("files", new File([new Uint8Array(png)], "rotor.png", { type: "image/png" }));
    const res = await app.request(`/api/items/${itemId}/attachments`, { method: "POST", body: form, headers: { origin: env.APP_URL, cookie: owner.cookie } });
    expect(res.status).toBe(201);
    return ((await res.json()) as Array<{ id: string; storageKey: string }>)[0]!;
  }
  /** Deletes the Project for good, which waits for this Item first; `change` starts beside it and waits for the Item too */
  const besideDelete = <T>(f: Fixture, itemId: string, change: () => Promise<T>) =>
    queued((tx) => take(tx, itemId), () => settled(save("DELETE", `/api/archive/projects/${f.projectId}`)), change);

  it("an image's preview being saved doesn't stop its Project's delete", async () => {
    const f = await fixture();
    const file = await attach(f.first);
    await thumbnailsSettled();
    await db.update(attachments).set({ thumbhash: null }).where(eq(attachments.id, file.id));
    // The background job answers nobody: what fails in it is only logged
    const warn = vi.spyOn(console, "warn");
    const [deleted] = await besideDelete(f, f.first, async () => {
      thumbnailSoon([file.storageKey]);
      await thumbnailsSettled();
    });
    const failed = warn.mock.calls.filter(([message]) => String(message).startsWith("thumbnail"));
    warn.mockRestore();
    expect([deleted, failed]).toEqual([204, []]);
  });

  type Send = typeof save;
  /** Each sets up on `item` (and `other`, which comes after it in the delete's order) and returns the request to send */
  const changes: Record<string, (item: string, other: string, f: Fixture) => Promise<(send: Send) => Promise<Response>>> = {
    "a file renamed": async (item) => { const { id } = await attach(item); await thumbnailsSettled(); return (send) => send("PATCH", `/api/attachments/${id}`, { name: "Renamed.png" }); },
    "a file removed": async (item) => { const { id } = await attach(item); await thumbnailsSettled(); return (send) => send("DELETE", `/api/attachments/${id}`); },
    "a Comment edited": async (item) => { const id = await comment(item); return (send) => send("PATCH", `/api/comments/${id}`, { body: "Again" }); },
    "a Comment removed": async (item) => { const id = await comment(item); return (send) => send("DELETE", `/api/comments/${id}`); },
    "a Comment reacted to": async (item) => { const id = await comment(item); return (send) => send("POST", `/api/comments/${id}/reactions`, { emoji: "👍" }); },
    "a relation removed": async (item, other) => {
      expect((await save("POST", `/api/items/${other}/relations`, { targetId: item, type: "related" })).status).toBe(201);
      return (send) => send("DELETE", `/api/items/${other}/relations`, { targetId: item, type: "related" });
    },
    "a label deleted": async (item, _other, f) => { const id = await label(item, f); return (send) => send("DELETE", `/api/labels/${id}`); },
    "an Item's labels changed": async (item, _other, f) => { await label(item, f); return (send) => send("PUT", `/api/items/${item}/labels`, { labelIds: [] }); },
    "an Item's assignees changed": async (item) => {
      expect((await save("PUT", `/api/items/${item}/assignees`, { userIds: [owner.id] })).status).toBe(200);
      return (send) => send("PUT", `/api/items/${item}/assignees`, { userIds: [] });
    },
    "an Item no longer watched": async (item) => {
      expect((await save("PUT", `/api/items/${item}/watch`, { watching: true })).status).toBe(200);
      return (send) => send("PUT", `/api/items/${item}/watch`, { watching: false });
    },
  };
  async function comment(itemId: string) {
    const id = nanoid();
    expect((await save("POST", `/api/items/${itemId}/comments`, { id, body: "First" })).status).toBe(201);
    return id;
  }
  async function label(itemId: string, f: Fixture) {
    const id = nanoid();
    expect((await save("POST", "/api/labels", { id, projectId: f.projectId, name: "Rotor", color: "blue" })).status).toBe(201);
    await db.insert(itemLabels).values({ itemId, labelId: id });
    return id;
  }
  it.each(Object.keys(changes))("%s doesn't stop the delete of its Project", async (name) => {
    for (const send of [save, plain]) {
      const f = await fixture();
      // As the database orders them, which isn't JavaScript's order
      const [item, other] = (await db.select({ id: items.id }).from(items).where(inArray(items.id, [f.first, f.second])).orderBy(items.id)).map((row) => row.id) as [string, string];
      const change = await changes[name]!(item, other, f);
      const [deleted] = await besideDelete(f, item, () => settled(change(send)));
      expect(deleted).toBe(204);
      expect(await db.select().from(projects).where(eq(projects.id, f.projectId))).toEqual([]);
    }
  });

  it("a file attached in the app and one through API v1 both land on their Item", async () => {
    const id = nanoid();
    expect((await save("POST", "/api/items", { id, title: "In the Inbox" })).status).toBe(201);
    const file = new File(["rotor"], "rotor.txt", { type: "text/plain" });
    await queued((tx) => lockQuota(tx, owner.id), () => attach(id), () => attachItemFile(id, { requestId: nanoid(), expectedKey: null, cover: false, expectedCover: undefined, file }, owner.id, async () => {}));
    expect(await db.select().from(attachments).where(eq(attachments.itemId, id))).toHaveLength(2);
    await thumbnailsSettled();
  });
});
