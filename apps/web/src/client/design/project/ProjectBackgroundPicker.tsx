// ProjectBackgroundPicker — a Project's background: a tile in the background itself, as
// this theme and mode draw it, that opens the icon-color row (IconColorRow) with None first. Swatches wear the icon
// colors, the names the other pickers use; the Project's views wear the theme's soft floor of the one picked
// (projectBackground.ts). A pick closes the popover. Lives in Project settings › Appearance.
import { IconColorRow } from "../core/IconPicker";
import { Icon } from "../core/Icon";
import { tipProps } from "../core/Tooltip";
import { Popover, usePopover, type PopoverPlacement, type PopoverTier } from "../core/Popover";
import type { IconColor } from "../../../shared/enums";
import { projectBackground, projectBackgroundVar } from "./projectBackground";
import "./ProjectBackgroundPicker.css";

export interface ProjectBackgroundPickerProps {
  /** The picked background; null (or an unknown value) is none */
  value?: IconColor | string | null;
  onChange: (background: IconColor | null) => void;
  /** Tile size @default 32 */
  size?: number;
  label?: string;
  placement?: PopoverPlacement;
  tier?: PopoverTier;
  disabled?: boolean;
}

export function ProjectBackgroundPicker({ value = null, onChange, size = 32, label = "Change background color", placement = "bottom-end", tier = "detached", disabled }: ProjectBackgroundPickerProps) {
  const pop = usePopover();
  const bg = projectBackground(value);
  return (
    <Popover
      open={pop.open}
      onOpenChange={pop.setOpen}
      placement={placement}
      tier={tier}
      role="dialog"
      aria-label={label}
      minWidth={0}
      trigger={
        <button type="button" {...tipProps(disabled ? undefined : label)} className="td-project-bg-picker-tile td-tooltip" data-empty={bg ? undefined : "true"} style={{ width: size, height: size, background: projectBackgroundVar(bg) ?? undefined }} aria-label={label} disabled={disabled}>
          {bg ? null : <Icon name="ban" size={Math.round(size / 2)} />}
        </button>
      }
    >
      <IconColorRow
        className="td-project-bg-picker-colors"
        label="Background color"
        autoLabel="None"
        autoIcon="ban"
        autoColor="var(--ink-400)"
        color={bg}
        onChange={(c) => {
          onChange(c);
          pop.setOpen(false);
        }}
      />
    </Popover>
  );
}
