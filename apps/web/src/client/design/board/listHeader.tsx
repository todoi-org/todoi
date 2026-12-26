// The behaviour a list header shares between the board column (ListColumn) and the list section
// (ListSection): the grip that drags the List, inline rename, the icon button that opens IconPicker, and the ⋯ menu of
// ListActionsMenu rows. Each header keeps its own markup and classes — they look different
// — and composes these pieces. Spec: DESIGN.md › Lists & Status linking.
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactElement } from "react";

import type { IconColor } from "../../../shared/enums";
import type { ItemStatus } from "../../../shared/item-status";
import { Icon, type IconName } from "../core/Icon";
import { MenuPopover } from "../core/Menu";
import { Popover, usePopover } from "../core/Popover";
import { ListActionsMenu, ListIconPicker, type ListActionsMenuProps } from "./ListActionsMenu";
import { listGlyph } from "./listIcons";
import "./listHeader.css";

/** Inline rename: `startRename` swaps the name for an input; Enter or blur commits a changed, non-empty name, Escape cancels.
 * `startRenaming`: the header mounts with its name field open and selected (a list Add list just made). */
export function useListRename(name: string, onRename?: (name: string) => void, startRenaming = false) {
  const [renaming, setRenaming] = useState(startRenaming && !!onRename);
  const [draft, setDraft] = useState(startRenaming ? name : "");
  const commit = () => {
    const v = draft.trim();
    setRenaming(false);
    if (v && v !== name) onRename?.(v);
  };
  const startRename = () => {
    setDraft(name);
    setRenaming(true);
  };
  /** Spread onto the header's own <input> */
  const inputProps = {
    value: draft,
    autoFocus: true,
    "aria-label": "List name",
    onFocus: (e) => {
      e.target.select();
      // A new List can open half off the board's edge: bring the whole column or section into view
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      e.target.closest(".td-list-column, .td-list-section")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: smooth ? "smooth" : "auto" });
    },
    onChange: (e) => setDraft(e.target.value),
    onBlur: commit,
    onKeyDown: (e) => {
      e.stopPropagation();
      // preventDefault stops the keypress: a header that hands focus back to its name button would otherwise "click" it and reopen the field
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
      }
      else if (e.key === "Escape") setRenaming(false);
    },
  } satisfies InputHTMLAttributes<HTMLInputElement>;
  return { renaming, startRename, inputProps };
}

/**
 * The space around a List's icon and name that drags it to a new place (useListReorder): a clear layer
 * behind them, from the header's edge to a little past the name (listHeader.css sizes it by a hidden copy of the name).
 * They lie on it, so a press on them is always a click. The header's first child, left out while the name is edited.
 */
export function ListGrip({ name }: { name: string }) {
  return <span className="td-list-grip" data-name={name} draggable aria-hidden="true" />;
}

export interface ListNameProps {
  name: string;
  rename: ReturnType<typeof useListRename>;
  /** The name can be renamed (the header has onRename) */
  editable: boolean;
  /** The header's own class prefix: `${prefix}-name`, `${prefix}-namewrap`, `${prefix}-rename` */
  prefix: "td-list-column" | "td-list-section";
}

/**
 * The list's name in its header. Editable, it is a button (click, Enter or Space starts the inline rename) followed by a
 * small pencil that shows on hover, so the name reads as editable; the pencil is a pointer shortcut to the same rename
 * and stays out of the tab order and the accessibility tree. When the field closes with focus left nowhere (Enter,
 * Escape), focus returns to the name; a click elsewhere keeps its own focus.
 */
export function ListName({ name, rename, editable, prefix }: ListNameProps) {
  const nameRef = useRef<HTMLButtonElement>(null);
  const wasRenaming = useRef(false);
  useEffect(() => {
    const active = document.activeElement;
    if (wasRenaming.current && !rename.renaming && (!active || active === document.body)) nameRef.current?.focus();
    wasRenaming.current = rename.renaming;
  }, [rename.renaming]);
  if (rename.renaming) return <input className={`${prefix}-rename`} {...rename.inputProps} />;
  if (!editable) return <span className={`${prefix}-name`}>{name}</span>;
  return (
    <span className={`${prefix}-namewrap td-list-namewrap`}>
      <button type="button" ref={nameRef} className={`${prefix}-name td-list-name-btn`} aria-label={`${name}, rename List`} onClick={rename.startRename}>
        {name}
      </button>
      <button type="button" className="td-list-name-pencil" tabIndex={-1} aria-hidden="true" onMouseDown={(e) => e.preventDefault()} onClick={rename.startRename}>
        <Icon name="pencil" size={13} />
      </button>
    </span>
  );
}

export interface ListIconButtonProps {
  name: string;
  /** The list's stored Status role (null: none): the automatic icon never shows another Status than the list has */
  statusRole?: ItemStatus | null;
  /** Explicit icon override; null/undefined shows the automatic icon (listIconFor) */
  icon?: IconName | null;
  /** The picked icon color; null/undefined follows the name or Status */
  color?: IconColor | null;
  onIconChange?: (icon: IconName | null) => void;
  /** Given, the picker offers the color row; a color pick keeps it open, so an icon can follow */
  onColorChange?: (color: IconColor | null) => void;
  /** The header's own class for the button (td-tooltip is added) */
  className: string;
  size: number;
}

/** The list's icon as a button that opens IconPicker in a popover. */
export function ListIconButton({ name, statusRole, icon, color, onIconChange, onColorChange, className, size }: ListIconButtonProps) {
  const glyph = listGlyph({ name, statusRole, icon, color });
  const pop = usePopover();
  return (
    <Popover open={pop.open} onOpenChange={pop.setOpen} placement="bottom-start" offset={2} minWidth={0} role="dialog" aria-label={`Icon for ${name}`} trigger={<button type="button" className={`${className} td-tooltip`} data-tip="Change icon" aria-label={`Change icon for ${name}`}><Icon name={glyph.icon} size={size} color={glyph.color} /></button>}>
      <ListIconPicker name={name} statusRole={statusRole} icon={icon} color={color} onIconChange={onIconChange} onColorChange={onColorChange} onDone={pop.close} />
    </Popover>
  );
}

export interface ListActionsPopoverProps extends Omit<ListActionsMenuProps, "onClose"> {
  /** The menu's accessible name */
  label: string;
  /** The header's own ⋯ button */
  trigger: ReactElement;
}

/** The ⋯ menu: ListActionsMenu rows behind the header's trigger, closed through MenuPopover. */
export function ListActionsPopover({ label, trigger, ...menu }: ListActionsPopoverProps) {
  return (
    <MenuPopover label={label} placement="bottom-end" trigger={trigger}>
      {(close) => <ListActionsMenu {...menu} onClose={close} />}
    </MenuPopover>
  );
}
