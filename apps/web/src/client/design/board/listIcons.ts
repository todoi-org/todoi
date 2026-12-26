// Automatic list icons: the glyph a list shows when nobody picked one (DESIGN.md › Lists & Status linking).
// The name is read by the same table that links a list to a Status (readTitle in shared/item-status), so the glyph and
// the link agree; where they don't (somebody picked another role, or None), the glyph follows the link.
import { ICON_COLORS, projectIconColor, type IconColor } from "../../../shared/enums";
import { readTitle, type ItemStatus, type TitleKind } from "../../../shared/item-status";
import type { IconName } from "../core/Icon";

export interface ListIcon {
  icon: IconName;
  color: string;
}

const PLAIN: ListIcon = { icon: "circle", color: "var(--ink-300)" };
const ROLE_ICONS: Record<ItemStatus, ListIcon> = {
  NEW: { icon: "circle-dashed", color: "var(--ink-300)" },
  BACKLOG: { icon: "archive", color: "var(--ink-300)" },
  TODO: { icon: "circle-todo", color: "var(--ink-300)" },
  DOING: { icon: "circle-dot", color: "var(--blue-500)" },
  REVIEW: { icon: "circle-ellipsis", color: "var(--icon-violet)" },
  DONE: { icon: "circle-check", color: "var(--success-icon)" },
  CANCELED: { icon: "circle-x", color: "var(--ink-300)" },
};
/** A stage inside a Status with a glyph of its own: "Blocked", "On hold", "Waiting", "Ongoing" */
const KIND_ICONS: Record<TitleKind, ListIcon> = {
  blocked: { icon: "circle-alert", color: "var(--danger)" },
  hold: { icon: "circle-pause", color: "var(--label-orange)" },
  ongoing: { icon: "infinity", color: ROLE_ICONS.DOING.color },
};

/**
 * `statusRole` is the list's stored role where the host knows it (null: no role). Left out, the name alone decides
 * (a picker of another project's lists, the Archive). With it, a name that reads as another Status than the list has
 * shows the role's glyph, and an unlinked "Done" list shows the plain circle: it never looks linked when it isn't.
 */
export function listIconFor(name: string | null | undefined, statusRole?: ItemStatus | null): ListIcon {
  // The glyph reads the name loosely ("Waiting on client" pauses); the link it is checked against reads it strictly.
  const named = readTitle(name, true);
  const icon = named ? (named.kind ? KIND_ICONS[named.kind] : ROLE_ICONS[named.role]) : PLAIN;
  if (statusRole === undefined || statusRole === (readTitle(name)?.role ?? null)) return icon;
  return statusRole ? ROLE_ICONS[statusRole] : PLAIN;
}

/** A picked icon color as CSS: the theme's own shade for the mode (`--icon-<name>`), or null for none */
export const iconColorVar = (c: string | null | undefined): string | null => (c && (ICON_COLORS as readonly string[]).includes(c) ? `var(--icon-${c as IconColor})` : null);

/** A project's stored color as CSS: the same `--icon-<name>` shades as a list's, an old label color
 * read as its icon color (projectIconColor), undefined for none */
export const projectIconColorVar = (c: string | null | undefined): string | undefined => iconColorVar(projectIconColor(c)) ?? undefined;

type ListLook = { name?: string | null; statusRole?: ItemStatus | null; icon?: string | null; color?: string | null };

/** What a list shows: its picked icon and color where it has them, the automatic ones (listIconFor) otherwise */
export function listGlyph(l: ListLook): ListIcon {
  const auto = listIconFor(l.name, l.statusRole);
  return { icon: (l.icon as IconName | null | undefined) ?? auto.icon, color: iconColorVar(l.color) ?? auto.color };
}

/** A list as a Select or menu option (Move to List, the Item's List field): its name, wearing its glyph */
export function listOption(l: ListLook & { id: string }) {
  const g = listGlyph(l);
  return { value: l.id, label: l.name ?? "", icon: g.icon, iconColor: g.color };
}
