// Export everything and restore it: every field comes back in a fresh copy for the account restoring,
// other people's work keeps its attribution in text, files come back byte for byte, and a bad upload
// is refused before anything is written.
import { and, eq, inArray } from "drizzle-orm";
import { strToU8, unzipSync, zipSync } from "fflate";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { ARCHIVE_MANIFEST } from "../../shared/archive";
import { MB } from "../../shared/uploads";
import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { app } from "../app";
import { inboxFor } from "../auth";
import { db } from "../db";
import { activity, attachments, commentReactions, comments, groups, itemAssignees, itemLabels, itemRelations, items, itemWatchers, labels, lists, members, projects, savedViews, trashedLists } from "../db/schema";
import { storeAttachments, usedBytes } from "./attachments";
import { SVG_RESERVED_BYTES, thumbnailsSettled } from "./thumbnails";
import { readUpload, thumbKeyOf, viewKeyOf } from "./uploads";

let robin: Person, sam: Person;
const ids = { group: nanoid(), project: nanoid(), todo: nanoid(), done: nanoid(), label: nanoid(), parent: nanoid(), sub: nanoid(), archived: nanoid(), trashed: nanoid(), inboxItem: nanoid(), c1: nanoid(), c2: nanoid(), gone: nanoid() };

beforeAll(async () => {
  [robin, sam] = await Promise.all([signUp("Robin Ito"), signUp("Sam Vale")]);
  const old = new Date("2026-09-01T10:00:00Z");
  await db.insert(groups).values({ id: ids.group, name: "Helicopters", icon: "plane", keyPrefix: "HE", ownerId: robin.id, nextItemNumber: 5 });
  await db.insert(projects).values({ id: ids.project, groupId: ids.group, name: "Website", color: "blue", background: "amber", description: "The new site", visibility: "shared", defaultView: "board", linkStatuses: false, createdAt: old });
  await db.insert(members).values([{ projectId: ids.project, userId: robin.id, role: "owner" }, { projectId: ids.project, userId: sam.id, role: "editor" }]);
  await db.insert(lists).values([{ id: ids.todo, projectId: ids.project, name: "To-do", statusRole: "TODO", position: 0 }, { id: ids.done, projectId: ids.project, name: "Done", statusRole: "DONE", position: 1, hidden: true }]);
  await db.insert(labels).values({ id: ids.label, projectId: ids.project, name: "design", color: "pink" });
  await db.insert(items).values([
    { id: ids.parent, projectId: ids.project, listId: ids.todo, keyNumber: 1, title: "Hero", description: "**Bold** plan", status: "DOING", priority: "HIGH", startDate: "2026-10-01", dueDate: "2026-10-03", dueTime: "14:30", repeatRule: { freq: "weekly" }, repeatCount: 2, position: 0, createdBy: sam.id, createdAt: old },
    { id: ids.sub, projectId: ids.project, listId: ids.todo, parentItemId: ids.parent, keyNumber: 2, title: "Crop", done: true, status: "DONE", priorStatus: "DOING", position: 0 },
    { id: ids.archived, projectId: ids.project, listId: ids.done, keyNumber: 3, title: "Old idea", archivedAt: old, position: 1 },
    // It went to the Trash with its List, "Ideas", which waits in the Trash too.
    { id: ids.trashed, projectId: ids.project, listId: ids.todo, keyNumber: 4, title: "Mistake", deletedAt: old, position: 2, trashedListId: ids.gone },
  ]);
  await db.insert(trashedLists).values({ id: ids.gone, projectId: ids.project, name: "Ideas", deletedAt: old, snapshot: { list: { name: "Ideas", icon: "lightbulb", color: null, statusRole: null, statusRolePinned: false, position: 1, hidden: false, externalId: "ideas-list" }, items: [{ id: ids.trashed, position: 0 }], trashed: [ids.trashed] } });
  await db.insert(itemLabels).values({ itemId: ids.parent, labelId: ids.label });
  await db.insert(itemAssignees).values([{ itemId: ids.parent, userId: robin.id }, { itemId: ids.parent, userId: sam.id }]);
  await db.insert(itemWatchers).values({ itemId: ids.parent, userId: robin.id });
  await db.insert(itemRelations).values({ itemId: ids.parent, targetId: ids.archived, type: "blocks" });
  await db.insert(comments).values([
    { id: ids.c1, itemId: ids.parent, authorId: sam.id, body: "Looks good", createdAt: new Date("2026-09-20T09:00:00Z") },
    { id: ids.c2, itemId: ids.parent, authorId: robin.id, body: "Thanks", replyToId: ids.c1, createdAt: new Date("2026-09-20T10:00:00Z") },
  ]);
  await db.insert(commentReactions).values([{ commentId: ids.c1, userId: robin.id, emoji: "👍" }, { commentId: ids.c1, userId: sam.id, emoji: "🎉" }]);
  await storeAttachments({ id: ids.parent, projectId: ids.project, title: "Hero" }, [new File([strToU8("hero bytes")], "hero.png", { type: "image/png" })], { userId: robin.id });
  // The file is the Item's cover, and an imported file gave it a caption.
  const [hero] = await db.update(attachments).set({ syncExtra: { caption: "The front" } }).where(eq(attachments.itemId, ids.parent)).returning();
  await db.update(items).set({ cover: { attachmentId: hero!.id } }).where(eq(items.id, ids.parent));
  await db.update(items).set({ creator: { userId: sam.id, agent: "Claude", edit: { by: sam.id, at: old.toISOString() } } }).where(eq(items.id, ids.sub));
  await db.insert(savedViews).values([{ id: nanoid(), projectId: ids.project, ownerId: sam.id, name: "Team view", shared: true, definition: { view: "board" } }, { id: nanoid(), projectId: ids.project, ownerId: sam.id, name: "Sam's own", shared: false, definition: {} }]);
  await db.insert(activity).values([{ id: nanoid(), projectId: ids.project, actorId: robin.id, type: "item", text: "moved “Hero”", itemId: ids.parent }, { id: nanoid(), projectId: ids.project, actorId: sam.id, type: "item", text: "edited “Hero”", itemId: ids.parent }]);
  const inbox = await inboxFor(robin.id);
  await db.insert(items).values({ id: ids.inboxItem, listId: inbox, title: "Call the bank" });
});

const exportOf = async (person: Person) => {
  const res = await call("/api/me/export", { cookie: person.cookie });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("application/zip");
  return new Uint8Array(await res.arrayBuffer());
};
const restore = (person: Person, bytes: Uint8Array) => {
  const form = new FormData();
  form.set("file", new File([bytes as Uint8Array<ArrayBuffer>], "todoi-export.zip", { type: "application/zip" }));
  return app.request("/api/me/restore", { method: "POST", headers: { origin: process.env.APP_URL ?? "http://localhost:5173", cookie: person.cookie }, body: form });
};

describe("todoi archive", () => {
  it("exports everything, including the Trash, comments and file bytes", async () => {
    const files = unzipSync(await exportOf(robin));
    const manifest = JSON.parse(new TextDecoder().decode(files[ARCHIVE_MANIFEST]));
    expect(manifest).toMatchObject({ format: "todoi.archive", version: 1, account: { id: robin.id }, projects: [{ id: ids.project, name: "Website" }] });
    const project = JSON.parse(new TextDecoder().decode(files[`projects/${ids.project}.json`]));
    expect(project.items.map((i: { title: string }) => i.title).sort()).toEqual(["Crop", "Hero", "Mistake", "Old idea"]);
    expect(project.comments).toHaveLength(2);
    expect(project.attachments).toHaveLength(1);
    expect(new TextDecoder().decode(files[project.attachments[0].file])).toBe("hero bytes");
    expect(JSON.parse(new TextDecoder().decode(files["inbox.json"])).items.map((i: { title: string }) => i.title)).toEqual(["Call the bank"]);
  });

  it("restores a fresh copy for another account, with everything in place and others' work attributed", async () => {
    const zip = await exportOf(robin);
    const fresh = await signUp("Robin on a new account");
    const res = await restore(fresh, zip);
    expect(res.status).toBe(201);
    const summary = await res.json();
    expect(summary).toMatchObject({ groups: 1, projects: 1, items: 5, comments: 2, attachments: 1 });
    // A different address: nobody in the archive is the person restoring.
    expect(summary).toMatchObject({ inboxItems: 1, yours: false });
    expect(summary.notes).toEqual([
      "2 other members aren't added to the restored Projects. Invite them again.",
      "2 comments by other people come back under your name, starting with their name and the original date.",
      "1 item was assigned to someone else. Their name stays on it, but it's no longer assigned to them.",
      "3 history entries by other people (like “Sam completed this”) are left out.",
    ]);

    const [group] = await db.select().from(groups).where(eq(groups.ownerId, fresh.id)).then((gs) => gs.filter((g) => g.name === "Helicopters"));
    expect(group).toMatchObject({ keyPrefix: "HE", icon: "plane", nextItemNumber: 5 });
    const [project] = await db.select().from(projects).where(eq(projects.groupId, group!.id));
    expect(project).toMatchObject({ name: "Website", color: "blue", background: "amber", description: "The new site", visibility: "shared", defaultView: "board", linkStatuses: false });
    expect(project!.id).not.toBe(ids.project);
    expect(await db.select({ userId: members.userId, role: members.role }).from(members).where(eq(members.projectId, project!.id))).toEqual([{ userId: fresh.id, role: "owner" }]);
    const ls = await db.select().from(lists).where(eq(lists.projectId, project!.id)).orderBy(lists.position);
    expect(ls.map((l) => [l.name, l.statusRole, l.hidden])).toEqual([["To-do", "TODO", false], ["Done", "DONE", true]]);
    const its = await db.select().from(items).where(eq(items.projectId, project!.id));
    const by = (t: string) => its.find((i) => i.title === t)!;
    expect(by("Hero")).toMatchObject({ keyNumber: 1, description: "**Bold** plan", status: "DOING", priority: "HIGH", startDate: "2026-10-01", dueDate: "2026-10-03", dueTime: "14:30", repeatRule: { freq: "weekly" }, repeatCount: 2, createdBy: null, syncExtra: { assignees: ["Robin Ito", "Sam Vale"] } });
    expect(by("Crop")).toMatchObject({ parentItemId: by("Hero").id, done: true, priorStatus: "DOING" });
    // Its creator isn't an account here: the name stays.
    expect(by("Crop").creator).toEqual({ name: "Sam Vale", agent: "Claude" });
    expect(by("Old idea").archivedAt).not.toBeNull();
    expect(by("Mistake").deletedAt).not.toBeNull();
    // Its List is in the Trash of the copy too, under a new id, and still restores with it.
    const [gone] = await db.select().from(trashedLists).where(eq(trashedLists.projectId, project!.id));
    expect(gone).toMatchObject({ name: "Ideas", snapshot: { list: { icon: "lightbulb", position: 1, externalId: "ideas-list" }, items: [{ id: by("Mistake").id, position: 0 }], trashed: [by("Mistake").id] } });
    expect(gone!.id).not.toBe(ids.gone);
    expect(by("Mistake").trashedListId).toBe(gone!.id);
    expect((await db.select().from(itemLabels).where(eq(itemLabels.itemId, by("Hero").id))).length).toBe(1);
    expect(await db.select({ u: itemAssignees.userId }).from(itemAssignees).where(eq(itemAssignees.itemId, by("Hero").id))).toEqual([]);
    expect(await db.select({ u: itemWatchers.userId }).from(itemWatchers).where(eq(itemWatchers.itemId, by("Hero").id))).toEqual([]);
    expect(await db.select({ t: itemRelations.targetId, type: itemRelations.type }).from(itemRelations).where(eq(itemRelations.itemId, by("Hero").id))).toEqual([{ t: by("Old idea").id, type: "blocks" }]);
    const cs = await db.select().from(comments).where(eq(comments.itemId, by("Hero").id)).orderBy(comments.createdAt);
    expect(cs.map((c) => [c.authorId, c.body])).toEqual([[fresh.id, "**Sam Vale** · 2026-09-20\n\nLooks good"], [fresh.id, "**Robin Ito** · 2026-09-20\n\nThanks"]]);
    expect(cs[1]!.replyToId).toBe(cs[0]!.id);
    expect(await db.select({ emoji: commentReactions.emoji }).from(commentReactions).where(inArray(commentReactions.commentId, cs.map((c) => c.id)))).toEqual([]);
    const [file] = await db.select().from(attachments).where(eq(attachments.itemId, by("Hero").id));
    expect(file).toMatchObject({ name: "hero.png", mime: "image/png", uploadedBy: fresh.id, syncExtra: { caption: "The front" } });
    // Still the cover: the cover names the restored file, not the original.
    expect(by("Hero").cover).toEqual({ attachmentId: file!.id });
    expect(new TextDecoder().decode((await readUpload(file!.storageKey))!)).toBe("hero bytes");
    expect((await db.select({ name: savedViews.name }).from(savedViews).where(eq(savedViews.projectId, project!.id))).map((v) => v.name)).toEqual(["Team view"]);
    expect((await db.select({ text: activity.text }).from(activity).where(eq(activity.projectId, project!.id))).map((a) => a.text)).toEqual([]);
    const inbox = await inboxFor(fresh.id);
    expect((await db.select({ title: items.title }).from(items).where(eq(items.listId, inbox))).map((i) => i.title)).toEqual(["Call the bank"]);
  });

  it("keeps your own work yours when the address matches: assignments, reactions, activity", async () => {
    const files = unzipSync(await exportOf(robin));
    const manifest = JSON.parse(new TextDecoder().decode(files[ARCHIVE_MANIFEST]));
    const { restoringAs, summarizeArchive } = await import("../../shared/archive");
    const project = JSON.parse(new TextDecoder().decode(files[`projects/${ids.project}.json`]));
    expect([...restoringAs(manifest, { email: robin.email.toUpperCase() })]).toEqual([robin.id]);
    expect(summarizeArchive(manifest, [project], { email: robin.email })).toMatchObject({ yours: true, notes: [
      "1 other member isn't added to the restored Projects. Invite them again.",
      "1 comment by someone else comes back under your name, starting with their name and the original date.",
      "1 item was assigned to someone else. Their name stays on it, but it's no longer assigned to them.",
      "1 history entry by someone else (like “Sam completed this”) is left out.",
    ] });
  });

  it("refuses what it can't restore, before writing anything", async () => {
    const someone = await signUp("Someone");
    const before = (await db.select().from(groups).where(eq(groups.ownerId, someone.id))).length;
    const not = await restore(someone, strToU8("hello"));
    expect(not.status).toBe(422);
    expect((await not.json()).error).toBe("This file isn't a Todoi export. Choose the .zip file that Export everything downloaded.");
    const newer = await restore(someone, zipSync({ [ARCHIVE_MANIFEST]: strToU8(JSON.stringify({ format: "todoi.archive", version: 2 })) }));
    expect((await newer.json()).error).toBe("This export is from a newer version of Todoi (format 2; this one reads 1). Reload the page to update, then try again.");
    const files = unzipSync(await exportOf(robin));
    delete files[`projects/${ids.project}.json`];
    expect((await (await restore(someone, zipSync(files))).json()).error).toBe(`This export is incomplete (projects/${ids.project}.json is missing). Run Export everything again and restore the new file.`);
    expect((await db.select().from(groups).where(eq(groups.ownerId, someone.id))).length).toBe(before);
  });

  it("holds restored files to the restorer's plan, by the size of their bytes rather than the manifest's word", async () => {
    const someone = await signUp("Restorer");
    // The manifest still says "hero bytes" (10 bytes); the file inside is 11 MB.
    const files = unzipSync(await exportOf(robin));
    const blob = Object.keys(files).find((name) => name.startsWith("attachments/"))!;
    files[blob] = new Uint8Array(11 * MB).fill(7);
    const big = zipSync(files);
    const refused = await restore(someone, big);
    expect(refused.status).toBe(403);
    expect((await refused.json()).error).toBe("hero.png is larger than 10 MB, the largest file your account can attach");
    expect(await db.select().from(groups).where(eq(groups.ownerId, someone.id))).toHaveLength(0);
  });

  it("counts what is reserved for restored images' derived files, as an upload does, then makes them within the quota", async () => {
    const someone = await signUp("Restorer of drawings");
    const files = unzipSync(await exportOf(robin));
    const blob = Object.keys(files).find((name) => name.startsWith("attachments/"))!;
    files[blob] = strToU8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
    const drawing = files[blob].byteLength + SVG_RESERVED_BYTES;
    // Usage recorded without bytes on disk, leaving room for the SVG but not for what is reserved for its drawing
    const itemId = nanoid();
    await db.insert(items).values({ id: itemId, listId: await inboxFor(someone.id), title: "Older files" });
    const [usage] = await db.insert(attachments).values({ id: nanoid(), itemId, name: "old.bin", size: 200 * MB - drawing + 1, derivedBytes: 0, storageKey: nanoid(), uploadedBy: someone.id }).returning();
    const refused = await restore(someone, zipSync(files));
    expect(refused.status).toBe(403);
    expect((await refused.json()).error).toBe("Your account can store up to 200 MB of attachments.");
    await db.update(attachments).set({ size: usage!.size - 1 }).where(eq(attachments.id, usage!.id));
    expect((await restore(someone, zipSync(files))).status).toBe(201);
    // Drawn as after an upload, within what the full quota has for it: the rows then count what its drawing takes on disk
    await thumbnailsSettled();
    const [restored] = await db.select({ derivedBytes: attachments.derivedBytes, storageKey: attachments.storageKey }).from(attachments).where(and(eq(attachments.uploadedBy, someone.id), eq(attachments.name, "hero.png")));
    const onDisk = (await readUpload(thumbKeyOf(restored!.storageKey)))!.byteLength + (await readUpload(viewKeyOf(restored!.storageKey)))!.byteLength;
    expect(restored!.derivedBytes).toBe(onDisk);
    expect(onDisk).toBeGreaterThan(0);
    expect(await usedBytes(db, someone.id)).toBeLessThanOrEqual(200 * MB);
  });

  it("refuses an export holding a program, by its bytes whatever the manifest calls it", async () => {
    const someone = await signUp("Restorer of programs");
    const files = unzipSync(await exportOf(robin));
    const blob = Object.keys(files).find((name) => name.startsWith("attachments/"))!;
    files[blob] = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]);
    const refused = await restore(someone, zipSync(files));
    expect(refused.status).toBe(422);
    expect((await refused.json()).error).toBe("hero.png can't be attached: apps, installers and scripts aren't accepted");
    expect(await db.select().from(groups).where(eq(groups.ownerId, someone.id))).toHaveLength(0);
  });
});
