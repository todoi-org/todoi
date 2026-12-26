// todoi data model (Drizzle ORM, PostgreSQL). Vocabulary: GLOSSARY.md.
// Conventions: app-generated text ids (nanoid), timestamptz created_at / updated_at on every table,
// soft removal as two timestamps (archived_at, deleted_at), enums mirroring the const arrays in src/shared/.
import { sql, type SQLWrapper } from "drizzle-orm";
import { bigint, boolean, check, customType, date, index, integer, jsonb, primaryKey, pgEnum, pgTable, text, timestamp, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";

import { ACTIVITY_TYPES, ITEM_PRIORITIES, LIST_KINDS, MEMBER_ROLES, PROJECT_VIEWS, PROJECT_VISIBILITIES, RELATION_TYPES, type GroupKey, type IconColor } from "../../shared/enums";
import { ITEM_STATUSES } from "../../shared/item-status";
import { newEmbridgeId } from "../../shared/embridge";
import type { ActivityVia } from "../../shared/activityCredit";
import type { ItemCreator } from "../../shared/creator";
import type { TokenAccess } from "../../shared/apiTokens";
import type { RepeatRule } from "../../shared/items";
import type { Prefs } from "../../shared/prefs";
import type { DocAttachment, DocAttachmentExtra, DocComment } from "../../shared/projectDoc/model";

/** A Postgres `time` read back as the API's "HH:MM" (the driver returns "HH:MM:SS"). */
const minuteTime = customType<{ data: string; driverData: string }>({
  dataType: () => "time",
  fromDriver: (v) => v.slice(0, 5),
});

/**
 * A text column as a full-text document for Search (services/search.ts). The indexes below and the search
 * query both build it with this function, so the planner can use the GIN indexes. "simple": no stemming and
 * no stop words, so every language matches word for word (the last word of a query matches as a prefix).
 */
export const searchDocument = (column: SQLWrapper) => sql`to_tsvector('simple', coalesce(${column}, ''))`;

export const itemStatusEnum = pgEnum("item_status", ITEM_STATUSES);
export const itemPriorityEnum = pgEnum("item_priority", ITEM_PRIORITIES);
export const projectVisibilityEnum = pgEnum("project_visibility", PROJECT_VISIBILITIES);
export const projectViewEnum = pgEnum("project_view", PROJECT_VIEWS);
export const listKindEnum = pgEnum("list_kind", LIST_KINDS);
export const memberRoleEnum = pgEnum("member_role", MEMBER_ROLES);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** Lifecycle: archived = out of the way but kept; deleted = in the Trash for TRASH_RETENTION_DAYS. */
const lifecycle = {
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
};

/**
 * The change feed (docs/adr/0004, 0007): groups, projects, lists, items, labels, comments, saved_views and attachments
 * each have a `change_xid` column (the transaction that last wrote the row) that is deliberately not declared here. It
 * lives in SQL only (the baseline migration: default on insert, the version trigger on update) so that rows the
 * API returns, and the client's types, don't carry it. The feed queries it with raw SQL (services/feed.ts), on the
 * tables it reads, which have an index on it; comments, attachments and saved_views don't (0044: nothing reads them by it).
 */

// ── Account ────────────────────────────────────────────────────────────────────
// The spec's "Account" is a person. Columns follow Better Auth's `user` model (id, name, email,
// emailVerified, image, timestamps) so the auth layer can adopt this table later; the extras are ours.
// ── Better Auth tables (session, account, verification) — column names follow its models ───────────
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    /** Ours, not Better Auth's: when the person last confirmed it's them with a password in this session (services/sudo.ts) */
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);
export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [index("accounts_user_idx").on(t.userId)],
);
export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ...timestamps,
});
/**
 * Passkeys (Better Auth's passkey plugin, model `passkey`): a WebAuthn credential that logs the person in.
 * `lastUsedAt` is ours (auth.ts › passkeyLastUsed). Every account keeps its password, so any passkey can go.
 */
export const passkeys = pgTable(
  "passkeys",
  {
    id: text("id").primaryKey(),
    /** "Chrome on macOS"; renamed in Settings › Account › Passkeys */
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    aaguid: text("aaguid"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [index("passkeys_user_idx").on(t.userId), uniqueIndex("passkeys_credential_idx").on(t.credentialID)],
);

/** Personal API tokens: the secret is shown once; only its hash is stored. Bearer auth acts as the owner. */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** "tdi_abcd" — the visible start of the secret */
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull().unique(),
    /** Read only, or read and write (shared/apiTokens.ts); tokens from before scopes keep their full power */
    access: text("access").$type<TokenAccess>().notNull().default("write"),
    /** The projects it is limited to; null = every project the owner is in, and their Inbox */
    projectIds: text("project_ids").array(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("api_tokens_user_idx").on(t.userId)],
);

/** An invite link to a project: role, optional locked email, expiry; accepted or revoked once. */
export const invites = pgTable(
  "invites",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull().unique(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    email: text("email"),
    role: memberRoleEnum("role").notNull().default("editor"),
    invitedBy: text("invited_by").references(() => users.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedBy: text("accepted_by").references(() => users.id),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /**
     * An invite link several people may join with (no email, Editor or Viewer): accepting it doesn't close it, so
     * `acceptedAt` stays null; it ends when it expires, is revoked or `uses` reaches INVITE_LINK_MAX_JOINS (shared/inviteLimits.ts).
     */
    reusable: boolean("reusable").notNull().default(false),
    /** How many people joined with a reusable invite */
    uses: integer("uses").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("invites_project_idx").on(t.projectId)],
);

/**
 * A person's private calendar feed (the Calendar's "Subscribe to calendar"). `token` is the link's random
 * secret (services/calendarFeed.ts), stored so the dialog can show it again and looked up by equality;
 * "Reset link" replaces it and the old link stops at once.
 */
export const calendarFeeds = pgTable("calendar_feeds", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  ...timestamps,
});

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  isAnonymous: boolean("is_anonymous").notNull().default(false),
  image: text("image"),
  /** @handle used for mentions and quick-add */
  nickname: text("nickname"),
  /** One of the eight bright label colors (shared/enums), e.g. "teal"; null = derived from the name */
  avatarColor: text("avatar_color"),
  /** Account preferences (shared/prefs.ts); read through `prefsOf`, so missing keys take the defaults */
  prefs: jsonb("prefs").$type<Partial<Prefs>>().notNull().default({}),
  /** Suspended by an operator (services/suspension.ts): no log-in, no API token, no calendar feed; data and memberships stay. Null = active */
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  /** The operator's note on why, for the admin console only (never shown to the person) */
  suspendedReason: text("suspended_reason"),
  /** The operator who suspended the account */
  suspendedBy: text("suspended_by").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
  ...timestamps,
});

/**
 * Each invite email todoi sent (services/inviteEmails.ts), so the limits per inviter and per address hold across restarts
 * (shared/inviteLimits.ts). Rows older than the longest window are swept.
 */
export const inviteEmails = pgTable(
  "invite_emails",
  {
    id: text("id").primaryKey(),
    inviterId: text("inviter_id").references(() => users.id, { onDelete: "cascade" }),
    /** The address it went to, trimmed and lowercased */
    address: text("address").notNull(),
    inviteId: text("invite_id").references(() => invites.id, { onDelete: "set null" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("invite_emails_inviter_idx").on(t.inviterId, t.sentAt), index("invite_emails_address_idx").on(t.address, t.sentAt)],
);

/**
 * What each account held on a day (services/usageWatch.ts): the daily watch compares it with the account limits
 * (shared/accountLimits.ts) and with the day before, and flags accounts for the admin console and info@ email.
 */
export const accountUsage = pgTable(
  "account_usage",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** UTC day the numbers were taken */
    day: date("day").notNull(),
    projects: integer("projects").notNull(),
    items: integer("items").notNull(),
    attachmentBytes: bigint("attachment_bytes", { mode: "number" }).notNull(),
    /** Why the watch flagged the account that day ("items-near-limit", "items-growth", …); empty = not flagged */
    flags: text("flags").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] }), index("account_usage_day_idx").on(t.day)],
);

// ── Group → Project → List ─────────────────────────────────────────────────────
export const groups = pgTable("groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  icon: text("icon"),
  /** Item-key prefix, 2–5 uppercase letters or digits ("MP"); keys are per group */
  keyPrefix: text("key_prefix").notNull(),
  /** Counter behind the next item key in this group */
  nextItemNumber: integer("next_item_number").notNull().default(1),
  position: integer("position").notNull().default(0),
  ownerId: text("owner_id")
    .notNull()
    .references(() => users.id),
  ...lifecycle,
  version: integer("version").notNull().default(1),
  ...timestamps,
});

export const projects = pgTable(
  "projects",
  {
    id: text("id").primaryKey(),
    /** The short public id in the project's link (/epd5vjxy38); the database makes it (shared/projectLinks.ts) */
    slug: text("slug").notNull().default(sql`project_slug()`),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id),
    name: text("name").notNull(),
    /** Lucide glyph name, e.g. "rocket" */
    icon: text("icon"),
    /** The icon's color, one of ICON_COLORS (shared/enums), e.g. "blue"; null = the plain ink */
    color: text("color").$type<IconColor>(),
    /** The color behind the Project's views for everyone who opens it, one of ICON_COLORS (`--project-bg-<name>` per theme
     * and mode); null = none, the canvas of each person’s own Background. Not in the project’s file, like the icon */
    background: text("background").$type<IconColor>(),
    description: text("description"),
    visibility: projectVisibilityEnum("visibility").notNull().default("private"),
    defaultView: projectViewEnum("default_view").notNull().default("list"),
    /** "Status follows List": an item created in or moved to a list with a role takes that Status */
    linkStatuses: boolean("link_statuses").notNull().default(true),
    /** "Checked items move to Done": checking an item also moves it to the list with the Done role. Null follows linkStatuses */
    checkedMove: boolean("checked_move"),
    position: integer("position").notNull().default(0),
    ...lifecycle,
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (t) => [index("projects_group_idx").on(t.groupId), uniqueIndex("projects_slug_idx").on(t.slug)],
);

export const lists = pgTable(
  "lists",
  {
    id: text("id").primaryKey(),
    kind: listKindEnum("kind").notNull().default("project"),
    /** Null for the account-level Inbox */
    projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
    /** Set for the Inbox: the account it belongs to */
    userId: text("user_id").references(() => users.id),
    name: text("name").notNull(),
    /** Explicit icon override; null = automatic from the name */
    icon: text("icon"),
    /** The icon's color, one of ICON_COLORS (shared/enums); null = automatic from the name or Status. Not in the project's file, like the icon */
    color: text("color").$type<IconColor>(),
    /** Status role (stable id) or null. Taken from the list's name when it is created or renamed (listRoleForName) until a person picks one */
    statusRole: itemStatusEnum("status_role"),
    /** A person picked the role (None included) in the list's menu: renaming the list no longer changes it */
    statusRolePinned: boolean("status_role_pinned").notNull().default(false),
    position: integer("position").notNull().default(0),
    hidden: boolean("hidden").notNull().default(false),
    /** The list's id in the project's files (Import, Export): given when the list is made */
    externalId: text("external_id").$defaultFn(() => newEmbridgeId()),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (t) => [index("lists_project_idx").on(t.projectId), uniqueIndex("lists_inbox_per_user_idx").on(t.userId).where(sql`${t.kind} = 'inbox'`)],
);

// ── Item ───────────────────────────────────────────────────────────────────────
export interface ItemCover {
  color?: string;
  attachmentId?: string;
  /** One of the kit's sample covers (design/covers/*.svg) — seed data only, until attachments land */
  sample?: string;
}
/**
 * What a project file says about an attachment todoi holds, besides its name and place: Embridge's caption, cover, type
 * and other fields after the link, and a project file's attachment properties. Kept so the file keeps saying it. `cover` is the
 * file's mark: the Item's cover is items.cover, the first marked image.
 */
export type AttachmentSyncExtra = DocAttachmentExtra;
/** What a project file holds about an item that todoi has no column for, kept so a round trip never drops it. */
export interface ItemSyncExtra {
  /** Custom fields, verbatim */
  fields?: Record<string, string>;
  /** Assignee names or handles that match no member */
  assignees?: string[];
  /** Attachment links and paths from the file (uploads are separate) */
  attachments?: DocAttachment[];
}
export interface ItemNotification {
  kind: string;
  /** Member id, or null when todoi itself sends it */
  fromUserId?: string | null;
  /** The key of the item it refers to */
  aboutKey?: string;
  aboutItemId?: string;
}

export const items = pgTable(
  "items",
  {
    id: text("id").primaryKey(),
    /** Null for Inbox items (they get a project when filed) */
    projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
    listId: text("list_id")
      .notNull()
      .references(() => lists.id),
    /** Subitems are items with a parent, one level deep */
    parentItemId: text("parent_item_id").references((): AnyPgColumn => items.id, { onDelete: "cascade" }),
    /** Number behind the key "<group.key_prefix>-<key_number>"; null until the item lands in a project */
    keyNumber: integer("key_number"),
    title: text("title").notNull(),
    /** Markdown subset */
    description: text("description"),
    /** None is the default Status */
    status: itemStatusEnum("status"),
    /** Remembered when the checkbox sets Done; restored on uncheck */
    priorStatus: itemStatusEnum("prior_status"),
    done: boolean("done").notNull().default(false),
    /** The list a check moved the item out of ("Checked items move to Done"); unchecking sends it back. Cleared by any other move */
    priorListId: text("prior_list_id").references((): AnyPgColumn => lists.id, { onDelete: "set null" }),
    /** The List it was in when that List went to the Trash (trashed_lists keeps what the List was): restoring the Item, or
     * the List, puts it back there. No foreign key: the List is gone until it is restored, with the same id */
    trashedListId: text("trashed_list_id"),
    priority: itemPriorityEnum("priority"),
    startDate: date("start_date"),
    dueDate: date("due_date"),
    dueTime: minuteTime("due_time"),
    repeatRule: jsonb("repeat_rule").$type<RepeatRule>(),
    repeatCount: integer("repeat_count").notNull().default(0),
    cover: jsonb("cover").$type<ItemCover>(),
    /** Inbox notifications: who it came from and what it is about */
    notification: jsonb("notification").$type<ItemNotification>(),
    unread: boolean("unread").notNull().default(false),
    position: integer("position").notNull().default(0),
    /** The account that added it, as recorded */
    createdBy: text("created_by").references(() => users.id),
    /** Who it is said to be created by, a file's `author` or a correction in todoi (shared/creator.ts); null: as recorded */
    creator: jsonb("creator").$type<ItemCreator>(),
    /** The item's id in the project's files (Import, Export), given when it is made; not unique by constraint — the sync repairs repeats */
    externalId: text("external_id").$defaultFn(() => newEmbridgeId()),
    syncExtra: jsonb("sync_extra").$type<ItemSyncExtra>(),
    ...lifecycle,
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  // Project first, then list: a project's items by list (the Project's per-list counts) read in order from it, and it
  // serves every lookup by project alone, so no index on the project by itself.
  (t) => [
    index("items_list_idx").on(t.listId, t.position),
    index("items_external_idx").on(t.projectId, t.externalId),
    index("items_project_list_idx").on(t.projectId, t.listId),
    index("items_parent_idx").on(t.parentItemId),
    index("items_trashed_list_idx").on(t.trashedListId).where(sql`${t.trashedListId} is not null`),
    // The account caps (todoi_items_caps in drizzle/, services/accountLimits.ts) count an owner's Items on every write that adds some:
    // the Items out of the Trash read from the index alone, and the few in it (with their Subitems, which go with them) apart.
    index("items_live_project_idx").on(t.projectId).where(sql`${t.deletedAt} is null`),
    index("items_trashed_project_idx").on(t.projectId).where(sql`${t.deletedAt} is not null`),
    uniqueIndex("items_key_per_project_idx").on(t.projectId, t.keyNumber),
    index("items_title_search_idx").using("gin", searchDocument(t.title)),
    index("items_description_search_idx").using("gin", searchDocument(t.description)),
  ],
);

/** What a List in the Trash was (`deleteList`): its row and where its top-level Items were, for `restoreList` */
export interface TrashedListSnapshot {
  list: { name: string; icon: string | null; color: IconColor | null; statusRole: (typeof ITEM_STATUSES)[number] | null; statusRolePinned: boolean; position: number; hidden: boolean; externalId: string | null };
  /** Its top-level Items in their order, with the place each had (their Subitems follow them) */
  items: Array<{ id: string; position: number }>;
  /** The ones that went to the Trash with it: restoring the List brings them back */
  trashed: string[];
  /** Its version, which counts on when it is back (lastVersionSchema); absent on Lists trashed before it was kept, and imported ones */
  version?: number;
}

/**
 * A List deleted with its Items to the Trash (Delete List › Delete them too). The List row itself goes (lists have no
 * lifecycle); this keeps what it was under its own id, and its Items remember it (items.trashed_list_id), so restoring the
 * List, or any one of its Items, brings it back with the same id. The Trash's retention removes it like the Items.
 */
export const trashedLists = pgTable(
  "trashed_lists",
  {
    /** The List's own id, which it takes again when it is restored */
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    snapshot: jsonb("snapshot").$type<TrashedListSnapshot>().notNull(),
    deletedBy: text("deleted_by").references(() => users.id, { onDelete: "set null" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("trashed_lists_project_idx").on(t.projectId)],
);
export type TrashedList = typeof trashedLists.$inferSelect;

// ── Members ────────────────────────────────────────────────────────────────────
export const members = pgTable(
  "members",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    role: memberRoleEnum("role").notNull().default("editor"),
    ...timestamps,
  },
  // The unique index leads with the project; "which projects is this person in" (the sidebar, search, exports) reads by user.
  (t) => [uniqueIndex("members_pk_idx").on(t.projectId, t.userId), index("members_user_idx").on(t.userId)],
);

export type User = typeof users.$inferSelect;
export type Group = typeof groups.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type List = typeof lists.$inferSelect;
export type Item = typeof items.$inferSelect;
export type Member = typeof members.$inferSelect;

// ── Labels, people on items ────────────────────────────────────────────────────
export const labels = pgTable(
  "labels",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** One of the eight palette names */
    color: text("color").notNull(),
    position: integer("position").notNull().default(0),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (t) => [uniqueIndex("labels_name_per_project_idx").on(t.projectId, t.name)],
);

export const itemLabels = pgTable(
  "item_labels",
  {
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    labelId: text("label_id")
      .notNull()
      .references(() => labels.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex("item_labels_pk_idx").on(t.itemId, t.labelId)],
);

export const itemAssignees = pgTable(
  "item_assignees",
  {
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
  },
  (t) => [uniqueIndex("item_assignees_pk_idx").on(t.itemId, t.userId)],
);

export const itemWatchers = pgTable(
  "item_watchers",
  {
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
  },
  (t) => [uniqueIndex("item_watchers_pk_idx").on(t.itemId, t.userId)],
);

/**
 * Keys an Item has had (docs/links.md): a move into another Project group's Project, or of its Project into another
 * group, gives it a new number there. A link that still names the old key (?item=LK-3 in an email) finds the Item
 * here, by the Project and prefix it had then (services/itemKeys.ts). Server-only: no client keeps a copy.
 */
export const itemOldKeys = pgTable(
  "item_old_keys",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    keyPrefix: text("key_prefix").notNull(),
    keyNumber: integer("key_number").notNull(),
    /** Null once the Item is deleted forever: its old key then names nothing, rather than whoever has the number now */
    itemId: text("item_id").references(() => items.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("item_old_keys_pk_idx").on(t.projectId, t.keyPrefix, t.keyNumber), index("item_old_keys_item_idx").on(t.itemId)],
);

// ── Content on items ───────────────────────────────────────────────────────────
export const comments = pgTable(
  "comments",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    /** Markdown subset with @mentions and item keys */
    body: text("body").notNull(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    replyToId: text("reply_to_id"),
    /** The comment as a project file wrote it, when it came from one; written back unchanged while the body is untouched */
    fileOrigin: jsonb("file_origin").$type<DocComment>(),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (t) => [index("comments_item_idx").on(t.itemId, t.createdAt), index("comments_body_search_idx").using("gin", searchDocument(t.body))],
);

export const commentReactions = pgTable(
  "comment_reactions",
  {
    commentId: text("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    emoji: text("emoji").notNull(),
  },
  (t) => [uniqueIndex("comment_reactions_pk_idx").on(t.commentId, t.userId, t.emoji)],
);

export const attachments = pgTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    size: integer("size").notNull().default(0),
    mime: text("mime"),
    /** Where the bytes live (object key or URL); the storage backend is a later decision */
    storageKey: text("storage_key").notNull(),
    uploadedBy: text("uploaded_by").references(() => users.id),
    /** What the file it was restored from says about it besides its name (AttachmentSyncExtra) */
    syncExtra: jsonb("sync_extra").$type<AttachmentSyncExtra>(),
    /**
     * An image's ThumbHash (shared/thumbhash.ts, base64): what covers and tiles draw while the image loads. Written
     * with its thumbnail (services/thumbnails.ts), so null for a moment after an upload; "" once it's known that the
     * file can't have one (not an image, doesn't decode, or missing), so nothing asks for it again
     */
    thumbhash: text("thumbhash"),
    /** The image's size in pixels as it shows (EXIF orientation applied), measured with the ThumbHash */
    width: integer("width"),
    height: integer("height"),
    /**
     * Where the image's subject is (shared/focus.ts): "x,y" in percentages of its width and height as it shows, found
     * with the ThumbHash, so a board card's cover strip is placed over the subject. Null until it is looked for; "" when
     * the image didn't decode for it
     */
    focus: text("focus"),
    /**
     * Bytes of the images made from the file (services/thumbnails.ts: an image's thumbnail, an SVG's view too), which
     * count toward the uploader's quota with `size`. A row made for an image starts with what is reserved for them
     * (reservedDerivedBytes), replaced by what was written once they are made; 0 for a file that has none. Null: not
     * measured yet (a row from before 0047), counted as 0 until the image-previews job measures it
     */
    derivedBytes: integer("derived_bytes"),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  // The uploader's index sums their storage (services/attachments.ts usedBytes) on every upload and /api/me; the
  // storage key's finds the rows a preview is written to (services/thumbnails.ts savePreview).
  (t) => [index("attachments_item_idx").on(t.itemId), index("attachments_uploader_idx").on(t.uploadedBy), index("attachments_storage_key_idx").on(t.storageKey)],
);

export const relationTypeEnum = pgEnum("relation_type", RELATION_TYPES);

/** Stored once per pair; the API returns both directions by applying the inverse. */
export const itemRelations = pgTable(
  "item_relations",
  {
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    targetId: text("target_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    type: relationTypeEnum("type").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("item_relations_pk_idx").on(t.itemId, t.targetId, t.type), index("item_relations_target_idx").on(t.targetId)],
);

// ── Activity and saved views ───────────────────────────────────────────────────
export const activityTypeEnum = pgEnum("activity_type", ACTIVITY_TYPES);

export const activity = pgTable(
  "activity",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    itemId: text("item_id"),
    /** Null when todoi itself acted */
    actorId: text("actor_id").references(() => users.id),
    type: activityTypeEnum("type").notNull(),
    /** The sentence after the actor: 'moved “Pricing page” from To-do to Doing' */
    text: text("text").notNull(),
    /** Item key at the time, e.g. "MP-112" */
    itemKey: text("item_key"),
    /** How it came in when that isn't the app: the channel a token request used. Never the token or its name. */
    via: jsonb("via").$type<ActivityVia>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // By Item for its details (who added it) and for folding a quick follow-up edit into the entry before it.
  // By actor for Account › My activity: one person's latest entries without reading every Project's log.
  (t) => [index("activity_project_idx").on(t.projectId, t.createdAt), index("activity_actor_idx").on(t.actorId, t.createdAt), index("activity_item_idx").on(t.itemId, t.createdAt)],
);

export interface ViewDefinition {
  view?: "list" | "board" | "calendar";
  filters?: Array<{ type: string; value: string }>;
  sort?: { lists?: { key: string; dir: "asc" | "desc" } | null; items?: { key: string; dir: "asc" | "desc" } | null };
  group?: GroupKey | null;
}

export const savedViews = pgTable(
  "saved_views",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    /** Visible to every member, or only the owner */
    shared: boolean("shared").notNull().default(false),
    definition: jsonb("definition").$type<ViewDefinition>().notNull(),
    position: integer("position").notNull().default(0),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (t) => [index("saved_views_project_idx").on(t.projectId)],
);

export type Label = typeof labels.$inferSelect;
export type Comment = typeof comments.$inferSelect;
export type Attachment = typeof attachments.$inferSelect;
export type ItemRelation = typeof itemRelations.$inferSelect;
export type ActivityEntry = typeof activity.$inferSelect;
export type SavedView = typeof savedViews.$inferSelect;

/** Durable outbox populated by the attachment DELETE trigger, including cascading deletes. */
export const uploadCleanup = pgTable("upload_cleanup", {
  storageKey: text("storage_key").primaryKey(),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("upload_cleanup_due_idx").on(t.nextAttemptAt)]);

/**
 * The store this installation's uploads are in (services/storeIdentity.ts), one row. The same id sits in a marker file
 * in the store itself; a start against another store, or one that lost its marker, is refused. Only a verified
 * migration (services/storageMigration.ts) changes it.
 */
export const uploadStore = pgTable("upload_store", {
  id: integer("id").primaryKey().default(1),
  storeId: text("store_id").notNull(),
  driver: text("driver").$type<"local" | "r2">().notNull(),
  /** The folder, or the R2 account and bucket */
  location: text("location").notNull(),
  /** Uploads and deletions of files are refused while a migration makes its last comparison */
  frozen: boolean("frozen").notNull().default(false),
  registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("upload_store_one_row", sql`${t.id} = 1`)]);

/** A copy of the store in progress or done, and where it goes (services/storageMigration.ts). */
export const uploadMigrations = pgTable("upload_migrations", {
  toStore: text("to_store").primaryKey(),
  fromStore: text("from_store").notNull(),
  driver: text("driver").$type<"local" | "r2">().notNull(),
  location: text("location").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  /** When this store took over, and the backup taken before it did */
  cutoverAt: timestamp("cutover_at", { withTimezone: true }),
  recoveryPoint: text("recovery_point"),
});

/** The manifest of a copy: one row per file, written before its bytes so an interrupted one is known to be ours. */
export const uploadCopies = pgTable("upload_copies", {
  toStore: text("to_store").notNull().references(() => uploadMigrations.toStore, { onDelete: "cascade" }),
  key: text("key").notNull(),
  bytes: bigint("bytes", { mode: "number" }).notNull(),
  sha256: text("sha256").notNull(),
  /** Read back from the destination and found identical */
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
}, (t) => [primaryKey({ columns: [t.toStore, t.key] })]);

/** The spending guard's switch per bucket (services/r2Guard.ts). Locking the row serializes every reservation. */
export const r2Guard = pgTable("r2_guard", {
  bucket: text("bucket").primaryKey(),
  /** Why requests of a class are held until an operator resumes them; null while they run */
  pausedA: text("paused_a"),
  pausedB: text("paused_b"),
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  /** The whole Cloudflare account, as Cloudflare last reported it */
  account: jsonb("account").$type<{ period: string; bytes: number; a: number; b: number; gbMonths: number }>(),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  checkError: text("check_error"),
});

/** Attempts per bucket and billing period. `extra_*`: what Cloudflare reported beyond our own count (other tools with a key). */
export const r2Usage = pgTable("r2_usage", {
  bucket: text("bucket").notNull(),
  period: date("period").notNull(),
  a: bigint("a", { mode: "number" }).notNull().default(0),
  b: bigint("b", { mode: "number" }).notNull().default(0),
  /** Those of `a` and `b` from people without a confirmed account */
  guestA: bigint("guest_a", { mode: "number" }).notNull().default(0),
  guestB: bigint("guest_b", { mode: "number" }).notNull().default(0),
  extraA: bigint("extra_a", { mode: "number" }).notNull().default(0),
  extraB: bigint("extra_b", { mode: "number" }).notNull().default(0),
  extraBytes: bigint("extra_bytes", { mode: "number" }).notNull().default(0),
}, (t) => [primaryKey({ columns: [t.bucket, t.period] })]);

/** Attempts per minute, kept 8 days: the 15-minute burst limit and the recent daily rate. */
export const r2Minutes = pgTable("r2_minutes", {
  bucket: text("bucket").notNull(),
  minute: timestamp("minute", { withTimezone: true }).notNull(),
  a: integer("a").notNull().default(0),
  b: integer("b").notNull().default(0),
  guestA: integer("guest_a").notNull().default(0),
  guestB: integer("guest_b").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.bucket, t.minute] })]);

/** Every object we sent to R2, counted before it is sent and until its deletion is confirmed. */
export const r2Objects = pgTable("r2_objects", {
  bucket: text("bucket").notNull(),
  key: text("key").notNull(),
  bytes: bigint("bytes", { mode: "number" }).notNull(),
}, (t) => [primaryKey({ columns: [t.bucket, t.key] })]);

/** The most stored on each UTC day: R2 bills the average of these. */
export const r2StorageDays = pgTable("r2_storage_days", {
  bucket: text("bucket").notNull(),
  day: date("day").notNull(),
  bytes: bigint("bytes", { mode: "number" }).notNull(),
}, (t) => [primaryKey({ columns: [t.bucket, t.day] })]);

/** What the guard told the owner (services/r2Watch.ts): one row per period, scope, meter and severity, emailed from here. */
export const r2Alerts = pgTable("r2_alerts", {
  id: text("id").primaryKey(),
  bucket: text("bucket").notNull(),
  severity: text("severity").$type<"warning" | "urgent" | "stopped" | "overage">().notNull(),
  message: text("message").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  emailedAt: timestamp("emailed_at", { withTimezone: true }),
  /** When the backup addresses were told, a stop nobody acknowledged */
  escalatedAt: timestamp("escalated_at", { withTimezone: true }),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
});

const transactionId = customType<{ data: string }>({ dataType: () => "xid8" });
/**
 * How much text each place holds (the text triggers in drizzle/): a Project, or an Inbox by its List. Triggers add a line
 * with the difference for every write; the sum is what counts, and services/accountLimits.ts folds the lines together.
 */
export const textUsage = pgTable("text_usage", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  place: text("place").notNull(),
  bytes: bigint("bytes", { mode: "number" }).notNull(),
  /** The transaction that added the line: a commit that adds no text isn't refused */
  tx: transactionId("tx").notNull().default(sql`pg_current_xact_id()`),
}, (t) => [index("text_usage_place_idx").on(t.place, t.bytes)]);

/** A successful workspace mutation and its original response, committed together. Never stores auth secrets. */
export interface OperationScope {
  kind: "project" | "group" | "personal" | "registered";
  id: string;
  permission?: "read" | "edit" | "admin" | "owner";
}
export const operationReceipts = pgTable("operation_receipts", {
  actorId: text("actor_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  operationId: text("operation_id").notNull(),
  fingerprint: text("fingerprint").notNull(),
  status: integer("status").notNull(),
  body: text("body").notNull(),
  headers: jsonb("headers").$type<Record<string, string>>().notNull(),
  scopes: jsonb("scopes").$type<OperationScope[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("operation_receipts_actor_operation_idx").on(t.actorId, t.operationId), index("operation_receipts_created_idx").on(t.createdAt)]);

// ── Jobs ──────────────────────────────────────────────────────────────────────
/**
 * Durable background work (src/server/jobs.ts): due jobs are claimed with SKIP LOCKED, so any number of
 * API processes can share the queue; a claim expires (`lockedUntil`) so a crashed process's job runs again;
 * failures retry with backoff up to `maxAttempts`. A `key` is unique among queued jobs — a burst of the
 * same work collapses into one — and `repeatMs` makes a job come back that long after each run.
 */
export const jobs = pgTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    key: text("key"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    state: text("state").$type<"queued" | "running" | "done" | "failed">().notNull().default("queued"),
    runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    repeatMs: integer("repeat_ms"),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastError: text("last_error"),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("jobs_due_idx").on(t.state, t.runAt), uniqueIndex("jobs_queued_key_idx").on(t.key).where(sql`${t.state} = 'queued'`)],
);
export type Job = typeof jobs.$inferSelect;

// ── Errors ────────────────────────────────────────────────────────────────────
/**
 * Failures grouped by what they are (services/errorTracking.ts): server faults, errors in the browser,
 * and jobs that gave up. One row per fingerprint, counting repeats, so the
 * operator console (/admin) shows each problem once with how often and how recently it happened.
 */
export const errorGroups = pgTable(
  "error_groups",
  {
    fingerprint: text("fingerprint").primaryKey(),
    source: text("source").$type<"server" | "client" | "job">().notNull(),
    /** The error's name ("TypeError", "DrizzleQueryError") */
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    /** A route ("POST /api/items/:id"), a page path, a job kind */
    where: text("where").notNull(),
    count: integer("count").notNull().default(1),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
    lastRequestId: text("last_request_id"),
    lastUserId: text("last_user_id"),
    /** The first lines of a stack, from the latest occurrence */
    sample: text("sample"),
    /** Marked resolved by an operator; a new occurrence reopens it */
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [index("error_groups_last_seen_idx").on(t.lastSeen)],
);
export type ErrorGroup = typeof errorGroups.$inferSelect;

// ── Change feed (docs/adr/0004, 0007) ─────────────────────────────────────────
/** One row per committed transaction that wrote feed rows, numbered in commit order (the feed's cursor). */
export const feedCommits = pgTable("feed_commits", {
  seq: bigint("seq", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  xid: bigint("xid", { mode: "number" }).notNull().unique(),
  committedAt: timestamp("committed_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("feed_commits_committed_idx").on(t.committedAt)]);

/**
 * A marker for every deleted feed row, so devices can drop it, kept 30 days. `kind` is the table; a removed
 * membership (kind "members", rowId = the project) tells that person's devices they lost the project.
 */
export const feedDeletions = pgTable("feed_deletions", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  kind: text("kind").notNull(),
  rowId: text("row_id").notNull(),
  projectId: text("project_id"),
  listId: text("list_id"),
  itemId: text("item_id"),
  userId: text("user_id"),
  changeXid: bigint("change_xid", { mode: "number" }).notNull().default(sql`(pg_current_xact_id()::text)::bigint`),
  deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("feed_deletions_xid_idx").on(t.changeXid), index("feed_deletions_deleted_idx").on(t.deletedAt)]);
