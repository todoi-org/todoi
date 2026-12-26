// Guest workspaces nobody came back to are removed with everything in them; recent guests, guests whose
// project someone else works in, and accounts are kept.
import { eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { call, cookiesFrom, signUp } from "../../../tests/integration/accounts";
import { overlapping } from "../../../tests/integration/overlap";
import { inboxFor } from "../auth";
import { db } from "../db";
import { groups, items, lists, members, projects, sessions, users } from "../db/schema";
import { purgeIdleGuests, transferGuestWorkspace } from "./guests";

const DAY = 86_400_000;

async function guest(): Promise<string> {
  const res = await call("/api/auth/sign-in/anonymous", { json: {} });
  expect(res.ok).toBe(true);
  const me = await call("/api/me", { cookie: cookiesFrom(res) });
  return ((await me.json()) as { id: string }).id;
}

/** As if the guest was last here `days` ago */
async function idleFor(userId: string, days: number) {
  const then = new Date(Date.now() - days * DAY);
  await db.update(users).set({ createdAt: then }).where(eq(users.id, userId));
  await db.update(sessions).set({ updatedAt: then }).where(eq(sessions.userId, userId));
}

describe("the welcome's first Project", () => {
  async function visitor() {
    const cookie = cookiesFrom(await call("/api/auth/sign-in/anonymous", { json: {} }));
    const { id } = (await (await call("/api/me", { cookie })).json()) as { id: string };
    const [starter] = await db.select({ id: projects.id }).from(projects).innerJoin(groups, eq(groups.id, projects.groupId)).where(eq(groups.ownerId, id));
    return { id, cookie, starter: starter!.id };
  }
  const shape = (cookie: string, projectId: string, templateId = "intake") => call("/api/me/first-project", { cookie, json: { projectId, templateId } });
  const listsOf = async (projectId: string) => (await db.select({ name: lists.name, statusRole: lists.statusRole, position: lists.position }).from(lists).where(eq(lists.projectId, projectId))).sort((a, b) => a.position - b.position).map(({ name, statusRole }) => [name, statusRole]);

  it("gives the untouched starter the picked template, its List kept, once", async () => {
    const person = await visitor();
    const [before] = await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, person.starter));
    expect((await shape(person.cookie, person.starter)).status).toBe(204);
    const [project] = await db.select().from(projects).where(eq(projects.id, person.starter));
    expect(project).toMatchObject({ name: "Project", defaultView: "board" });
    const kanban = [["New", "NEW"], ["To-do", "TODO"], ["Doing", "DOING"], ["Review", "REVIEW"], ["Done", "DONE"], ["Backlog", "BACKLOG"]];
    expect(await listsOf(person.starter)).toEqual(kanban);
    expect(await db.$count(lists, eq(lists.id, before!.id))).toBe(1);
    // It is the person's Project now: a second pick changes nothing
    expect((await shape(person.cookie, person.starter, "simple")).status).toBe(409);
    expect(await listsOf(person.starter)).toEqual(kanban);
  });

  it("leaves a starter that has Items, or someone else's, as it is", async () => {
    const [person, other] = [await visitor(), await visitor()];
    const [list] = await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, person.starter));
    await db.insert(items).values({ id: nanoid(), projectId: person.starter, listId: list!.id, title: "Already working", position: 0 });
    expect((await shape(person.cookie, person.starter)).status).toBe(409);
    expect((await shape(other.cookie, person.starter)).status).toBe(409);
    expect(await listsOf(person.starter)).toEqual([["To do", "TODO"]]);
    expect((await db.select({ name: projects.name }).from(projects).where(eq(projects.id, person.starter)))[0]!.name).toBe("Project");
  });
});

describe("purging idle guest workspaces", () => {
  it("removes guests unseen for 8 days with their workspace, and keeps the rest", async () => {
    const [idle, recent, shared] = [await guest(), await guest(), await guest()];
    const account = await signUp("Account");
    await idleFor(idle, 9);
    await idleFor(recent, 7);
    await idleFor(shared, 31);
    await idleFor(account.id, 31);
    // Someone else works in the shared guest's project: deleting it would take their work too.
    const [sharedProject] = await db.select({ id: projects.id }).from(projects).innerJoin(groups, eq(groups.id, projects.groupId)).where(eq(groups.ownerId, shared));
    await db.insert(members).values({ projectId: sharedProject!.id, userId: account.id, role: "editor" });

    const ownedProjects = async (userId: string) => (await db.select({ id: projects.id }).from(projects).innerJoin(groups, eq(groups.id, projects.groupId)).where(eq(groups.ownerId, userId))).length;
    expect(await ownedProjects(idle)).toBe(1);

    expect(await purgeIdleGuests()).toEqual({ removed: 1, kept: 1 });
    expect(await db.$count(users, eq(users.id, idle))).toBe(0);
    expect(await ownedProjects(idle)).toBe(0);
    for (const kept of [recent, shared, account.id]) expect(await db.$count(users, eq(users.id, kept))).toBe(1);
  });
});

describe("a guest's workspace when they log in or sign up", () => {
  const named = async (userId: string) =>
    (await db.select({ id: projects.id, name: projects.name }).from(projects).innerJoin(members, eq(members.projectId, projects.id)).where(eq(members.userId, userId))).map((p) => p.name).sort();
  const starterOf = async (guestId: string) => (await db.select({ id: projects.id }).from(projects).innerJoin(groups, eq(groups.id, projects.groupId)).where(eq(groups.ownerId, guestId)))[0]!.id;
  const accountWithWork = async () => {
    const account = await signUp("Worker");
    const groupId = nanoid();
    expect((await call("/api/groups", { cookie: account.cookie, json: { id: groupId, name: "Mine", keyPrefix: "MN" } })).status).toBe(201);
    expect((await call("/api/projects", { cookie: account.cookie, json: { id: nanoid(), groupId, name: "Real work" } })).status).toBe(201);
    return account;
  };

  it("leaves the untouched starter behind when logging in to an account that already works in a Project", async () => {
    const account = await accountWithWork();
    const [first, second] = [await guest(), await guest()];
    await transferGuestWorkspace(first, account.id);
    await transferGuestWorkspace(second, account.id);
    expect(await named(account.id)).toEqual(["Real work"]);
    expect(await db.select().from(groups).where(inArray(groups.ownerId, [first, second]))).toEqual([]);
  });

  it("also leaves behind an untouched starter from before the rename (\"New project\")", async () => {
    const account = await accountWithWork();
    const visitor = await guest();
    await db.update(projects).set({ name: "New project" }).where(eq(projects.id, await starterOf(visitor)));
    await transferGuestWorkspace(visitor, account.id);
    expect(await named(account.id)).toEqual(["Real work"]);
  });

  it("brings a starter the guest worked in along", async () => {
    const account = await accountWithWork();
    const visitor = await guest();
    const starter = await starterOf(visitor);
    const [list] = await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, starter));
    await db.insert(items).values({ id: nanoid(), projectId: starter, listId: list!.id, title: "Written as a guest", position: 0 });
    await transferGuestWorkspace(visitor, account.id);
    expect(await named(account.id)).toEqual(["Project", "Real work"]);
  });

  // A save the guest's page is still sending while they log in holds a List and then asks for the Project and for
  // the guest (the Item's creator). The transfer held the guest and the Project first, so the two deadlocked; and it
  // had already found the starter untouched, so the Item would have gone with it.
  it("keeps a starter the guest is still writing into, and its Item, instead of deadlocking with the save", async () => {
    const account = await accountWithWork();
    const visitor = await guest();
    const starter = await starterOf(visitor);
    const [list] = await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, starter));
    const added = nanoid();
    await overlapping(async (tx, overlap) => {
      await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, list!.id)).for("update");
      await overlap();
      await tx.insert(items).values({ id: added, projectId: starter, listId: list!.id, title: "Written while logging in", position: 0, createdBy: visitor });
    }, () => transferGuestWorkspace(visitor, account.id));
    expect(await named(account.id)).toEqual(["Project", "Real work"]);
    expect((await db.select({ createdBy: items.createdBy }).from(items).where(eq(items.id, added)))[0]?.createdBy).toBe(account.id);
  });

  // Capturing to the Inbox takes the Inbox, then the Items it moves down; the merge moved the guest's Inbox Items and
  // then deleted that Inbox.
  it("merges the Inboxes without deadlocking with an Item being added at the top of the guest's", async () => {
    const account = await signUp("Has an Inbox");
    const visitor = await guest();
    const [accountInbox, guestInbox] = [await inboxFor(account.id), await inboxFor(visitor)];
    const first = nanoid(), added = nanoid();
    await db.insert(items).values({ id: first, projectId: null, listId: guestInbox, title: "Captured as a guest", position: 0, createdBy: visitor });
    await overlapping(async (tx, overlap) => {
      await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, guestInbox)).for("update");
      await overlap();
      await tx.update(items).set({ position: 1 }).where(eq(items.id, first));
      await tx.insert(items).values({ id: added, projectId: null, listId: guestInbox, title: "Captured while logging in", position: 0, createdBy: visitor });
    }, () => transferGuestWorkspace(visitor, account.id));
    expect(await db.select().from(lists).where(eq(lists.id, guestInbox))).toEqual([]);
    expect((await db.select({ id: items.id }).from(items).where(eq(items.listId, accountInbox))).map((r) => r.id).sort()).toEqual([first, added].sort());
  });

  it("keeps the starter when the account has nothing yet (signing up)", async () => {
    const account = await signUp("Newcomer");
    const visitor = await guest();
    await transferGuestWorkspace(visitor, account.id);
    expect(await named(account.id)).toContain("Project");
  });

  // The look is the account's; a guest's comes along unless the account has its own.
  it("brings the guest's look along to an account without one, and leaves an account's own look alone", async () => {
    const appearanceOf = async (userId: string) => (await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, userId)))[0]!.prefs.appearance ?? null;
    const butter = { theme: "rounded", mode: "light", slots: { "rounded-light": { background: "#f6d653" } } };
    const [newcomer, regular] = [await signUp("Newcomer"), await signUp("Regular")];
    await db.update(users).set({ prefs: { timeFormat: "12h", appearance: { theme: "minimal", mode: "dark" } } }).where(eq(users.id, regular.id));
    for (const account of [newcomer, regular]) {
      const visitor = await guest();
      await db.update(users).set({ prefs: { appearance: butter } }).where(eq(users.id, visitor));
      await transferGuestWorkspace(visitor, account.id);
    }
    expect(await appearanceOf(newcomer.id)).toEqual(butter);
    expect(await appearanceOf(regular.id)).toEqual({ theme: "minimal", mode: "dark" });
    expect((await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, regular.id)))[0]!.prefs.timeFormat).toBe("12h");
    // A guest without a look changes nothing.
    const plain = await signUp("Plain");
    await transferGuestWorkspace(await guest(), plain.id);
    expect(await appearanceOf(plain.id)).toBeNull();
  });
});
