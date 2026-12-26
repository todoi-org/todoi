// ListColumn — a board list: header (icon → IconPicker, name, count, ⋯ list actions), the card stack,
// and the "Add Item" composer. Exposes data-status-role (or, with no role, data-column-tint) so "Colorize Board
// columns" can tint it, and data-status-kind="ongoing" for the Doing list with a color of its own.
// Spec: DESIGN.md › Board, Lists & Status linking.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { IconColor } from "../../../shared/enums";
import type { ItemStatus } from "../../../shared/item-status";
import { Icon, type IconName } from "../core/Icon";
import { count as countText } from "../core/text";
import { IconButton } from "../core/IconButton";
import { AddItemKey } from "../core/ShortcutHint";
import type { QuickAddOptions, QuickAddResult } from "../core/quickAdd";
import { QuickAddInput } from "../core/QuickAddInput";
import { ColumnTints } from "../core/columnTints";
import { isOngoing, shownRole } from "../core/statuses";
import type { AddPosition } from "../list/ListSection";
import { ListActionsPopover, ListGrip, ListIconButton, ListName, useListRename } from "./listHeader";
import "./ListColumn.css";

export interface ListColumnProps {
  name: string;
  count?: number | string;
  icon?: IconName | null;
  /** The picked icon color; null/undefined follows the name or Status */
  color?: IconColor | null;
  statusRole?: ItemStatus | null;
  onStatusRoleChange?: (role: ItemStatus | null) => void;
  onManageLinks?: () => void;
  children?: ReactNode;
  /** One quiet line under the cards, e.g. "3 items hidden by the filter" in a List the filters emptied */
  empty?: string;
  /** Closed Items "Show closed Items" keeps out of this List: a quiet "3 closed items hidden" line that shows them. None at 0 */
  closedHidden?: number;
  onShowClosed?: () => void;
  /** The foot "Add Item" appends ("bottom"); ⋯ › Add Item opens the composer above the first card and the Item lands first ("top") */
  onAddItem?: (title: string, parsed: QuickAddResult, position: AddPosition) => void;
  quickAdd?: QuickAddOptions;
  /** Rename, from ⋯ › Rename or by clicking the name: called with the trimmed new name on commit. With it the name is a
   *  button (click, Enter or Space starts the inline rename); without it (a read-only board) the name is a plain span. */
  onRename?: (name: string) => void;
  /** Mount with the name field open and selected: the list Add list just made (needs onRename) */
  renaming?: boolean;
  onIconChange?: (icon: IconName | null) => void;
  /** Given, the icon picker offers the color row */
  onColorChange?: (color: IconColor | null) => void;
  onSelectAll?: () => void;
  onHide?: () => void;
  /** ⋯ › Delete list; without it the menu has no Delete list */
  onDelete?: () => void;
  /** The space around the icon and the name drags the list elsewhere (the board's useListReorder takes the drag) */
  reorderable?: boolean;
  /** ⋯ › Move left / Move right; each is left out where the list can't go that way */
  onMoveEarlier?: () => void;
  onMoveLater?: () => void;
  /** Outlines the column while a card from another list is dragged over it (on the Board, useItemDnd sets the same class during a drag) */
  dropTarget?: boolean;
  /** Spread onto the column root (drag-and-drop handlers) */
  rootProps?: Record<string, unknown>;
  /** Identifies the column for drop handlers */
  listId?: string;
  /** Colorize pool tint for a list with no Status role: 1 to 20 (larger whole numbers wrap). Ignored while the list has an
   *  effective role (set or suggested by its title), Backlog included. Rendered as data-column-tint; painted only while
   *  <html data-colorize-columns="true">. Take it from ColumnTints.assign. */
  tint?: number | null;
  style?: CSSProperties;
}

export function ListColumn({ name, count, children, empty, closedHidden = 0, onShowClosed, onAddItem, quickAdd, icon, color, statusRole, onStatusRoleChange, onManageLinks, onRename, renaming, onIconChange, onColorChange, onSelectAll, onHide, onDelete, reorderable, onMoveEarlier, onMoveLater, dropTarget, rootProps, listId, tint, style }: ListColumnProps) {
  const rename = useListRename(name, onRename, renaming);
  // The composer opens beside the control used, and the Item lands there: first ("top") or last ("bottom").
  const [adding, setAdding] = useState<AddPosition | false>(false);
  const cards = useRef<HTMLDivElement>(null);
  const stopFollow = useRef<() => void>(undefined);
  useEffect(() => () => stopFollow.current?.(), []);
  /** The new card may be past the scrolled cards' edge, so they scroll to that end once it is in; a card the filters hide never comes, and the watch lapses. */
  const follow = (where: AddPosition) => {
    const el = cards.current;
    if (!el) return;
    stopFollow.current?.();
    const isCard = (n: Node) => n instanceof Element && (n.matches('[role="listitem"]') || !!n.querySelector('[role="listitem"]'));
    const watch = new MutationObserver((records) => {
      if (!records.some((r) => [...r.addedNodes].some(isCard))) return;
      el.scrollTop = where === "top" ? 0 : el.scrollHeight;
      stop();
    });
    const lapse = setTimeout(() => stop(), 2000);
    const stop = () => {
      watch.disconnect();
      clearTimeout(lapse);
      stopFollow.current = undefined;
    };
    watch.observe(el, { childList: true, subtree: true });
    stopFollow.current = stop;
  };
  const commitAdd = (parsed: QuickAddResult, keep: boolean) => {
    if (parsed.title) {
      follow(adding || "bottom");
      onAddItem?.(parsed.title, parsed, adding || "bottom");
    }
    if (!keep) setAdding(false);
  };
  // The plus leads the composer like the add row it replaces (shown in Minimal, where the composer is a plain row)
  const composer = (where: AddPosition) => (
    <div className={"td-list-column-composer" + (where === "top" ? " is-top" : "")}>
      <span className="td-list-column-composer-plus" aria-hidden="true">
        <Icon name="plus" size={16} />
      </span>
      <QuickAddInput {...quickAdd} placeholder="Item title" aria-label={where === "top" ? `New first Item in ${name}` : `New Item in ${name}`} onSubmit={(p) => commitAdd(p, true)} onCancel={() => setAdding(false)} onBlur={(p) => commitAdd(p, false)} />
    </div>
  );
  // The role shown (the stored one; the name's only where no role is passed) drives the Colorize-columns tint; a list with no role takes its pool tint.
  const effRole = shownRole(name, statusRole) ?? undefined;
  return (
    <div className={"td-list-column" + (dropTarget ? " is-drop-target" : "")} data-status-role={effRole} data-status-kind={isOngoing(name, statusRole) ? "ongoing" : undefined} data-column-tint={effRole ? undefined : (ColumnTints.index(tint) ?? undefined)} data-list-name={name} data-list-id={listId} style={style} {...rootProps}>
      <div className="td-list-column-head">
        {reorderable && !rename.renaming ? <ListGrip name={name} /> : null}
        <ListIconButton name={name} statusRole={statusRole} icon={icon} color={color} onIconChange={onIconChange} onColorChange={onColorChange} className="td-list-column-iconbtn" size={16} />
        <ListName name={name} rename={rename} editable={!!onRename} prefix="td-list-column" />
        {!rename.renaming && count != null ? <span className="td-list-column-count">{count}</span> : null}
        <ListActionsPopover
          label={`Actions for ${name}`}
          trigger={<IconButton name="ellipsis" label={`List actions for ${name}`} tooltip="List actions" tooltipSide="bottom-end" size={28} className="td-list-column-more" />}
          name={name}
          activeIcon={icon}
        activeColor={color}
        onColorChange={onColorChange}
          statusRole={statusRole}
          onStatusRoleChange={onStatusRoleChange}
          onManageLinks={onManageLinks}
          onStartRename={rename.startRename}
          onIconChange={onIconChange}
          onSelectAll={onSelectAll}
          onHide={onHide}
          onDelete={onDelete}
          onMoveEarlier={onMoveEarlier}
          onMoveLater={onMoveLater}
          moveAxis="horizontal"
          onAddItem={onAddItem ? () => setAdding("top") : undefined}
        />
      </div>
      {adding === "top" ? composer("top") : null}
      <div ref={cards} className="td-list-column-cards" tabIndex={0} role="list" aria-label={`${name} cards`}>
        {children}
      </div>
      {empty ? <div className="td-list-column-empty">{empty}</div> : null}
      {closedHidden > 0 && onShowClosed ? (
        <button type="button" className="td-list-column-closed" onClick={onShowClosed}>
          {countText(closedHidden, "closed item")} hidden
        </button>
      ) : null}
      {adding === "bottom" ? (
        composer("bottom")
      ) : (
        <div className="td-list-column-foot">
          <button type="button" className="td-list-column-add" data-add-item={name} onClick={() => setAdding("bottom")}>
            <Icon name="plus" size={16} />
            Add Item
            <AddItemKey />
          </button>
        </div>
      )}
    </div>
  );
}
