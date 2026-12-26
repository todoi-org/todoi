// Stable ids shared by the Postgres enums, the zod schemas and the client. Display names live in the UI.
// Vocabulary: GLOSSARY.md.

export const ITEM_PRIORITIES = ["URGENT", "HIGH", "MEDIUM", "LOW"] as const;
export type ItemPriority = (typeof ITEM_PRIORITIES)[number];

export const PROJECT_VISIBILITIES = ["private", "shared", "public"] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

export const PROJECT_VIEWS = ["list", "board", "calendar"] as const;
export type ProjectView = (typeof PROJECT_VIEWS)[number];

/** Group by (List view): the one field the rows are grouped by; stored in a saved view's definition and the URL's `g` */
export const GROUP_KEYS = ["status", "priority", "assignee", "label", "due"] as const;
export type GroupKey = (typeof GROUP_KEYS)[number];

export const LIST_KINDS = ["project", "inbox"] as const;
export type ListKind = (typeof LIST_KINDS)[number];

export const MEMBER_ROLES = ["owner", "admin", "editor", "viewer"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** Whose limits apply: a guest workspace, or an account (shared/accountLimits.ts, shared/uploads.ts). */
export type AccountTier = "guest" | "account";
export const accountTier = (who: { isAnonymous: boolean }): AccountTier => (who.isAnonymous ? "guest" : "account");

/** The palette's eight bright colors, `--label-<name>` in each mode: avatars and covers take one of these */
export const BRIGHT_COLORS = ["green", "yellow", "orange", "red", "pink", "blue", "teal", "lime"] as const;
export type BrightColor = (typeof BRIGHT_COLORS)[number];
/** A label's color: the bright eight, then eight deep ones, each under the bright one it is nearest to in the pickers'
 * rows of eight. Every name has a light and a dark shade; a deep one carries white ink in both. */
export const LABEL_COLORS = [...BRIGHT_COLORS, "forest", "olive", "brown", "maroon", "purple", "navy", "ocean", "gray"] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

/** A list's or a project's icon color: `--icon-<name>` in each theme and mode, at least
 * 3:1 (Rounded) or 4.5:1 (Minimal) on every surface, so a light shade picked in dark mode turns darker in light mode */
export const ICON_COLORS = ["gray", "red", "orange", "amber", "lime", "green", "teal", "sky", "blue", "violet", "pink"] as const;
export type IconColor = (typeof ICON_COLORS)[number];

/**
 * A project's stored color as an icon color. A label color maps to an icon color:
 * every label color but yellow has an icon color of the same name, and yellow reads as amber. Anything else
 * (an old export, a peer's write) is no color.
 */
export function projectIconColor(c: string | null | undefined): IconColor | null {
  if (!c) return null;
  if (c === "yellow") return "amber";
  return (ICON_COLORS as readonly string[]).includes(c) ? (c as IconColor) : null;
}

export const RELATION_TYPES = ["blocked_by", "blocks", "related"] as const;
export type RelationType = (typeof RELATION_TYPES)[number];

export const ACTIVITY_TYPES = ["item", "comment", "list", "member", "settings"] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
/** Account › My activity shows at most this many of the person's own latest entries: one indexed read, no paging. */
export const MY_ACTIVITY_LIMIT = 50;
/** Sections the Project settings panel can open at */
export type ProjectSettingsSection = "activity" | "members";

export const NOTIFICATION_KINDS = ["mention", "assignment", "comment", "watch", "invite", "news", "reminder"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Days a deleted project or item stays in the Trash before the purge removes it. */
export const TRASH_RETENTION_DAYS = 90;
