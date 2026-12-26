import { eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { db } from "../db";
import { activity, comments, groups, itemAssignees, itemLabels, items, lists, members, projects, users } from "../db/schema";
import { ApiFailure } from "../errors";
import { moveItem, updateItem } from "./items";
import { importProject, updateList } from "./projects";

async function fixture() {
  const userId = nanoid(), groupId = nanoid(), projectId = nanoid(), todo = nanoid(), doneList = nanoid();
  await db.insert(users).values({ id: userId, name: "Completion test", email: `${userId}@example.test` });
  await db.insert(groups).values({ id: groupId, name: "Test", keyPrefix: "CMP", ownerId: userId });
  await db.insert(projects).values({ id: projectId, groupId, name: "Completion test" });
  await db.insert(lists).values([
    { id: todo, projectId, name: "To-do", statusRole: "TODO", position: 0 },
    { id: doneList, projectId, name: "Done", statusRole: "DONE", position: 1 },
  ]);
  await db.insert(members).values({ projectId, userId, role: "owner" });
  const recurring = nanoid(), plain = nanoid();
  await db.insert(items).values([
    { id: recurring, projectId, listId: todo, title: "Weekly check", status: "DOING", dueDate: "2026-09-12", repeatRule: { freq: "weekly", ends: { type: "after", count: 2 } } },
    { id: plain, projectId, listId: todo, title: "Plain", status: "DOING" },
  ]);
  return { userId, groupId, projectId, todo, doneList, recurring, plain };
}
const row = async (id: string) => (await db.select().from(items).where(eq(items.id, id)))[0]!;
const state = ({ status, priorStatus, done, dueDate, repeatCount }: typeof items.$inferSelect) => ({ status, priorStatus, done, dueDate, repeatCount });

describe("completion on the server", () => {
  it("advances a recurring item once per occurrence and finishes it on the last", async () => {
    const f = await fixture();
    const first = await updateItem(f.recurring, { done: true, ifDue: "2026-09-12" }, {}, {}, f.userId);
    expect(first?.occurrence).toEqual({ from: "2026-09-12", next: "2026-09-19", count: 1, ended: false });
    expect(state(await row(f.recurring))).toEqual({ status: "DOING", priorStatus: null, done: false, dueDate: "2026-09-19", repeatCount: 1 });
    // The same request again (a retry after a lost response) finds the occurrence already completed.
    const retry = await updateItem(f.recurring, { done: true, ifDue: "2026-09-12" }, {}, {}, f.userId);
    expect(retry?.occurrence).toBeNull();
    expect(state(await row(f.recurring))).toMatchObject({ dueDate: "2026-09-19", repeatCount: 1 });
    const last = await updateItem(f.recurring, { done: true, ifDue: "2026-09-19" }, {}, {}, f.userId);
    expect(last?.occurrence).toEqual({ from: "2026-09-19", next: null, count: 2, ended: true });
    expect(state(await row(f.recurring))).toEqual({ status: "DONE", priorStatus: "DOING", done: true, dueDate: "2026-09-19", repeatCount: 2 });
    // Undo of the last occurrence reopens with the remembered Status.
    await updateItem(f.recurring, { done: false }, { repeatCount: 1 }, {}, f.userId);
    expect(state(await row(f.recurring))).toEqual({ status: "DOING", priorStatus: null, done: false, dueDate: "2026-09-19", repeatCount: 1 });
    const log = await db.select({ text: activity.text }).from(activity).where(eq(activity.itemId, f.recurring));
    // The last occurrence is a real completion, so "Checked items move to Done" takes it to the Done list and back.
    expect(log.map((l) => l.text).sort()).toEqual(["completed “Weekly check” — it repeats", "completed “Weekly check” — moved from To-do to Done", "reopened “Weekly check” — moved back to To-do"]);
  });

  it("serializes concurrent completions of one occurrence", async () => {
    const f = await fixture();
    const results = await Promise.all([1, 2, 3].map(() => updateItem(f.recurring, { done: true, ifDue: "2026-09-12" }, {}, {}, f.userId)));
    expect(results.filter((r) => r?.occurrence)).toHaveLength(1);
    expect(state(await row(f.recurring))).toMatchObject({ dueDate: "2026-09-19", repeatCount: 1 });
  });

  it("treats a Done Status as literal and keeps the invariant on every path", async () => {
    const f = await fixture();
    await updateItem(f.recurring, { status: "DONE" }, {}, {}, f.userId);
    expect(state(await row(f.recurring))).toEqual({ status: "DONE", priorStatus: "DOING", done: true, dueDate: "2026-09-12", repeatCount: 0 });
    await updateItem(f.recurring, { status: "TODO" }, {}, {}, f.userId);
    expect(state(await row(f.recurring))).toMatchObject({ status: "TODO", priorStatus: null, done: false });
    // Into the Done list: done, remembering where it came from; out again: the List's role, open.
    await moveItem(f.plain, { listId: f.doneList }, f.userId);
    expect(state(await row(f.plain))).toMatchObject({ status: "DONE", priorStatus: "DOING", done: true });
    await updateItem(f.plain, { done: false }, {}, {}, f.userId);
    expect(state(await row(f.plain))).toMatchObject({ status: "DOING", priorStatus: null, done: false });
    await moveItem(f.plain, { listId: f.todo }, f.userId);
    await moveItem(f.plain, { listId: f.doneList }, f.userId);
    await moveItem(f.plain, { listId: f.todo }, f.userId);
    expect(state(await row(f.plain))).toMatchObject({ status: "TODO", priorStatus: null, done: false });
  });

  it("applies a list's new role to existing items by the same rule", async () => {
    const f = await fixture();
    await updateList(f.todo, { statusRole: "DONE", applyToExisting: true });
    expect([state(await row(f.recurring)), state(await row(f.plain))].map(({ status, priorStatus, done }) => ({ status, priorStatus, done }))).toEqual([
      { status: "DONE", priorStatus: "DOING", done: true },
      { status: "DONE", priorStatus: "DOING", done: true },
    ]);
    await updateList(f.todo, { statusRole: "BACKLOG", applyToExisting: true });
    expect(state(await row(f.plain))).toMatchObject({ status: "BACKLOG", priorStatus: null, done: false });
  });

  it("imports done items so that reopening restores the List's Status", async () => {
    const f = await fixture();
    const { project } = await importProject({ id: nanoid(), groupId: f.groupId, name: "Imported", plan: { name: "Imported", lists: [
      { name: "Doing", statusRole: "DOING", items: [{ title: "Finished", done: true, labels: [], subitems: [{ title: "Sub", done: true }] }] },
      { name: "Done", statusRole: "DONE", items: [{ title: "In Done", done: false, labels: [], subitems: [] }] },
    ], labels: [], warnings: [] } }, f.userId);
    const rows = await db.select().from(items).where(inArray(items.projectId, [project.id]));
    const by = (t: string) => rows.find((r) => r.title === t)!;
    expect(state(by("Finished"))).toMatchObject({ status: "DONE", priorStatus: "DOING", done: true });
    expect(state(by("Sub"))).toMatchObject({ status: "DONE", priorStatus: "DOING", done: true });
    expect(state(by("In Done"))).toMatchObject({ status: "DONE", priorStatus: null, done: true });
    await updateItem(by("Finished").id, { done: false }, {}, {}, f.userId);
    expect(state(await row(by("Finished").id))).toMatchObject({ status: "DOING", done: false });
  });

  it("imports a Subitem with its own Status, priority, dates, labels and assignee", async () => {
    const f = await fixture();
    const [me] = await db.select().from(users).where(eq(users.id, f.userId));
    const { project } = await importProject({ id: nanoid(), groupId: f.groupId, name: "From CSV", plan: { name: "From CSV", lists: [
      { name: "Plans", statusRole: null, items: [{ title: "Trip", done: false, labels: ["travel"], subitems: [
        { title: "Tickets", done: true, status: "DONE", priority: "LOW", start: "2026-12-20", due: "2026-12-21", labels: ["money", "travel"], assignee: me!.email },
        { title: "Bags", done: false, status: "REVIEW", labels: [], assignee: "Somebody Else" },
      ] }] },
    ], labels: [{ name: "travel" }, { name: "money" }], warnings: [] } }, f.userId);
    const rows = await db.select().from(items).where(eq(items.projectId, project.id));
    const by = (t: string) => rows.find((r) => r.title === t)!;
    expect(by("Tickets")).toMatchObject({ parentItemId: by("Trip").id, status: "DONE", done: true, priority: "LOW", startDate: "2026-12-20", dueDate: "2026-12-21" });
    expect(by("Bags")).toMatchObject({ parentItemId: by("Trip").id, status: "REVIEW", done: false });
    expect(await db.select().from(itemLabels).where(eq(itemLabels.itemId, by("Tickets").id))).toHaveLength(2);
    expect((await db.select().from(itemAssignees).where(inArray(itemAssignees.itemId, rows.map((r) => r.id)))).map((a) => [a.itemId, a.userId])).toEqual([[by("Tickets").id, f.userId]]);
  });

  it("imports an Embridge file's Status, dates, comment threads and repeated list names", async () => {
    const f = await fixture();
    const { project } = await importProject({ id: nanoid(), groupId: f.groupId, name: "Embridge", plan: { name: "Embridge", lists: [
      { name: "Work", statusRole: null, items: [{ title: "Own status", done: false, status: "DOING", start: "2026-10-01", due: "2026-10-03", labels: [], comments: [
        { text: "First", author: "alice", at: "2026-09-20", depth: 1 },
        { text: "Reply", author: null, at: null, depth: 2 },
        { text: "Second", depth: 1 },
      ], subitems: [{ title: "Sub", done: false, description: "Sub notes", comments: [{ text: "On the sub", depth: 1 }] }] }] },
      { name: "Work", statusRole: null, items: [{ title: "In the second Work", done: false, labels: [], subitems: [] }] },
    ], labels: [], warnings: [] } }, f.userId);
    const made = await db.select().from(lists).where(eq(lists.projectId, project.id)).orderBy(lists.position);
    const rows = await db.select().from(items).where(eq(items.projectId, project.id));
    const by = (t: string) => rows.find((r) => r.title === t)!;
    expect(made.map((l) => l.name)).toEqual(["Work", "Work"]);
    expect(by("Own status")).toMatchObject({ listId: made[0]!.id, status: "DOING", startDate: "2026-10-01", dueDate: "2026-10-03", done: false });
    expect(by("In the second Work").listId).toBe(made[1]!.id);
    expect(by("Sub")).toMatchObject({ description: "Sub notes", parentItemId: by("Own status").id });
    const notes = await db.select().from(comments).where(inArray(comments.itemId, [by("Own status").id, by("Sub").id])).orderBy(comments.createdAt);
    expect(notes.map((c) => c.body)).toEqual(["**alice** · 2026-09-20\n\nFirst", "Reply", "Second", "On the sub"]);
    expect(notes[1]!.replyToId).toBe(notes[0]!.id);
    expect(notes[2]!.replyToId).toBeNull();
    expect(new Set(notes.map((c) => c.authorId))).toEqual(new Set([f.userId]));
  });

  it("keeps an assignee that names the person importing, and leaves others unassigned", async () => {
    const f = await fixture();
    const item = (title: string, assignee: string | null) => ({ title, done: false, labels: [], assignee, subitems: [] });
    const { project } = await importProject({ id: nanoid(), groupId: f.groupId, name: "Assigned", plan: { name: "Assigned", lists: [
      { name: "To-do", items: [item("First name", "completion"), item("Full name", "@Completion Test"), item("Email", `${f.userId}@example.test`), item("Someone else", "Maya"), item("Nobody", null)] },
    ], labels: [], warnings: [] } }, f.userId);
    const rows = await db.select({ id: items.id, title: items.title }).from(items).where(eq(items.projectId, project.id));
    const links = await db.select().from(itemAssignees).where(inArray(itemAssignees.itemId, rows.map((r) => r.id)));
    const assigned = rows.filter((r) => links.some((l) => l.itemId === r.id && l.userId === f.userId)).map((r) => r.title).sort();
    expect(assigned).toEqual(["Email", "First name", "Full name"]);
    expect(links).toHaveLength(3);
  });
});

describe("Subitems of a recurring item", () => {
  const ticks = async (ids: string[]) => Promise.all(ids.map(async (id) => (({ status, priorStatus, done }) => ({ id, status, priorStatus, done }))(await row(id))));

  it("start over unticked when it moves on, and its Undo ticks the same ones again with the due", async () => {
    const f = await fixture();
    const [ticked, plainTicked, open, archived, nested] = [nanoid(), nanoid(), nanoid(), nanoid(), nanoid()];
    const sub = { projectId: f.projectId, listId: f.todo, parentItemId: f.recurring };
    await db.insert(items).values([
      { ...sub, id: ticked, title: "Ticked", status: "DONE", priorStatus: "DOING", done: true },
      { ...sub, id: plainTicked, title: "Ticked without a Status", status: "DONE", done: true },
      { ...sub, id: open, title: "Open", status: "TODO" },
      { ...sub, id: archived, title: "Archived", status: "DONE", done: true, archivedAt: new Date() },
    ]);
    // Every level: the app nests one, but the rule doesn't depend on it.
    await db.insert(items).values({ ...sub, id: nested, parentItemId: open, title: "Nested", status: "DONE", priorStatus: "TODO", done: true });
    const all = [ticked, plainTicked, open, archived, nested];
    const before = await ticks(all);
    const first = await updateItem(f.recurring, { done: true, ifDue: "2026-09-12" }, {}, {}, f.userId);
    expect(first?.occurrence).toEqual({ from: "2026-09-12", next: "2026-09-19", count: 1, ended: false, unticked: expect.arrayContaining([ticked, plainTicked, nested]) });
    expect(first?.occurrence?.unticked).toHaveLength(3);
    expect(await ticks(all)).toEqual([
      { id: ticked, status: "DOING", priorStatus: null, done: false },
      { id: plainTicked, status: null, priorStatus: null, done: false },
      { id: open, status: "TODO", priorStatus: null, done: false },
      // Out of the checklist: left as it was.
      { id: archived, status: "DONE", priorStatus: null, done: true },
      { id: nested, status: "TODO", priorStatus: null, done: false },
    ]);
    // One Log entry for the completion, none per Subitem.
    expect((await db.select({ text: activity.text }).from(activity).where(eq(activity.projectId, f.projectId))).map((l) => l.text)).toEqual(["completed “Weekly check” — it repeats"]);
    // A retried completion of the same occurrence unticks nothing more.
    await updateItem(ticked, { done: true }, {}, {}, f.userId);
    expect((await updateItem(f.recurring, { done: true, ifDue: "2026-09-12" }, {}, {}, f.userId))?.occurrence).toBeNull();
    expect((await row(ticked)).done).toBe(true);
    await updateItem(ticked, { done: false }, {}, {}, f.userId);
    // The Undo: the due back and the same Subitems ticked as they were, in one request; other ids are skipped.
    await updateItem(f.recurring, { retickSubitems: [...first!.occurrence!.unticked!, f.plain] }, { dueDate: "2026-09-12", repeatCount: 0 }, {}, f.userId);
    expect(await ticks(all)).toEqual(before);
    expect(await row(f.recurring)).toMatchObject({ dueDate: "2026-09-12", repeatCount: 0, done: false });
    expect((await row(f.plain)).done).toBe(false);
  });

  it("stay ticked on the last occurrence, when the item is done", async () => {
    const f = await fixture();
    const ticked = nanoid();
    await db.update(items).set({ dueDate: "2026-09-19", repeatCount: 1 }).where(eq(items.id, f.recurring));
    await db.insert(items).values({ id: ticked, projectId: f.projectId, listId: f.todo, parentItemId: f.recurring, title: "Ticked", status: "DONE", priorStatus: "TODO", done: true });
    const last = await updateItem(f.recurring, { done: true, ifDue: "2026-09-19" }, {}, {}, f.userId);
    expect(last?.occurrence).toEqual({ from: "2026-09-19", next: null, count: 2, ended: true });
    expect(await row(ticked)).toMatchObject({ status: "DONE", priorStatus: "TODO", done: true });
  });
});

describe("checked items move to Done", () => {
  const place = async (id: string) => (({ listId, priorListId, status, done }) => ({ listId, priorListId, status, done }))(await row(id));
  const logOf = async (id: string) => (await db.select({ text: activity.text }).from(activity).where(eq(activity.itemId, id))).map((l) => l.text).sort();

  it("moves a checked item to the Done list in a linked project and back when unchecked", async () => {
    const f = await fixture();
    const sub = nanoid();
    await db.insert(items).values({ id: sub, projectId: f.projectId, listId: f.todo, parentItemId: f.plain, title: "Sub" });
    await updateItem(f.plain, { done: true }, {}, {}, f.userId);
    expect(await place(f.plain)).toEqual({ listId: f.doneList, priorListId: f.todo, status: "DONE", done: true });
    // Subitems follow their item's list.
    expect((await row(sub)).listId).toBe(f.doneList);
    await updateItem(f.plain, { done: false }, {}, {}, f.userId);
    expect(await place(f.plain)).toEqual({ listId: f.todo, priorListId: null, status: "DOING", done: false });
    expect((await row(sub)).listId).toBe(f.todo);
    expect(await logOf(f.plain)).toEqual(["completed “Plain” — moved from To-do to Done", "reopened “Plain” — moved back to To-do"]);
  });

  it("checks a subitem in place and never moves a Status edit", async () => {
    const f = await fixture();
    const sub = nanoid();
    await db.insert(items).values({ id: sub, projectId: f.projectId, listId: f.todo, parentItemId: f.plain, title: "Sub" });
    await updateItem(sub, { done: true }, {}, {}, f.userId);
    expect(await place(sub)).toMatchObject({ listId: f.todo, done: true });
    await updateItem(f.plain, { status: "DONE" }, {}, {}, f.userId);
    expect(await place(f.plain)).toMatchObject({ listId: f.todo, status: "DONE", done: true });
  });

  it("follows the Status follows List setting until it is set, and an explicit setting overrides it", async () => {
    const f = await fixture();
    await db.update(projects).set({ linkStatuses: false }).where(eq(projects.id, f.projectId));
    await updateItem(f.plain, { done: true }, {}, {}, f.userId);
    expect(await place(f.plain)).toMatchObject({ listId: f.todo, done: true });
    await updateItem(f.plain, { done: false }, {}, {}, f.userId);
    await db.update(projects).set({ checkedMove: true }).where(eq(projects.id, f.projectId));
    await updateItem(f.plain, { done: true }, {}, {}, f.userId);
    expect(await place(f.plain)).toMatchObject({ listId: f.doneList, done: true });
    await db.update(projects).set({ linkStatuses: true, checkedMove: false }).where(eq(projects.id, f.projectId));
    // Off: unchecking leaves it in Done.
    await updateItem(f.plain, { done: false }, {}, {}, f.userId);
    expect(await place(f.plain)).toMatchObject({ listId: f.doneList, done: false });
  });

  it("keeps a recurring item that rolls on, skips a hidden Done list, and forgets the way back after another move", async () => {
    const f = await fixture();
    await updateItem(f.recurring, { done: true, ifDue: "2026-09-12" }, {}, {}, f.userId);
    expect(await place(f.recurring)).toMatchObject({ listId: f.todo, done: false });
    await db.update(lists).set({ hidden: true }).where(eq(lists.id, f.doneList));
    await updateItem(f.plain, { done: true }, {}, {}, f.userId);
    expect(await place(f.plain)).toMatchObject({ listId: f.todo, done: true });
    await updateItem(f.plain, { done: false }, {}, {}, f.userId);
    await db.update(lists).set({ hidden: false }).where(eq(lists.id, f.doneList));
    await updateItem(f.plain, { done: true }, {}, {}, f.userId);
    await moveItem(f.plain, { listId: f.doneList, position: 0 }, f.userId);
    expect(await place(f.plain)).toMatchObject({ listId: f.doneList, priorListId: null });
    await updateItem(f.plain, { done: false }, {}, {}, f.userId);
    expect(await place(f.plain)).toMatchObject({ listId: f.doneList, done: false });
  });
});

describe("item dates on the server", () => {
  it("checks a one-field change against the dates the item keeps, and writes nothing when it fails", async () => {
    const f = await fixture();
    await updateItem(f.plain, {}, { startDate: "2026-09-10", dueDate: "2026-09-12", dueTime: "09:00" }, {}, f.userId);
    await expect(updateItem(f.plain, {}, { startDate: "2026-09-13" }, {}, f.userId)).rejects.toThrow(ApiFailure);
    await expect(updateItem(f.plain, {}, { dueDate: "2026-09-09" }, {}, f.userId)).rejects.toThrow("The start date must be on or before the due date");
    expect(await row(f.plain)).toMatchObject({ startDate: "2026-09-10", dueDate: "2026-09-12", dueTime: "09:00" });
    // A whole-range move (the calendar drag) changes both at once.
    await updateItem(f.plain, {}, { startDate: "2026-09-13", dueDate: "2026-09-15" }, {}, f.userId);
    // Clearing the due drops its time; the start alone is fine.
    await updateItem(f.plain, {}, { dueDate: null }, {}, f.userId);
    expect(await row(f.plain)).toMatchObject({ startDate: "2026-09-13", dueDate: null, dueTime: null });
  });

  it("leaves an item whose stored dates break the rules editable in its other fields", async () => {
    const f = await fixture();
    await db.update(items).set({ startDate: "2026-06-28", dueDate: "2020-01-10" }).where(eq(items.id, f.plain));
    await updateItem(f.plain, {}, { title: "Renamed" }, {}, f.userId);
    expect(await row(f.plain)).toMatchObject({ title: "Renamed" });
  });

  it("moves a recurring range's start with its due", async () => {
    const f = await fixture();
    await updateItem(f.recurring, {}, { startDate: "2026-09-10" }, {}, f.userId);
    await updateItem(f.recurring, { done: true, ifDue: "2026-09-12" }, {}, {}, f.userId);
    expect(await row(f.recurring)).toMatchObject({ startDate: "2026-09-17", dueDate: "2026-09-19" });
  });
});

describe("Canceled (a closed Status)", () => {
  it("closes an item from the Status, says so, never moves it, and reopens it to its Status", async () => {
    const f = await fixture();
    await updateItem(f.plain, { status: "CANCELED" }, {}, {}, f.userId);
    expect(await row(f.plain)).toMatchObject({ listId: f.todo, status: "CANCELED", priorStatus: "DOING", done: true });
    await updateItem(f.plain, { done: false }, {}, {}, f.userId);
    expect(await row(f.plain)).toMatchObject({ listId: f.todo, status: "DOING", priorStatus: null, done: false });
    const log = (await db.select({ text: activity.text }).from(activity).where(eq(activity.itemId, f.plain))).map((l) => l.text).sort();
    expect(log).toEqual(["canceled “Plain”", "reopened “Plain”"]);
  });

  it("Cancel Item moves the item to the Canceled List like a check moves it to Done, and Reopen sends it back", async () => {
    const f = await fixture();
    const canceled = nanoid();
    await db.insert(lists).values({ id: canceled, projectId: f.projectId, name: "Dropped", statusRole: "CANCELED", position: 2 });
    await updateItem(f.plain, { done: true, status: "CANCELED" }, {}, {}, f.userId);
    expect(await row(f.plain)).toMatchObject({ listId: canceled, priorListId: f.todo, status: "CANCELED", priorStatus: "DOING", done: true });
    await updateItem(f.plain, { done: false }, {}, {}, f.userId);
    expect(await row(f.plain)).toMatchObject({ listId: f.todo, priorListId: null, status: "DOING", done: false });
    // A recurring Item is canceled, not rolled on to its next date.
    await updateItem(f.recurring, { done: true, status: "CANCELED" }, {}, {}, f.userId);
    expect(await row(f.recurring)).toMatchObject({ listId: canceled, status: "CANCELED", dueDate: "2026-09-12", repeatCount: 0 });
    const log = (await db.select({ text: activity.text }).from(activity).where(eq(activity.itemId, f.plain))).map((l) => l.text).sort();
    expect(log).toEqual(["canceled “Plain” — moved from To-do to Dropped", "reopened “Plain” — moved back to To-do"]);
  });

  it("Cancel Item leaves the item in its List when the Project has no Canceled List", async () => {
    const f = await fixture();
    await updateItem(f.plain, { done: true, status: "CANCELED" }, {}, {}, f.userId);
    expect(await row(f.plain)).toMatchObject({ listId: f.todo, status: "CANCELED", done: true });
  });

  it("cancels an item moved into a Canceled list, and a Review list leaves it open", async () => {
    const f = await fixture();
    const canceled = nanoid(), review = nanoid();
    await db.insert(lists).values([
      { id: review, projectId: f.projectId, name: "Review", statusRole: "REVIEW", position: 2 },
      { id: canceled, projectId: f.projectId, name: "Canceled", statusRole: "CANCELED", position: 3 },
    ]);
    const moved = await moveItem(f.plain, { listId: review, position: 0 }, f.userId);
    expect(moved?.changed.status).toEqual({ from: "DOING", to: "REVIEW" });
    expect(await row(f.plain)).toMatchObject({ status: "REVIEW", done: false });
    await moveItem(f.plain, { listId: canceled, position: 0 }, f.userId);
    expect(await row(f.plain)).toMatchObject({ status: "CANCELED", priorStatus: "REVIEW", done: true });
    // Applying the role to a list's items closes them the same way
    await db.insert(items).values({ id: nanoid(), projectId: f.projectId, listId: review, title: "Open", status: "TODO" });
    const { rewritten } = (await updateList(review, { statusRole: "CANCELED", applyToExisting: true }))!;
    expect(rewritten).toBe(1);
    expect((await db.select().from(items).where(eq(items.listId, review))).map((r) => [r.status, r.priorStatus, r.done])).toEqual([["CANCELED", "TODO", true]]);
  });
});
