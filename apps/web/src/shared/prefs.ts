// Account preferences behind Settings › General, › Notifications and › Appearance: stored on the account so
// they follow the person to every device, and read by the API for notification opt-outs. Spec: DESIGN.md › Settings,
// › Appearance preferences.
import { z } from "zod";

import { ITEM_PRIORITIES } from "./enums";

const sidebarId = z.string().min(1).max(64);
/**
 * The sidebar's arrangement, per account (Settings › Appearance › Sidebar order, and drag and drop in the sidebar):
 * `top` orders the groups and the nav rows (projects, groups, inbox) as one list; `projects` orders each group's
 * projects by group id. Ids it lacks keep their default place; stale ids are ignored.
 */
export const sidebarOrderSchema = z.object({ top: z.array(sidebarId).max(500), projects: z.record(sidebarId, z.array(sidebarId).max(1000)) });
export type SidebarOrder = z.infer<typeof sidebarOrderSchema>;

const appearanceId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
const few = (max: number) => (record: Record<string, unknown>) => Object.keys(record).length <= max;
/** A value this version can't read is dropped, not refused: a refused save would hold up the queued edits behind it. */
const lenient = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);
/**
 * The account's look, as the Appearance store persists it (client/design/core/appearance.ts): theme ×
 * mode, the Background and Foreground picks per theme × mode slot, the per-theme switches and the display options.
 * Only its shape is checked here; the app checks theme, mode and picks against its theme registry when it adopts one.
 */
export const appearanceSchema = z.object({
  theme: lenient(appearanceId),
  mode: lenient(appearanceId),
  slots: lenient(z.record(z.string().regex(/^[a-z][a-z0-9]{0,31}-[a-z][a-z0-9]{0,31}$/), z.object({ background: lenient(z.string().regex(/^#[0-9a-f]{3,8}$/i).nullable()), foreground: lenient(appearanceId.nullable()) })).refine(few(32))),
  themePrefs: lenient(z.record(appearanceId, z.object({ colorizeColumns: lenient(z.boolean()), suggestShortcuts: lenient(z.boolean()), sidebarLeft: lenient(z.boolean()), rowDividers: lenient(z.boolean()), sidebarIcons: lenient(z.boolean()) })).refine(few(16))),
  showItemIds: lenient(z.boolean()),
  showLabels: lenient(z.boolean()),
  showSubitems: lenient(z.boolean()),
  statusDisplay: lenient(appearanceId),
});
export type StoredAppearance = z.infer<typeof appearanceSchema>;

export const prefsSchema = z.object({
  timeFormat: z.enum(["24h", "12h"]),
  weekStart: z.enum(["mon", "sun", "sat"]),
  dateFormat: z.enum(["mdy-text", "dmy-text", "iso", "mdy", "dmy"]),
  showCompleted: z.boolean(),
  smartDates: z.boolean(),
  defaultPriority: z.enum(["none", ...ITEM_PRIORITIES]),
  notifyMentions: z.boolean(),
  notifyAssignments: z.boolean(),
  notifyWatched: z.boolean(),
  /** Legacy sidebar preference accepted for older clients and their queued edits. */
  inboxBadge: z.boolean(),
  /** Email as well as the Inbox, per kind (Settings › Notifications › Email notifications), to a confirmed address only; Comments covers watched items */
  emailMentions: z.boolean(),
  emailAssignments: z.boolean(),
  emailComments: z.boolean(),
  /** An invite to a project you can't open yet is emailed while this is on (addresses without an account always get it) */
  emailInvites: z.boolean(),
  sidebarOrder: sidebarOrderSchema,
  /** UI language; only English ships so far */
  language: z.enum(["en", "nl", "fr", "de", "es"]),
  /** IANA zone that "today" (overdue, Today, the calendar) follows on every device; null = this device's zone */
  timeZone: z.string().min(1).max(64).nullable(),
  /** Where Create › New item lands when no list is picked: the current project, the Inbox, or a project id */
  defaultDestination: z.string().min(1).max(64),
  /** The look (Settings › Appearance and the Appearance menu); null until the account has one: the browser's look is then saved here once */
  appearance: appearanceSchema.nullable(),
  /** Only newly created accounts get the one-time appearance offer. */
  offerAppearance: z.boolean(),
});
export type Prefs = z.infer<typeof prefsSchema>;
export const prefsPatchSchema = prefsSchema.partial().refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export const DEFAULT_PREFS: Prefs = { timeFormat: "24h", weekStart: "mon", dateFormat: "mdy-text", showCompleted: true, smartDates: true, defaultPriority: "none", notifyMentions: true, notifyAssignments: true, notifyWatched: true, inboxBadge: true, emailMentions: true, emailAssignments: true, emailComments: false, emailInvites: true, sidebarOrder: { top: [], projects: {} }, language: "en", timeZone: null, defaultDestination: "current", appearance: null, offerAppearance: false };

/** Stored prefs over the defaults; unknown or invalid keys (an older or newer client) are dropped. */
export function prefsOf(stored: unknown): Prefs {
  const out: Record<string, unknown> = { ...DEFAULT_PREFS };
  if (stored && typeof stored === "object") {
    for (const [k, field] of Object.entries(prefsSchema.shape)) {
      const v = field.safeParse((stored as Record<string, unknown>)[k]);
      if (v.success) out[k] = v.data;
    }
  }
  return out as Prefs;
}
