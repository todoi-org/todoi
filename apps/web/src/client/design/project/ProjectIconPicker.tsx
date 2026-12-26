// ProjectIconPicker — the project's glyph + colour in one popover: the icon-color row lists use (IconColorRow: Automatic,
// then the theme's ICON_COLORS in the mode's own shade) above a 6-wide grid of project glyphs (48, in
// themed rows of six). The trigger is the tile the sidebar and Projects page draw.
import type { CSSProperties } from "react";

import { IconColorRow, iconLabel } from "../core/IconPicker";
import { Tooltip, tipProps } from "../core/Tooltip";
import { projectIconColor, type IconColor } from "../../../shared/enums";
import { projectIconColorVar } from "../board/listIcons";
import { Icon, type IconName } from "../core/Icon";
import { Popover, usePopover, type PopoverPlacement, type PopoverTier } from "../core/Popover";
import "./ProjectIconPicker.css";

// Rows of six, as the grid draws them: the original eighteen first (Projects keep their place), then a row each for
// work, making (code, design, science), home and life, money and health, and travel and free time.
export const PROJECT_ICONS: ReadonlyArray<IconName> = [
  "kanban", "globe", "megaphone", "package", "wrench", "rocket",
  "star", "flag", "calendar", "book-open", "camera", "chart-line",
  "tent", "briefcase", "shopping-cart", "users", "code", "lightbulb",
  "building-2", "presentation", "clipboard-list", "target", "trophy", "handshake",
  "terminal", "bug", "palette", "pen-tool", "flask-conical", "microscope",
  "house", "heart", "baby", "paw-print", "sprout", "utensils",
  "wallet", "piggy-bank", "store", "gift", "dumbbell", "heart-pulse",
  "plane", "map-pin", "car", "graduation-cap", "music", "gamepad-2",
];
/** A project's color as CSS: its icon color's shade for the theme and mode, the plain ink without one */
export const projectColorVar = (c: string | null | undefined) => projectIconColorVar(c) ?? "var(--ink-600)";

export interface ProjectIconPickerProps {
  icon?: IconName | null;
  /** The picked icon color; null is Automatic (the plain ink). An old label color reads as its icon color */
  color?: IconColor | string | null;
  onChange: (v: { icon: IconName; color: IconColor | null }) => void;
  /** Tile size @default 32 */
  size?: number;
  iconSize?: number;
  label?: string;
  /** A small pencil on the tile's corner that says the tile can be changed (the New project dialog) */
  editBadge?: boolean;
  placement?: PopoverPlacement;
  tier?: PopoverTier;
  disabled?: boolean;
  /** The trigger is the glyph alone, no tile (the Projects table's icon column, as in Design) */
  bare?: boolean;
  /** Controlled open state (a "Change icon" menu row opens it) */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  style?: CSSProperties;
}

export function ProjectIconPicker({ icon = "kanban", color = null, onChange, size = 32, iconSize, label = "Change icon and color", editBadge, placement = "bottom-start", tier = "detached", disabled, bare, open, onOpenChange, style }: ProjectIconPickerProps) {
  const pop = usePopover();
  const isOpen = open ?? pop.open;
  const setOpen = (o: boolean) => {
    if (open === undefined) pop.setOpen(o);
    onOpenChange?.(o);
  };
  const cur = { icon: icon ?? "kanban", color: projectIconColor(color) };
  const glyph = <Icon name={cur.icon} size={iconSize ?? Math.round(size / 2)} color={projectColorVar(cur.color)} />;
  return (
    <Popover
      open={isOpen}
      onOpenChange={setOpen}
      placement={placement}
      tier={tier}
      role="dialog"
      aria-label={label}
      minWidth={0}
      trigger={
        <button type="button" {...tipProps(disabled ? undefined : label, editBadge ? "top" : undefined)} className={"td-project-icon-picker-tile td-tooltip" + (bare ? " is-bare" : "")} style={{ width: size, height: size, ...style }} aria-label={label} disabled={disabled}>
          {glyph}
          {editBadge && !disabled ? (
            <span className="td-project-icon-picker-badge" aria-hidden="true">
              <Icon name="pencil" size={9} />
            </span>
          ) : null}
        </button>
      }
    >
      <div className="td-project-icon-picker-panel">
        <IconColorRow className="td-project-icon-picker-colors" color={cur.color} autoColor="var(--ink-600)" onChange={(c) => onChange({ icon: cur.icon, color: c })} />
        <div className="td-project-icon-picker-divider" />
        <div className="td-project-icon-picker-grid" role="radiogroup" aria-label="Icon">
          {PROJECT_ICONS.map((n) => (
            <Tooltip key={n} text={iconLabel(n)} portal>
              <button
                type="button"
                role="radio"
                className="td-project-icon-picker-option"
                aria-label={n}
                aria-checked={n === cur.icon}
                onClick={() => {
                  onChange({ icon: n, color: cur.color });
                  setOpen(false);
                }}
              >
                <Icon name={n} size={16} color={projectColorVar(cur.color)} />
              </button>
            </Tooltip>
          ))}
        </div>
      </div>
    </Popover>
  );
}
