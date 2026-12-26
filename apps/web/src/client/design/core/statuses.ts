// Canonical Status registry for the client. Ids come from src/shared/item-status.ts (the Postgres enum);
// names are display copy and may be renamed without breaking links. Spec: DESIGN.md › Lists & Status linking.
import { readTitle, STATUS_NAMES, suggestedRoleForTitle, type ItemStatus } from "../../../shared/item-status";

export { suggestedRoleForTitle };
import type { IconName } from "./Icon";

export interface StatusDef {
  id: ItemStatus;
  name: string;
  icon: IconName;
  /** CSS colour (token) for the glyph; neutral when absent */
  color?: string;
}

export const STATUSES: ReadonlyArray<StatusDef> = [
  { id: "NEW", name: STATUS_NAMES.NEW, icon: "circle-dashed" },
  { id: "BACKLOG", name: STATUS_NAMES.BACKLOG, icon: "archive" },
  { id: "TODO", name: STATUS_NAMES.TODO, icon: "circle-todo" },
  { id: "DOING", name: STATUS_NAMES.DOING, icon: "circle-dot", color: "var(--label-blue)" },
  { id: "REVIEW", name: STATUS_NAMES.REVIEW, icon: "circle-ellipsis", color: "var(--icon-violet)" },
  { id: "DONE", name: STATUS_NAMES.DONE, icon: "circle-check", color: "var(--success-icon)" },
  { id: "CANCELED", name: STATUS_NAMES.CANCELED, icon: "circle-x" },
];

/**
 * The role a list shows as (its Colorize tint, data-status-role): the stored role where the host passes one (null: no
 * role, whatever the name says). Left out (a standalone column, a story), the name is read instead.
 */
export const shownRole = (name: string | null | undefined, statusRole: ItemStatus | null | undefined): ItemStatus | null => (statusRole === undefined ? suggestedRoleForTitle(name) : statusRole);

/**
 * A list that shows as Doing and is named for work that never finishes ("Ongoing"): Colorize gives it a color of its own,
 * apart from Doing's (data-status-kind). The name is read as strictly as the link, so "Evergreen", which has no Status,
 * keeps its pool tint.
 */
export const isOngoing = (name: string | null | undefined, statusRole: ItemStatus | null | undefined): boolean => shownRole(name, statusRole) === "DOING" && readTitle(name)?.kind === "ongoing";

export const statusById = (id: string | null | undefined): StatusDef | null => STATUSES.find((s) => s.id === id) ?? null;
export const statusByName = (name: string): StatusDef | null => STATUSES.find((s) => s.name === name) ?? null;

export type StatusLike = string | { id?: string; name: string; icon?: IconName; color?: string };

/** A stable id, a display name, or a status object → the display shape (unknown strings become a neutral circle). */
export function resolveStatus(v: StatusLike | null | undefined): { id?: string; name: string; icon: IconName; color?: string } | null {
  if (v == null) return null;
  if (typeof v === "string") return statusById(v) ?? statusByName(v) ?? { name: v, icon: "circle" };
  return { ...v, icon: v.icon ?? "circle" };
}
