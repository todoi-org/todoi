// What API v1 answers with: the JSON Schemas (2020-12, OpenAPI 3.1's dialect) behind each operation's success reply
// in /api/v1/openapi.json (openapi.ts maps the operations to them). They document the replies the routes already build
// (db/schema.ts rows, routes/*.ts, services/items.ts › withRelations, v1Layer.ts); they don't shape or check them at run
// time. Every object allows more fields than it lists, as the app may add some. Drift is caught in
// openapi.integration.test.ts, which validates real replies against these schemas: a field listed as required that a
// reply lacks, or one whose type changed, fails it.
import { ACTIVITY_TYPES, ICON_COLORS, ITEM_PRIORITIES, LIST_KINDS, MEMBER_ROLES, PROJECT_VIEWS, PROJECT_VISIBILITIES, RELATION_TYPES } from "../shared/enums";
import { ITEM_STATUSES } from "../shared/item-status";
import { TOKEN_ACCESS } from "../shared/apiTokens";

type Schema = Record<string, unknown>;

export const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
export const listOf = (name: string): Schema => ({ type: "array", items: ref(name) });

// ── Field types ──────────────────────────────────────────────────────────────

export const text = (description?: string): Schema => ({ type: "string", ...(description ? { description } : {}) });
export const int = (description?: string): Schema => ({ type: "integer", ...(description ? { description } : {}) });
export const bool = (description?: string): Schema => ({ type: "boolean", ...(description ? { description } : {}) });
const time = (description?: string): Schema => ({ type: "string", format: "date-time", ...(description ? { description } : {}) });
export const ids = (description?: string): Schema => ({ type: "array", items: { type: "string" }, ...(description ? { description } : {}) });
/** The same, or null */
export const orNull = (schema: Schema): Schema =>
  "enum" in schema ? { ...schema, enum: [...(schema.enum as unknown[]), null] }
  : typeof schema.type === "string" ? { ...schema, type: [schema.type, "null"] }
  : { anyOf: [schema, { type: "null" }] };
export const oneOf = (values: readonly string[], description?: string): Schema => ({ enum: [...values], ...(description ? { description } : {}) });

/** An object whose listed fields are all present, except `optional` ones; more fields may come. */
export const obj = (description: string, properties: Record<string, Schema>, optional: string[] = []): Schema => ({
  type: "object",
  description,
  required: Object.keys(properties).filter((k) => !optional.includes(k)),
  properties,
  additionalProperties: true,
});

const stamps = { version: int("Goes up by one with each change"), createdAt: time(), updatedAt: time() };
const lifecycle = { archivedAt: orNull(time()), deletedAt: orNull(time("In the Trash since")) };

// ── Items ────────────────────────────────────────────────────────────────────

/** An Item's own fields, and the two API v1 adds to every Item in a reply (v1Layer.ts › v1Decorate) */
const itemFields = {
  id: text(),
  key: orNull(text("MP-102; null in the Inbox. Works in paths wherever the id does")),
  url: text("The Item in the app"),
  title: text(),
  description: orNull(text("Markdown")),
  status: orNull(oneOf(ITEM_STATUSES)),
  done: bool(),
  priority: orNull(oneOf(ITEM_PRIORITIES)),
  startDate: orNull({ type: "string", format: "date" }),
  dueDate: orNull({ type: "string", format: "date" }),
  dueTime: orNull(text("HH:MM")),
  repeatRule: orNull({ type: "object", description: "How it repeats, as the create Item body takes it" }),
  listId: text(),
  projectId: orNull(text("Null in the Inbox")),
  parentItemId: orNull(text("Set on a Subitem")),
  keyNumber: orNull(int("The number in its key")),
  position: int("Order within its List"),
  cover: orNull({ type: "object", description: "{ attachmentId } or { color }" }),
  links: { type: "array", items: obj("A link to a file kept elsewhere", { label: text("Its name; empty when it has none"), url: text() }), description: "Attachment links. Files are attachments, in the Item's details" },
  unread: bool("An Inbox notification not yet read"),
  createdBy: orNull(text("User id of the account that added it")),
  creator: orNull({ type: "object", description: "Who it is said to be created by, when that differs from the record: { userId } or { name }, and agent. With an agent come model (the AI it ran on, as a label), ai (that AI's parts: { provider?, model?, version? }, only when someone gave them) and for (who answers for it, nearest first: { agent, model? } entries, then at most one { userId } or { name }; read-only, from a file). When a person used an AI and no agent is named, agent is the AI's label. Correcting the person keeps the rest while the agent stays the same. edit is who corrected it, and when" }),
  ...lifecycle,
  ...stamps,
};
const itemRelations = {
  labelIds: ids(),
  assigneeIds: ids("User ids"),
  attachmentCount: int(),
  blockedBy: ids("Items that block it, in the same Project (not in a create's reply)"),
};
const searchHitFields = {
  id: text(),
  key: orNull(text("MP-102; null in the Inbox")),
  url: text("The Item in the app"),
  title: text(),
  done: bool(),
  keyNumber: orNull(int()),
  keyPrefix: orNull(text()),
  projectId: orNull(text()),
  projectName: orNull(text()),
  listId: text(),
  listName: text(),
  parentItemId: orNull(text()),
  parentTitle: orNull(text("A Subitem's parent")),
};

// ── Projects ─────────────────────────────────────────────────────────────────

const projectFields = {
  id: text(),
  slug: text("The short id in the Project's link"),
  groupId: text(),
  name: text(),
  icon: orNull(text()),
  color: orNull(text()),
  background: orNull(oneOf(ICON_COLORS, "The color behind the Project's views")),
  description: orNull(text()),
  visibility: oneOf(PROJECT_VISIBILITIES),
  defaultView: oneOf(PROJECT_VIEWS),
  linkStatuses: bool("Status follows List"),
  checkedMove: orNull(bool("Checked Items move to Done; null follows linkStatuses")),
  position: int(),
  ...lifecycle,
  ...stamps,
};
const listFields = {
  id: text(),
  kind: oneOf(LIST_KINDS),
  projectId: orNull(text("Null for the Inbox")),
  name: text(),
  icon: orNull(text()),
  color: orNull(text()),
  statusRole: orNull(oneOf(ITEM_STATUSES, "The Status an Item takes here")),
  position: int(),
  hidden: bool(),
  ...stamps,
};

export const V1_SCHEMAS = {
  Index: obj("What the API is, and who the token acts for", {
    api: text(),
    docs: text("The guide"),
    openapi: text("This document"),
    you: obj("The person the token acts for", { name: text(), email: text() }),
    token: orNull(obj("The token sent, or null without one", {
      name: orNull(text()),
      access: oneOf(TOKEN_ACCESS),
      projects: { anyOf: [{ type: "string", description: "All Projects and the Inbox" }, { type: "array", items: obj("A Project the token reaches", { id: text(), name: text() }) }] },
      expiresAt: orNull(time()),
    })),
    start: text("Where to go next"),
  }, ["you"]),

  Me: obj("The person the token acts for", {
    id: text(),
    name: text(),
    email: text(),
    nickname: orNull(text("The @handle")),
    image: orNull(text()),
    avatarColor: orNull(text()),
    isAnonymous: bool("A guest workspace"),
    inboxListId: text("The Inbox's List id"),
    prefs: { type: "object", description: "Preferences: time and date formats, week start, time zone…" },
    uploads: obj("What the person may attach", { tier: text(), maxFileBytes: int(), quotaBytes: int(), usedBytes: int() }),
    limits: obj("Projects and Items held, of what an account may hold", {
      projects: obj("Projects", { used: int(), limit: int() }),
      items: obj("Items", { used: int(), limit: int() }),
    }),
    createdAt: time(),
  }),

  ProjectGroup: obj("A Project group with the Projects the token reaches", {
    id: text(),
    name: text(),
    icon: orNull(text()),
    keyPrefix: text("The start of its Items' keys (MP)"),
    ownerId: text(),
    position: int(),
    projects: { type: "array", items: obj("A Project in the group", {
      ...projectFields,
      role: oneOf(MEMBER_ROLES, "Your role"),
      itemCount: int("Live top-level Items"),
      doneCount: int(),
      lead: orNull(text("The owner's name")),
    }) },
    ...lifecycle,
    ...stamps,
  }),

  List: obj("A List", listFields),

  ProjectRecord: obj("A Project's own fields", projectFields),

  NewProject: obj("The new Project and the Lists it starts with", { project: ref("ProjectRecord"), lists: listOf("List") }),

  Archive: obj("What is archived or in the Trash", {
    items: { type: "array", items: obj("An archived Item, or one in the Trash", {
      ...itemFields,
      listName: orNull(text("Its List, or the List in the Trash it went with")),
      projectName: orNull(text("Null in the Inbox")),
      keyPrefix: orNull(text()),
    }) },
    projects: { type: "array", items: obj("An archived Project, or one in the Trash (not with ?projectId=)", { ...projectFields, groupName: orNull(text()) }) },
    lists: { type: "array", items: obj("A List in the Trash, with the Items that went with it", { id: text(), projectId: text(), name: text(), projectName: text(), itemIds: ids(), itemCount: int(), deletedAt: time() }) },
  }),

  Project: obj("A Project with its Lists and members", {
    ...projectFields,
    keyPrefix: text(),
    groupName: text(),
    lists: { type: "array", items: obj("A List with its counts", { ...listFields, count: int("Live Items"), archived: int("Archived Items") }) },
    members: { type: "array", items: obj("A member; email only for other members", {
      userId: text(),
      name: text(),
      email: text(),
      nickname: orNull(text()),
      avatarColor: orNull(text()),
      image: orNull(text()),
      role: oneOf(MEMBER_ROLES),
      isAnonymous: bool(),
    }, ["email"]) },
    archivedCount: int("Archived Items"),
  }),

  Item: obj("An Item, with its labels and people", { ...itemFields, ...itemRelations }, ["blockedBy"]),

  ItemWithPlace: obj("An Item, with where it lives and whether it's live", {
    ...itemFields,
    ...itemRelations,
    projectName: orNull(text()),
    projectSlug: orNull(text()),
    keyPrefix: orNull(text()),
    state: oneOf(["live", "archived", "deleted", "container"], "container: its List, parent or Project is archived or in the Trash"),
  }, ["blockedBy"]),

  Subitem: obj("An Item's own fields, as an Item's details list its Subitems", itemFields),

  Label: obj("A Project's label", { id: text(), projectId: text(), name: text(), color: text(), position: int(), ...stamps }),

  Comment: obj("A Comment", {
    id: text(),
    itemId: text(),
    authorId: text(),
    body: text("Markdown with @mentions and Item keys"),
    editedAt: orNull(time()),
    replyToId: orNull(text()),
    reactions: { type: "array", items: obj("A reaction", { userId: text(), emoji: text() }) },
    ...stamps,
  }, ["reactions"]),

  Attachment: obj("A file on an Item; GET /attachments/{id}/file downloads it", {
    id: text(),
    itemId: text(),
    name: text(),
    size: int("Bytes"),
    mime: orNull(text()),
    uploadedBy: orNull(text()),
    width: orNull(int("Images: pixels")),
    height: orNull(int()),
    ...stamps,
  }),

  Attached: obj("A file attached to an Item", {
    item: obj("The Item", { id: text(), key: orNull(text()), title: text() }),
    attachment: obj("The file", { id: text(), name: text(), bytes: int(), type: orNull(text()) }),
    cover: orNull({ type: "object" }),
    isCover: bool(),
    coverOutcome: text(),
    replayed: bool("A retry of a finished request (200)"),
  }),

  ItemDetails: obj("What hangs off an Item", {
    labelIds: ids(),
    assigneeIds: ids(),
    watching: bool("You watch it"),
    watcherIds: ids(),
    comments: listOf("Comment"),
    relations: { type: "array", items: obj("A related Item", {
      type: oneOf(RELATION_TYPES, "What it is to this Item"),
      itemId: text(),
      item: obj("The related Item", { id: text(), title: text(), keyNumber: orNull(int()), listId: text(), status: orNull(oneOf(ITEM_STATUSES)), done: bool(), state: oneOf(["live", "archived", "deleted"]) }),
    }) },
    subitems: listOf("Subitem"),
    attachments: listOf("Attachment"),
    creation: obj("What Todoi recorded when the Item was added", {
      added: orNull(obj("Its line in the Project's activity", { id: text(), actorId: orNull(text()), via: orNull({ type: "object", description: "{ channel: \"API\" } when an API token added it" }), text: text(), createdAt: time() })),
      people: { type: "array", items: obj("An account that createdBy, creator or added names", { id: text(), name: text(), nickname: orNull(text()), avatarColor: orNull(text()), image: orNull(text()) }) },
    }),
  }),

  Activity: obj("A line of a Project's activity", {
    id: text(),
    projectId: text(),
    itemId: orNull(text()),
    itemKey: orNull(text("The Item's key number then")),
    type: oneOf(ACTIVITY_TYPES),
    text: text("What happened, after the actor's name"),
    actor: orNull(obj("Who acted; null for Todoi itself", { id: text(), name: text(), nickname: orNull(text()), avatarColor: orNull(text()), image: orNull(text()) })),
    createdAt: time(),
  }),

  SearchHit: obj("An Item found by title or key", searchHitFields),

  SearchPage: obj("A page of full-text hits", {
    hits: { type: "array", items: obj("An Item found, with where it matched", {
      ...searchHitFields,
      archived: bool(),
      match: obj("Where it matched best", { field: oneOf(["title", "description", "comment"]), text: text(), author: text(), more: int("Other places that match") }, ["text", "author", "more"]),
    }) },
    total: int("Hits in all"),
  }),
} satisfies Record<string, Schema>;
