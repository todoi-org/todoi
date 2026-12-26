// Request validation for groups, projects and lists (API + type-only on the client).
import { z } from "zod";

import { LIMITS } from "./limits";

import { ICON_COLORS, MEMBER_ROLES, PROJECT_VIEWS, PROJECT_VISIBILITIES } from "./enums";
import { ITEM_STATUSES } from "./item-status";
import { idSchema, lastVersionSchema } from "./items";

export const name = z.string().trim().min(1).max(LIMITS.name);
/** A project's icon color: an icon color; the old label color yellow is still taken, as amber */
const projectColor = z.union([z.enum(ICON_COLORS), z.literal("yellow").transform(() => "amber" as const)]);
/** Item-key prefix: 2–5 uppercase letters or digits ("MP", "SAL") */
export const keyPrefixSchema = z.string().regex(/^[A-Z0-9]{2,5}$/, "2–5 uppercase letters or digits");

export const createGroupSchema = z.object({ id: idSchema, name, keyPrefix: keyPrefixSchema, icon: z.string().max(40).optional() });
export const updateGroupSchema = z
  .object({ name, icon: z.string().max(40).nullable(), keyPrefix: keyPrefixSchema, position: z.number().int().min(0) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;

/** A template seeds lists: [name, statusRole?] */
export const templateListSchema = z.tuple([name, z.enum(ITEM_STATUSES).nullable().optional()]);

export const createProjectSchema = z.object({
  id: idSchema,
  groupId: idSchema,
  name,
  icon: z.string().max(40).optional(),
  color: projectColor.optional(),
  visibility: z.enum(PROJECT_VISIBILITIES).optional(),
  /** Lists to seed from a template; ignored when copyFrom is given */
  lists: z.array(templateListSchema).max(20).optional(),
  /** Copy lists and settings (never items) from this project */
  copyFrom: idSchema.optional(),
  /** The view it opens in (a template's own, Kanban → Board); a copy takes the copied project's */
  defaultView: z.enum(PROJECT_VIEWS).optional(),
});
export const updateProjectSchema = z
  .object({
    name,
    icon: z.string().max(40).nullable(),
    color: projectColor.nullable(),
    /** The color behind the Project's views, for everyone who opens it; null = none */
    background: z.enum(ICON_COLORS).nullable(),
    description: z.string().max(5000).nullable(),
    visibility: z.enum(PROJECT_VISIBILITIES),
    defaultView: z.enum(PROJECT_VIEWS),
    linkStatuses: z.boolean(),
    /** "Checked items move to Done"; null follows linkStatuses */
    checkedMove: z.boolean().nullable(),
    position: z.number().int().min(0),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });
/** Move a project to another group: its items take new keys there. `keys` hands back an earlier move's numbers (Undo). */
export const moveProjectGroupSchema = z.object({
  groupId: idSchema,
  keys: z.array(z.object({ itemId: idSchema, keyNumber: z.number().int().min(1) })).max(20000).optional(),
});
export type MoveProjectGroupInput = z.infer<typeof moveProjectGroupSchema>;
export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const createListSchema = z.object({ id: idSchema, projectId: idSchema, name, statusRole: z.enum(ITEM_STATUSES).nullable().optional(), icon: z.string().max(40).optional() });
export const updateListSchema = z
  .object({
    name,
    icon: z.string().max(40).nullable(),
    /** The icon's color; null follows the list's name or Status like the automatic icon */
    color: z.enum(ICON_COLORS).nullable(),
    statusRole: z.enum(ITEM_STATUSES).nullable(),
    /** With a statusRole change, or a rename that gives the list a role (listRoleForName): also rewrite the Status of the items already in the list (the RoleReviewDialog's "Apply to existing items") */
    applyToExisting: z.boolean(),
    position: z.number().int().min(0),
    hidden: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });
/** Delete list: a list that still has items says where they go: `itemsTo` another list of the project, or
 * `withItems` to the Trash with it. Without either, such a list is refused (409); an empty one just goes. */
export const unusedAtVersionSchema = z.string().regex(/^[1-9]\d{0,9}$/).optional();
export const deleteListQuerySchema = z.object({ itemsTo: idSchema.optional(), withItems: z.enum(["true"]).optional(), unusedAtVersion: unusedAtVersionSchema });
/** What a deleted list was, and where its items were: the delete answers with it, and Undo hands it back (POST /lists/restore). */
export const deletedListSchema = z.object({
  list: z.object({ id: idSchema, projectId: idSchema, name, icon: z.string().max(40).nullable(), color: z.enum(ICON_COLORS).nullable().default(null), statusRole: z.enum(ITEM_STATUSES).nullable(), statusRolePinned: z.boolean().default(false), position: z.number().int().min(0), hidden: z.boolean(), externalId: z.string().max(200).nullable(), version: lastVersionSchema }),
  /** Its top-level items in their order, with the place each had (their subitems follow them) */
  items: z.array(z.object({ id: idSchema, position: z.number().int() })).max(20000),
  /** The ones that went to the Trash with it */
  trashed: z.array(idSchema).max(20000),
});
/** Undo of Delete list; `projectId` (the list's) is checked for editing like any write to the project */
export const restoreListSchema = deletedListSchema.extend({ projectId: idSchema });
export type DeletedList = z.infer<typeof deletedListSchema>;
/** What a Delete list did with its Items, besides what Undo needs (sent with the DeletedList): how many moved (none when
 * they went to the Trash), how many of the moved or trashed were archived, and where the moved ones went. */
export interface DeleteListReport {
  moved: number;
  archived: number;
  movedTo: string | null;
}
/** Drag a list on the Board, or ⋯ › Move left / right: the project's lists in their new order. Lists the
 * request leaves out (one added meanwhile) keep their order after the ones it names. */
export const reorderListsSchema = z.object({ projectId: idSchema, ids: z.array(idSchema).min(1).max(500) });
export type CreateListInput = z.infer<typeof createListSchema>;
export type UpdateListInput = z.infer<typeof updateListSchema>;

export const memberRoleSchema = z.enum(MEMBER_ROLES);

/** The built-in "Start from" templates (DESIGN.md › Project lifecycle). */
export const PROJECT_TEMPLATES = [
  { id: "blank", name: "Blank", hint: "One empty list", lists: [["List"]] as Array<[string, (typeof ITEM_STATUSES)[number]?]> },
  { id: "simple", name: "Three steps", hint: "To-do · Doing · Done", lists: [["To-do", "TODO"], ["Doing", "DOING"], ["Done", "DONE"]] as Array<[string, (typeof ITEM_STATUSES)[number]?]> },
  // A Kanban Project opens on its Board; the others in List view
  { id: "intake", name: "Kanban", hint: "New · To-do · Doing · Review · Done · Backlog", lists: [["New", "NEW"], ["To-do", "TODO"], ["Doing", "DOING"], ["Review", "REVIEW"], ["Done", "DONE"], ["Backlog", "BACKLOG"]] as Array<[string, (typeof ITEM_STATUSES)[number]?]>, view: "board" },
] as const;

export type ProjectTemplateId = (typeof PROJECT_TEMPLATES)[number]["id"];
/** The welcome's first step (DESIGN.md › Welcome): the template a new person's untouched starter Project takes */
export const firstProjectSchema = z.object({ projectId: idSchema, templateId: z.enum(PROJECT_TEMPLATES.map((t) => t.id) as [ProjectTemplateId, ...ProjectTemplateId[]]) });
export type FirstProjectInput = z.infer<typeof firstProjectSchema>;

/** "Helicopters Europe" → "HE", "Sales" → "SAL": the key-prefix suggestion for a new group. */
export function suggestKeyPrefix(groupName: string): string {
  const words = groupName
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "";
  const initials = words.map((w) => w[0]!).join("");
  const out = words.length >= 2 ? initials : words[0]!.slice(0, 3);
  return out.slice(0, 5).padEnd(2, "X");
}
