// Export everything as a todoi archive (src/shared/archive.ts) and restore one. Export collects every
// project the person is a member of, their own groups and their Inbox — archived and trashed content
// too — with comments, reactions, relations, saved views, activity and the attachment bytes. Restore
// validates every file first, then creates fresh copies for the person restoring (new ids throughout)
// in one transaction; attachment bytes are written first under cleanup leases, as uploads are, so a
// failed restore leaves no files behind. Other people's work keeps its attribution in text.
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { nanoid } from "nanoid";

import { ARCHIVE_FORMAT, ARCHIVE_MANIFEST, ARCHIVE_VERSION, ArchiveRejected, checkArchive, MAX_ARCHIVE_BYTES, NOT_AN_EXPORT, restoringAs, summarizeArchive, type ArchiveManifest, type ArchiveProject, type ArchiveSummary } from "../../shared/archive";
import type { ItemCreator } from "../../shared/creator";
import { projectIconColor } from "../../shared/enums";
import { importedCommentBody } from "../../shared/import";
import { newListRole } from "../../shared/item-status";
import { blockedMessage, executableBytes, quotaMessage, tooLargeMessage } from "../../shared/uploads";
import { afterCommit, db, type Tx } from "../db";
import { activity, attachments, commentReactions, comments, groups, itemAssignees, itemLabels, itemRelations, items, itemWatchers, labels, lists, members, projects, savedViews, trashedLists, uploadCleanup, users, type AttachmentSyncExtra, type ItemSyncExtra } from "../db/schema";
import { guestsFull } from "./quota";
import { blockedAsNamed, lockQuota, safeName, uploaderLimits, UploadRejected, usedBytes } from "./attachments";
import { reservedDerivedBytes, thumbnailSoon } from "./thumbnails";
import { drainUploadCleanup } from "./uploadCleanup";
import { readUpload, saveUpload } from "./uploads";

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

// ── Export ───────────────────────────────────────────────────────────────────────────────────────────
async function projectRecord(scope: { projectId: string | null; listIds: string[] }, viewerId: string, people: Set<string>, files: Zippable): Promise<ArchiveProject> {
  const [project] = scope.projectId ? await db.select().from(projects).where(eq(projects.id, scope.projectId)) : [];
  const ls = scope.projectId ? await db.select().from(lists).where(eq(lists.projectId, scope.projectId)).orderBy(asc(lists.position)) : await db.select().from(lists).where(inArray(lists.id, scope.listIds));
  const its = scope.projectId ? await db.select().from(items).where(eq(items.projectId, scope.projectId)) : await db.select().from(items).where(and(inArray(items.listId, scope.listIds), sql`${items.projectId} is null`));
  const ids = its.map((i) => i.id);
  const has = <T,>(q: () => Promise<T[]>) => (ids.length ? q() : Promise.resolve([] as T[]));
  const [ms, lbs, il, ia, iw, rel, cs, atts, views, acts, tls] = await Promise.all([
    scope.projectId ? db.select().from(members).where(eq(members.projectId, scope.projectId)) : [],
    scope.projectId ? db.select().from(labels).where(eq(labels.projectId, scope.projectId)) : [],
    has(() => db.select().from(itemLabels).where(inArray(itemLabels.itemId, ids))),
    has(() => db.select().from(itemAssignees).where(inArray(itemAssignees.itemId, ids))),
    has(() => db.select().from(itemWatchers).where(inArray(itemWatchers.itemId, ids))),
    has(() => db.select().from(itemRelations).where(and(inArray(itemRelations.itemId, ids), inArray(itemRelations.targetId, ids)))),
    has(() => db.select().from(comments).where(inArray(comments.itemId, ids)).orderBy(asc(comments.createdAt))),
    has(() => db.select().from(attachments).where(inArray(attachments.itemId, ids))),
    scope.projectId ? db.select().from(savedViews).where(and(eq(savedViews.projectId, scope.projectId), or(eq(savedViews.shared, true), eq(savedViews.ownerId, viewerId)))) : [],
    scope.projectId ? db.select().from(activity).where(eq(activity.projectId, scope.projectId)).orderBy(asc(activity.createdAt)) : [],
    scope.projectId ? db.select().from(trashedLists).where(eq(trashedLists.projectId, scope.projectId)) : [],
  ]);
  const reactions = cs.length ? await db.select().from(commentReactions).where(inArray(commentReactions.commentId, cs.map((c) => c.id))) : [];
  const see = (uid: string | null) => {
    if (uid) people.add(uid);
    return uid;
  };
  const seeCreator = (c: ItemCreator | null) => {
    see(c?.userId ?? null);
    see(c?.edit?.by ?? null);
    for (const r of c?.for ?? []) if ("userId" in r) see(r.userId);
    return c;
  };
  for (const a of atts) {
    const bytes = await readUpload(a.storageKey);
    // A file whose bytes are gone (a damaged volume) stays out rather than failing the whole export.
    if (bytes) files[`attachments/${a.id}`] = [new Uint8Array(bytes), { level: 0 }];
  }
  return {
    project: project ? { id: project.id, groupId: project.groupId, name: project.name, icon: project.icon, color: project.color, background: project.background, description: project.description, visibility: project.visibility, defaultView: project.defaultView, linkStatuses: project.linkStatuses, checkedMove: project.checkedMove, position: project.position, archivedAt: iso(project.archivedAt), deletedAt: iso(project.deletedAt), createdAt: project.createdAt.toISOString() } : null,
    members: ms.map((m) => ({ userId: see(m.userId)!, role: m.role })),
    lists: ls.map((l) => ({ id: l.id, name: l.name, icon: l.icon, color: l.color, statusRole: l.statusRole, statusRolePinned: l.statusRolePinned, position: l.position, hidden: l.hidden, externalId: l.externalId })),
    labels: lbs.map((l) => ({ id: l.id, name: l.name, color: l.color, position: l.position })),
    trashedLists: tls.map((t) => ({ id: t.id, ...t.snapshot.list, name: t.name, items: t.snapshot.items, trashed: t.snapshot.trashed, deletedAt: t.deletedAt.toISOString() })),
    items: its.map((i) => ({
      id: i.id, listId: i.listId, parentItemId: i.parentItemId, keyNumber: i.keyNumber, title: i.title, description: i.description, status: i.status, priorStatus: i.priorStatus, done: i.done, priority: i.priority, startDate: i.startDate, dueDate: i.dueDate, dueTime: i.dueTime,
      repeatRule: (i.repeatRule as Record<string, unknown> | null) ?? null, repeatCount: i.repeatCount, cover: (i.cover as Record<string, unknown> | null) ?? null, notification: (i.notification as Record<string, unknown> | null) ?? null, unread: i.unread, position: i.position, createdBy: see(i.createdBy), creator: seeCreator(i.creator),
      externalId: i.externalId, syncExtra: (i.syncExtra as Record<string, unknown> | null) ?? null, archivedAt: iso(i.archivedAt), deletedAt: iso(i.deletedAt), trashedListId: i.trashedListId, createdAt: i.createdAt.toISOString(),
      labelIds: il.filter((x) => x.itemId === i.id).map((x) => x.labelId), assigneeIds: ia.filter((x) => x.itemId === i.id).map((x) => see(x.userId)!), watcherIds: iw.filter((x) => x.itemId === i.id).map((x) => see(x.userId)!),
    })),
    relations: rel.map((r) => ({ itemId: r.itemId, targetId: r.targetId, type: r.type })),
    comments: cs.map((c) => ({ id: c.id, itemId: c.itemId, authorId: see(c.authorId)!, body: c.body, replyToId: c.replyToId, editedAt: iso(c.editedAt), createdAt: c.createdAt.toISOString(), fileOrigin: (c.fileOrigin as Record<string, unknown> | null) ?? null, reactions: reactions.filter((r) => r.commentId === c.id).map((r) => ({ userId: see(r.userId)!, emoji: r.emoji })) })),
    attachments: atts.filter((a) => files[`attachments/${a.id}`]).map((a) => ({ id: a.id, itemId: a.itemId, name: a.name, size: a.size, mime: a.mime, uploadedBy: see(a.uploadedBy), createdAt: a.createdAt.toISOString(), file: `attachments/${a.id}`, syncExtra: (a.syncExtra as Record<string, unknown> | null) ?? null })),
    savedViews: views.map((v) => ({ id: v.id, ownerId: see(v.ownerId)!, name: v.name, shared: v.shared, definition: v.definition as Record<string, unknown>, position: v.position })),
    activity: acts.map((a) => ({ itemId: a.itemId, actorId: see(a.actorId), type: a.type, text: a.text, itemKey: a.itemKey, createdAt: a.createdAt.toISOString() })),
  };
}

/** The whole account as a zip. */
export async function buildArchive(viewer: { userId: string; name: string; email: string; inboxListId: string }): Promise<Uint8Array> {
  const projectIds = (await db.select({ id: members.projectId }).from(members).where(eq(members.userId, viewer.userId))).map((m) => m.id);
  const ps = projectIds.length ? await db.select({ id: projects.id, groupId: projects.groupId, name: projects.name }).from(projects).where(inArray(projects.id, projectIds)).orderBy(asc(projects.position)) : [];
  const gs = await db.select().from(groups).where(or(eq(groups.ownerId, viewer.userId), ps.length ? inArray(groups.id, [...new Set(ps.map((p) => p.groupId))]) : sql`false`)).orderBy(asc(groups.position));
  const people = new Set<string>([viewer.userId]);
  const files: Zippable = {};
  const manifestProjects: ArchiveManifest["projects"] = [];
  for (const p of ps) {
    const record = await projectRecord({ projectId: p.id, listIds: [] }, viewer.userId, people, files);
    const file = `projects/${p.id}.json`;
    files[file] = strToU8(JSON.stringify(record, null, 2));
    manifestProjects.push({ id: p.id, groupId: p.groupId, name: p.name, file });
  }
  const inbox = await projectRecord({ projectId: null, listIds: [viewer.inboxListId] }, viewer.userId, people, files);
  files["inbox.json"] = strToU8(JSON.stringify(inbox, null, 2));
  const who = await db.select({ id: users.id, name: users.name, email: users.email, nickname: users.nickname }).from(users).where(inArray(users.id, [...people]));
  const manifest: ArchiveManifest = {
    format: ARCHIVE_FORMAT,
    version: ARCHIVE_VERSION,
    exportedAt: new Date().toISOString(),
    account: { id: viewer.userId, name: viewer.name, email: viewer.email },
    people: who,
    groups: gs.map((g) => ({ id: g.id, name: g.name, icon: g.icon, keyPrefix: g.keyPrefix, position: g.position, archivedAt: iso(g.archivedAt), deletedAt: iso(g.deletedAt) })),
    projects: manifestProjects,
    inbox: "inbox.json",
  };
  files[ARCHIVE_MANIFEST] = strToU8(JSON.stringify(manifest, null, 2));
  return zipSync(files, { level: 6 });
}

// ── Restore ──────────────────────────────────────────────────────────────────────────────────────────
/** Unzip and validate everything before anything is written. */
export function readArchive(bytes: Uint8Array): { manifest: ArchiveManifest; files: ArchiveProject[]; blobs: Record<string, Uint8Array> } {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new ArchiveRejected(NOT_AN_EXPORT);
  }
  const { manifest, files } = checkArchive((name) => (entries[name] ? strFromU8(entries[name]) : undefined), (name) => name in entries);
  // A file's size is what its bytes measure, never what the manifest says: the limits and the quota count it.
  const measured = files.map((f) => ({ ...f, attachments: f.attachments.map((a) => ({ ...a, size: entries[a.file]!.byteLength })) }));
  return { manifest, files: measured, blobs: entries };
}

export async function restoreArchive(bytes: Uint8Array, viewer: { userId: string; email: string; inboxListId: string }): Promise<ArchiveSummary> {
  if (bytes.byteLength > MAX_ARCHIVE_BYTES) throw new ArchiveRejected("The export is larger than 512 MB", 413);
  const { manifest, files, blobs } = readArchive(bytes);
  const summary = summarizeArchive(manifest, files, viewer);
  const mine = restoringAs(manifest, viewer);
  const people = new Map(manifest.people.map((p) => [p.id, p]));
  const nameOf = (uid: string | null) => (uid ? (people.get(uid)?.nickname || people.get(uid)?.name || "Someone") : "Someone");
  const me = (uid: string | null) => (uid && mine.has(uid) ? viewer.userId : null);

  // Restored files count as the restorer's uploads: their largest file and their quota apply.
  const { tier, limits } = await uploaderLimits(db, viewer.userId);
  const tooLarge = files.flatMap((f) => f.attachments).find((a) => a.size > limits.maxFileBytes);
  if (tooLarge) throw new ArchiveRejected(`${tooLargeMessage(tooLarge.name, tier)}, the largest file your account can attach`, 403);
  const blocked = files.flatMap((f) => f.attachments).find((a) => blockedAsNamed(a.name) || executableBytes(blobs[a.file]!));
  if (blocked) throw new ArchiveRejected(blockedMessage(blocked.name));
  const allAttachments = files.flatMap((f) => f.attachments);
  // As an upload counts: each file, and what is reserved for the images made from it (thumbnails.ts) until they are made.
  const reserved = new Map(allAttachments.map((a) => [a.id, reservedDerivedBytes(blobs[a.file]!)]));
  const counted = summary.attachmentBytes + [...reserved.values()].reduce((n, r) => n + r, 0);
  if ((await usedBytes(db, viewer.userId)) + counted > limits.quotaBytes) throw new ArchiveRejected(quotaMessage(tier), 403);
  const full = counted > 0 && (await guestsFull(db, viewer.userId, counted));
  if (full) throw new ArchiveRejected(full, 403);

  // Bytes first, under leases: a failed restore lets the cleanup job remove them.
  const keys = new Map(allAttachments.map((a) => [a.id, nanoid()]));
  if (keys.size) await db.insert(uploadCleanup).values([...keys.values()].map((storageKey) => ({ storageKey, nextAttemptAt: sql`now() + interval '1 hour'` })));
  try {
    for (const a of allAttachments) await saveUpload(blobs[a.file]!, keys.get(a.id));
    await db.transaction(async (tx) => {
      // Again under the quota's lock: an upload or another restore may have taken the room since.
      await lockQuota(tx, viewer.userId);
      if ((await usedBytes(tx, viewer.userId)) + counted > limits.quotaBytes) throw new ArchiveRejected(quotaMessage(tier), 403);
      const noRoom = counted > 0 && (await guestsFull(tx, viewer.userId, counted, { lock: true }));
      if (noRoom) throw new ArchiveRejected(noRoom, 403);
      await restoreRows(tx, manifest, files, viewer, { me, nameOf, keys, reserved });
    });
    if (keys.size) await db.delete(uploadCleanup).where(inArray(uploadCleanup.storageKey, [...keys.values()]));
    // Their thumbnails, as after an upload (attachments.ts): until they are made, the rows hold their reservation.
    const images = allAttachments.filter((a) => reserved.get(a.id)! > 0).map((a) => keys.get(a.id)!);
    if (images.length) await afterCommit(async () => thumbnailSoon(images, { uploader: viewer.userId }));
  } catch (e) {
    if (keys.size) {
      await db.update(uploadCleanup).set({ nextAttemptAt: sql`now()` }).where(inArray(uploadCleanup.storageKey, [...keys.values()])).catch(() => undefined);
      await drainUploadCleanup();
    }
    if (e instanceof UploadRejected) throw new ArchiveRejected(e.message, e.status === 413 ? 413 : 422);
    throw e;
  }
  return summary;
}

interface RestoreCtx {
  me: (uid: string | null) => string | null;
  nameOf: (uid: string | null) => string;
  keys: Map<string, string>;
  /** What each file's rows reserve for the images made from it, by its id in the archive */
  reserved: Map<string, number>;
}

async function restoreRows(tx: Tx, manifest: ArchiveManifest, files: ArchiveProject[], viewer: { userId: string; inboxListId: string }, ctx: RestoreCtx) {
  const newId = new Map<string, string>();
  const map = (old: string) => {
    let n = newId.get(old);
    if (!n) newId.set(old, (n = nanoid()));
    return n;
  };
  const date = (v: string | null) => (v ? new Date(v) : null);
  // Groups go after the person's own, in their order; each counts keys on from its highest.
  const [{ max } = { max: -1 }] = (await tx.execute<{ max: number }>(sql`select coalesce(max(position), -1)::int as max from ${groups} where owner_id = ${viewer.userId}`)).rows;
  const highestKey = new Map<string, number>();
  for (const f of files) if (f.project) for (const i of f.items) highestKey.set(f.project.groupId, Math.max(highestKey.get(f.project.groupId) ?? 0, i.keyNumber ?? 0));
  if (manifest.groups.length) await tx.insert(groups).values(manifest.groups.map((g, i) => ({ id: map(g.id), name: g.name, icon: g.icon, keyPrefix: g.keyPrefix, position: max + 1 + i, ownerId: viewer.userId, nextItemNumber: (highestKey.get(g.id) ?? 0) + 1, archivedAt: date(g.archivedAt), deletedAt: date(g.deletedAt) })));

  for (const f of files) {
    const projectId = f.project ? map(f.project.id) : null;
    if (f.project) {
      const p = f.project;
      await tx.insert(projects).values({ id: projectId!, groupId: map(p.groupId), name: p.name, icon: p.icon, color: projectIconColor(p.color), background: p.background ?? null, description: p.description, visibility: p.visibility, defaultView: p.defaultView, linkStatuses: p.linkStatuses, checkedMove: p.checkedMove, position: p.position, archivedAt: date(p.archivedAt), deletedAt: date(p.deletedAt), createdAt: new Date(p.createdAt) });
      await tx.insert(members).values({ projectId: projectId!, userId: viewer.userId, role: "owner" });
      if (f.lists.length) await tx.insert(lists).values(f.lists.map((l) => ({ id: map(l.id), projectId, name: l.name, icon: l.icon, color: l.color ?? null, statusRole: l.statusRole, statusRolePinned: l.statusRolePinned ?? newListRole(l.name, l.statusRole).statusRolePinned, position: l.position, hidden: l.hidden, ...(l.externalId ? { externalId: l.externalId } : {}) })));
      if (f.labels.length) await tx.insert(labels).values(f.labels.map((l) => ({ id: map(l.id), projectId: projectId!, name: l.name, color: l.color, position: l.position })));
      const tls = f.trashedLists ?? [];
      if (tls.length) await tx.insert(trashedLists).values(tls.map(({ id: listId, name, items: placed, trashed, deletedAt, ...list }) => ({ id: map(listId), projectId: projectId!, name, snapshot: { list: { ...list, name }, items: placed.map((at) => ({ id: map(at.id), position: at.position })), trashed: trashed.map(map) }, deletedAt: new Date(deletedAt) })));
    } else {
      // The Inbox: its list is the restorer's own Inbox.
      for (const l of f.lists) newId.set(l.id, viewer.inboxListId);
    }
    // Parents before subitems, so the parent key exists when a subitem points at it.
    const ordered = [...f.items].sort((a, b) => Number(!!a.parentItemId) - Number(!!b.parentItemId));
    // A cover that is one of the Item's files names the file by its new id; one whose file the archive lacks goes.
    const archived = new Set(f.attachments.map((a) => a.id));
    const coverOf = (cover: Record<string, unknown> | null) => {
      const file = typeof cover?.attachmentId === "string" ? cover.attachmentId : null;
      return !file ? cover : archived.has(file) ? { ...cover, attachmentId: map(file) } : null;
    };
    // Only the restorer is an account here: anyone else a creator names stays as a name, and a correction loses who made it.
    const named = (userId: string) => (ctx.me(userId) ? { userId: viewer.userId } : { name: ctx.nameOf(userId) });
    const creatorOf = ({ userId, edit, for: chain, ...c }: ItemCreator = {}): ItemCreator => ({ ...c, ...(userId ? named(userId) : {}), ...(chain ? { for: chain.map((r) => ("userId" in r ? named(r.userId) : r)) } : {}), ...(edit && ctx.me(edit.by) ? { edit: { by: viewer.userId, at: edit.at } } : {}) });
    for (let i = 0; i < ordered.length; i += 500) {
      await tx.insert(items).values(
        ordered.slice(i, i + 500).map((it) => {
          const others = it.assigneeIds.filter((a) => !ctx.me(a)).map((a) => ctx.nameOf(a));
          const extra = (it.syncExtra ?? {}) as ItemSyncExtra;
          const syncExtra = others.length ? { ...extra, assignees: [...new Set([...(extra.assignees ?? []), ...others])] } : (it.syncExtra as ItemSyncExtra | null);
          return {
            id: map(it.id), projectId, listId: map(it.listId), parentItemId: it.parentItemId ? map(it.parentItemId) : null, keyNumber: projectId ? it.keyNumber : null, title: it.title, description: it.description, status: it.status, priorStatus: it.priorStatus, done: it.done, priority: it.priority,
            startDate: it.startDate, dueDate: it.dueDate, dueTime: it.dueTime, repeatRule: it.repeatRule as never, repeatCount: it.repeatCount, cover: coverOf(it.cover) as never, notification: it.notification as never, unread: it.unread, position: it.position, createdBy: ctx.me(it.createdBy), creator: it.creator ? creatorOf(it.creator) : null,
            // The file id the archive kept, so a restored Project names its Items as its files did; a new one otherwise.
            ...(it.externalId ? { externalId: it.externalId } : {}),
            syncExtra, archivedAt: date(it.archivedAt), deletedAt: date(it.deletedAt), trashedListId: projectId && it.trashedListId ? map(it.trashedListId) : null, createdAt: new Date(it.createdAt),
          };
        }),
      );
    }
    const labelLinks = f.items.flatMap((it) => it.labelIds.filter((l) => newId.has(l)).map((l) => ({ itemId: map(it.id), labelId: map(l) })));
    if (labelLinks.length) await tx.insert(itemLabels).values(labelLinks).onConflictDoNothing();
    const assigned = f.items.flatMap((it) => (it.assigneeIds.some((a) => ctx.me(a)) ? [{ itemId: map(it.id), userId: viewer.userId }] : []));
    if (assigned.length) await tx.insert(itemAssignees).values(assigned).onConflictDoNothing();
    const watching = f.items.flatMap((it) => (it.watcherIds.some((w) => ctx.me(w)) ? [{ itemId: map(it.id), userId: viewer.userId }] : []));
    if (watching.length) await tx.insert(itemWatchers).values(watching).onConflictDoNothing();
    const rels = f.relations.filter((r) => newId.has(r.itemId) && newId.has(r.targetId)).map((r) => ({ itemId: map(r.itemId), targetId: map(r.targetId), type: r.type }));
    if (rels.length) await tx.insert(itemRelations).values(rels).onConflictDoNothing();
    // Comments: yours stay yours; other people's come back under your name, headed with theirs and the date.
    const depth = new Map<string, number>();
    const notes = f.comments.map((c) => {
      const d = c.replyToId ? (depth.get(c.replyToId) ?? 1) + 1 : 1;
      depth.set(c.id, d);
      const author = ctx.me(c.authorId);
      const origin = author ? (c.fileOrigin as never) : { author: ctx.nameOf(c.authorId), at: dayOf(new Date(c.createdAt)), text: c.body, depth: d };
      return { id: map(c.id), itemId: map(c.itemId), authorId: viewer.userId, body: author ? c.body : importedCommentBody(origin), replyToId: c.replyToId ? map(c.replyToId) : null, editedAt: date(c.editedAt), createdAt: new Date(c.createdAt), fileOrigin: origin ?? null };
    });
    for (let i = 0; i < notes.length; i += 500) await tx.insert(comments).values(notes.slice(i, i + 500));
    const reacts = f.comments.flatMap((c) => c.reactions.filter((r) => ctx.me(r.userId)).map((r) => ({ commentId: map(c.id), userId: viewer.userId, emoji: r.emoji })));
    if (reacts.length) await tx.insert(commentReactions).values(reacts).onConflictDoNothing();
    if (f.attachments.length) await tx.insert(attachments).values(f.attachments.map((a) => ({ id: map(a.id), itemId: map(a.itemId), name: safeName(a.name), size: a.size, mime: a.mime, storageKey: ctx.keys.get(a.id)!, uploadedBy: viewer.userId, derivedBytes: ctx.reserved.get(a.id) ?? 0, syncExtra: (a.syncExtra as AttachmentSyncExtra | null | undefined) ?? null, createdAt: new Date(a.createdAt) })));
    if (projectId) {
      const views = f.savedViews.filter((v) => v.shared || ctx.me(v.ownerId));
      if (views.length) await tx.insert(savedViews).values(views.map((v) => ({ id: map(v.id), projectId, ownerId: viewer.userId, name: v.name, shared: v.shared, definition: v.definition as never, position: v.position })));
      // Your activity and todoi's own come back; other people's lines would read as todoi's, so they stay out (the summary says so).
      const acts = f.activity.filter((a) => !a.actorId || ctx.me(a.actorId));
      if (acts.length) await tx.insert(activity).values(acts.map((a) => ({ id: nanoid(), projectId, itemId: a.itemId && newId.has(a.itemId) ? map(a.itemId) : null, actorId: ctx.me(a.actorId), type: a.type, text: a.text, itemKey: a.itemKey, createdAt: new Date(a.createdAt) })));
    }
  }
}

export { ArchiveRejected };
