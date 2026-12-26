// ListSection — one list as a grouped section: header (icon → IconPicker, name, count, hover + and ⋯,
// collapse chevron) over a white block of ListRows ending in the "Add Item" ghost row that becomes
// the quick-add field. With `groupId` it is one group of the grouped List view (ListGroups): the header
// leads with `lead` (GroupLead), always shows its count and chevron, and shows the drop cue the host passes.
// Spec: DESIGN.md › List view, Group by.
import { Children, useState, type CSSProperties, type ReactNode } from "react";

import type { IconColor } from "../../../shared/enums";
import type { ItemStatus } from "../../../shared/item-status";
import { ListActionsPopover, ListGrip, ListIconButton, ListName, useListRename } from "../board/listHeader";
import { Avatar } from "../core/Avatar";
import { Icon, type IconName } from "../core/Icon";
import { AddItemKey } from "../core/ShortcutHint";
import type { QuickAddOptions, QuickAddResult } from "../core/quickAdd";
import { QuickAddInput } from "../core/QuickAddInput";
import "./ListSection.css";

export type AddPosition = "top" | "bottom";

export interface ListSectionProps {
  name: string;
  count?: number | string;
  /** Explicit icon override; omit for the automatic name-derived icon */
  icon?: IconName | null;
  /** The picked icon color; null/undefined follows the name or Status */
  color?: IconColor | null;
  statusRole?: ItemStatus | null;
  onStatusRoleChange?: (role: ItemStatus | null) => void;
  onManageLinks?: () => void;
  /** The quick-add field committed: the parsed title plus the full parse and where it goes */
  onAddItem?: (title: string, parsed: QuickAddResult, position: AddPosition) => void;
  quickAdd?: QuickAddOptions;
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
  /** The space around the icon and the name drags the list elsewhere (the view's useListReorder takes the drag) */
  reorderable?: boolean;
  /** ⋯ › Move up / Move down; each is left out where the list can't go that way */
  onMoveEarlier?: () => void;
  onMoveLater?: () => void;
  /** Identifies the section for drop handlers (data-list-id) */
  listId?: string;
  /** @default true */
  showAddRow?: boolean;
  /** @default true — false for a lone list with its own page title (Inbox) */
  showHeader?: boolean;
  /** The header's icon and name; false where the page header already says it (the Inbox): the controls stay @default true */
  showName?: boolean;
  /** Always-visible header controls (the Inbox's "Mark all read") */
  actions?: ReactNode;
  /** @default true */
  menu?: boolean;
  /** @default true */
  collapsible?: boolean;
  /** Keep the header + visible without hover. Set for a lone list like the Inbox @default false */
  addVisible?: boolean;
  defaultCollapsed?: boolean;
  /** Group sections (ListGroups): sets data-group-id; the header then always shows its count and chevron, and the +
   * only when onAddItem is given. Pair with `lead`, `menu={false}` and `showAddRow={false}`. */
  groupId?: string;
  /** Replaces the list icon button at the start of the header: `<GroupLead group={group} />` */
  lead?: ReactNode;
  /** Controlled collapsed state; omit for the local state seeded by defaultCollapsed */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** While an item is dragged over the section: "accept" draws the drop ring, "refuse" a not-allowed cursor and `dropNote` */
  dropState?: "accept" | "refuse";
  /** Why the section refuses the dragged item, e.g. "This week covers several days. Open the item to pick a date." */
  dropNote?: string;
  /** One grey line under the (empty) rows, e.g. "No Items" in an empty group */
  empty?: string;
  children?: ReactNode;
  style?: CSSProperties;
}

/** What leads a group header: the member's avatar, the label's swatch, or the group's glyph */
export interface GroupLeadSpec {
  avatar?: { name: string; src?: string; color?: string };
  /** Label swatch colour */
  color?: string;
  icon?: IconName;
  iconColor?: string;
}

/** The decorative glyph at the start of a group header: a 20px Avatar, a 12px label swatch, else an 18px glyph. The name beside it is the label. */
export function GroupLead({ group }: { group: GroupLeadSpec }) {
  return (
    <span className="td-list-section-lead" aria-hidden="true">
      {group.avatar ? <Avatar name={group.avatar.name} src={group.avatar.src} color={group.avatar.color} size={20} decorative /> : group.color ? <span className="td-list-section-swatch" style={{ background: group.color }} /> : <Icon name={group.icon ?? "circle"} size={18} color={group.iconColor ?? "var(--ink-600)"} />}
    </span>
  );
}

export function ListSection({ listId, name, count, icon, color, statusRole, onStatusRoleChange, onManageLinks, onAddItem, quickAdd, showAddRow = true, showHeader = true, showName = true, defaultCollapsed = false, groupId, lead, collapsed: collapsedProp, onCollapsedChange, dropState, dropNote, empty, onRename, renaming, onIconChange, onColorChange, onSelectAll, onHide, onDelete, reorderable, onMoveEarlier, onMoveLater, actions, menu = true, collapsible = true, addVisible = false, children, style }: ListSectionProps) {
  const rename = useListRename(name, onRename, renaming);
  // Controlled when `collapsed` is passed (group sections: the host keeps it per device), else local.
  const [ownCollapsed, setOwnCollapsed] = useState(defaultCollapsed);
  const collapsed = collapsedProp ?? ownCollapsed;
  const setCollapsed = (next: boolean) => {
    if (collapsedProp === undefined) setOwnCollapsed(next);
    if (next !== collapsed) onCollapsedChange?.(next);
  };
  const isGroup = groupId != null;
  // N and Create › New Item open the header + (new items first) — except in a list with no items yet, where its own
  // "Add Item" row takes the cursor in place rather than opening a second row above it.
  const headerAddTarget = showAddRow && !Children.count(children) ? undefined : name;
  const [adding, setAdding] = useState<AddPosition | false>(false);
  const startAdd = (where: AddPosition) => {
    if (adding === where) {
      setAdding(false);
      return;
    }
    setCollapsed(false);
    setAdding(where);
  };
  const commitAdd = (parsed: QuickAddResult, keep: boolean) => {
    if (parsed.title) onAddItem?.(parsed.title, parsed, adding || "bottom");
    if (!keep) setAdding(false);
  };
  const addRow = (
    <div className="td-list-section-addrow">
      <span className="td-list-section-plus">
        <Icon name="plus" size={18} />
      </span>
      <QuickAddInput {...quickAdd} placeholder="Add Item" aria-label={`New Item in ${name}`} onSubmit={(p) => commitAdd(p, true)} onCancel={() => setAdding(false)} onBlur={(p) => commitAdd(p, false)} />
    </div>
  );
  return (
    <section className={collapsed && showHeader ? "td-list-section td-list-section-collapsed" : "td-list-section"} data-list-name={name} data-list-id={listId} data-group-id={groupId} data-drop={dropState} data-add-visible={addVisible ? "true" : undefined} style={style}>
      {showHeader ? (
        <div className="td-list-section-head">
          {showName ? (
            <>
              {reorderable && !rename.renaming ? <ListGrip name={name} /> : null}
              {lead ?? <ListIconButton name={name} statusRole={statusRole} icon={icon} color={color} onIconChange={onIconChange} onColorChange={onColorChange} className="td-list-section-iconbtn" size={18} />}
              <ListName name={name} rename={rename} editable={!!onRename} prefix="td-list-section" />
            </>
          ) : null}
          {/* A group that cannot take the dragged item says why, in place (the host announces it when the drag ends there) */}
          {dropState === "refuse" && dropNote ? (
            <span className="td-list-section-dropnote">
              <Icon name="ban" size={14} />
              <span>{dropNote}</span>
            </span>
          ) : null}
          {actions ? (
            <div className="td-list-section-extra" onClick={(e) => e.stopPropagation()}>
              {actions}
            </div>
          ) : null}
          <div className="td-list-section-actions">
            {/* A toggle with one name: aria-pressed says whether the top add row is open. */}
            {isGroup && !onAddItem ? null : <button type="button" className="td-list-section-addbtn td-tooltip" data-tip={adding === "top" ? "Hide add row" : "Add Item"} data-tip-side={menu ? undefined : "bottom-end"} aria-label={isGroup ? `Add Item to ${name}` : `Add Item at the top of ${name}`} aria-pressed={adding === "top"} data-add-item={headerAddTarget} onMouseDown={(e) => e.preventDefault()} onClick={() => startAdd("top")}>
              <Icon name="plus" size={16} />
            </button>}
            {/* + first, then the count, then the chevron that folds what it counts */}
            {!rename.renaming && count != null ? <span className="td-list-section-count">{count}</span> : null}
            {collapsible ? (
              <button type="button" className="td-list-section-chevron" aria-expanded={!collapsed} aria-label={collapsed ? `Expand ${name}` : `Collapse ${name}`} onClick={() => setCollapsed(!collapsed)}>
                <Icon name="chevron-down" size={16} />
              </button>
            ) : null}
            {menu ? (
              <ListActionsPopover
                label={`List actions for ${name}`}
                trigger={<button type="button" className="td-list-section-more td-tooltip" data-tip="List actions" data-tip-side="bottom-end" aria-label={`List actions for ${name}`}><Icon name="ellipsis" size={16} /></button>}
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
                moveAxis="vertical"
                onAddItem={onAddItem ? () => startAdd("top") : undefined}
              />
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="td-list-section-fold" data-collapsed={collapsed && showHeader ? "true" : "false"} aria-hidden={collapsed && showHeader} inert={collapsed && showHeader ? true : undefined}>
        <div className="td-list-section-fold-in">
          <div className="td-list-section-body" data-flush={showHeader ? undefined : "true"}>
            {adding === "top" ? addRow : null}
            <div className="td-list-section-rows" role="list" aria-label={`${name} Items`}>
              {children}
            </div>
            {empty ? <div className="td-list-section-empty">{empty}</div> : null}
            {!showAddRow ? null : adding === "bottom" ? (
              addRow
            ) : (
              <button type="button" className="td-list-section-add" data-add-item={name} onClick={() => startAdd("bottom")}>
                <span className="td-list-section-plus">
                  <Icon name="plus" size={18} />
                </span>
                Add Item
                <AddItemKey />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
