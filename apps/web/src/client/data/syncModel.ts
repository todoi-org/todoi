import { ACCOUNT_LIMIT } from "../../shared/accountLimits";
import { listRolePatch, newListRole, type ItemStatus, type ListRole } from "../../shared/item-status";
import type { CreateItemInput, UpdateItemInput } from "../../shared/items";
import type { FeedPage, Item, Label, ProjectDetail } from "./api";
import { optimisticCreate, optimisticMove, optimisticUpdate } from "./itemOptimism";
import { keptOnDevice, type CachedReply, type LocalWorkspace, type SyncOperation } from "./syncStorage";

type Row = Record<string, unknown>;
const object = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
export const operationBody = (op: Pick<SyncOperation, "body">): Row => op.body ? object(JSON.parse(op.body)) : {};

/** An attachment rename that failed validation can never succeed as written. */
export const isRejectedAttachmentRename = (op: Pick<SyncOperation, "path" | "method">, status?: number) =>
  (status === 400 || status === 422) && op.method === "PATCH" && /^\/api\/attachments\/[^/?]+$/.test(op.path);

/** A change of who can see a Project (the Members menu, Project settings) */
export const changesVisibility = (op: Pick<SyncOperation, "path" | "body">) => /^\/api\/projects\/[^/]+$/.test(op.path) && "visibility" in operationBody(op);

/**
 * The visibility changes that aren't on their way: replay stops at a refused change until it is reviewed (sync.ts ›
 * nextUp), so that one and any behind it. The screen shows the server's visibility instead (reconcileSnapshot).
 */
export function heldVisibility(operations: SyncOperation[]): SyncOperation[] {
  const refused = operations.findIndex((op) => op.state === "failed");
  return refused < 0 ? [] : operations.slice(refused).filter(changesVisibility);
}

/**
 * A change refused because it would take an account past its limits (shared/accountLimits.ts): it can't go
 * through as written, and unlike another 403 it says nothing about access, so nothing is purged.
 */
export function isAccountLimitRefusal(status: number, body: string): boolean {
  if (status !== 403) return false;
  try {
    return object(object(JSON.parse(body)).fields).accountLimit === ACCOUNT_LIMIT;
  } catch {
    return false;
  }
}

/**
 * A refused operation with the queued ones that build on what it would have made: those that name an id it was to
 * create (an edit, a Comment or a Subitem of a new Item), and theirs in turn. They go with it rather than stop the queue.
 */
export function withDependents(operations: SyncOperation[], refused: SyncOperation): Set<string> {
  const gone = new Set([refused.id]);
  const made = new Set<string>();
  const creates = (op: SyncOperation) => {
    const id = op.method === "POST" ? operationBody(op).id : undefined;
    if (typeof id === "string" && id.length > 0) made.add(id);
  };
  creates(refused);
  for (const op of operations.slice(operations.findIndex((entry) => entry.id === refused.id) + 1)) {
    if (![...made].some((id) => op.path.includes(id) || op.body.includes(`"${id}"`))) continue;
    gone.add(op.id);
    creates(op);
  }
  return gone;
}

/**
 * A new Comment. It adds a row to its Item and overwrites nothing, so it carries no base version and the server weighs
 * none (server/sync.ts › addsComment): two people's Comments at one moment both land, and so does one written offline
 * while the Item changed. It still belongs to its Item's queue (`resourceFor`), so it goes after the Item's own creation.
 */
export const createsComment = (op: Pick<SyncOperation, "path" | "method">) => op.method === "POST" && /^\/api\/items\/[^/]+\/comments$/.test(op.path);

/**
 * A new Comment that a client from before that rule sent with its Item's version, and had refused because someone
 * else had changed the Item. Nothing is left to review, so it goes out again by itself (sync.ts › replay), and a next
 * Comment on the Item isn't taken for a second try of it (sync.ts › syncFetch).
 */
export const refusedForItemVersion = (op: SyncOperation) => op.state === "failed" && op.status === 409 && op.baseVersion !== undefined && createsComment(op);

/** That Comment, back in line as a change not sent yet */
export const sentAgain = (op: SyncOperation): SyncOperation => ({ ...op, state: "pending", status: undefined, error: undefined, nextAttemptAt: undefined, baseVersion: undefined });

/** The acknowledged Item version moves on with a new Comment; dependent comment writes need the new child's baseline. */
export function createdCommentVersion(op: Pick<SyncOperation, "path" | "method" | "body">, responseBody: string): { resource: string; version: number } | undefined {
  if (!createsComment(op) || !responseBody) return undefined;
  const id = operationBody(op).id;
  const comment = object(JSON.parse(responseBody));
  if (typeof id !== "string" || comment.id !== id || typeof comment.version !== "number" || !Number.isSafeInteger(comment.version) || comment.version <= 0) return undefined;
  return { resource: `comments/${id}`, version: comment.version };
}

export function resourceFor(path: string, body: Row): string | undefined {
  const parts = path.split("?")[0]!.split("/").filter(Boolean);
  if (parts[1] === "archive") parts.splice(1, 1);
  const kind = parts[1];
  if (!["items", "comments", "projects", "groups", "lists", "labels", "saved-views", "attachments"].includes(kind ?? "")) return undefined;
  // Undo of Delete list (POST /api/lists/restore) belongs to the list it brings back, so it queues behind that delete
  const restored = kind === "lists" && parts[2] === "restore" ? (body.list as Row | undefined)?.id : undefined;
  const id = restored ?? parts[2] ?? body.id;
  return typeof id === "string" && id !== "import" ? `${kind}/${id}` : undefined;
}

/**
 * Whether a request for `resource` names a row the server has. One being made or put back (Undo) isn't there yet, nor is a
 * List in the Trash: there is no version to compare, and the server refuses a request that brings one.
 */
export const namesRow = (path: string, resource: string) => path.startsWith(`/api/${resource}`) || path.startsWith(`/api/archive/${resource}`) && !resource.startsWith("lists/");

/** Find the authoritative row, never an optimistic version counter. */
export function rowFor(workspace: LocalWorkspace, resource: string): Row | undefined {
  const [kind, id] = resource.split("/");
  let newest: Row | undefined;
  const choose = (row: Row) => {
    if (row.id !== id) return;
    if (!newest) { newest = row; return; }
    // Target links return narrower rows than workspace snapshots. Preserve their missing fields.
    newest = Number(row.version ?? 0) >= Number(newest.version ?? 0) ? { ...newest, ...row } : { ...row, ...newest };
  };
  for (const [path, reply] of Object.entries(workspace.replies)) {
    const value: unknown = JSON.parse(reply.body);
    if (path.split("?")[0] === `/api/${kind}/${id}`) choose(object(value));
    const archived = path.startsWith("/api/archive") && (kind === "items" || kind === "projects");
    const candidates = Array.isArray(value) ? value : archived ? object(value)[kind!] : kind === "lists" ? object(value).lists : kind === "comments" ? object(value).comments : kind === "attachments" ? object(value).attachments : [];
    if (Array.isArray(candidates) && (archived || path.startsWith(`/api/${kind}`) || ["lists", "comments", "attachments"].includes(kind ?? ""))) {
      const row = candidates.find((candidate: unknown) => object(candidate).id === id);
      if (row) choose(object(row));
    }
    if (kind === "projects" && path.startsWith("/api/groups") && Array.isArray(value)) {
      for (const group of value) {
        const projects = object(group).projects;
        if (Array.isArray(projects)) {
          const row = projects.find((project: unknown) => object(project).id === id);
          if (row) choose(object(row));
        }
      }
    }
  }
  return newest;
}

export function projectFor(workspace: LocalWorkspace, path: string, body: Row = {}): string | undefined {
  const visited = new Set<string>();
  const resolve = (requestPath: string, fields: Row): string | undefined => {
    const url = new URL(requestPath, "http://todoi.local");
    const query = url.searchParams.get("projectId");
    if (query) return query;
    const project = /^\/api\/projects\/([^/]+)/.exec(url.pathname)?.[1];
    if (project && project !== "import") return project;
    if (typeof fields.projectId === "string") return fields.projectId;
    const resource = resourceFor(requestPath, fields);
    if (resource && visited.has(resource)) return undefined;
    if (resource) visited.add(resource);
    let row = resource ? rowFor(workspace, resource) : undefined;
    // New items and comments have no server row yet, but their queued creates retain their lineage.
    if (!row && resource) {
      const [kind, id] = resource.split("/");
      for (const op of workspace.operations) {
        if (op.method !== "POST") continue;
        const commentParent = kind === "comments" ? /^\/api\/items\/([^/]+)\/comments$/.exec(op.path)?.[1] : undefined;
        if (op.path !== `/api/${kind}` && !commentParent) continue;
        const draft = operationBody(op);
        if (draft.id === id) { row = commentParent ? { ...draft, itemId: commentParent } : draft; break; }
      }
    }
    if (typeof row?.projectId === "string") return row.projectId;
    if (typeof row?.itemId === "string") {
      const projectId = resolve(`/api/items/${row.itemId}`, {});
      if (projectId) return projectId;
    }
    const listId = typeof fields.listId === "string" ? fields.listId : row?.listId;
    if (typeof listId === "string") return resolve(`/api/lists/${listId}`, {});
    if (typeof row?.parentItemId === "string") return resolve(`/api/items/${row.parentItemId}`, {});
    return workspace.replies[requestPath]?.projectId;
  };
  return resolve(path, body);
}

/** Capture the user's chosen reaction state before enqueueing; fresh snapshots must not toggle it again. */
export function reactionIntent(workspace: LocalWorkspace, draft: Pick<SyncOperation, "path" | "method" | "body">): boolean | undefined {
  const match = /^\/api\/comments\/([^/]+)\/reactions$/.exec(draft.path);
  if (!match || draft.method !== "POST") return undefined;
  const emoji = operationBody(draft).emoji;
  if (typeof emoji !== "string") return undefined;
  const id = match[1]!;
  const row = rowFor(workspace, `comments/${id}`);
  let itemId = typeof row?.itemId === "string" ? row.itemId : undefined;
  if (!itemId) {
    const create = workspace.operations.find((op) => op.method === "POST" && /^\/api\/items\/[^/]+\/comments$/.test(op.path) && operationBody(op).id === id);
    itemId = create?.path.split("/")[3];
  }
  const details = reconcileSnapshot(`/api/items/${itemId ?? "reaction-intent"}/details`, { comments: row ? [row] : [] }, workspace) as { comments: Row[] };
  const comment = details.comments.find((candidate) => candidate.id === id);
  if (!comment) return undefined;
  const reactions = Array.isArray(comment.reactions) ? comment.reactions as Row[] : [];
  return !reactions.some((reaction) => reaction.userId === workspace.ownerId && reaction.emoji === emoji);
}

/** Fold one confirmed mutation into durable reply bases; other drafts remain overlays. */
export function acknowledgeReplies(record: LocalWorkspace, op: SyncOperation, responseBody: string): LocalWorkspace["replies"] {
  const confirmed = responseBody ? object(JSON.parse(responseBody)) : {};
  const kind = createsComment(op) ? "comments" : resourceFor(op.path, operationBody(op))?.split("/")[0];
  const collections: Record<string, Row[]> = {};
  const canonical = kind === "items" ? confirmed.item ?? confirmed : kind === "lists" ? confirmed.list ?? confirmed : kind === "projects" ? confirmed.project ?? confirmed : confirmed;
  if (kind && typeof object(canonical).id === "string") {
    const { occurrence: _occurrence, ...row } = object(canonical);
    collections[kind] = [row];
  }
  if (Array.isArray(confirmed.items)) collections.items = confirmed.items.map(object);
  if (kind === "projects" && Array.isArray(confirmed.lists)) collections.lists = confirmed.lists.map(object);
  if (collections.items) collections.items = collections.items.map((row) => {
    const saved = rowFor(record, `items/${row.id}`);
    const current = Number(saved?.version ?? 0) > Number(row.version ?? 0) ? saved! : { ...saved, ...row };
    const [defaults] = optimisticCreate([], { id: String(row.id), title: typeof current.title === "string" ? current.title : "" }, { listId: typeof current.listId === "string" ? current.listId : "inbox", projectId: typeof current.projectId === "string" ? current.projectId : null, statusRole: null });
    return { ...defaults, ...current };
  });
  // Delete forever; and the Undo of adding an Item, gone for good or to the Trash: either way out of the live Items (and not
  // in the archive reply before; one that went to the Trash comes with the archive's refetch).
  const destroyed = op.method === "DELETE" ? /^\/api\/archive\/(items|projects)\/([^/]+)$/.exec(op.path) ?? /^\/api\/(items)\/([^/]+)\/creation$/.exec(op.path) : null;
  const acknowledged = typeof confirmed.reacted === "boolean" ? { ...op, reactionActive: confirmed.reacted } : op;
  const onlyConfirmed = { ...record, operations: [acknowledged] };
  const merge = (projected: Row, row: Row, previous: Row = {}) => Number(previous.version ?? 0) > Number(row.version ?? 0) ? previous : { ...projected, ...row };
  const mergeRows = (projected: unknown, previous: unknown, rows: Row[], accepts: (row: Row) => boolean = () => true): Row[] => {
    const current = Array.isArray(projected) ? projected.map(object) : [];
    const old = Array.isArray(previous) ? previous.map(object) : [];
    const existing = new Set(current.map((row) => row.id));
    return [...current.map((row) => {
      const actual = rows.find((candidate) => candidate.id === row.id);
      return actual ? merge(row, actual, old.find((candidate) => candidate.id === row.id)) : row;
    }), ...rows.filter((row) => !existing.has(row.id) && accepts(row))].filter(accepts);
  };
  return Object.fromEntries(Object.entries(record.replies).map(([path, reply]) => {
    const url = new URL(path, "http://todoi.local");
    const previous: unknown = JSON.parse(reply.body);
    let next = reconcileSnapshot(path, previous, onlyConfirmed);
    if (url.pathname === "/api/me" && op.method === "PATCH" && ["/api/me", "/api/me/prefs"].includes(op.path)) {
      const account = object(previous);
      next = op.path === "/api/me/prefs" ? { ...account, prefs: { ...object(account.prefs), ...confirmed } } : { ...account, ...confirmed, prefs: { ...object(account.prefs), ...object(confirmed.prefs) } };
    }
    if (url.pathname === "/api/items" && collections.items) {
      const projectId = url.searchParams.get("projectId"), listId = url.searchParams.get("listId");
      next = mergeRows(next, previous, collections.items, (row) => !row.archivedAt && !row.deletedAt && (projectId ? row.projectId === projectId : listId ? row.listId === listId : row.projectId === null));
    }
    const target = /^\/api\/(items|projects)\/([^/]+)$/.exec(url.pathname);
    if (target) {
      const row = collections[target[1]!]?.find((candidate) => candidate.id === target[2]);
      if (row) {
        next = merge(object(next), row, object(previous));
        if (target[1] === "items" && typeof object(previous).state === "string") {
          const item = object(next);
          const project = typeof item.projectId === "string" ? rowFor(record, `projects/${item.projectId}`) : undefined;
          const parent = typeof item.parentItemId === "string" ? rowFor(record, `items/${item.parentItemId}`) : undefined;
          const container = project?.archivedAt || project?.deletedAt || parent?.archivedAt || parent?.deletedAt;
          next = { ...item, state: item.deletedAt ? "deleted" : item.archivedAt ? "archived" : container ? "container" : "live" };
        }
      }
      if (target[1] === "projects" && collections.lists) {
        const lists = mergeRows(object(next).lists, object(previous).lists, collections.lists, (list) => list.projectId === target[2]);
        // A List back from the Trash takes its place among the others (device storage has no archive to place it from)
        const back = /^\/api\/archive\/lists\/([^/]+)\/restore$/.exec(op.path)?.[1];
        const restored = back ? lists.find((list) => list.id === back) : undefined;
        if (restored) {
          // Before the Lists from its place on, which the server moved one along
          const others = lists.filter((list) => list !== restored);
          const at = others.filter((list) => Number(list.position ?? 0) < Number(restored.position ?? 0)).length;
          next = { ...object(next), lists: [...others.slice(0, at), restored, ...others.slice(at)] };
        } else next = { ...object(next), lists };
      }
    }
    const details = /^\/api\/items\/([^/]+)\/details$/.exec(url.pathname);
    if (details) {
      for (const key of ["comments", "attachments"]) if (collections[key]) next = { ...object(next), [key]: mergeRows(object(next)[key], object(previous)[key], collections[key]!, (row) => row.itemId === details[1]) };
    }
    if (url.pathname === "/api/groups" && Array.isArray(next)) {
      if (collections.groups) next = mergeRows(next, previous, collections.groups).map((row) => ({ ...row, projects: row.projects ?? [] }));
      if (collections.projects) next = (next as Row[]).map((group) => {
        const old = Array.isArray(previous) ? previous.map(object).find((candidate) => candidate.id === group.id) : undefined;
        return { ...group, projects: mergeRows(group.projects, old?.projects, collections.projects!, (project) => project.groupId === group.id && !project.archivedAt && !project.deletedAt) };
      });
    }
    if ((url.pathname === "/api/labels" || url.pathname === "/api/saved-views") && collections[url.pathname.split("/")[2]!]) next = mergeRows(next, previous, collections[url.pathname.split("/")[2]!]!, (row) => row.projectId === url.searchParams.get("projectId"));
    if (url.pathname === "/api/archive") for (const key of ["items", "projects"]) if (collections[key]) next = { ...object(next), [key]: mergeRows(object(next)[key], object(previous)[key], collections[key]!, (row) => !!(row.archivedAt || row.deletedAt) && (key === "projects" || !url.searchParams.get("projectId") || row.projectId === url.searchParams.get("projectId"))) };
    if (destroyed) {
      const removesItem = (row: Row) => destroyed[1] === "projects" ? row.projectId === destroyed[2] : row.id === destroyed[2] || row.parentItemId === destroyed[2];
      if (url.pathname === "/api/archive") {
        const archive = object(next);
        next = { ...archive, items: Array.isArray(archive.items) ? archive.items.map(object).filter((row) => !removesItem(row)) : [], projects: Array.isArray(archive.projects) ? archive.projects.map(object).filter((row) => destroyed[1] !== "projects" || row.id !== destroyed[2]) : [] };
      } else if (url.pathname === "/api/items" && Array.isArray(next)) next = next.map(object).filter((row) => !removesItem(row));
    }
    return [path, { ...reply, body: JSON.stringify(next) }];
  }));
}

/**
 * A Project's move to another Project group in the sidebar's groups: it leaves its group for the end of the new one, as
 * the server places it. Without this the stored reply kept it in its old group until the server answered and the
 * groups downloaded again (0.8 s on a distant server), undoing the sidebar's own instant move. One already there stays in place;
 * a group this reply doesn't hold leaves it where it is.
 */
export function moveToGroup<G extends Row>(groups: G[], projectId: string, groupId: string): G[] {
  const projectsOf = (group: G) => (Array.isArray(group.projects) ? group.projects as Row[] : []);
  const project = groups.flatMap(projectsOf).find((row) => row.id === projectId);
  if (!project || !groups.some((group) => group.id === groupId)) return groups;
  return groups.map((group) => {
    const projects = projectsOf(group);
    if (group.id === groupId) return { ...group, projects: projects.some((row) => row.id === projectId) ? projects.map((row) => row.id === projectId ? { ...row, groupId } : row) : [...projects, { ...project, groupId }] };
    return projects.some((row) => row.id === projectId) ? { ...group, projects: projects.filter((row) => row.id !== projectId) } : group;
  });
}

/** A project as it stands when `op` runs: its saved row with the operations queued before it, since its lists (or their roles) may be queued too */
const projectBefore = (workspace: LocalWorkspace, projectId: string, op: SyncOperation) =>
  reconcileSnapshot(`/api/projects/${projectId}`, rowFor(workspace, `projects/${projectId}`) ?? { id: projectId, lists: [] }, { ...workspace, operations: workspace.operations.slice(0, workspace.operations.indexOf(op)) }) as ProjectDetail;

/** Overlay unsent fields onto fresh snapshots; unrelated server changes continue to arrive. */
export function reconcileSnapshot(path: string, snapshot: unknown, workspace: LocalWorkspace): unknown {
  const url = new URL(path, "http://todoi.local");
  let result = snapshot;
  let stopped = false;
  for (const op of workspace.operations) {
    // Replay stops at a refused change until it is reviewed (sync.ts › nextUp): neither it nor any behind it is on its way.
    if (op.state === "failed") stopped = true;
    // Access loss and permanent deletion must never resurrect server content.
    if (op.status === 403 || op.status === 404 || isRejectedAttachmentRename(op, op.status)) continue;
    const body = operationBody(op);
    // Who can see a Project reads as the server has it then: a draft shown as Private would hide that it is still public.
    if (stopped) delete body.visibility;
    // A List in the Trash (the archive's `lists`): restored with the Items that went there with it, or deleted forever
    const trashedList = op.method === "POST" ? /^\/api\/archive\/lists\/([^/]+)\/restore$/.exec(op.path)?.[1] : undefined;
    const destroyedList = op.method === "DELETE" ? /^\/api\/archive\/lists\/([^/]+)$/.exec(op.path)?.[1] : undefined;
    if (url.pathname === "/api/archive" && (trashedList || destroyedList)) {
      const archive = object(result);
      const id = trashedList ?? destroyedList;
      const entry = (Array.isArray(archive.lists) ? archive.lists.map(object) : []).find((row) => row.id === id);
      const back = new Set(Array.isArray(entry?.itemIds) ? entry.itemIds as string[] : []);
      // Restored: its Items leave the Trash; deleted forever: every Item of it still in the Trash goes too
      const gone = (row: Row) => trashedList ? back.has(row.id as string) || back.has(row.parentItemId as string) : row.trashedListId === id && !!row.deletedAt;
      result = { ...archive, lists: Array.isArray(archive.lists) ? archive.lists.map(object).filter((row) => row.id !== id) : archive.lists, items: Array.isArray(archive.items) ? archive.items.map(object).filter((row) => !gone(row)) : archive.items };
    }
    if (url.pathname === "/api/items" && Array.isArray(result)) {
      let rows = result as Item[];
      const projectId = url.searchParams.get("projectId");
      const listId = url.searchParams.get("listId");
      const matches = (row: Pick<Item, "projectId" | "listId">) => projectId ? row.projectId === projectId : listId ? row.listId === listId : row.projectId === null;
      if (trashedList) {
        // Its Items come back in it, as the archive listed them (the server's answer brings their places)
        const entry = rowFor(workspace, `lists/${trashedList}`);
        for (const id of Array.isArray(entry?.itemIds) ? entry.itemIds as string[] : []) {
          const row = rowFor(workspace, `items/${id}`) as Item | undefined;
          const back = row && !row.archivedAt ? { ...row, listId: trashedList, deletedAt: null, trashedListId: null } : undefined;
          if (back && !rows.some((r) => r.id === id) && matches(back)) rows = [...rows, back];
        }
      }
      if (op.path === "/api/items" && op.method === "POST" && typeof body.id === "string") {
        const existing = rows.find((row) => row.id === body.id);
        const destinationProjectId = projectFor(workspace, op.path, body);
        const project = destinationProjectId ? projectBefore(workspace, destinationProjectId, op) : undefined;
        const list = project?.lists?.find((row) => row.id === body.listId) ?? (typeof body.listId === "string" ? rowFor(workspace, `lists/${body.listId}`) as ProjectDetail["lists"][number] | undefined : undefined);
        const dest = { listId: typeof body.listId === "string" ? body.listId : rows[0]?.listId ?? "inbox", projectId: destinationProjectId ?? null, statusRole: list?.statusRole ?? null };
        if (!existing && matches(dest)) rows = optimisticCreate(rows, body as unknown as CreateItemInput, dest);
      }
      const itemId = /^\/api\/items\/([^/]+)/.exec(op.path)?.[1];
      if (itemId) {
        // To the Trash, or the Undo of adding it (gone for good or to the Trash): out of the live Items either way.
        if (op.method === "DELETE" && (op.path === `/api/items/${itemId}` || op.path === `/api/items/${itemId}/creation`)) rows = rows.filter((row) => row.id !== itemId && row.parentItemId !== itemId);
        else if (op.method === "PATCH" && op.path === `/api/items/${itemId}`) {
          const { done, status, ifDue, retickSubitems, archived, deleted, ...patch } = body as UpdateItemInput;
          const itemProjectId = rows.find((row) => row.id === itemId)?.projectId;
          const project = itemProjectId ? rowFor(workspace, `projects/${itemProjectId}`) as ProjectDetail | undefined : undefined;
          // The same prediction as the live mutation, so a queued check lands in the Done list offline too.
          rows = optimisticUpdate(rows, itemId, patch as Partial<Item>, { done, status, ifDue, retickSubitems }, Array.isArray(project?.lists) ? project : null).map((row) => {
            if (row.id !== itemId) return row;
            return { ...row, ...(archived ? { archivedAt: op.createdAt } : {}), ...(deleted ? { deletedAt: op.createdAt } : {}) };
          }).filter((row) => !row.archivedAt && !row.deletedAt && (!(body.archived || body.deleted) || row.parentItemId !== itemId));
        } else if (op.path.endsWith("/labels")) rows = rows.map((row) => row.id === itemId ? { ...row, labelIds: body.labelIds as string[] } : row);
        else if (op.path.endsWith("/assignees")) rows = rows.map((row) => row.id === itemId ? { ...row, assigneeIds: body.userIds as string[] } : row);
        else if (op.path === `/api/items/${itemId}/relations` && typeof body.targetId === "string" && (body.type === "blocked_by" || body.type === "blocks")) {
          // A "blocked by" (or its inverse, "blocks") made or removed: the blocked Item's card says so at once
          const [blocked, blocker] = body.type === "blocked_by" ? [itemId, body.targetId] : [body.targetId, itemId];
          rows = rows.map((row) => {
            if (row.id !== blocked) return row;
            const others = (row.blockedBy ?? []).filter((id) => id !== blocker);
            return { ...row, blockedBy: op.method === "DELETE" ? others : [...others, blocker] };
          });
        }
        else if (op.path.endsWith("/move")) {
          if (!rows.some((row) => row.id === itemId)) {
            const moving = rowFor(workspace, `items/${itemId}`) as Item | undefined;
            if (moving) {
              const family = Object.values(workspace.replies).flatMap((reply) => {
                const data: unknown = JSON.parse(reply.body);
                return Array.isArray(data) ? (data as Item[]).filter((row) => row.parentItemId === itemId && typeof row.listId === "string") : [];
              });
              const seen = new Set<string>();
              const uniqueFamily = family.filter((row) => {
                if (seen.has(row.id)) return false;
                seen.add(row.id);
                return true;
              });
              rows = [...rows, moving, ...uniqueFamily];
            }
          }
          const toListId = body.listId as string;
          const destinationProjectId = projectFor(workspace, "/api/items", { listId: toListId }) ?? null;
          // The same prediction as the live move: the Status its new List gives it ("Status follows List"), and a place of its
          // own, for which the others there make room. Two rows at one position would draw it a place off until the server answers.
          const project = destinationProjectId ? projectBefore(workspace, destinationProjectId, op) : undefined;
          const predicted = new Map(optimisticMove(rows, itemId, toListId, typeof body.position === "number" ? body.position : null, Array.isArray(project?.lists) ? project : null).map((row) => [row.id, row]));
          rows = rows.map((row) => {
            const next = predicted.get(row.id) ?? row;
            return row.id === itemId || row.parentItemId === itemId ? { ...next, listId: toListId, projectId: destinationProjectId } : next;
          }).filter(matches);
        }
      }
      result = rows;
    } else if (/^\/api\/items\/[^/]+\/details$/.test(url.pathname)) {
      const itemId = url.pathname.split("/")[3];
      const details = object(result);
      const comments = Array.isArray(details.comments) ? details.comments as Row[] : [];
      if (op.path === `/api/items/${itemId}/comments` && op.method === "POST" && !comments.some((row) => row.id === body.id)) {
        result = { ...details, comments: [...comments, { ...body, itemId, authorId: workspace.ownerId, createdAt: op.createdAt, updatedAt: op.createdAt, reactions: [], version: 0 }] };
      } else if (/^\/api\/comments\/[^/]+\/reactions$/.test(op.path) && op.method === "POST") {
        const id = op.path.split("/")[3];
        result = { ...details, comments: comments.map((row) => {
          if (row.id !== id) return row;
          const reactions = Array.isArray(row.reactions) ? row.reactions as Row[] : [];
          const mine = (reaction: Row) => reaction.userId === workspace.ownerId && reaction.emoji === body.emoji;
          const present = reactions.some(mine);
          const active = op.reactionActive ?? !present;
          let projected = reactions;
          if (active && !present) projected = [...reactions, { commentId: id, userId: workspace.ownerId, emoji: body.emoji }];
          else if (!active && present) projected = reactions.filter((reaction) => !mine(reaction));
          return { ...row, reactions: projected };
        }) };
      } else if (/^\/api\/comments\/[^/]+$/.test(op.path) && ["PATCH", "DELETE"].includes(op.method)) {
        const id = op.path.split("/")[3];
        result = { ...details, comments: op.method === "DELETE" ? comments.filter((row) => row.id !== id) : comments.map((row) => row.id === id ? { ...row, ...body } : row) };
      } else if (/^\/api\/attachments\/[^/]+$/.test(op.path) && ["PATCH", "DELETE"].includes(op.method)) {
        const id = op.path.split("/")[3];
        const attachments = Array.isArray(details.attachments) ? details.attachments as Row[] : [];
        result = { ...details, attachments: op.method === "DELETE" ? attachments.filter((row) => row.id !== id) : attachments.map((row) => row.id === id ? { ...row, ...body } : row) };
      } else if (op.path === `/api/items/${itemId}/watch`) result = { ...details, watching: body.watching };
      else if (op.path === `/api/items/${itemId}/labels`) result = { ...details, labelIds: body.labelIds };
      else if (op.path === `/api/items/${itemId}/assignees`) result = { ...details, assigneeIds: body.userIds };
    } else if (/^\/api\/projects\/[^/]+$/.test(url.pathname)) {
      if (op.path === url.pathname && op.method === "PATCH") result = { ...object(result), ...body };
      const project = object(result);
      const lists = Array.isArray(project.lists) ? project.lists as Row[] : [];
      if (op.path === "/api/lists" && body.projectId === project.id && op.method === "POST" && !lists.some((row) => row.id === body.id)) result = { ...project, lists: [...lists, { ...body, ...newListRole(String(body.name ?? ""), body.statusRole as ItemStatus | null | undefined), position: lists.length, itemCount: 0, version: 0 }] };
      else if (trashedList && !lists.some((row) => row.id === trashedList)) {
        // A List back from the Trash takes its old place among the Lists, as far as they still go
        const entry = rowFor(workspace, `lists/${trashedList}`);
        if (entry && entry.projectId === project.id) {
          const { itemIds, itemCount, projectName: _projectName, deletedAt: _deletedAt, deletedBy: _deletedBy, ...list } = entry;
          const at = Math.min(Number(list.position ?? lists.length), lists.length);
          const row = { ...list, kind: "project", count: typeof itemCount === "number" ? itemCount : Array.isArray(itemIds) ? itemIds.length : 0, archived: 0, version: 0 };
          result = { ...project, lists: [...lists.slice(0, at), row, ...lists.slice(at)].map((l, position) => ({ ...l, position })) };
        }
      } else if (op.path === "/api/lists/order" && body.projectId === project.id && Array.isArray(body.ids)) {
        // A new order of the lists: the ones it names first, in its order, then the rest as they were
        const ids = body.ids as string[];
        const rank = (row: Row, i: number) => (ids.includes(row.id as string) ? ids.indexOf(row.id as string) : ids.length + i);
        result = { ...project, lists: lists.map((row, i) => [rank(row, i), row] as const).sort((a, b) => a[0] - b[0]).map(([, row], position) => ({ ...row, position })) };
      } else if (op.path.startsWith("/api/lists/")) {
        // A delete carries where its items go (?itemsTo=, ?withItems=): the id is the path's last part before the query
        const listId = op.path.split("?")[0]!.split("/")[3];
        result = { ...project, lists: op.method === "DELETE" ? lists.filter((row) => row.id !== listId) : lists.map((row) => row.id === listId ? { ...row, ...body, ...listRolePatch(row as unknown as ListRole, body as { name?: string; statusRole?: ItemStatus | null }) } : row) };
      }
    } else if ((url.pathname === "/api/labels" || url.pathname === "/api/saved-views") && Array.isArray(result) && op.path.startsWith(url.pathname)) {
      const rows = result as Row[];
      const id = op.path.split("/")[3] ?? body.id;
      if (op.method === "POST" && op.path === url.pathname && body.projectId === url.searchParams.get("projectId") && !rows.some((row) => row.id === id)) result = [...rows, { ...body, version: 0 }];
      else if (op.method === "PATCH") result = rows.map((row) => row.id === id ? { ...row, ...body } : row);
      else if (op.method === "DELETE") result = rows.filter((row) => row.id !== id);
    } else if (url.pathname === "/api/labels" && Array.isArray(result) && op.path === "/api/items" && op.method === "POST" && Array.isArray(body.newLabels) && projectFor(workspace, op.path, body) === url.searchParams.get("projectId")) {
      // Labels named with a queued Item: the server makes the ones the Project has no label of that name for.
      const rows = result as Row[];
      const fresh = (body.newLabels as Row[]).filter((label) => !rows.some((row) => row.id === label.id || String(row.name).toLowerCase() === String(label.name).toLowerCase()));
      if (fresh.length) result = [...rows, ...fresh.map((label, i) => ({ ...label, projectId: url.searchParams.get("projectId"), position: rows.length + i, version: 0 }))];
    } else if (url.pathname === "/api/groups" && Array.isArray(result)) {
      const groups = result as Row[];
      const groupId = /^\/api\/groups\/([^/]+)/.exec(op.path)?.[1];
      const projectId = /^\/api\/projects\/([^/]+)/.exec(op.path)?.[1];
      if (op.path === "/api/groups" && op.method === "POST" && !groups.some((row) => row.id === body.id)) result = [...groups, { ...body, projects: [], position: groups.length, version: 0 }];
      else if (groupId) result = op.method === "DELETE" ? groups.filter((row) => row.id !== groupId) : groups.map((row) => row.id === groupId ? { ...row, ...body } : row);
      else if (projectId && op.method === "POST" && op.path === `/api/projects/${projectId}/group`) {
        // A refused move (kept in Storage & sync for review) leaves the project where the server has it, as its toast says
        if (op.state !== "failed" && typeof body.groupId === "string") result = moveToGroup(groups, projectId, body.groupId);
      }
      else if (projectId) result = groups.map((group) => ({ ...group, projects: (group.projects as Row[] ?? []).flatMap((project) => {
        if (project.id !== projectId) return [project];
        if (op.method === "DELETE" || op.path.endsWith("/archive")) return [];
        return [{ ...project, ...body }];
      }) }));
    } else if (url.pathname === "/api/me" && op.method === "PATCH") {
      if (op.path === "/api/me/prefs") result = { ...object(result), prefs: { ...object(object(result).prefs), ...body } };
      else if (op.path === "/api/me") result = { ...object(result), ...body };
    }
  }
  return result;
}

// ── Change feed (docs/adr/0004; sync.ts › catchUp) ─────────────────────────────────
const byPosition = (a: Item, b: Item) => a.position - b.position || a.createdAt.localeCompare(b.createdAt);
const isLive = (item: Item) => !item.archivedAt && !item.deletedAt;

/**
 * Fold one feed page into the stored replies and say what else needs fetching. The server may have read a row before an
 * edit that this device has seen confirmed since: that older row is left out, or the edit would leave the screen until
 * the next catch-up, which brings the newer one (its number is above this page's cursor). An Item's version only rises,
 * and one deleted forever never comes back under its id, so what this device remembers of it
 * counts even when no reply holds the row (it was archived, or moved). A label does come back under its id (Undo), so it
 * is compared with the row held alone, which goes with its deletion.
 */
export function foldFeed(latest: LocalWorkspace, page: FeedPage) {
  const changed = new Map(page.items.filter((item) => item.version >= (latest.versions?.[`items/${item.id}`] ?? 0)).map((item) => [item.id, item as unknown as Item]));
  const goneItems = new Set(page.deleted.filter((d) => d.kind === "items").map((d) => d.id));
  const goneLabels = new Set(page.deleted.filter((d) => d.kind === "labels").map((d) => d.id));
  const changedLabels = page.labels as unknown as Label[];
  // A project's counts (its lists, the sidebar) move when an item joins, leaves or is ticked; a rename moves nothing.
  const counted = new Set<string>([...page.projects, ...page.lists.map((list) => list.projectId).filter((id): id is string => !!id), ...page.deleted.map((d) => d.projectId).filter((id): id is string => !!id)]);
  const replies = { ...latest.replies };
  for (const [path, reply] of Object.entries(latest.replies)) {
    const url = new URL(path, "http://todoi.local");
    if (url.pathname === "/api/items" && (changed.size || goneItems.size)) {
      const rows = JSON.parse(reply.body) as Item[];
      const projectId = url.searchParams.get("projectId"), listId = url.searchParams.get("listId");
      // The Inbox scope (no parameter) holds items without a project, all in the account's Inbox list.
      const inScope = (item: Item) => projectId ? item.projectId === projectId : listId ? item.listId === listId : item.projectId === null && (!rows[0] || rows[0].listId === item.listId);
      const before = new Map(rows.map((row) => [row.id, row]));
      const fresh = new Map([...changed].filter(([id, item]) => item.version >= (before.get(id)?.version ?? 0)));
      const next = rows.filter((row) => !goneItems.has(row.id) && !fresh.has(row.id));
      for (const item of fresh.values()) if (inScope(item) && isLive(item)) next.push(item);
      const moved = next.length !== rows.length || next.some((row) => before.get(row.id)?.done !== row.done || before.get(row.id)?.listId !== row.listId);
      if (moved && projectId) counted.add(projectId);
      if (next.length !== rows.length || next.some((row) => fresh.has(row.id))) replies[path] = { ...reply, body: JSON.stringify(next.sort(byPosition)) };
    } else if (url.pathname === "/api/labels" && (changedLabels.length || goneLabels.size)) {
      const projectId = url.searchParams.get("projectId");
      const rows = (JSON.parse(reply.body) as Label[]).filter((row) => !goneLabels.has(row.id));
      const fresh = changedLabels.filter((label) => label.version >= (rows.find((row) => row.id === label.id)?.version ?? 0));
      replies[path] = { ...reply, body: JSON.stringify([...rows.filter((row) => !fresh.some((label) => label.id === row.id)), ...fresh.filter((label) => label.projectId === projectId)]) };
    }
  }
  return { next: { ...latest, replies, cursor: page.cursor }, counted, changedItems: [...changed.keys()] };
}

// ── A tab ahead of device storage (sync.ts › editWorkspace) ──────────────────────────

/**
 * One entry of a three-way merge between this tab's copy, device storage's and what device storage held when the tab
 * last matched it (`base`): what either side removed since stays removed, what either added is kept, and what both hold
 * is the tab's if it changed it, otherwise the stored one (another tab may have).
 */
function pick<T>(mine: T | undefined, stored: T | undefined, base: T | undefined, same: (a: T, b: T) => boolean = Object.is): T | undefined {
  if (base === undefined) return mine ?? stored;
  if (mine === undefined || stored === undefined) return undefined;
  return same(mine, base) ? stored : mine;
}
function mergeEntries<T>(mine: Record<string, T> = {}, stored: Record<string, T> = {}, base: Record<string, T> = {}, same?: (a: T, b: T) => boolean) {
  const merged: Record<string, T> = {};
  for (const key of new Set([...Object.keys(mine), ...Object.keys(stored)])) {
    const value = pick(mine[key], stored[key], base[key], same);
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}
const sameReply = (a: CachedReply, b: CachedReply) => a === b || a.body === b.body && a.projectId === b.projectId;

/**
 * Replies merged three ways: one `mine` didn't change since `base` gives way to the stored one. Archive answers stay in
 * the tab (keptOnDevice): device storage never holds them, so they aren't "removed" there.
 */
export function mergeReplies(mine: LocalWorkspace["replies"], stored: LocalWorkspace["replies"], base: LocalWorkspace["replies"]): LocalWorkspace["replies"] {
  const inTab = Object.fromEntries(Object.entries(mine).filter(([path]) => !keptOnDevice(path)));
  return { ...inTab, ...mergeEntries(mine, stored, base, sameReply) };
}

/**
 * This tab's copy merged with device storage's, for the save that works after this tab got ahead of it (a save failed
 * and applied in the tab only). `base` is what device storage held when the tab last matched it, so an operation this
 * tab discarded, sent or gave a new id meanwhile doesn't come back from storage, one another tab sent or discarded
 * doesn't come back from this tab, and a reply this tab didn't change doesn't overwrite a newer stored one. Versions keep
 * the higher of each (a lower one would turn the next edit into a conflict), results are all kept, and the change feed's
 * cursor is the lower one, so catching up covers what either copy missed.
 */
export function mergeStored(mine: LocalWorkspace, stored: LocalWorkspace | undefined, base: LocalWorkspace): LocalWorkspace {
  if (!stored) return mine;
  const theirs = new Map(stored.operations.map((op) => [op.id, op]));
  const was = new Map(base.operations.map((op) => [op.id, op]));
  const known = new Set(mine.operations.map((op) => op.id));
  const operations = [
    ...mine.operations.flatMap((op) => pick(op, theirs.get(op.id), was.get(op.id)) ?? []),
    // Another tab's new ones, after this tab's (an operation this tab already sent has its answer here)
    ...stored.operations.filter((op) => !known.has(op.id) && !was.has(op.id) && !mine.results?.[op.id]),
  ];
  const versions = { ...stored.versions };
  for (const [resource, version] of Object.entries(mine.versions ?? {})) versions[resource] = Math.max(version, versions[resource] ?? 0);
  return {
    ...stored,
    ...mine,
    operations,
    replies: mergeReplies(mine.replies, stored.replies, base.replies),
    // The same answer either way: the stored one, so the save doesn't write it again.
    results: { ...mine.results, ...stored.results },
    versions,
    denials: mergeEntries(mine.denials, stored.denials, base.denials),
    keys: { ...stored.keys, ...mine.keys },
    cursor: mine.cursor === undefined || stored.cursor === undefined ? mine.cursor ?? stored.cursor : Math.min(mine.cursor, stored.cursor),
    lastSynced: !mine.lastSynced || stored.lastSynced && stored.lastSynced > mine.lastSynced ? stored.lastSynced : mine.lastSynced,
  };
}
