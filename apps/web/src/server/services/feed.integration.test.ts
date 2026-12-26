import { eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import type { Viewer } from "../auth";
import { db } from "../db";
import { feedCommits, groups, invites, itemLabels, items, labels, lists, members, projects, users } from "../db/schema";
import { feedSince } from "./feed";

async function fixture() {
  const [owner, member, outsider] = [nanoid(), nanoid(), nanoid()];
  const group = nanoid(), project = nanoid(), list = nanoid(), item = nanoid(), other = nanoid(), label = nanoid();
  await db.insert(users).values([owner, member, outsider].map((id) => ({ id, name: id, email: `${id}@example.test` })));
  const inboxes = [owner, member, outsider].map((userId) => ({ id: nanoid(), kind: "inbox" as const, userId, name: "Inbox" }));
  await db.insert(groups).values({ id: group, name: "Feed", keyPrefix: "FEED", ownerId: owner });
  await db.insert(projects).values({ id: project, groupId: group, name: "Feed" });
  await db.insert(lists).values([{ id: list, projectId: project, name: "To do" }, ...inboxes]);
  await db.insert(members).values([{ projectId: project, userId: owner, role: "owner" }, { projectId: project, userId: member, role: "editor" }]);
  await db.insert(items).values([{ id: item, projectId: project, listId: list, title: "First", createdBy: owner }, { id: other, projectId: project, listId: list, title: "Second", createdBy: owner }]);
  await db.insert(labels).values({ id: label, projectId: project, name: "Urgent", color: "red" });
  const viewer = (userId: string, i: number): Viewer => ({ userId, inboxListId: inboxes[i]!.id, name: userId, email: `${userId}@example.test`, isAnonymous: false });
  return { project, list, item, other, label, owner: viewer(owner, 0), member: viewer(member, 1), outsider: viewer(outsider, 2) };
}

/** Where a device would start: the feed's current cursor. */
const start = async (viewer: Viewer) => (await feedSince(viewer, undefined)).cursor;

describe("change feed", () => {
  it("returns what changed after the cursor, items with their labels, and moves the cursor on", async () => {
    const f = await fixture();
    const from = await start(f.member);
    await db.update(items).set({ title: "Renamed" }).where(eq(items.id, f.item));
    await db.insert(itemLabels).values({ itemId: f.other, labelId: f.label });
    const page = await feedSince(f.member, from);
    expect(page.cursor).toBeGreaterThan(from);
    expect(page.items.find((i) => i.id === f.item)?.title).toBe("Renamed");
    // A label on an item changes the item.
    expect(page.items.find((i) => i.id === f.other)?.labelIds).toEqual([f.label]);
    expect(page.reset).toBeUndefined();
    // Nothing new since.
    expect((await feedSince(f.member, page.cursor)).items).toEqual([]);
  });

  it("shows nothing of a Project to someone outside it", async () => {
    const f = await fixture();
    const from = await start(f.outsider);
    await db.update(items).set({ title: "Private" }).where(eq(items.id, f.item));
    const page = await feedSince(f.outsider, from);
    expect(page.items.filter((i) => i.projectId === f.project)).toEqual([]);
  });

  it("reports deletions, and a removed membership as a lost project", async () => {
    const f = await fixture();
    const from = await start(f.member);
    await db.delete(items).where(eq(items.id, f.other));
    const deleted = await feedSince(f.member, from);
    expect(deleted.deleted).toContainEqual({ kind: "items", id: f.other, projectId: f.project });
    await db.delete(members).where(eq(members.userId, f.member.userId));
    const removed = await feedSince(f.member, deleted.cursor);
    expect(removed.lost).toEqual([f.project]);
    // The owner keeps the project, and the removal changed it (its members).
    expect((await feedSince(f.owner, deleted.cursor)).projects).toContain(f.project);
  });

  it("reports a Project whose members or invites changed", async () => {
    const f = await fixture();
    const from = await start(f.owner);
    await db.update(members).set({ role: "viewer" }).where(eq(members.userId, f.member.userId));
    const role = await feedSince(f.owner, from);
    expect(role.projects).toEqual([f.project]);
    await db.insert(invites).values({ id: nanoid(), code: nanoid(), projectId: f.project, role: "editor", invitedBy: f.owner.userId, expiresAt: new Date(Date.now() + 86_400_000) });
    expect((await feedSince(f.owner, role.cursor)).projects).toEqual([f.project]);
  });

  it("never skips a transaction that commits after a later one was read", async () => {
    const f = await fixture();
    const from = await start(f.member);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let written!: () => void;
    const wrote = new Promise<void>((resolve) => (written = resolve));
    // A slow transaction writes first and commits last.
    const slow = db.transaction(async (tx) => {
      await tx.update(items).set({ title: "Slow" }).where(eq(items.id, f.item));
      written();
      await held;
    });
    await wrote;
    await db.update(items).set({ title: "Fast" }).where(eq(items.id, f.other));
    const first = await feedSince(f.member, from);
    expect(first.items.map((i) => i.title)).toEqual(["Fast"]);
    release();
    await slow;
    const second = await feedSince(f.member, first.cursor);
    expect(second.items.map((i) => i.title)).toEqual(["Slow"]);
  });

  it("asks for a fresh download without a cursor, or with one the feed no longer covers", async () => {
    const f = await fixture();
    const now = await feedSince(f.member, undefined);
    expect(now.reset).toBe(true);
    expect(now.items).toEqual([]);
    expect((await feedSince(f.member, now.cursor + 1_000_000)).reset).toBe(true);
    await db.update(items).set({ title: "Later" }).where(eq(items.id, f.item));
    const [oldest] = await db.select({ seq: sql<number>`min(${feedCommits.seq})` }).from(feedCommits);
    await db.delete(feedCommits).where(eq(feedCommits.seq, Number(oldest!.seq)));
    expect((await feedSince(f.member, Number(oldest!.seq) - 1)).reset).toBe(true);
  });
});
