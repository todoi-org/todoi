import { describe, expect, it } from "vitest";

import type { FeedPage, Item } from "./api";
import { optimisticCreate } from "./itemOptimism";
import { acknowledgeReplies, createdCommentVersion, createsComment, foldFeed, mergeStored, namesRow, projectFor, reactionIntent, reconcileSnapshot, refusedForItemVersion, resourceFor, rowFor, sentAgain } from "./syncModel";
import type { LocalWorkspace, SyncOperation } from "./syncStorage";

const now = "2026-10-06T00:00:00.000Z";
function operation(path: string, method: string, body: unknown = {}, extra: Partial<SyncOperation> = {}): SyncOperation {
  return { id: `operation-${path}`, path, method, body: JSON.stringify(body), state: "pending", createdAt: now, attempts: 0, ...extra };
}
function workspace(operations: SyncOperation[] = [], replies: Record<string, unknown> = {}): LocalWorkspace {
  return { ownerId: "writer", user: { id: "writer", name: "Writer", email: "writer@example.test", isAnonymous: false }, operations, replies: Object.fromEntries(Object.entries(replies).map(([path, value]) => [path, { body: JSON.stringify(value) }])), lastSynced: null };
}
function item(id = "item-one", fields: Partial<Item> = {}): Item {
  const [row] = optimisticCreate([], { id, title: "Server title" }, { listId: "list-one", projectId: "project-one", statusRole: "TODO" });
  return { ...row!, version: 7, createdAt: now, updatedAt: now, ...fields };
}

describe("sync resource and authoritative version resolution", () => {
  it("uses the acknowledged new comment's version for dependent edits and reactions, separate from its parent", () => {
    const create = operation("/api/items/item-one/comments", "POST", { id: "new-comment", body: "First draft" });
    const edit = operation("/api/comments/new-comment", "PATCH", { body: "Edited offline" });
    const reaction = operation("/api/comments/new-comment/reactions", "POST", { emoji: "👍" });
    expect(resourceFor(create.path, JSON.parse(create.body))).toBe("items/item-one");
    const acknowledged = createdCommentVersion(create, JSON.stringify({ id: "new-comment", itemId: "item-one", body: "First draft", version: 3 }));
    expect(acknowledged).toEqual({ resource: "comments/new-comment", version: 3 });
    expect(resourceFor(edit.path, JSON.parse(edit.body))).toBe(acknowledged?.resource);
    expect(resourceFor(reaction.path, JSON.parse(reaction.body))).toBe(acknowledged?.resource);
  });

  it("knows a new Comment, which carries no version, from every other write to an Item or a Comment", () => {
    expect(createsComment(operation("/api/items/item-one/comments", "POST"))).toBe(true);
    for (const [path, method] of [["/api/items/item-one/comments", "GET"], ["/api/items/item-one", "PATCH"], ["/api/items/item-one/labels", "PUT"], ["/api/comments/new-comment", "PATCH"], ["/api/comments/new-comment", "DELETE"], ["/api/comments/new-comment/reactions", "POST"], ["/api/items/item-one/comments/extra", "POST"]]) expect(createsComment(operation(path!, method!))).toBe(false);
  });

  it("sends again only a new Comment refused for its Item's version, as a change not sent yet and without that version", () => {
    const refused = operation("/api/items/item-one/comments", "POST", { id: "new-comment", body: "Written offline" }, { state: "failed", status: 409, error: "Someone else changed this content.", baseVersion: 7, nextAttemptAt: 5 });
    expect(refusedForItemVersion(refused)).toBe(true);
    expect(sentAgain(refused)).toEqual({ ...refused, state: "pending", status: undefined, error: undefined, baseVersion: undefined, nextAttemptAt: undefined });
    // Sent without a version and refused all the same (the id in use, its Project sent to Git): the person's to review.
    expect(refusedForItemVersion(sentAgain({ ...refused, state: "failed", status: 409 }))).toBe(false);
    for (const other of [{ status: 403 }, { status: 404 }, { state: "pending" as const }, { path: "/api/comments/new-comment", method: "PATCH" }, { path: "/api/items/item-one", method: "PATCH" }]) expect(refusedForItemVersion({ ...refused, ...other })).toBe(false);
  });

  it("draws a queued Comment once: before the server has it, once the stored reply holds it too, and while it waits behind a refusal", () => {
    const path = "/api/items/item-one/details";
    const create = operation("/api/items/item-one/comments", "POST", { id: "new-comment", body: "Written offline" });
    const theirs = { id: "theirs", itemId: "item-one", authorId: "other", body: "A teammate's", reactions: [], version: 1 };
    const drawn = (record: LocalWorkspace, comments: unknown[]) => (reconcileSnapshot(path, { comments }, record) as { comments: Array<{ id: string }> }).comments.map((comment) => comment.id);
    expect(drawn(workspace([create]), [theirs])).toEqual(["theirs", "new-comment"]);
    // A redraw from a reply that already holds it (the other device's feed brought it, the write's answer isn't in yet).
    expect(drawn(workspace([create]), [theirs, { ...theirs, id: "new-comment", authorId: "writer" }])).toEqual(["theirs", "new-comment"]);
    expect(drawn(workspace([{ ...create, state: "failed", status: 409, baseVersion: 7 }]), [theirs])).toEqual(["theirs", "new-comment"]);
    expect(drawn(workspace(), [theirs])).toEqual(["theirs"]);
  });

  it("accepts only the exact acknowledged comment create, without borrowing unrelated entity versions", () => {
    const response = JSON.stringify({ id: "new-comment", version: 1 });
    expect(createdCommentVersion(operation("/api/items/item-one/comments", "POST", { id: "other-comment" }), response)).toBeUndefined();
    expect(createdCommentVersion(operation("/api/items/item-one/comments", "POST", { body: "No stable id" }), response)).toBeUndefined();
    expect(createdCommentVersion(operation("/api/comments/new-comment", "PATCH", { body: "Edit" }), response)).toBeUndefined();
    expect(createdCommentVersion(operation("/api/comments/new-comment/reactions", "POST", { emoji: "👍" }), response)).toBeUndefined();
    expect(createdCommentVersion(operation("/api/lists", "POST", { id: "new-comment" }), response)).toBeUndefined();
    expect(createdCommentVersion(operation("/api/items/item-one/comments", "POST", { id: "new-comment" }), "")).toBeUndefined();
  });

  it("rejects missing, nonnumeric, nonpositive and unsafe new comment versions", () => {
    const create = operation("/api/items/item-one/comments", "POST", { id: "new-comment" });
    for (const version of [undefined, "1", 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(createdCommentVersion(create, JSON.stringify({ id: "new-comment", version }))).toBeUndefined();
    }
  });

  it("sends a version only for a row the server has", () => {
    const named = (path: string, body: Record<string, unknown> = {}) => namesRow(path, resourceFor(path, body)!);
    for (const path of ["/api/labels/x", "/api/lists/x?withItems=true", "/api/items/x/move", "/api/archive/items/x", "/api/archive/projects/x", "/api/saved-views/x"]) expect(named(path), path).toBe(true);
    // Put back by an Undo, or a List in the Trash (restored, or deleted forever)
    expect(named("/api/lists/restore", { list: { id: "x" } })).toBe(false);
    expect(named("/api/saved-views", { id: "x" })).toBe(false);
    for (const path of ["/api/archive/lists/x/restore", "/api/archive/lists/x"]) expect(named(path), path).toBe(false);
  });

  it("targets parent Item content writes, comment edits and archived rows like server preconditions", () => {
    expect(resourceFor("/api/items/item-one/comments", { id: "comment-one" })).toBe("items/item-one");
    expect(resourceFor("/api/items/item-one/assignees", {})).toBe("items/item-one");
    expect(resourceFor("/api/comments/comment-one/reactions", {})).toBe("comments/comment-one");
    expect(resourceFor("/api/archive/items/item-one", {})).toBe("items/item-one");
    expect(resourceFor("/api/items", { id: "new-item" })).toBe("items/new-item");
    expect(resourceFor("/api/projects/import", {})).toBeUndefined();
    expect(resourceFor("/api/me/prefs", {})).toBeUndefined();
  });

  it("resolves persisted list/comment/project rows without reading optimistic counters", () => {
    const record = workspace([], {
      "/api/groups": [{ id: "group-one", projects: [{ id: "project-one", version: 3 }] }],
      "/api/projects/project-one": { id: "project-one", version: 4, lists: [{ id: "list-one", version: 2 }] },
      "/api/items/item-one/details": { comments: [{ id: "comment-one", version: 5, itemId: "item-one" }] },
    });
    expect(rowFor(record, "lists/list-one")?.version).toBe(2);
    expect(rowFor(record, "comments/comment-one")?.version).toBe(5);
    expect(rowFor(record, "projects/project-one")?.version).toBe(4);
  });

  it("uses the newest authoritative version when list and detail snapshots disagree", () => {
    const record = workspace([], {
      "/api/items?projectId=project-one": [item("item-one", { version: 7 })],
      "/api/items/item-one": { id: "item-one", version: 9, projectId: "project-one" },
    });
    expect(rowFor(record, "items/item-one")?.version).toBe(9);
  });

  it("uses archived item and project versions for restore and permanent delete preconditions", () => {
    const record = workspace([], {
      "/api/items?projectId=project-one": [item("item-one", { version: 7 })],
      "/api/groups": [{ id: "group-one", projects: [{ id: "project-one", version: 2 }] }],
      "/api/archive": { items: [item("item-one", { version: 10, deletedAt: now })], projects: [{ id: "project-one", version: 8, deletedAt: now, name: "Trashed project" }] },
    });
    expect(rowFor(record, resourceFor("/api/archive/items/item-one", {})!)?.version).toBe(10);
    expect(rowFor(record, resourceFor("/api/archive/projects/project-one", {})!)?.version).toBe(8);
    expect(projectFor(record, "/api/archive/items/item-one")).toBe("project-one");
    expect(rowFor(record, "projects/project-one")).toMatchObject({ name: "Trashed project", deletedAt: now });
  });

  it("merges full authoritative fields with newer narrow target metadata regardless of cache order", () => {
    const full = item("item-one", { version: 7, description: "Full-row note", dueDate: "2026-10-12", labelIds: ["label-one"], assigneeIds: ["person-one"] });
    const target = { id: "item-one", version: 9, title: "Newest title", listId: "list-one", projectId: "project-one" };
    for (const replies of [
      { "/api/items?projectId=project-one": [full], "/api/items/item-one": target },
      { "/api/items/item-one": target, "/api/items?projectId=project-one": [full] },
    ]) {
      expect(rowFor(workspace([], replies), "items/item-one")).toMatchObject({ version: 9, title: "Newest title", description: "Full-row note", dueDate: "2026-10-12", status: "TODO", labelIds: ["label-one"], assigneeIds: ["person-one"] });
    }
  });

  it("resolves project scope through unsynced list, item and comment creates", () => {
    const record = workspace([
      operation("/api/lists", "POST", { id: "new-list", projectId: "project-one", name: "New list" }),
      operation("/api/items", "POST", { id: "new-item", listId: "new-list", title: "Draft" }),
      operation("/api/items/new-item/comments", "POST", { id: "new-comment", body: "Unsent text" }),
    ]);
    expect(projectFor(record, "/api/items/new-item", { description: "Edited draft" })).toBe("project-one");
    expect(projectFor(record, "/api/comments/new-comment", { body: "Edited comment" })).toBe("project-one");
    expect(projectFor(record, "/api/items/new-item/details")).toBe("project-one");
  });

  it("resolves cached attachment scope through an unsynced parent and terminates cyclic lineage", () => {
    const record = workspace([operation("/api/items", "POST", { id: "new-item", listId: "list-one", title: "Draft" })], {
      "/api/projects/project-one": { id: "project-one", lists: [{ id: "list-one", projectId: "project-one" }] },
      "/api/items/new-item/details": { attachments: [{ id: "attachment-one", itemId: "new-item", version: 2 }] },
    });
    expect(projectFor(record, "/api/attachments/attachment-one")).toBe("project-one");
    const cyclic = workspace([
      operation("/api/items", "POST", { id: "cycle-one", parentItemId: "cycle-two", title: "One" }),
      operation("/api/items", "POST", { id: "cycle-two", parentItemId: "cycle-one", title: "Two" }),
    ]);
    expect(projectFor(cyclic, "/api/items/cycle-one")).toBeUndefined();
    expect(projectFor(workspace(), "/api/projects/import", {})).toBeUndefined();
  });

  it("finds attachment versions in item details and follows content rows to their project", () => {
    const record = workspace([], {
      "/api/items?projectId=project-one": [item()],
      "/api/items/item-one/details": { comments: [{ id: "comment-one", itemId: "item-one", version: 3 }], attachments: [{ id: "attachment-one", itemId: "item-one", version: 4 }] },
    });
    expect(rowFor(record, "attachments/attachment-one")?.version).toBe(4);
    expect(projectFor(record, "/api/comments/comment-one")).toBe("project-one");
    expect(projectFor(record, "/api/attachments/attachment-one")).toBe("project-one");
  });
});

describe("pending workspace projections", () => {
  it("overlays only unsent fields and preserves incoming unrelated rows, fields and versions", () => {
    const snapshot = [item("item-one", { title: "New remote title", description: "Remote description", dueDate: "2026-10-09", version: 9 }), item("item-two", { title: "Other remote task", version: 5 })];
    const original = structuredClone(snapshot);
    const record = workspace([operation("/api/items/item-one", "PATCH", { description: "Unsent local text" })]);
    const projected = reconcileSnapshot("/api/items?projectId=project-one", snapshot, record) as Item[];
    expect(projected[0]).toMatchObject({ title: "New remote title", description: "Unsent local text", dueDate: "2026-10-09", version: 9 });
    expect(projected[1]).toEqual(snapshot[1]);
    expect(snapshot).toEqual(original);
    expect(record.operations[0]?.body).toContain("Unsent local text");
  });

  it("guards an already advanced recurrence but retains its other pending fields", () => {
    const current = item("item-one", { dueDate: "2026-10-07", startDate: "2026-10-06", repeatRule: { freq: "daily", interval: 1 }, repeatCount: 1 });
    const record = workspace([operation("/api/items/item-one", "PATCH", { done: true, ifDue: "2026-10-06", description: "Keep this note" })]);
    const [projected] = reconcileSnapshot("/api/items?projectId=project-one", [current], record) as Item[];
    expect(projected).toMatchObject({ done: false, status: "TODO", dueDate: "2026-10-07", startDate: "2026-10-06", repeatCount: 1, description: "Keep this note" });
  });

  it("projects a fresh recurring completion using the shared occurrence rules", () => {
    const current = item("item-one", { dueDate: "2026-10-06", startDate: "2026-10-05", repeatRule: { freq: "daily", interval: 1 }, repeatCount: 0 });
    const record = workspace([operation("/api/items/item-one", "PATCH", { done: true, ifDue: "2026-10-06" })]);
    const [projected] = reconcileSnapshot("/api/items?projectId=project-one", [current], record) as Item[];
    expect(projected).toMatchObject({ done: false, dueDate: "2026-10-07", startDate: "2026-10-06", repeatCount: 1 });
  });

  it("projects a queued recurring completion's unticked Subitems, and its Undo ticking them again", () => {
    const current = item("item-one", { dueDate: "2026-10-06", repeatRule: { freq: "daily", interval: 1 } });
    const sub = item("sub", { parentItemId: "item-one", status: "DONE", done: true, priorStatus: "TODO" });
    const completed = workspace([operation("/api/items/item-one", "PATCH", { done: true, ifDue: "2026-10-06" })]);
    const rolled = reconcileSnapshot("/api/items?projectId=project-one", [current, sub], completed) as Item[];
    expect(rolled[1]).toMatchObject({ status: "TODO", done: false, priorStatus: null });
    const undone = workspace([operation("/api/items/item-one", "PATCH", { dueDate: "2026-10-06", repeatCount: 0, retickSubitems: ["sub"] })]);
    const [parent, again] = reconcileSnapshot("/api/items?projectId=project-one", rolled, undone) as Item[];
    expect(again).toMatchObject({ status: "DONE", done: true, priorStatus: "TODO" });
    expect(parent).not.toHaveProperty("retickSubitems");
  });

  it("projects a queued Project background over the stored Project, and the acknowledged reply keeps it", () => {
    const stored = { id: "project-one", name: "Hangar", background: null, version: 3, lists: [] };
    const pick = operation("/api/projects/project-one", "PATCH", { background: "teal" });
    const clear = operation("/api/projects/project-one", "PATCH", { background: null }, { id: "clear" });
    expect(reconcileSnapshot("/api/projects/project-one", stored, workspace([pick], { "/api/projects/project-one": stored }))).toMatchObject({ name: "Hangar", background: "teal" });
    expect(reconcileSnapshot("/api/projects/project-one", stored, workspace([pick, clear], { "/api/projects/project-one": stored }))).toMatchObject({ background: null });
    const replies = acknowledgeReplies(workspace([pick], { "/api/projects/project-one": stored }), pick, JSON.stringify({ ...stored, background: "teal", version: 4 }));
    expect(JSON.parse(replies["/api/projects/project-one"]!.body)).toMatchObject({ background: "teal", version: 4 });
  });

  it("projects a queued list before its dependent item and keeps that item's create id", () => {
    const record = workspace([
      operation("/api/lists", "POST", { id: "new-list", projectId: "project-one", name: "Doing", statusRole: "DOING" }),
      operation("/api/items", "POST", { id: "new-item", listId: "new-list", title: "New Item" }),
    ], { "/api/projects/project-one": { id: "project-one", lists: [] } });
    expect(projectFor(record, "/api/items", { listId: "new-list" })).toBe("project-one");
    const project = reconcileSnapshot("/api/projects/project-one", { id: "project-one", lists: [] }, record) as { lists: Array<{ id: string }> };
    expect(project.lists).toMatchObject([{ id: "new-list" }]);
    const [created] = reconcileSnapshot("/api/items?projectId=project-one", [], record) as Item[];
    expect(created).toMatchObject({ id: "new-item", listId: "new-list", projectId: "project-one", title: "New Item", status: "DOING", version: 0 });
  });

  it("gives a queued list the role its name reads as, on create and on rename, unless a role was picked", () => {
    const record = workspace([
      operation("/api/lists", "POST", { id: "added", projectId: "project-one", name: "List 2" }),
      operation("/api/items", "POST", { id: "before-name", listId: "added", title: "Before the name" }),
      operation("/api/lists/added", "PATCH", { name: "Done" }),
      operation("/api/items", "POST", { id: "after-name", listId: "added", title: "After the name" }),
      operation("/api/lists", "POST", { id: "named", projectId: "project-one", name: "In review" }),
      operation("/api/lists", "POST", { id: "picked", projectId: "project-one", name: "Done", statusRole: null }),
      operation("/api/lists/picked", "PATCH", { name: "Done ✅" }),
    ], { "/api/projects/project-one": { id: "project-one", lists: [] } });
    const project = reconcileSnapshot("/api/projects/project-one", { id: "project-one", lists: [] }, record) as { lists: Array<{ id: string }> };
    expect(project.lists).toMatchObject([
      { id: "added", name: "Done", statusRole: "DONE", statusRolePinned: false },
      { id: "named", statusRole: "REVIEW", statusRolePinned: false },
      { id: "picked", name: "Done ✅", statusRole: null, statusRolePinned: true },
    ]);
    const rows = reconcileSnapshot("/api/items?projectId=project-one", [], record) as Item[];
    expect(rows.find((row) => row.id === "before-name")).toMatchObject({ status: null, done: false });
    expect(rows.find((row) => row.id === "after-name")).toMatchObject({ status: "DONE", done: true });
  });

  it("uses list roles at the dependent create's position, honoring earlier patches and explicit item statuses", () => {
    const record = workspace([
      operation("/api/lists", "POST", { id: "new-list", projectId: "project-one", name: "Doing", statusRole: "TODO" }),
      operation("/api/lists/new-list", "PATCH", { statusRole: "DOING" }),
      operation("/api/items", "POST", { id: "inherited-item", listId: "new-list", title: "Inherited" }),
      operation("/api/items", "POST", { id: "explicit-item", listId: "new-list", title: "Explicit", status: "BACKLOG" }),
      operation("/api/lists/new-list", "PATCH", { statusRole: "DONE", applyToExisting: false }),
    ]);
    const rows = reconcileSnapshot("/api/items?projectId=project-one", [], record) as Item[];
    expect(rows.find((row) => row.id === "inherited-item")).toMatchObject({ status: "DOING", done: false });
    expect(rows.find((row) => row.id === "explicit-item")).toMatchObject({ status: "BACKLOG", done: false });
  });

  it("projects a dependent comment create and edit once while preserving remote comments", () => {
    const record = workspace([
      operation("/api/items", "POST", { id: "new-item", listId: "list-one", title: "New Item" }),
      operation("/api/items/new-item/comments", "POST", { id: "new-comment", body: "Initial draft" }),
      operation("/api/comments/new-comment", "PATCH", { body: "Edited draft" }),
    ]);
    const remote = { comments: [{ id: "remote-comment", body: "Remote reply", version: 2 }], assigneeIds: ["someone"] };
    const projected = reconcileSnapshot("/api/items/new-item/details", remote, record) as typeof remote;
    expect(projected.comments).toHaveLength(2);
    expect(projected.comments[0]).toEqual(remote.comments[0]);
    expect(projected.comments[1]).toMatchObject({ id: "new-comment", body: "Edited draft", authorId: "writer", version: 0 });
    expect(projected.assigneeIds).toEqual(["someone"]);
    const confirmed = { comments: [{ id: "new-comment", body: "Server-confirmed comment", version: 1 }] };
    expect((reconcileSnapshot("/api/items/new-item/details", confirmed, record) as typeof confirmed).comments).toHaveLength(1);
  });

  it("never resurrects missing server rows from edits, or refused creates after access loss", () => {
    const deleted = workspace([operation("/api/items/item-one", "PATCH", { description: "Saved text" })]);
    expect(reconcileSnapshot("/api/items?projectId=project-one", [], deleted)).toEqual([]);
    for (const status of [403, 404]) {
      const lost = workspace([operation("/api/items", "POST", { id: "new-item", listId: "list-one", title: "Kept for recovery" }, { state: "failed", status })], { "/api/projects/project-one": { id: "project-one", lists: [{ id: "list-one", projectId: "project-one" }] } });
      expect(reconcileSnapshot("/api/items?projectId=project-one", [], lost)).toEqual([]);
      expect(lost.operations[0]?.body).toContain("Kept for recovery");
    }
  });

  it("files a Project with a queued group move last in its new group, once, until the server's groups have it", () => {
    const groups = [
      { id: "group-one", projects: [{ id: "project-one", groupId: "group-one", name: "Moving", role: "owner", version: 2 }, { id: "project-two", groupId: "group-one", version: 1 }] },
      { id: "group-two", projects: [{ id: "project-three", groupId: "group-two", version: 1 }] },
    ];
    const ids = (value: unknown) => (value as typeof groups).map((g) => g.projects.map((p) => p.id));
    const move = operation("/api/projects/project-one/group", "POST", { groupId: "group-two" });
    const moved = reconcileSnapshot("/api/groups", groups, workspace([move])) as typeof groups;
    expect(ids(moved)).toEqual([["project-two"], ["project-three", "project-one"]]);
    expect(moved[1]!.projects[1]).toEqual({ ...groups[0]!.projects[0], groupId: "group-two" });
    // A fresh snapshot that already has it there keeps it in its place
    const served = [{ ...groups[0]!, projects: [groups[0]!.projects[1]!] }, { ...groups[1]!, projects: [{ ...groups[0]!.projects[0]!, groupId: "group-two" }, groups[1]!.projects[0]!] }];
    expect(ids(reconcileSnapshot("/api/groups", served, workspace([move])))).toEqual([["project-two"], ["project-one", "project-three"]]);
    // Its Undo, queued behind it, brings it back (last, as the server does), without the Item keys it carries
    const undo = operation("/api/projects/project-one/group", "POST", { groupId: "group-one", keys: [{ itemId: "item-one", keyNumber: 1 }] }, { id: "undo" });
    const back = reconcileSnapshot("/api/groups", groups, workspace([move, undo])) as typeof groups;
    expect(ids(back)).toEqual([["project-two", "project-one"], ["project-three"]]);
    expect(back[0]!.projects[1]).not.toHaveProperty("keys");
    // A group this reply doesn't hold leaves it where it is, and so does a move the server refused
    expect(reconcileSnapshot("/api/groups", groups, workspace([operation("/api/projects/project-one/group", "POST", { groupId: "group-unknown" })]))).toEqual(groups);
    expect(reconcileSnapshot("/api/groups", groups, workspace([{ ...move, state: "failed", status: 409, error: "Changed elsewhere" }]))).toEqual(groups);
  });

  it("shows a Project's queued visibility only while it is on its way, never one refused or held behind a refused change", () => {
    const project = { id: "project-one", name: "Plans", visibility: "public", lists: [], version: 3 };
    const groups = [{ id: "group-one", projects: [{ id: "project-one", name: "Plans", visibility: "public", version: 3 }] }];
    const hide = operation("/api/projects/project-one", "PATCH", { visibility: "private" });
    const shown = (...operations: SyncOperation[]) => {
      const detail = reconcileSnapshot("/api/projects/project-one", project, workspace(operations)) as typeof project;
      const sidebar = reconcileSnapshot("/api/groups", groups, workspace(operations)) as typeof groups;
      return [detail.visibility, sidebar[0]!.projects[0]!.visibility];
    };
    const refused = { state: "failed" as const, status: 409, error: "Changed elsewhere" };
    const edit = operation("/api/items/item-one", "PATCH", { title: "Draft" }, { id: "edit" });
    expect(shown(hide)).toEqual(["private", "private"]);
    expect(shown(edit, hide)).toEqual(["private", "private"]);
    expect(shown({ ...hide, ...refused })).toEqual(["public", "public"]);
    expect(shown({ ...edit, ...refused }, hide)).toEqual(["public", "public"]);
    // Sent before the refused one, it is on its way
    expect(shown(hide, { ...edit, ...refused })).toEqual(["private", "private"]);
    // Text keeps its draft on screen
    const renamed = { ...operation("/api/projects/project-one", "PATCH", { name: "Draft name" }), ...refused };
    expect(reconcileSnapshot("/api/projects/project-one", project, workspace([renamed]))).toMatchObject({ name: "Draft name", visibility: "public" });
  });

  it("hides dependent subitems for both queued Trash paths and the Undo of adding the Item", () => {
    const rows = [item(), item("child", { parentItemId: "item-one" }), item("other")];
    for (const op of [operation("/api/items/item-one", "DELETE"), operation("/api/items/item-one", "PATCH", { deleted: true }), operation("/api/items/item-one/creation", "DELETE")]) {
      expect((reconcileSnapshot("/api/items?projectId=project-one", rows, workspace([op])) as Item[]).map((row) => row.id)).toEqual(["other"]);
    }
  });

  it("moves complete authoritative rows into destination snapshots and deduplicates their family", () => {
    const root = item("item-one", { description: "Move this note", labelIds: ["label-one"], dueDate: "2026-10-12" });
    const child = item("child", { parentItemId: "item-one", description: "Child note" });
    const record = workspace([operation("/api/items/item-one/move", "POST", { listId: "destination-list", position: 0 })], {
      "/api/items?projectId=project-one": [root, child],
      "/api/items?listId=list-one": [root, child],
      "/api/items/item-one": { id: "item-one", version: 9, title: "Latest target title", listId: "list-one", projectId: "project-one" },
      "/api/projects/project-two": { id: "project-two", lists: [{ id: "destination-list", projectId: "project-two" }] },
    });
    const moved = reconcileSnapshot("/api/items?projectId=project-two", [], record) as Item[];
    expect(moved).toHaveLength(2);
    expect(moved.find((row) => row.id === "item-one")).toMatchObject({ title: "Latest target title", description: "Move this note", labelIds: ["label-one"], dueDate: "2026-10-12", status: "TODO", version: 9, projectId: "project-two", listId: "destination-list" });
    expect(moved.find((row) => row.id === "child")).toMatchObject({ parentItemId: "item-one", description: "Child note", projectId: "project-two", listId: "destination-list" });
  });

  it("gives a queued move a place of its own: the Items there make room, and its Subitems keep their order", () => {
    // In the order they were made, which decides between two at one position
    const rows = ["a", "b", "c", "d", "e"].map((id, position) => item(id, { position, createdAt: `2026-10-0${position + 1}T00:00:00.000Z` }));
    const subs = [item("e1", { parentItemId: "e", position: 0 }), item("e2", { parentItemId: "e", position: 1 })];
    const order = (id: string, position?: number) => {
      const record = workspace([operation(`/api/items/${id}/move`, "POST", { listId: "list-one", position })], { "/api/items?projectId=project-one": [...rows, ...subs], "/api/projects/project-one": { id: "project-one", lists: [{ id: "list-one", projectId: "project-one", statusRole: null }] } });
      const moved = reconcileSnapshot("/api/items?projectId=project-one", [...rows, ...subs], record) as Item[];
      expect(moved.filter((row) => row.parentItemId).map((row) => [row.id, row.position])).toEqual([["e1", 0], ["e2", 1]]);
      const top = moved.filter((row) => !row.parentItemId);
      expect(new Set(top.map((row) => row.position)).size).toBe(5);
      return top.sort((a, b) => a.position - b.position).map((row) => row.id).join("");
    };
    expect(order("a", 1)).toBe("bacde");
    expect(order("b", 3)).toBe("acdbe");
    expect(order("e", 0)).toBe("eabcd");
    expect(order("a")).toBe("bcdea");
  });

  it("gives a queued move the Status its new List sets, as the live move predicts", () => {
    const rows = [item("item-one", { status: "DOING" }), item("child", { parentItemId: "item-one" })];
    const lists = [{ id: "list-one", projectId: "project-one", statusRole: "DOING" }, { id: "done-list", projectId: "project-one", statusRole: "DONE" }, { id: "plain-list", projectId: "project-one", statusRole: null }];
    const project = { id: "project-one", linkStatuses: true, lists };
    const move = (listId: string, saved: unknown, before: SyncOperation[] = []) => {
      const record = workspace([...before, operation("/api/items/item-one/move", "POST", { listId, position: 0 })], { "/api/items?projectId=project-one": rows, "/api/projects/project-one": saved });
      return reconcileSnapshot("/api/items?projectId=project-one", rows, record) as Item[];
    };
    const moved = move("done-list", project);
    expect(moved.find((row) => row.id === "item-one")).toMatchObject({ listId: "done-list", status: "DONE", done: true, priorStatus: "DOING" });
    // Its Subitems go along and keep their own Status, as on the server
    expect(moved.find((row) => row.id === "child")).toMatchObject({ listId: "done-list", status: "TODO", done: false });
    expect(move("done-list", { ...project, linkStatuses: false }).find((row) => row.id === "item-one")).toMatchObject({ listId: "done-list", status: "DOING", done: false });
    expect(move("plain-list", project).find((row) => row.id === "item-one")).toMatchObject({ listId: "plain-list", status: "DOING" });
    // A role given to the List by a write queued before the move counts
    expect(move("plain-list", project, [operation("/api/lists/plain-list", "PATCH", { statusRole: "BACKLOG" })]).find((row) => row.id === "item-one")).toMatchObject({ listId: "plain-list", status: "BACKLOG" });
  });

  it("brings a List back from the Trash at its place with its Items, and takes a List deleted forever out of the Trash", () => {
    const trashed = [item("seeds", { listId: "list-one", deletedAt: now, trashedListId: "garden" }), item("soil", { listId: "list-one", deletedAt: now, trashedListId: "garden" }), item("before", { listId: "list-one", deletedAt: now, trashedListId: "garden" }), item("elsewhere", { deletedAt: now })];
    const archive = { projects: [], items: trashed, lists: [{ id: "garden", projectId: "project-one", projectName: "Home", name: "Garden", icon: null, color: null, statusRole: "CANCELED", statusRolePinned: false, position: 1, hidden: false, externalId: "g1", deletedAt: now, itemIds: ["seeds", "soil"], itemCount: 2 }] };
    const project = { id: "project-one", lists: [{ id: "list-one", projectId: "project-one", name: "To-do", position: 0 }, { id: "list-two", projectId: "project-one", name: "Later", position: 1 }] };
    const restore = operation("/api/archive/lists/garden/restore", "POST");
    expect(resourceFor(restore.path, {})).toBe("lists/garden");
    const record = workspace([restore], { "/api/archive": archive, "/api/projects/project-one": project, "/api/items?projectId=project-one": [] });
    const lists = (reconcileSnapshot("/api/projects/project-one", project, record) as typeof project).lists;
    expect(lists.map((l) => [l.id, l.position])).toEqual([["list-one", 0], ["garden", 1], ["list-two", 2]]);
    expect(lists[1]).toMatchObject({ name: "Garden", statusRole: "CANCELED", count: 2 });
    expect((reconcileSnapshot("/api/items?projectId=project-one", [], record) as Item[]).map((row) => [row.id, row.listId, row.deletedAt])).toEqual([["seeds", "garden", null], ["soil", "garden", null]]);
    const left = reconcileSnapshot("/api/archive", archive, record) as typeof archive;
    expect([left.lists, left.items.map((row) => row.id)]).toEqual([[], ["before", "elsewhere"]]);
    // Deleted forever: the entry, and every Item of it still in the Trash
    const gone = reconcileSnapshot("/api/archive", archive, workspace([operation("/api/archive/lists/garden", "DELETE")], { "/api/archive": archive })) as typeof archive;
    expect([gone.lists, gone.items.map((row) => row.id)]).toEqual([[], ["elsewhere"]]);
    // The server's answer settles it in the same place, the stored Lists and Items included
    const answer = { list: { id: "garden", projectId: "project-one", name: "Garden", statusRole: "CANCELED", position: 1, version: 1 }, items: [item("seeds", { listId: "garden", trashedListId: null, version: 9 }), item("soil", { listId: "garden", trashedListId: null, version: 9 })] };
    const replies = acknowledgeReplies(record, restore, JSON.stringify(answer));
    expect((JSON.parse(replies["/api/projects/project-one"]!.body) as typeof project).lists.map((l) => l.id)).toEqual(["list-one", "garden", "list-two"]);
    expect((JSON.parse(replies["/api/items?projectId=project-one"]!.body) as Item[]).map((row) => [row.id, row.listId])).toEqual([["seeds", "garden"], ["soil", "garden"]]);
    expect((JSON.parse(replies["/api/archive"]!.body) as typeof archive).lists).toEqual([]);
    // Device storage keeps no archive: the answer alone places the List
    const stored = workspace([restore], { "/api/projects/project-one": project });
    expect((JSON.parse(acknowledgeReplies(stored, restore, JSON.stringify(answer))["/api/projects/project-one"]!.body) as typeof project).lists.map((l) => l.id)).toEqual(["list-one", "garden", "list-two"]);
  });

  it("keeps each List's Items its own when two Lists in the Trash have them waiting in the same List", () => {
    const waiting = [item("first-one", { listId: "list-one", deletedAt: now, trashedListId: "first" }), item("holder-one", { listId: "list-one", deletedAt: now, trashedListId: "holder" })];
    const entry = (id: string, name: string, itemIds: string[]) => ({ id, projectId: "project-one", projectName: "Home", name, icon: null, color: null, statusRole: null, statusRolePinned: false, position: 1, hidden: false, externalId: null, deletedAt: now, itemIds, itemCount: itemIds.length });
    const archive = { projects: [], items: waiting, lists: [entry("holder", "Holder", ["holder-one"]), entry("first", "First", ["first-one"])] };
    const restore = operation("/api/archive/lists/holder/restore", "POST");
    const record = workspace([restore], { "/api/archive": archive, "/api/items?projectId=project-one": [] });
    expect((reconcileSnapshot("/api/items?projectId=project-one", [], record) as Item[]).map((row) => [row.id, row.listId])).toEqual([["holder-one", "holder"]]);
    const left = reconcileSnapshot("/api/archive", archive, record) as typeof archive;
    expect([left.lists.map((l) => l.id), left.items.map((row) => row.id)]).toEqual([["first"], ["first-one"]]);
    const gone = reconcileSnapshot("/api/archive", archive, workspace([operation("/api/archive/lists/holder", "DELETE")], { "/api/archive": archive })) as typeof archive;
    expect([gone.lists.map((l) => l.id), gone.items.map((row) => row.id)]).toEqual([["first"], ["first-one"]]);
  });

  it("projects profile fields alongside preferences while preserving fresh account data", () => {
    const record = workspace([
      operation("/api/me", "PATCH", { name: "Local name", nickname: "local", avatarColor: "teal" }),
      operation("/api/me/prefs", "PATCH", { theme: "dark" }),
    ]);
    const remote = { id: "writer", name: "Remote name", nickname: "old", avatarColor: "blue", email: "new-address@example.test", prefs: { theme: "light", notifyAssignments: false } };
    expect(reconcileSnapshot("/api/me", remote, record)).toEqual({ ...remote, name: "Local name", nickname: "local", avatarColor: "teal", prefs: { theme: "dark", notifyAssignments: false } });
    expect(remote.name).toBe("Remote name");
  });

  it("projects reaction toggles for the actor without replacing comment text or other people's reactions", () => {
    const remote = { comments: [{ id: "comment-one", body: "Keep remote text", version: 4, reactions: [{ commentId: "comment-one", userId: "other", emoji: "👍" }] }], attachments: [] };
    const add = operation("/api/comments/comment-one/reactions", "POST", { emoji: "👍" });
    const first = reconcileSnapshot("/api/items/item-one/details", remote, workspace([add])) as typeof remote;
    expect(first.comments[0]).toEqual({ ...remote.comments[0], reactions: [...remote.comments[0]!.reactions, { commentId: "comment-one", userId: "writer", emoji: "👍" }] });
    const second = reconcileSnapshot("/api/items/item-one/details", remote, workspace([add, { ...add, id: "toggle-again" }])) as typeof remote;
    expect(second.comments).toEqual(remote.comments);
    const unknownDelete = workspace([operation("/api/comments/comment-one/reactions/%F0%9F%91%8D", "DELETE")]);
    expect(reconcileSnapshot("/api/items/item-one/details", remote, unknownDelete)).toEqual(remote);
    expect(remote.comments[0]!.reactions).toHaveLength(1);
  });

  it("captures reaction intent from previous pending projections without changing its replay body", () => {
    const path = "/api/comments/comment-one/reactions";
    const record = workspace([], { "/api/items/item-one/details": { comments: [{ id: "comment-one", itemId: "item-one", reactions: [] }] } });
    const draft = operation(path, "POST", { emoji: "👍" });
    const originalBody = draft.body;
    expect(reactionIntent(record, draft)).toBe(true);
    record.operations.push({ ...draft, reactionActive: true });
    expect(reactionIntent(record, draft)).toBe(false);
    expect(draft.body).toBe(originalBody);
    expect(reactionIntent(record, operation("/api/comments/comment-one", "PATCH", { body: "Edit" }))).toBeUndefined();
    expect(reactionIntent(workspace(), draft)).toBeUndefined();
  });

  it("keeps desired reaction state when incoming snapshots already include a committed toggle", () => {
    const mine = { commentId: "comment-one", userId: "writer", emoji: "👍" };
    const other = { commentId: "comment-one", userId: "other", emoji: "👍" };
    const draft = operation("/api/comments/comment-one/reactions", "POST", { emoji: "👍" }, { reactionActive: true });
    const record = workspace([draft]);
    const confirmed = { comments: [{ id: "comment-one", body: "Fresh remote text", version: 5, reactions: [mine, other] }] };
    const projected = reconcileSnapshot("/api/items/item-one/details", confirmed, record) as typeof confirmed;
    expect(projected.comments[0]).toEqual(confirmed.comments[0]);
    const remove = workspace([{ ...draft, reactionActive: false }]);
    const alreadyRemoved = { comments: [{ ...confirmed.comments[0], reactions: [other] }] };
    expect(reconcileSnapshot("/api/items/item-one/details", alreadyRemoved, remove)).toEqual(alreadyRemoved);
    expect((reconcileSnapshot("/api/items/item-one/details", confirmed, remove) as typeof confirmed).comments[0]?.reactions).toEqual([other]);
  });

  it("captures reaction intent on a comment whose create is still queued", () => {
    const record = workspace([operation("/api/items/new-item/comments", "POST", { id: "new-comment", body: "Draft comment" })]);
    const draft = operation("/api/comments/new-comment/reactions", "POST", { emoji: "👍" });
    expect(reactionIntent(record, draft)).toBe(true);
    record.operations.push({ ...draft, reactionActive: true });
    expect(reactionIntent(record, draft)).toBe(false);
  });

  it("keeps pending comment edits when toggling reactions and deletes only the exact comment route", () => {
    const snapshot = { comments: [{ id: "comment-one", body: "Remote", reactions: [{ commentId: "comment-one", userId: "writer", emoji: "👍" }, { commentId: "comment-one", userId: "writer", emoji: "❤️" }] }, { id: "comment-two", body: "Other", reactions: [] }] };
    const edited = workspace([operation("/api/comments/comment-one", "PATCH", { body: "Saved draft" }), operation("/api/comments/comment-one/reactions", "POST", { emoji: "👍" })]);
    const result = reconcileSnapshot("/api/items/item-one/details", snapshot, edited) as typeof snapshot;
    expect(result.comments[0]).toMatchObject({ body: "Saved draft", reactions: [{ userId: "writer", emoji: "❤️" }] });
    expect(result.comments[1]).toEqual(snapshot.comments[1]);
    const deleted = reconcileSnapshot("/api/items/item-one/details", snapshot, workspace([operation("/api/comments/comment-one", "DELETE")])) as typeof snapshot;
    expect(deleted.comments.map((comment) => comment.id)).toEqual(["comment-two"]);
  });

  it("projects attachment rename and removal without resurrecting deleted files or changing comments", () => {
    const snapshot = { comments: [{ id: "comment-one", body: "Remote note" }], attachments: [{ id: "attachment-one", name: "remote.txt", size: 23, version: 4 }, { id: "attachment-two", name: "other.txt", size: 7, version: 2 }] };
    const renamed = reconcileSnapshot("/api/items/item-one/details", snapshot, workspace([operation("/api/attachments/attachment-one", "PATCH", { name: "local.txt" })])) as typeof snapshot;
    expect(renamed.attachments[0]).toEqual({ ...snapshot.attachments[0], name: "local.txt" });
    expect(renamed.comments).toEqual(snapshot.comments);
    const removed = reconcileSnapshot("/api/items/item-one/details", snapshot, workspace([operation("/api/attachments/attachment-one", "DELETE")])) as typeof snapshot;
    expect(removed.attachments.map((attachment) => attachment.id)).toEqual(["attachment-two"]);
    const missing = reconcileSnapshot("/api/items/item-one/details", { attachments: [] }, workspace([operation("/api/attachments/attachment-one", "PATCH", { name: "saved.txt" })])) as { attachments: unknown[] };
    expect(missing.attachments).toEqual([]);
    expect(snapshot.attachments[0]!.name).toBe("remote.txt");
  });

  it("keeps the original filename after a saved rename fails validation", () => {
    const snapshot = { attachments: [{ id: "file-one", name: "sample.pdf" }, { id: "file-two", name: "notes.txt" }] };
    const rejected = { ...operation("/api/attachments/file-one", "PATCH", { name: "sample.exe" }), state: "failed" as const, status: 422 };
    const next = operation("/api/attachments/file-two", "PATCH", { name: "reviewed.txt" });
    expect(reconcileSnapshot("/api/items/item-one/details", snapshot, workspace([rejected, next]))).toEqual({
      attachments: [snapshot.attachments[0], { id: "file-two", name: "reviewed.txt" }],
    });
  });

  it("shows the labels a queued Item names before the server makes them, once each", () => {
    const project = { id: "project-one", lists: [{ id: "list-one", projectId: "project-one", name: "To-do", statusRole: "TODO" }] };
    const record = workspace([operation("/api/items", "POST", { id: "new-item", title: "Book the hangar", listId: "list-one", newLabels: [{ id: "fuel", name: "Fuel", color: "blue" }, { id: "dup", name: "logistics", color: "red" }] })], { "/api/projects/project-one": project });
    const labels = reconcileSnapshot("/api/labels?projectId=project-one", [{ id: "logistics", projectId: "project-one", name: "Logistics", color: "teal", position: 0 }], record) as Array<{ id: string; name: string }>;
    expect(labels.map((l) => l.id)).toEqual(["logistics", "fuel"]);
    expect(reconcileSnapshot("/api/labels?projectId=project-two", [], record)).toEqual([]);
    const items = reconcileSnapshot("/api/items?projectId=project-one", [], record) as Item[];
    expect(items.find((row) => row.id === "new-item")?.labelIds).toEqual(["fuel", "dup"]);
  });

  it("keeps unrelated incoming label and assignee changes when projecting unsent sets", () => {
    const snapshot = [item("item-one", { labelIds: ["remote-label"], assigneeIds: ["remote-person"], attachmentCount: 3 }), item("other", { labelIds: ["untouched"] })];
    const record = workspace([operation("/api/items/item-one/labels", "PUT", { labelIds: ["local-label"] })]);
    const projected = reconcileSnapshot("/api/items?projectId=project-one", snapshot, record) as Item[];
    expect(projected[0]).toMatchObject({ labelIds: ["local-label"], assigneeIds: ["remote-person"], attachmentCount: 3 });
    expect(projected[1]).toEqual(snapshot[1]);
  });

  it("projects a queued Blocked by or Blocks onto the blocked Item's blockers, and its removal", () => {
    const snapshot = [item("quote"), item("renew"), item("other", { blockedBy: ["quote"] })];
    const path = "/api/items?projectId=project-one";
    const blockedBy = operation("/api/items/renew/relations", "POST", { targetId: "quote", type: "blocked_by" });
    const blocks = operation("/api/items/quote/relations", "POST", { targetId: "other", type: "blocks" }, { id: "blocks" });
    const related = operation("/api/items/renew/relations", "POST", { targetId: "other", type: "related" }, { id: "related" });
    const added = reconcileSnapshot(path, snapshot, workspace([blockedBy, blocks, related])) as Item[];
    expect(added.map((row) => row.blockedBy)).toEqual([[], ["quote"], ["quote"]]);
    const removed = operation("/api/items/other/relations", "DELETE", { targetId: "quote", type: "blocked_by" }, { id: "removed" });
    const unblocks = operation("/api/items/quote/relations", "DELETE", { targetId: "renew", type: "blocks" }, { id: "unblocks" });
    expect((reconcileSnapshot(path, added, workspace([removed, unblocks])) as Item[]).map((row) => row.blockedBy)).toEqual([[], [], []]);
    // A row stored before the API had blockers takes the new one too.
    const { blockedBy: _old, ...stored } = item("renew");
    expect((reconcileSnapshot(path, [stored], workspace([blockedBy])) as Item[])[0]?.blockedBy).toEqual(["quote"]);
  });

  it("keeps an acknowledged Blocked by in the reply base until the change feed brings the row", () => {
    const op = operation("/api/items/renew/relations", "POST", { targetId: "quote", type: "blocked_by" });
    const record = workspace([op], { "/api/items?projectId=project-one": [item("quote"), item("renew")] });
    const replies = acknowledgeReplies(record, op, JSON.stringify({ targetId: "quote", type: "blocked_by" }));
    const base = JSON.parse(replies["/api/items?projectId=project-one"]!.body) as Item[];
    expect(base.find((row) => row.id === "renew")?.blockedBy).toEqual(["quote"]);
  });
});


describe("confirmed reply durability", () => {
  it("retains acknowledged creates and comments after queue removal without a followup read", () => {
    const create = operation("/api/items", "POST", { id: "new-item", listId: "list-one", title: "Draft title" });
    let record = workspace([create], { "/api/items?projectId=project-one": [], "/api/items/new-item/details": { comments: [], attachments: [] } });
    const actual = item("new-item", { title: "Canonical created title", version: 1, keyNumber: 12 });
    record = { ...record, replies: acknowledgeReplies(record, create, JSON.stringify(actual)), operations: [] };
    expect(reconcileSnapshot("/api/items?projectId=project-one", JSON.parse(record.replies["/api/items?projectId=project-one"]!.body), record)).toMatchObject([{ id: "new-item", title: "Canonical created title", version: 1, keyNumber: 12 }]);
    const add = operation("/api/items/new-item/comments", "POST", { id: "comment-one", body: " Draft comment " });
    const comment = { id: "comment-one", itemId: "new-item", body: "Draft comment", version: 1, authorId: "writer", reactions: [], createdAt: now, updatedAt: now };
    record = { ...record, operations: [add], replies: acknowledgeReplies(record, add, JSON.stringify(comment)) };
    record.operations = [];
    expect(JSON.parse(record.replies["/api/items/new-item/details"]!.body).comments).toEqual([comment]);
  });

  it("folds only the acknowledged edit, leaving other pending fields out of the reply base", () => {
    const acknowledged = operation("/api/items/item-one", "PATCH", { description: "Confirmed note" });
    const pending = operation("/api/items/item-one", "PATCH", { title: "Unsent title" }, { id: "other-op" });
    const original = item("item-one", { title: "Latest remote title", description: "Old note", dueDate: "2026-10-12" });
    const record = workspace([acknowledged, pending], { "/api/items?projectId=project-one": [original] });
    const canonical = { ...original, description: "Confirmed note", version: 8 };
    const replies = acknowledgeReplies(record, acknowledged, JSON.stringify({ ...canonical, occurrence: null }));
    const [base] = JSON.parse(replies["/api/items?projectId=project-one"]!.body) as Item[];
    expect(base).toMatchObject({ title: "Latest remote title", description: "Confirmed note", dueDate: "2026-10-12", version: 8 });
    expect(base).not.toHaveProperty("occurrence");
    expect(JSON.parse(record.replies["/api/items?projectId=project-one"]!.body)[0].description).toBe("Old note");
    const remaining = { ...record, replies, operations: [pending] };
    expect((reconcileSnapshot("/api/items?projectId=project-one", [base], remaining) as Item[])[0]?.title).toBe("Unsent title");
  });

  it("retains the exact acknowledged recurrence instead of replaying completion after reload", () => {
    const before = item("item-one", { dueDate: "2026-10-06", startDate: "2026-10-05", repeatRule: { freq: "daily", interval: 1 }, repeatCount: 0 });
    const done = operation("/api/items/item-one", "PATCH", { done: true, ifDue: "2026-10-06" });
    const after = { ...before, dueDate: "2026-10-07", startDate: "2026-10-06", repeatCount: 1, version: 8 };
    const record = workspace([done], { "/api/items?projectId=project-one": [before] });
    const replies = acknowledgeReplies(record, done, JSON.stringify({ ...after, occurrence: { from: "2026-10-06", next: "2026-10-07", count: 1, ended: false } }));
    const emptyQueue = { ...record, replies, operations: [] };
    const [restored] = reconcileSnapshot("/api/items?projectId=project-one", JSON.parse(replies["/api/items?projectId=project-one"]!.body), emptyQueue) as Item[];
    expect(restored).toMatchObject({ dueDate: "2026-10-07", startDate: "2026-10-06", repeatCount: 1, done: false, version: 8 });
  });

  it("preserves a newer authoritative snapshot that arrived before an older delayed acknowledgment", () => {
    const latest = item("item-one", { description: "Later remote edit", version: 10, dueDate: "2026-10-12" });
    const op = operation("/api/items/item-one", "PATCH", { description: "Earlier own edit" });
    const record = workspace([op], { "/api/items?projectId=project-one": [latest] });
    const replies = acknowledgeReplies(record, op, JSON.stringify({ ...latest, description: "Earlier own edit", version: 8 }));
    expect(JSON.parse(replies["/api/items?projectId=project-one"]!.body)).toEqual([latest]);
  });

  it("stores confirmed comment, attachment, list, project and group fields and versions", () => {
    let record = workspace([], {
      "/api/items/item-one/details": { comments: [{ id: "comment-one", itemId: "item-one", body: "Old", reactions: [], version: 1 }], attachments: [{ id: "attachment-one", itemId: "item-one", name: "old.txt", version: 1 }] },
      "/api/projects/project-one": { id: "project-one", groupId: "group-one", name: "Old project", version: 1, lists: [{ id: "list-one", projectId: "project-one", name: "Old list", version: 1 }] },
      "/api/groups": [{ id: "group-one", name: "Old group", version: 1, projects: [{ id: "project-one", groupId: "group-one", name: "Old project", version: 1 }] }],
    });
    for (const [path, body, canonical] of [
      ["/api/comments/comment-one", { body: "Local comment" }, { id: "comment-one", itemId: "item-one", body: "Confirmed comment", reactions: [], version: 2 }],
      ["/api/attachments/attachment-one", { name: "local.txt" }, { id: "attachment-one", itemId: "item-one", name: "confirmed.txt", version: 2 }],
      ["/api/lists/list-one", { name: "Local list" }, { list: { id: "list-one", projectId: "project-one", name: "Confirmed list", version: 2 }, rewritten: 0 }],
      ["/api/projects/project-one", { name: "Local project" }, { id: "project-one", groupId: "group-one", name: "Confirmed project", version: 2 }],
      ["/api/groups/group-one", { name: "Local group" }, { id: "group-one", name: "Confirmed group", version: 2 }],
    ] as const) record = { ...record, replies: acknowledgeReplies(record, operation(path, "PATCH", body), JSON.stringify(canonical)) };
    expect(rowFor(record, "comments/comment-one")).toMatchObject({ body: "Confirmed comment", version: 2 });
    expect(rowFor(record, "attachments/attachment-one")).toMatchObject({ name: "confirmed.txt", version: 2 });
    expect(rowFor(record, "lists/list-one")).toMatchObject({ name: "Confirmed list", version: 2 });
    expect(rowFor(record, "projects/project-one")).toMatchObject({ name: "Confirmed project", version: 2 });
    expect(rowFor(record, "groups/group-one")).toMatchObject({ name: "Confirmed group", version: 2 });
  });

  it("keeps an acknowledged group move in its new group with the server's row and the fields only the sidebar has", () => {
    const record = workspace([], { "/api/groups": [{ id: "group-one", projects: [{ id: "project-one", groupId: "group-one", name: "Moving", role: "owner", version: 2 }] }, { id: "group-two", projects: [] }] });
    const replies = acknowledgeReplies(record, operation("/api/projects/project-one/group", "POST", { groupId: "group-two" }), JSON.stringify({ project: { id: "project-one", groupId: "group-two", name: "Moving", position: 0, version: 3 }, rekeyed: 4, restore: { groupId: "group-one", keys: [] } }));
    expect(JSON.parse(replies["/api/groups"]!.body)).toEqual([{ id: "group-one", projects: [] }, { id: "group-two", projects: [{ id: "project-one", groupId: "group-two", name: "Moving", role: "owner", position: 0, version: 3 }] }]);
  });

  it("preserves normalized cached preferences when confirming profile updates and flat preference responses", () => {
    let record = workspace([], { "/api/me": { id: "writer", name: "Old name", prefs: { theme: "light", notifyAssignments: false, notifyWatched: true } } });
    record = { ...record, replies: acknowledgeReplies(record, operation("/api/me", "PATCH", { name: "New name" }), JSON.stringify({ id: "writer", name: "New name", prefs: { theme: "light" } })) };
    expect(JSON.parse(record.replies["/api/me"]!.body).prefs.notifyAssignments).toBe(false);
    record = { ...record, replies: acknowledgeReplies(record, operation("/api/me/prefs", "PATCH", { theme: "dark" }), JSON.stringify({ theme: "dark", notifyAssignments: false, notifyWatched: true })) };
    expect(JSON.parse(record.replies["/api/me"]!.body)).toMatchObject({ name: "New name", prefs: { theme: "dark", notifyAssignments: false, notifyWatched: true } });
  });

  it("enriches acknowledged restores missing from live caches with saved relations and pointer state", () => {
    const archived = item("item-one", { archivedAt: now, labelIds: ["label-one"], assigneeIds: ["person-one"], attachmentCount: 2 });
    const op = operation("/api/items/item-one", "PATCH", { archived: false });
    const record = workspace([op], { "/api/items?projectId=project-one": [], "/api/archive": { items: [archived], projects: [] }, "/api/items/item-one": { id: "item-one", version: 7, title: "Server title", projectId: "project-one", listId: "list-one", state: "archived" } });
    const { labelIds: _labels, assigneeIds: _assignees, attachmentCount: _attachments, ...databaseRow } = archived;
    const replies = acknowledgeReplies(record, op, JSON.stringify({ ...databaseRow, archivedAt: null, version: 8, occurrence: null }));
    expect(JSON.parse(replies["/api/items?projectId=project-one"]!.body)[0]).toMatchObject({ labelIds: ["label-one"], assigneeIds: ["person-one"], attachmentCount: 2, version: 8, archivedAt: null });
    expect(JSON.parse(replies["/api/items/item-one"]!.body).state).toBe("live");
    expect(JSON.parse(replies["/api/archive"]!.body).items).toEqual([]);
  });

  it("supplies renderable item relations when only a database mutation row is available", () => {
    const op = operation("/api/items/item-one", "PATCH", { archived: false });
    const record = workspace([op], { "/api/items?projectId=project-one": [] });
    const row = item("item-one", { version: 8 });
    const { labelIds: _labels, assigneeIds: _assignees, attachmentCount: _attachments, ...databaseRow } = row;
    const replies = acknowledgeReplies(record, op, JSON.stringify(databaseRow));
    expect(JSON.parse(replies["/api/items?projectId=project-one"]!.body)[0]).toMatchObject({ labelIds: [], assigneeIds: [], attachmentCount: 0, title: "Server title", version: 8 });
  });

  it("folds canonical rewritten items included with list acknowledgments", () => {
    const before = item("item-one", { status: "TODO" });
    const op = operation("/api/lists/list-one", "PATCH", { statusRole: "DONE", applyToExisting: true });
    const record = workspace([op], { "/api/items?projectId=project-one": [before], "/api/projects/project-one": { id: "project-one", lists: [{ id: "list-one", projectId: "project-one", statusRole: "TODO", version: 1 }] } });
    const replies = acknowledgeReplies(record, op, JSON.stringify({ list: { id: "list-one", projectId: "project-one", statusRole: "DONE", version: 2 }, items: [{ ...before, status: "DONE", done: true, version: 8 }] }));
    expect(JSON.parse(replies["/api/items?projectId=project-one"]!.body)[0]).toMatchObject({ status: "DONE", done: true, version: 8 });
  });

  it("drops an Item whose adding was undone from the stored Items, whether it went for good or to the Trash", () => {
    const record = workspace([], { "/api/items?projectId=project-one": [item(), item("other")] });
    for (const purged of [true, false]) {
      const replies = acknowledgeReplies(record, operation("/api/items/item-one/creation", "DELETE"), JSON.stringify({ purged }));
      expect(JSON.parse(replies["/api/items?projectId=project-one"]!.body).map((row: { id: string }) => row.id)).toEqual(["other"]);
    }
  });

  it("removes bodyless permanent item/project deletes from cached archives without removing unrelated rows", () => {
    const root = item("item-one", { deletedAt: now }), child = item("child", { parentItemId: "item-one", deletedAt: now }), other = item("other", { projectId: "project-two", deletedAt: now });
    const snapshot = { items: [root, child, other], projects: [{ id: "project-one", deletedAt: now }, { id: "project-two", deletedAt: now }] };
    const record = workspace([], { "/api/archive": snapshot, "/api/archive?projectId=project-one": { items: [root, child], projects: [] } });
    const deletedItem = acknowledgeReplies(record, operation("/api/archive/items/item-one", "DELETE"), "");
    expect(JSON.parse(deletedItem["/api/archive"]!.body).items.map((row: { id: string }) => row.id)).toEqual(["other"]);
    const deletedProject = acknowledgeReplies(record, operation("/api/archive/projects/project-one", "DELETE"), "");
    expect(JSON.parse(deletedProject["/api/archive"]!.body)).toEqual({ items: [other], projects: [{ id: "project-two", deletedAt: now }] });
    expect(JSON.parse(deletedProject["/api/archive?projectId=project-one"]!.body).items).toEqual([]);
  });

});

describe("change feed pages", () => {
  const page = (fields: Partial<FeedPage>): FeedPage => ({ cursor: 9, more: false, items: [], lists: [], labels: [], projects: [], groups: [], deleted: [], lost: [], ...fields });
  const scope = "/api/items?projectId=project-one";
  const rows = (record: LocalWorkspace, path = scope) => JSON.parse(record.replies[path]!.body) as Item[];

  it("replaces changed items in the stored replies, keeps the server's order, and moves the cursor", () => {
    const before = workspace([], { [scope]: [item("a", { position: 0 }), item("b", { position: 1 })] });
    const { next, counted, changedItems } = foldFeed(before, page({ items: [item("b", { title: "Renamed", position: 1 })] as FeedPage["items"] }));
    expect(rows(next).map((row) => [row.id, row.title])).toEqual([["a", "Server title"], ["b", "Renamed"]]);
    expect(next.cursor).toBe(9);
    expect(changedItems).toEqual(["b"]);
    // A rename moves no counts, so the Project and sidebar don't need fetching.
    expect(counted.size).toBe(0);
  });

  it("adds new items to the scope they belong to only, and counts the change", () => {
    const inbox = "/api/items";
    const before = workspace([], { [scope]: [item("a")], [inbox]: [item("mine", { projectId: null, listId: "inbox-list" })] });
    const { next, counted } = foldFeed(before, page({ items: [item("new", { position: 5 })] as FeedPage["items"] }));
    expect(rows(next).map((row) => row.id)).toEqual(["a", "new"]);
    expect(rows(next, inbox).map((row) => row.id)).toEqual(["mine"]);
    expect([...counted]).toEqual(["project-one"]);
  });

  it("drops deleted, archived and moved-away items", () => {
    const before = workspace([], { [scope]: [item("gone"), item("archived"), item("moved"), item("kept")] });
    const { next } = foldFeed(before, page({
      deleted: [{ kind: "items", id: "gone", projectId: "project-one" }],
      items: [item("archived", { archivedAt: now }), item("moved", { projectId: "project-two" })] as FeedPage["items"],
    }));
    expect(rows(next).map((row) => row.id)).toEqual(["kept"]);
  });

  it("leaves out rows older than what this device holds: the server read them before an edit confirmed since", () => {
    const labels = "/api/labels?projectId=project-one";
    const label = (id: string, version: number, name: string) => ({ id, version, name, projectId: "project-one" });
    const before = {
      ...workspace([], { [scope]: [item("edited", { title: "Mine", version: 9 }), item("moved-along", { position: 4 }), item("theirs")], [labels]: [label("renamed", 3, "Mine")] }),
      // Confirmed here: the edit, the place a drop gave another Item, and one archived (no longer in the reply)
      versions: { "items/edited": 9, "items/moved-along": 9, "items/archived": 9, "labels/renamed": 3 },
    };
    const { next, counted, changedItems } = foldFeed(before, page({
      items: [item("edited", { version: 8 }), item("moved-along", { version: 8, position: 1 }), item("archived", { version: 8 }), item("theirs", { version: 8, title: "Theirs" })] as FeedPage["items"],
      labels: [label("renamed", 2, "Before")] as unknown as FeedPage["labels"],
    }));
    expect(rows(next).map((row) => [row.id, row.title, row.position])).toEqual([["edited", "Mine", 0], ["theirs", "Theirs", 0], ["moved-along", "Server title", 4]]);
    expect(JSON.parse(next.replies[labels]!.body)).toEqual([label("renamed", 3, "Mine")]);
    expect(changedItems).toEqual(["theirs"]);
    expect(counted.size).toBe(0);
    // The cursor is still the answer's: the next one brings the newer rows.
    expect(next.cursor).toBe(9);
  });

  it("leaves out a row older than the stored one another answer brought, and takes one of the same version", () => {
    const before = workspace([], { [scope]: [item("newer", { title: "Read later", version: 8 }), item("same", { position: 1 })] });
    // A picture's size is written without a new version.
    const { next } = foldFeed(before, page({ items: [item("newer", { title: "Read before" }), item("same", { position: 1, title: "With its size" })] as FeedPage["items"] }));
    expect(rows(next).map((row) => row.title)).toEqual(["Read later", "With its size"]);
  });

  describe("a label deleted and put back with its id (Undo), on a device that remembers a higher number", () => {
    const path = "/api/labels?projectId=project-one";
    const label = (version: number, name: string) => ({ id: "label", version, name, projectId: "project-one" });
    const labels = (changed: unknown[]) => changed as FeedPage["labels"];
    const deleted: FeedPage["deleted"] = [{ kind: "labels", id: "label", projectId: "project-one" }];
    const device = (held: unknown) => ({ ...workspace([], { [path]: [held] }), versions: { "labels/label": 4 } });
    const names = (record: LocalWorkspace) => (JSON.parse(record.replies[path]!.body) as Array<{ name: string }>).map((row) => row.name);

    it("comes back when the deletion and the label arrive in one page", () => {
      expect(names(foldFeed(device(label(4, "Spring")), page({ deleted, labels: labels([label(1, "Spring again")]) })).next)).toEqual(["Spring again"]);
    });

    it("comes back when they arrive in two pages", () => {
      const gone = foldFeed(device(label(4, "Spring")), page({ deleted, more: true })).next;
      expect(names(gone)).toEqual([]);
      expect(names(foldFeed(gone, page({ cursor: 10, labels: labels([label(1, "Spring again")]) })).next)).toEqual(["Spring again"]);
    });

    it("follows its later changes, also for one put back before the server kept the count", () => {
      expect(names(foldFeed(device(label(1, "Spring")), page({ labels: labels([label(2, "Summer")]) })).next)).toEqual(["Summer"]);
    });

    it("comes back in a tab ahead of device storage, after another tab read the deletion", () => {
      const base = device(label(4, "Spring"));
      const stored = foldFeed(base, page({ deleted, more: true })).next;
      const merged = mergeStored({ ...base, lastSynced: "2026-12-23T10:00:00.000Z" }, stored, base);
      expect(names(merged)).toEqual([]);
      expect(names(foldFeed(merged, page({ cursor: 10, labels: labels([label(1, "Spring again")]) })).next)).toEqual(["Spring again"]);
    });
  });

  it("leaves replies it has nothing for untouched", () => {
    const before = workspace([], { [scope]: [item("a")], "/api/groups": [] });
    const { next } = foldFeed(before, page({}));
    expect(next.replies).toEqual(before.replies);
  });
});

// A tab whose save failed holds changes device storage doesn't have; the next save that works writes its copy back merged
// with what is stored then. `base` is what device storage held when the tab last matched it.
describe("writing a tab's copy back after a failed save", () => {
  const edit = (id: string, extra: Partial<SyncOperation> = {}) => operation(`/api/items/${id}`, "PATCH", { done: true }, { id, ...extra });

  it("doesn't bring back an operation the tab discarded, sent or gave a new id meanwhile", () => {
    const discarded = edit("discarded"), sent = edit("sent"), replaced = edit("replaced"), kept = edit("kept");
    const base = workspace([discarded, sent, replaced, kept]);
    const mine = { ...workspace([kept, { ...replaced, id: "replacement", baseVersion: undefined }]), results: { sent: { body: "{}", status: 200, at: 1 } } };
    expect(mergeStored(mine, base, base).operations.map((op) => op.id)).toEqual(["kept", "replacement"]);
  });

  it("doesn't bring back from the tab an operation another tab sent or discarded meanwhile", () => {
    const gone = edit("gone"), kept = edit("kept");
    const base = workspace([gone, kept]);
    expect(mergeStored(workspace([gone, kept, edit("new-here")]), workspace([kept]), base).operations.map((op) => op.id)).toEqual(["kept", "new-here"]);
  });

  it("keeps another tab's new operations after the tab's, and its update to one the tab didn't change", () => {
    const first = edit("first"), next = edit("next", { predecessorId: "first", baseVersion: 3 });
    const base = workspace([first, next]);
    // Another tab sent `first`: `next` now builds on the version it confirmed.
    const stored = workspace([{ ...next, predecessorId: undefined, baseVersion: 4 }, edit("theirs")]);
    const merged = mergeStored(workspace([first, next, edit("mine")]), stored, base).operations;
    expect(merged.map((op) => op.id)).toEqual(["next", "mine", "theirs"]);
    expect(merged[0]).toMatchObject({ predecessorId: undefined, baseVersion: 4 });
  });

  it("keeps what another tab stored: newer replies, higher versions, its results, and the lower feed cursor", () => {
    const base = { ...workspace([], { "/api/groups": ["old"], "/api/items?projectId=one": ["old"], "/api/projects/gone": {} }), versions: { "items/a": 3, "items/b": 2 }, cursor: 10 };
    const mine = {
      ...workspace([], { "/api/groups": ["old"], "/api/items?projectId=one": ["refreshed here"], "/api/archive": ["kept in the tab"] }),
      versions: { "items/a": 4, "items/b": 2 }, results: { here: { body: "{}", status: 200, at: 1 } }, cursor: 12, lastSynced: "2026-12-10T10:00:00.000Z",
    };
    const stored = {
      ...workspace([], { "/api/groups": ["newer"], "/api/items?projectId=one": ["old"], "/api/projects/gone": {}, "/api/items?projectId=two": ["theirs"] }),
      versions: { "items/a": 3, "items/b": 5, "items/c": 1 }, results: { there: { body: "{}", status: 200, at: 2 } }, cursor: 11, lastSynced: "2026-12-10T11:00:00.000Z",
    };
    const merged = mergeStored(mine, stored, base);
    expect(Object.fromEntries(Object.entries(merged.replies).map(([path, reply]) => [path, JSON.parse(reply.body)]))).toEqual({
      "/api/groups": ["newer"], "/api/items?projectId=one": ["refreshed here"], "/api/items?projectId=two": ["theirs"], "/api/archive": ["kept in the tab"],
    });
    expect(merged.versions).toEqual({ "items/a": 4, "items/b": 5, "items/c": 1 });
    expect(Object.keys(merged.results ?? {}).sort()).toEqual(["here", "there"]);
    expect(merged.cursor).toBe(11);
    expect(merged.lastSynced).toBe("2026-12-10T11:00:00.000Z");
  });

  it("keeps everything stored when the tab could read nothing of it (it opened from an empty copy)", () => {
    const stored = { ...workspace([edit("queued")], { "/api/groups": [] }), versions: { "items/a": 7 }, results: { sent: { body: "{}", status: 200, at: 1 } }, cursor: 40 };
    const merged = mergeStored(workspace([edit("mine")], { "/api/me": {} }), stored, workspace());
    expect(merged.operations.map((op) => op.id)).toEqual(["mine", "queued"]);
    expect(Object.keys(merged.replies).sort()).toEqual(["/api/groups", "/api/me"]);
    expect(merged).toMatchObject({ versions: { "items/a": 7 }, cursor: 40 });
    expect(merged.results).toHaveProperty("sent");
  });
});
