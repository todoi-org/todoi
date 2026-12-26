// Every change that takes Lists and Items takes them in one order: the Lists it puts Items in or takes them out of,
// then the Items, then (through the rows it adds) the Project (items.ts › takeLists; lifecycle.ts › lockForRemoval
// for what goes through a whole Project). Each test stops one side after its first locks, starts a real change
// beside it and lets both finish: with the orders mixed, Postgres ends one of them with "deadlock detected".
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { overlapping } from "../../../tests/integration/overlap";
import { db, type Tx } from "../db";
import { activity, groups, items, lists, members, projects, users } from "../db/schema";
import { duplicateItem, moveItem, updateItem } from "./items";
import { moveProjectToGroup } from "./projects";

async function fixture() {
  const userId = nanoid(), groupId = nanoid(), otherGroup = nanoid(), projectId = nanoid(), todo = nanoid(), done = nanoid();
  await db.insert(users).values({ id: userId, name: "Lock order", email: `${userId}@example.test` });
  await db.insert(groups).values([{ id: groupId, name: "Here", keyPrefix: "LO", ownerId: userId, nextItemNumber: 5 }, { id: otherGroup, name: "There", keyPrefix: "LP", ownerId: userId }]);
  await db.insert(projects).values({ id: projectId, groupId, name: "Lock order", checkedMove: true });
  await db.insert(lists).values([
    { id: todo, projectId, name: "To-do", statusRole: "TODO", position: 0 },
    { id: done, projectId, name: "Done", statusRole: "DONE", position: 1 },
  ]);
  await db.insert(members).values({ projectId, userId, role: "owner" });
  const first = nanoid(), second = nanoid(), closed = nanoid(), closedToo = nanoid();
  await db.insert(items).values([
    { id: first, projectId, listId: todo, title: "First", status: "TODO", position: 0, keyNumber: 1 },
    { id: second, projectId, listId: todo, title: "Second", status: "TODO", position: 1, keyNumber: 2 },
    // Places with gaps, as a List has after Items left it: the next arrival renumbers them
    { id: closed, projectId, listId: done, title: "Closed", status: "DONE", done: true, position: 5, keyNumber: 3 },
    { id: closedToo, projectId, listId: done, title: "Closed too", status: "DONE", done: true, position: 7, keyNumber: 4 },
  ]);
  return { userId, groupId, otherGroup, projectId, todo, done, first, second, closed, closedToo };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
const take = (tx: Tx, id: string) => tx.select({ id: items.id }).from(items).where(eq(items.id, id)).for("update");
/** A delete of the Project under way (lockForRemoval): its Lists, then its Items one after the other */
const deleting = (tx: Tx, f: Fixture) => tx.select({ id: lists.id }).from(lists).where(eq(lists.projectId, f.projectId)).orderBy(lists.id).for("no key update");
const placeOf = async (id: string) => (await db.select({ listId: items.listId }).from(items).where(eq(items.id, id)))[0]?.listId;

describe("a change and a delete of its Project", () => {
  it("a check that moves its Item to Done waits for the delete before it holds the Item", async () => {
    const f = await fixture();
    const got = await overlapping(async (tx, overlap) => {
      await deleting(tx, f);
      await take(tx, f.closed);
      await overlap();
      await take(tx, f.first);
    }, () => updateItem(f.first, { done: true }, {}, {}, f.userId));
    expect(got?.item).toMatchObject({ listId: f.done, done: true });
  });

  it("a move to another List waits for the delete before it holds the Item", async () => {
    const f = await fixture();
    await overlapping(async (tx, overlap) => {
      await deleting(tx, f);
      await take(tx, f.closed);
      await overlap();
      await take(tx, f.first);
    }, () => moveItem(f.first, { listId: f.done, position: 0 }, f.userId));
    expect(await placeOf(f.first)).toBe(f.done);
  });

  it("a duplicate waits for the delete before it holds the Item it copies", async () => {
    const f = await fixture();
    const copy = nanoid();
    await overlapping(async (tx, overlap) => {
      await deleting(tx, f);
      await overlap();
      await take(tx, f.second);
    }, () => duplicateItem(f.second, { id: copy, listId: f.todo }, f.userId));
    expect(await placeOf(copy)).toBe(f.todo);
  });
});

describe("two changes at once", () => {
  it("two Items moved to each other's List don't deadlock", async () => {
    const f = await fixture();
    await overlapping(async (tx, overlap) => {
      // The other move, as far as its own Item: both Lists first, in their order
      await tx.select({ id: lists.id }).from(lists).where(eq(lists.projectId, f.projectId)).orderBy(lists.id).for("update");
      await take(tx, f.closed);
      await overlap();
      // …then the Items it moves down in the List it goes to
      await take(tx, f.first);
    }, () => moveItem(f.first, { listId: f.done, position: 0 }, f.userId));
    expect(await placeOf(f.first)).toBe(f.done);
  });

  it("an Item added at the top of a List doesn't deadlock with a duplicate made in it", async () => {
    const f = await fixture();
    const copy = nanoid();
    await overlapping(async (tx, overlap) => {
      await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, f.todo)).for("update");
      await overlap();
      await tx.update(items).set({ position: 2 }).where(eq(items.id, f.second));
    }, () => duplicateItem(f.second, { id: copy, listId: f.todo }, f.userId));
    expect(await placeOf(copy)).toBe(f.todo);
  });

  it("a Project moved to another Project group waits for an edit of one of its Items", async () => {
    const f = await fixture();
    const moved = await overlapping(async (tx, overlap) => {
      await take(tx, f.first);
      await overlap();
      await tx.insert(activity).values({ id: nanoid(), projectId: f.projectId, itemId: f.first, type: "item", text: "Edited meanwhile" });
    }, () => moveProjectToGroup(f.projectId, f.otherGroup));
    expect(moved?.project.groupId).toBe(f.otherGroup);
    expect(moved?.rekeyed).toBe(4);
  });
});
