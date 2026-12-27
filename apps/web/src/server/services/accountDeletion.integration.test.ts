import { and, eq, inArray, or } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { call, confirmIt, cookiesFrom, emailsTo, type Person, signIn, signUp } from "../../../tests/integration/accounts";
import { overlapping } from "../../../tests/integration/overlap";
import type { ItemCreator } from "../../shared/creator";
import { db } from "../db";
import { accounts, activity, apiTokens, attachments, commentReactions, comments, groups, inviteEmails, invites, itemAssignees, items, itemWatchers, labels, lists, members, operationReceipts, passkeys, projects, savedViews, sessions, users, verifications } from "../db/schema";
import { inboxFor } from "../auth";
import { deleteAccount } from "./accountDeletion";
import { storeAttachments } from "./attachments";
import { setAvatar } from "./avatars";
import { openUpload } from "./uploads";

/** A group and a Project owned by `owner`, with one list and `members` as editors. */
async function project(owner: Person, name: string, others: Person[] = []) {
  const groupId = nanoid(), projectId = nanoid(), listId = nanoid();
  await db.insert(groups).values({ id: groupId, name: `${name} group`, keyPrefix: "T", ownerId: owner.id });
  await db.insert(projects).values({ id: projectId, groupId, name });
  await db.insert(members).values([{ projectId, userId: owner.id, role: "owner" }, ...others.map((p) => ({ projectId, userId: p.id, role: "editor" as const }))]);
  await db.insert(lists).values({ id: listId, projectId, name: "To do" });
  return { groupId, projectId, listId };
}
async function item(where: { projectId: string | null; listId: string }, by: Person, title: string, parentItemId?: string) {
  const id = nanoid();
  await db.insert(items).values({ id, projectId: where.projectId, listId: where.listId, title, createdBy: by.id, parentItemId });
  return { id, projectId: where.projectId, title };
}
const file = (name: string) => new File([new Uint8Array(32).fill(66)], name, { type: "text/plain" });
const deletion = (p: Person) => call("/api/me/deletion", { cookie: p.cookie });
const remove = (p: Person, email = p.email) => call("/api/me/deletion", { cookie: p.cookie, json: { email } });

describe("deleting an account", () => {
  it("lists what goes and refuses while a Project it owns has other members or its group holds someone else's project", async () => {
    const robin = await signUp("Robin"), sam = await signUp("Sam");
    await confirmIt(robin.cookie);
    const solo = await project(robin, "Solo");
    await item(solo, robin, "One");
    const shared = await project(robin, "Website", [sam]);
    const samsOwn = await project(sam, "Dealers");
    // Sam's project filed in Robin's group.
    await db.update(projects).set({ groupId: solo.groupId }).where(eq(projects.id, samsOwn.projectId));
    const review = (await (await deletion(robin)).json()) as { projects: Array<{ name: string; items: number }>; groups: Array<{ name: string; projects: number }>; memberOf: number; blockers: string[] };
    expect(review.projects).toEqual([expect.objectContaining({ name: "Solo", items: 1 })]);
    expect(review.groups.map((g) => [g.name, g.projects]).sort()).toEqual([["Solo group", 2], ["Website group", 1]]);
    expect(review.blockers).toEqual(["Transfer or delete “Website” first", "Ask Sam to move “Dealers” out of your group “Solo group” first"]);
    const refused = await remove(robin);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: "Transfer or delete “Website” first" });
    expect(await db.select({ id: users.id }).from(users).where(eq(users.id, robin.id))).toHaveLength(1);
    expect(await db.select({ id: projects.id }).from(projects).where(eq(projects.id, shared.projectId))).toHaveLength(1);
  });

  it("asks for the account email and sudo mode, never an API token", async () => {
    const robin = await signUp("Robin");
    expect(await (await remove(robin, "someone@example.test")).json()).toMatchObject({ fields: { email: "Type your account email exactly" } });
    // A log-in alone isn't sudo mode: confirm it's you first (services/sudo.ts).
    const stale = await remove(robin);
    expect(stale.status).toBe(403);
    expect(await stale.json()).toMatchObject({ fields: { sudo: "SUDO_REQUIRED" } });
    const token = (await (await call("/api/me/tokens", { cookie: robin.cookie, json: { name: "CI", access: "write" } })).json()) as { secret: string };
    expect((await call("/api/me/deletion", { headers: { authorization: `Bearer ${token.secret}` }, json: { email: robin.email } })).status).toBe(401);
    expect(await db.select({ id: users.id }).from(users).where(eq(users.id, robin.id))).toHaveLength(1);
  });

  it("removes everything only the account owns, files included, and keeps other people's data with its name on it", async () => {
    const robin = await signUp("Robin Ito"), sam = await signUp("Sam Vale");
    await confirmIt(robin.cookie);
    // Robin's own project: items, a subitem, a comment, a label, a saved view, an invite, attachments.
    const own = await project(robin, "Solo");
    const ownItem = await item(own, robin, "Draft");
    await item(own, robin, "Step", ownItem.id);
    await db.insert(comments).values({ id: nanoid(), itemId: ownItem.id, authorId: robin.id, body: "note to self" });
    await db.insert(labels).values({ id: nanoid(), projectId: own.projectId, name: "Mine", color: "blue" });
    await db.insert(savedViews).values({ id: nanoid(), projectId: own.projectId, ownerId: robin.id, name: "Mine", definition: {} });
    await db.insert(invites).values({ id: nanoid(), code: nanoid(12), projectId: own.projectId, email: "x@example.test", invitedBy: robin.id, expiresAt: new Date(Date.now() + 86400_000) });
    const [ownFile] = await storeAttachments(ownItem, [file("own.txt")], { userId: robin.id });
    // Robin's Inbox, with a file.
    const inbox = await inboxFor(robin.id);
    const inboxItem = await item({ projectId: null, listId: inbox }, robin, "Inbox thought");
    const [inboxFile] = await storeAttachments(inboxItem, [file("inbox.txt")], { userId: robin.id });
    // Sam's project where Robin works: Robin comments, reacts, uploads, is assigned and watches; Sam comments too.
    const sams = await project(sam, "Dealers", [robin]);
    const samsItem = await item(sams, sam, "Price list");
    const robinItem = await item(sams, robin, "Robin's item in Sam's project");
    const robinComment = nanoid(), samComment = nanoid();
    await db.insert(comments).values([{ id: robinComment, itemId: samsItem.id, authorId: robin.id, body: "Looks good" }, { id: samComment, itemId: samsItem.id, authorId: sam.id, body: "Thanks" }]);
    await db.insert(commentReactions).values({ commentId: samComment, userId: robin.id, emoji: "👍" });
    await db.insert(itemAssignees).values([{ itemId: samsItem.id, userId: robin.id }, { itemId: samsItem.id, userId: sam.id }]);
    await db.insert(itemWatchers).values({ itemId: samsItem.id, userId: robin.id });
    await db.insert(savedViews).values({ id: nanoid(), projectId: sams.projectId, ownerId: robin.id, name: "Robin's view", definition: {}, shared: true });
    const [robinUpload] = await storeAttachments(samsItem, [file("for-sam.txt")], { userId: robin.id });
    const avatar = await setAvatar(robin.id, new File([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(24).fill(0)])], "a.png", { type: "image/png" }));
    const avatarKey = avatar.image!.split("/").pop()!;
    await call("/api/me/tokens", { cookie: robin.cookie, json: { name: "CI" } });
    await db.insert(passkeys).values({ id: nanoid(), name: "Laptop", userId: robin.id, publicKey: "pk", credentialID: nanoid(), counter: 0, deviceType: "singleDevice", backedUp: false });
    await call("/api/me/email-change", { cookie: robin.cookie, json: { email: `${nanoid(8).toLowerCase()}@example.test` } });
    await call("/api/auth/request-password-reset", { json: { email: robin.email, redirectTo: "/reset" } });
    // Two wrong passwords at the confirm step (services/sudo.ts) are on the count.
    await db.insert(verifications).values({ id: nanoid(), identifier: `sudo-tries:${robin.id}`, value: "2", expiresAt: new Date(Date.now() + 600_000) });
    expect((await emailsTo(robin.email)).map((m) => m.subject)).toContain("Reset your Todoi password");
    for (const key of [ownFile!.storageKey, inboxFile!.storageKey, robinUpload!.storageKey, avatarKey]) expect(await openUpload(key)).not.toBeNull();
    // The record of an invite email Robin sent (services/inviteEmails.ts): it outlives them, without their name, until the sweep
    const invitedRow = nanoid();
    await db.insert(inviteEmails).values({ id: invitedRow, inviterId: robin.id, address: `${nanoid(8).toLowerCase()}@example.test` });

    const res = await remove(robin, robin.email.toUpperCase());
    expect(res.status).toBe(204);

    // Gone: the solo project with everything in it, the groups, the Inbox, files and every way back in.
    expect(await db.select().from(projects).where(eq(projects.id, own.projectId))).toEqual([]);
    expect(await db.select().from(items).where(or(eq(items.projectId, own.projectId), eq(items.listId, inbox)))).toEqual([]);
    expect(await db.select().from(lists).where(or(eq(lists.projectId, own.projectId), eq(lists.userId, robin.id)))).toEqual([]);
    expect(await db.select().from(groups).where(eq(groups.ownerId, robin.id))).toEqual([]);
    expect(await db.select().from(labels).where(eq(labels.projectId, own.projectId))).toEqual([]);
    expect(await db.select().from(invites).where(eq(invites.projectId, own.projectId))).toEqual([]);
    expect(await db.select().from(attachments).where(inArray(attachments.id, [ownFile!.id, inboxFile!.id]))).toEqual([]);
    for (const key of [ownFile!.storageKey, inboxFile!.storageKey, avatarKey]) expect(await openUpload(key)).toBeNull();
    for (const table of [sessions, accounts, apiTokens, passkeys]) expect(await db.select().from(table).where(eq(table.userId, robin.id))).toEqual([]);
    expect(await db.select().from(operationReceipts).where(eq(operationReceipts.actorId, robin.id))).toEqual([]);
    expect(await db.select().from(verifications).where(or(inArray(verifications.identifier, [`email-change:${robin.id}`, `sudo-tries:${robin.id}`]), eq(verifications.value, robin.id)))).toEqual([]);
    expect(await db.select().from(members).where(eq(members.userId, robin.id))).toEqual([]);
    expect(await db.select().from(itemAssignees).where(eq(itemAssignees.userId, robin.id))).toEqual([]);
    expect(await db.select().from(itemWatchers).where(eq(itemWatchers.userId, robin.id))).toEqual([]);
    expect(await db.select().from(savedViews).where(eq(savedViews.ownerId, robin.id))).toEqual([]);
    expect(await db.select({ inviterId: inviteEmails.inviterId }).from(inviteEmails).where(eq(inviteEmails.id, invitedRow))).toEqual([{ inviterId: null }]);

    // Kept: Sam's project and items, both comments, the reaction, Robin's upload and item there, under Robin's name.
    expect(await db.select({ id: projects.id }).from(projects).where(eq(projects.id, sams.projectId))).toHaveLength(1);
    expect((await db.select({ id: items.id }).from(items).where(eq(items.projectId, sams.projectId))).map((r) => r.id).sort()).toEqual([samsItem.id, robinItem.id].sort());
    expect((await db.select({ id: comments.id }).from(comments).where(eq(comments.itemId, samsItem.id))).map((r) => r.id).sort()).toEqual([robinComment, samComment].sort());
    expect(await db.select().from(commentReactions).where(eq(commentReactions.commentId, samComment))).toHaveLength(1);
    expect(await db.select().from(itemAssignees).where(eq(itemAssignees.itemId, samsItem.id))).toEqual([{ itemId: samsItem.id, userId: sam.id }]);
    expect(await openUpload(robinUpload!.storageKey)).not.toBeNull();
    const [plate] = await db.select().from(users).where(eq(users.id, robin.id));
    expect(plate).toMatchObject({ name: "Robin Ito", email: `${robin.id}@deleted.invalid`, image: null, nickname: null, emailVerified: false });
    expect((await db.select({ text: activity.text }).from(activity).where(and(eq(activity.projectId, sams.projectId), eq(activity.type, "member")))).map((a) => a.text)).toContain("removed Robin Ito, whose account was deleted");

    // Signed out here, and the old session (even its 60-second cookie cache) opens nothing; the address is free again.
    expect(cookiesFrom(res, robin.cookie)).not.toMatch(/session_token=/);
    expect((await call("/api/me", { cookie: robin.cookie })).status).toBe(401);
    expect((await call("/api/me", { cookie: cookiesFrom(res, robin.cookie) })).status).toBe(401);
    await expect(signIn(robin.email)).rejects.toThrow();
    const again = await signUp("Robin again", robin.email);
    expect(again.id).not.toBe(robin.id);
  });

  // A change the account itself is still writing (another tab, a token, a sync) holds a List or an Item and then asks
  // for the Project and for the account (the Item's creator, the Log entry's actor). The deletion held the account
  // and the Projects first and reached the Lists and Items after, so the two deadlocked.
  it("waits for a change still being written into one of its Projects", async () => {
    const leaving = await signUp("Mid save");
    const p = await project(leaving, "Solo");
    const added = nanoid();
    const result = await overlapping(async (tx, overlap) => {
      await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, p.listId)).for("update");
      await overlap();
      await tx.insert(items).values({ id: added, projectId: p.projectId, listId: p.listId, title: "Added meanwhile", createdBy: leaving.id });
    }, () => deleteAccount(leaving.id));
    expect(result).toEqual({ removed: true });
    expect(await db.select().from(items).where(eq(items.id, added))).toEqual([]);
  });
  it("waits for an edit of one of its Items, and for an Item being added at the top of its Inbox", async () => {
    const editing = await signUp("Mid edit");
    const p = await project(editing, "Solo");
    const edited = await item(p, editing, "Being edited");
    expect(await overlapping(async (tx, overlap) => {
      await tx.select({ id: items.id }).from(items).where(eq(items.id, edited.id)).for("update");
      await overlap();
      await tx.insert(activity).values({ id: nanoid(), projectId: p.projectId, itemId: edited.id, actorId: editing.id, type: "item", text: "Edited meanwhile" });
    }, () => deleteAccount(editing.id))).toEqual({ removed: true });

    const capturing = await signUp("Mid capture");
    const inbox = { id: await inboxFor(capturing.id) };
    const first = await item({ projectId: null, listId: inbox.id }, capturing, "Already there");
    expect(await overlapping(async (tx, overlap) => {
      await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, inbox.id)).for("update");
      await overlap();
      await tx.update(items).set({ position: 1 }).where(eq(items.id, first.id));
      await tx.insert(items).values({ id: nanoid(), projectId: null, listId: inbox.id, title: "Captured meanwhile", createdBy: capturing.id });
    }, () => deleteAccount(capturing.id))).toEqual({ removed: true });
    expect(await db.select().from(lists).where(eq(lists.id, inbox.id))).toEqual([]);
  });

  it("removes the account row itself when nothing else names it", async () => {
    const robin = await signUp("Robin");
    await confirmIt(robin.cookie);
    await project(robin, "Solo");
    expect((await remove(robin)).status).toBe(204);
    expect(await db.select().from(users).where(eq(users.id, robin.id))).toEqual([]);
    expect((await call("/api/me", { cookie: robin.cookie })).status).toBe(401);
  });

  it("keeps the name where an Item's creator alone says it: the person, who answers for the agent, and who corrected it", async () => {
    const sam = await signUp("Sam");
    const where = await project(sam, "Credits");
    const names: Array<(id: string) => ItemCreator> = [
      (userId) => ({ userId }),
      (userId) => ({ agent: "Scout", for: [{ agent: "Hermes" }, { userId }] }),
      (by) => ({ agent: "Scout", edit: { by, at: "2026-12-26T09:00:00.000Z" } }),
    ];
    for (const creator of names) {
      const robin = await signUp("Robin");
      await confirmIt(robin.cookie);
      const { id } = await item(where, sam, "Investigate the billing issue");
      await db.update(items).set({ creator: creator(robin.id) }).where(eq(items.id, id));
      expect((await remove(robin)).status).toBe(204);
      expect(await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, robin.id))).toEqual([{ name: "Robin", email: expect.not.stringContaining(robin.email) }]);
      const { creation } = (await (await call(`/api/items/${id}/details`, { cookie: sam.cookie })).json()) as { creation: { people: Array<{ id: string; name: string }> } };
      expect(creation.people).toContainEqual(expect.objectContaining({ id: robin.id, name: "Robin" }));
    }
  });
});
