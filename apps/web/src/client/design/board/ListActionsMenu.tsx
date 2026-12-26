// ListActionsMenu — the rows of a list's ⋯ menu (board column and list section alike): Rename, Icon
// (drill into IconPicker), Status role (drill into the role picker with a title-based suggestion),
// Select all, Move left / right, Hide list, Delete list. Rendered inside MenuPopover / MenuButton. Spec: DESIGN.md › Lists & Status linking.
import { useState } from "react";

import type { IconColor } from "../../../shared/enums";
import type { ItemStatus } from "../../../shared/item-status";
import type { IconName } from "../core/Icon";
import { IconPicker } from "../core/IconPicker";
import { MenuDivider, MenuItem, MenuNote } from "../core/Menu";
import { STATUSES, statusById, suggestedRoleForTitle } from "../core/statuses";
import { listIconFor } from "./listIcons";

export interface ListActionsMenuProps {
  name: string;
  /** The explicit icon override (null = automatic) */
  activeIcon?: IconName | null;
  /** The picked icon color (null = automatic) */
  activeColor?: IconColor | null;
  statusRole?: ItemStatus | null;
  onStatusRoleChange?: (role: ItemStatus | null) => void;
  onManageLinks?: () => void;
  /** Close the menu (MenuPopover's render-function argument) */
  onClose?: () => void;
  onStartRename?: () => void;
  onIconChange?: (icon: IconName | null) => void;
  /** Given, the Icon view offers the color row */
  onColorChange?: (color: IconColor | null) => void;
  onSelectAll?: () => void;
  onHide?: () => void;
  /** Move left / up and Move right / down, left out where the list can't go that way */
  onMoveEarlier?: () => void;
  onMoveLater?: () => void;
  /** "horizontal": Move left / right (Board); "vertical": Move up / down (List view) */
  moveAxis?: "horizontal" | "vertical";
  /** Delete list: the host deletes an empty list at once, or asks where its items go */
  onDelete?: () => void;
  /** The menu opens on "Add Item" when the host can add: it opens the header's composer and the new item lands first */
  onAddItem?: () => void;
}

export interface ListIconPickerProps {
  name: string;
  statusRole?: ItemStatus | null;
  /** The explicit icon override (null = automatic) */
  icon?: IconName | null;
  /** The picked icon color (null = automatic) */
  color?: IconColor | null;
  onIconChange?: (icon: IconName | null) => void;
  /** Given, the picker offers the color row; a color pick keeps it open, so an icon can follow */
  onColorChange?: (color: IconColor | null) => void;
  /** An icon was picked: the host closes its popover or menu */
  onDone?: () => void;
}

/** A List's IconPicker, for the header's icon button and ⋯ › Icon alike. With the color row there is no Automatic
 * row, so picking the icon the name gives on its own is Automatic again. */
export function ListIconPicker({ name, statusRole, icon, color, onIconChange, onColorChange, onDone }: ListIconPickerProps) {
  const auto = listIconFor(name, statusRole);
  return (
    <IconPicker
      value={icon ?? null}
      autoIcon={auto.icon}
      color={color ?? null}
      autoColor={auto.color}
      onColorChange={onColorChange}
      onChange={(n) => {
        onDone?.();
        onIconChange?.(onColorChange && n === auto.icon ? null : n);
      }}
    />
  );
}

export function ListActionsMenu({ name, activeIcon, activeColor, onColorChange, statusRole, onStatusRoleChange, onManageLinks, onClose, onStartRename, onIconChange, onSelectAll, onHide, onDelete, onMoveEarlier, onMoveLater, moveAxis = "horizontal", onAddItem }: ListActionsMenuProps) {
  const [view, setView] = useState<"icon" | "role" | null>(null);
  const role = statusRole ? statusById(statusRole) : null;
  const suggestion = statusRole == null ? suggestedRoleForTitle(name) : null;
  if (view === "icon") return <ListIconPicker name={name} statusRole={statusRole} icon={activeIcon} color={activeColor} onIconChange={onIconChange} onColorChange={onColorChange} onDone={onClose} />;
  if (view === "role") {
    const roleRow = (id: ItemStatus | null, label: string, icon: IconName, color?: string) => (
      <MenuItem key={label} icon={icon} iconColor={color} checked={(statusRole ?? null) === id} trailing={suggestion && suggestion === id ? "Suggested" : undefined} onSelect={() => onStatusRoleChange?.(id)}>
        {label}
      </MenuItem>
    );
    return (
      <>
        {roleRow(null, "None", "circle-off")}
        {STATUSES.map((s) => roleRow(s.id, s.name, s.icon, s.color))}
        <MenuNote>Identifies the workflow stage this List represents. The Project's "Status follows List" setting decides whether moves update Item Status.</MenuNote>
        <MenuDivider />
        <MenuItem icon="link-2" onSelect={() => onManageLinks?.()}>
          Manage List–status links…
        </MenuItem>
      </>
    );
  }
  return (
    <>
      {onAddItem ? (
        <MenuItem icon="plus" onSelect={onAddItem}>
          Add Item
        </MenuItem>
      ) : null}
      <MenuItem icon="pencil" onSelect={() => onStartRename?.()}>
        Rename
      </MenuItem>
      <MenuItem icon="shapes" drill onSelect={() => setView("icon")}>
        Icon
      </MenuItem>
      <MenuItem icon="milestone" drill trailing={role ? role.name : "None"} onSelect={() => setView("role")}>
        Status role
      </MenuItem>
      <MenuItem icon="square-check-big" onSelect={() => onSelectAll?.()}>
        Select all
      </MenuItem>
      {onMoveEarlier ? (
        <MenuItem icon={moveAxis === "horizontal" ? "arrow-left" : "arrow-up"} onSelect={onMoveEarlier}>
          {moveAxis === "horizontal" ? "Move left" : "Move up"}
        </MenuItem>
      ) : null}
      {onMoveLater ? (
        <MenuItem icon={moveAxis === "horizontal" ? "arrow-right" : "arrow-down"} onSelect={onMoveLater}>
          {moveAxis === "horizontal" ? "Move right" : "Move down"}
        </MenuItem>
      ) : null}
      <MenuItem icon="eye-off" onSelect={() => onHide?.()}>
        Hide List
      </MenuItem>
      {onDelete ? (
        <>
          <MenuDivider />
          <MenuItem icon="trash-2" danger onSelect={onDelete}>
            Delete List
          </MenuItem>
        </>
      ) : null}
    </>
  );
}
