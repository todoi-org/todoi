// A project as a project document (src/shared/projectDoc) and back. `readProjectFile` builds the document the Export
// menu downloads, naming every live list and item with a unique file id; it writes nothing. `writeProjectDoc` fills a
// new Project from a document (Import, services/importDocument.ts). What todoi has no column for (custom fields,
// assignees who aren't members, links to files kept elsewhere) is kept in items.sync_extra, so every export has it too.
import { createHash } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";

import { LABEL_COLORS } from "../../shared/enums";
import { importedCommentBody } from "../../shared/import";
import { isClosedStatus, newListRole, statusForDone } from "../../shared/item-status";
import { statusChange } from "../../shared/completion";
import { itemKey } from "../../shared/projectLinks";
import { creditOf, respelled, storedCredit, whoOf, withCredit } from "../../shared/projectDoc/credit";
import { canonicalAttachment, commentTimeOf, authorHandle, docSubitem, storedComments, type DocAttachment, type DocComment, type DocItem, type DocSubitem, type ProjectDoc } from "../../shared/projectDoc/model";
import { canonicalDoc } from "../../shared/projectDoc/normalize";
import type { Tx } from "../db";
import { attachments, comments, groups, itemAssignees, itemLabels, items, labels, lists, members, projects, users, type Item, type ItemSyncExtra, type Project } from "../db/schema";
import { itemIsLive } from "./lifecycle";
import { issueKeyNumbers } from "./projects";

type AttachmentRow = typeof attachments.$inferSelect;
type CommentRow = typeof comments.$inferSelect;
/**
 * An Item's stored Comments as a file has them, in thread order: one that came from a file as the file wrote it
 * (unless edited in todoi since), any other by its author's handle and its time to the minute in UTC.
 */
function asDocComments(rows: readonly CommentRow[], people: People): DocComment[] {
  return storedComments(rows, (c) => {
    const origin = c.fileOrigin && c.body === importedCommentBody(c.fileOrigin) ? c.fileOrigin : null;
    return origin ? { author: origin.author, at: origin.at, text: origin.text } : { author: people.label.has(c.authorId) ? authorHandle(people.label.get(c.authorId)!) : null, at: commentTimeOf(c.createdAt), text: c.body };
  }).map((x) => x.comment);
}
/** The attachments of a project's live items, oldest first. */
const liveAttachments = (tx: Tx, projectId: string) =>
  tx
    .select({ attachment: attachments })
    .from(attachments)
    .innerJoin(items, eq(items.id, attachments.itemId))
    .where(and(eq(items.projectId, projectId), itemIsLive))
    .orderBy(asc(attachments.createdAt), asc(attachments.id))
    .then((rows) => rows.map((r) => r.attachment));
const nameKey = (s: string) => s.trim().replace(/^@/, "").toLowerCase();

interface People {
  /** How a member is written in a file: their @handle, else their name */
  label: Map<string, string>;
  /** A name or handle from a file → the member it means */
  byName: Map<string, string>;
}
async function projectPeople(tx: Tx, projectId: string): Promise<People> {
  const rows = await tx.select({ id: users.id, name: users.name, nickname: users.nickname }).from(members).innerJoin(users, eq(users.id, members.userId)).where(eq(members.projectId, projectId));
  const label = new Map<string, string>(), byName = new Map<string, string>();
  for (const u of rows) {
    label.set(u.id, u.nickname || u.name);
    for (const n of [u.name, u.nickname]) if (n && !byName.has(nameKey(n))) byName.set(nameKey(n), u.id);
  }
  return { label, byName };
}

const FILE_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * The file id a row gets when it has none, or its own repeats an earlier row's: made from the row's id, so every
 * download names the row the same way. `attempt` steps past an id another row already has. 7 characters, as the spec suggests.
 */
export function fileIdFor(rowId: string, attempt = 0): string {
  const bytes = createHash("sha256").update(`${rowId}:${attempt}`).digest();
  let id = "";
  for (let i = 0; i < 7; i++) id += FILE_ID_ALPHABET[bytes[i]! % FILE_ID_ALPHABET.length];
  return id;
}

/**
 * The whole project as a document, every live list and item with a unique file id and its key, every attachment as the
 * link `attachmentLink` gives it, and each row's file id by its row id: what a selection of the project is picked by.
 */
export async function readProjectFile(tx: Tx, projectId: string, { attachmentLink }: { attachmentLink: (a: AttachmentRow) => string }): Promise<{ doc: ProjectDoc; fileIds: Record<string, string> }> {
  const [project] = await tx.select().from(projects).where(eq(projects.id, projectId));
  if (!project) throw new Error(`Project ${projectId} not found`);
  const [group] = await tx.select({ keyPrefix: groups.keyPrefix }).from(groups).where(eq(groups.id, project.groupId));
  const ls = await tx.select().from(lists).where(and(eq(lists.projectId, projectId), eq(lists.kind, "project"))).orderBy(asc(lists.position), asc(lists.createdAt));
  const rows = await tx.select().from(items).where(and(eq(items.projectId, projectId), itemIsLive)).orderBy(asc(items.position), asc(items.createdAt));
  const ids = rows.map((r) => r.id);
  // One after another: a transaction is one connection, which runs one query at a time anyway (pg 9 refuses overlapping ones).
  const labelRows = ids.length ? await tx.select({ itemId: itemLabels.itemId, name: labels.name }).from(itemLabels).innerJoin(labels, eq(labels.id, itemLabels.labelId)).where(inArray(itemLabels.itemId, ids)) : [];
  const assigneeRows = ids.length ? await tx.select().from(itemAssignees).where(inArray(itemAssignees.itemId, ids)) : [];
  const commentRows = ids.length ? await tx.select().from(comments).where(inArray(comments.itemId, ids)).orderBy(asc(comments.createdAt), asc(comments.id)) : [];
  const people = await projectPeople(tx, projectId);
  // Each attachment says what its file said about it (a caption, a type…), and `cover: true` where it is its Item's
  // cover or a file marked it so.
  const filesByItem = new Map<string, DocAttachment[]>();
  const coverOf = new Map(rows.map((r) => [r.id, r.cover?.attachmentId ?? null]));
  for (const a of await liveAttachments(tx, projectId)) {
    const cover = !!a.syncExtra?.cover || coverOf.get(a.itemId) === a.id;
    filesByItem.set(a.itemId, [...(filesByItem.get(a.itemId) ?? []), canonicalAttachment({ label: a.name, url: attachmentLink(a), image: !!a.mime?.startsWith("image/"), ...a.syncExtra, cover })]);
  }

  // File ids: keep each row's own unless another row already has it; give fresh ones to the rest.
  const seenItems = new Set<string>(), seenLists = new Set<string>();
  const fresh = (seen: Set<string>, rowId: string) => {
    let attempt = 0;
    let id = fileIdFor(rowId, attempt);
    while (seen.has(id)) id = fileIdFor(rowId, ++attempt);
    seen.add(id);
    return id;
  };
  const listIds = new Map<string, string>(), itemIds = new Map<string, string>();
  for (const l of ls) {
    const id = l.externalId && !seenLists.has(l.externalId) ? (seenLists.add(l.externalId), l.externalId) : fresh(seenLists, l.id);
    listIds.set(l.id, id);
  }
  for (const r of rows) {
    const id = r.externalId && !seenItems.has(r.externalId) ? (seenItems.add(r.externalId), r.externalId) : fresh(seenItems, r.id);
    itemIds.set(r.id, id);
  }

  const rowsByItem = new Map<string, Array<typeof comments.$inferSelect>>();
  for (const c of commentRows) rowsByItem.set(c.itemId, [...(rowsByItem.get(c.itemId) ?? []), c]);
  const commentsByItem = new Map([...rowsByItem].map(([itemId, cs]) => [itemId, asDocComments(cs, people)]));
  const labelsByItem = new Map<string, string[]>(), assigneesByItem = new Map<string, string[]>(), assignedTo = new Map<string, Set<string>>();
  for (const l of labelRows) labelsByItem.set(l.itemId, [...(labelsByItem.get(l.itemId) ?? []), l.name]);
  for (const a of assigneeRows) {
    const label = people.label.get(a.userId);
    if (label) assigneesByItem.set(a.itemId, [...(assigneesByItem.get(a.itemId) ?? []), label]);
    assignedTo.set(a.itemId, (assignedTo.get(a.itemId) ?? new Set()).add(a.userId));
  }
  // A name kept from a file for someone who has since joined and been assigned is written once, as the member.
  const keptNames = (r: Item, names: readonly string[]) => names.filter((n) => !assignedTo.get(r.id)?.has(people.byName.get(nameKey(n)) ?? ""));
  const toDoc = (r: Item): DocSubitem => {
    const extra = r.syncExtra ?? {};
    return docSubitem(r.title, {
      id: itemIds.get(r.id)!,
      key: itemKey(group?.keyPrefix, r.keyNumber) ?? null,
      done: r.done,
      status: statusForDone(r.done, r.status),
      priority: r.priority,
      start: r.startDate,
      due: r.dueDate,
      dueTime: r.dueDate ? r.dueTime : null,
      labels: labelsByItem.get(r.id) ?? [],
      assignees: [...(assigneesByItem.get(r.id) ?? []), ...keptNames(r, extra.assignees ?? [])],
      description: r.description?.trim() ? r.description : null,
      comments: commentsByItem.get(r.id) ?? [],
      attachments: [...(extra.attachments ?? []), ...(filesByItem.get(r.id) ?? [])],
      ...storedCredit(respelled(extra.fields ?? {}, r.creator, r.creator?.name ?? people.label.get(r.creator?.userId ?? "") ?? null), r.creator?.ai),
    });
  };
  const children = new Map<string, Item[]>();
  for (const r of rows) if (r.parentItemId) children.set(r.parentItemId, [...(children.get(r.parentItemId) ?? []), r]);
  const tops = rows.filter((r) => !r.parentItemId);
  const doc = canonicalDoc({
    title: project.name,
    uuid: project.id,
    scope: "project",
    lists: ls.map((l) => ({ id: listIds.get(l.id)!, name: l.name, items: tops.filter((r) => r.listId === l.id).map((r): DocItem => ({ ...toDoc(r), subitems: (children.get(r.id) ?? []).map(toDoc) })) })),
  });
  return { doc, fileIds: Object.fromEntries([...listIds, ...itemIds]) };
}

/** Fill `project`, new and without Lists, from `doc` (every id set). Its Items are the importer's. */
export async function writeProjectDoc(tx: Tx, project: Pick<Project, "id" | "groupId">, doc: ProjectDoc, actorId: string): Promise<void> {
  const people = await projectPeople(tx, project.id);
  // A Label by name as the readers compare them (model.ts › tidyItem): without case, composed and decomposed alike.
  const labelKey = (name: string) => name.normalize("NFC").toLowerCase();
  const labelId = new Map<string, string>();
  const total = doc.lists.reduce((n, l) => n + l.items.reduce((m, it) => m + 1 + it.subitems.length, 0), 0);
  let keyNumber = total ? await issueKeyNumbers(tx, project.groupId, total) : 0;

  const write = async (d: DocSubitem, listId: string, role: ReturnType<typeof newListRole>["statusRole"], parentItemId: string | null, position: number): Promise<string> => {
    const id = nanoid();
    const unknown = d.assignees.filter((a) => !people.byName.has(nameKey(a)));
    // Who made it, in the two fields every format carries; the AI's details have their own place (items.creator).
    const { credit, rest } = creditOf(d);
    const { fields } = withCredit(credit, rest);
    const syncExtra: ItemSyncExtra = { ...(Object.keys(fields).length ? { fields } : {}), ...(unknown.length ? { assignees: unknown } : {}), ...(d.attachments.length ? { attachments: d.attachments } : {}) };
    // An Item takes its List's Status role, except a closed one (Done, Canceled): an unticked "[ ]" in the file stays
    // open. A done one remembers that role, so unticking it puts it where an open one would be.
    const open = isClosedStatus(role) ? null : role;
    const state = statusChange({ status: open, done: false, priorStatus: null }, statusForDone(d.done, d.status) ?? open);
    await tx.insert(items).values({
      id, projectId: project.id, listId, parentItemId, title: d.title, description: d.description, ...state, priority: d.priority,
      startDate: d.start, dueDate: d.due, dueTime: d.due ? d.dueTime : null, position, keyNumber: keyNumber++, externalId: d.id,
      syncExtra: Object.keys(syncExtra).length ? syncExtra : null, createdBy: actorId, creator: whoOf(credit, (name) => people.byName.get(nameKey(name))),
    });
    const labelIds = new Set<string>();
    for (const name of d.labels) {
      let label = labelId.get(labelKey(name));
      if (!label) {
        label = nanoid();
        await tx.insert(labels).values({ id: label, projectId: project.id, name, color: LABEL_COLORS[labelId.size % LABEL_COLORS.length]!, position: labelId.size });
        labelId.set(labelKey(name), label);
      }
      labelIds.add(label);
    }
    if (labelIds.size) await tx.insert(itemLabels).values([...labelIds].map((label) => ({ itemId: id, labelId: label })));
    const assignees = new Set(d.assignees.map((a) => people.byName.get(nameKey(a))).filter((x): x is string => !!x));
    if (assignees.size) await tx.insert(itemAssignees).values([...assignees].map((userId) => ({ itemId: id, userId })));
    // Comments as the file wrote them, each reply under the Comment it answers, a millisecond apart so they keep their order.
    const thread: Array<{ id: string; depth: number }> = [];
    const at = Date.now();
    for (const [i, c] of d.comments.entries()) {
      while (thread.length && thread.at(-1)!.depth >= c.depth) thread.pop();
      const fileOrigin: DocComment = { author: c.author, at: c.at, text: c.text, depth: c.depth };
      const comment = nanoid();
      await tx.insert(comments).values({ id: comment, itemId: id, authorId: actorId, body: importedCommentBody(fileOrigin), fileOrigin, replyToId: thread.at(-1)?.id ?? null, createdAt: new Date(at + i) });
      thread.push({ id: comment, depth: c.depth });
    }
    return id;
  };

  for (const [position, l] of doc.lists.entries()) {
    const listId = nanoid();
    const { statusRole } = newListRole(l.name);
    await tx.insert(lists).values({ id: listId, projectId: project.id, name: l.name, statusRole, position, externalId: l.id });
    for (const [i, it] of l.items.entries()) {
      const id = await write(it, listId, statusRole, null, i);
      for (const [j, sub] of it.subitems.entries()) await write(sub, listId, statusRole, id, j);
    }
  }
}
