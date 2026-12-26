// Menu — the ⋯ menu and every option list, on Base UI Menu (arrow / Home / End roving, typeahead,
// Escape, outside press, focus return). MenuPopover = Root + custom trigger + Popover surface;
// MenuButton = MenuPopover with an IconButton trigger. Rows: MenuItem / MenuDivider / MenuNote /
// MenuGroup + MenuHeading. Spec: DESIGN.md › Inline editing primitives.
import { useSheetSwipe } from "./sheetSwipe";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { createContext, useCallback, useContext, useRef, useState, type CSSProperties, type MouseEvent, type ReactElement, type ReactNode, type Ref, type RefObject } from "react";

import { Icon, type IconName } from "./Icon";
import { IconButton } from "./IconButton";
import { closeReasonOf, isNavbarTier, placementToSide, type PopoverCloseReason, type PopoverPlacement, type PopoverTier } from "./Popover";
import type { TooltipSide } from "./Tooltip";
import { PortalContainerContext, usePortalContainer } from "./portalContainer";
import { useViewport } from "./viewport";
import "./Popover.css";
import "./kbd.css";
import "./Menu.css";
import "./text.css";
import "./ProjectPicker.css";

export interface MenuItemProps {
  /** 16px glyph (whole pixels in the 30px row, as Menu.css draws it), --ink-600 (currentColor on danger rows) */
  icon?: IconName;
  iconColor?: string;
  children?: ReactNode;
  /** Right-aligned quiet text (current value, count, "Suggested") */
  trailing?: ReactNode;
  /** Mono kbd chip at the trailing edge, e.g. "D" or "ctrl ↵" */
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Set (true/false) to make the row a menuitemradio with a trailing check when true; put the set in a MenuGroup.
   * "mixed" (a menuitemcheckbox, role set by the caller) draws a dash: some of a selection has it (bulk Label) */
  checked?: boolean | "mixed";
  /** Chevron-right at the trailing edge; keeps the menu open so the parent can swap in a sub-view */
  drill?: boolean;
  onSelect?: (e: MouseEvent) => void;
  /** @default true (false for rows that swap the menu's content) */
  closeOnSelect?: boolean;
  /** Override the ARIA role ("menuitemcheckbox") */
  role?: "menuitem" | "menuitemradio" | "menuitemcheckbox";
  title?: string;
  "aria-label"?: string;
  /** The id of what describes the row further (a screen reader hears it after the row): the Sync menu's countdown under Auto-sync */
  "aria-describedby"?: string;
  style?: CSSProperties;
  className?: string;
}

export function MenuItem({ icon, iconColor, children, trailing, shortcut, danger, disabled, checked, drill, onSelect, closeOnSelect, role, title, style, className, ...rest }: MenuItemProps) {
  const r = role ?? (checked !== undefined ? "menuitemradio" : "menuitem");
  const hasTrail = !!(trailing || drill || shortcut);
  return (
    <BaseMenu.Item
      role={r}
      aria-checked={checked === "mixed" ? "mixed" : checked !== undefined ? !!checked : undefined}
      aria-label={rest["aria-label"]}
      aria-describedby={rest["aria-describedby"]}
      disabled={disabled}
      data-danger={danger ? "true" : undefined}
      // A drill row opens a view inside the same menu: announced as a submenu, and → opens it as a click does
      aria-haspopup={drill ? "menu" : undefined}
      data-drill={drill ? "true" : undefined}
      closeOnClick={!(closeOnSelect === false || drill)}
      className={["td-menu-item", className ?? ""].join(" ").trim()}
      onClick={(e) => {
        if (!disabled) onSelect?.(e);
      }}
      onKeyDown={
        drill
          ? (e) => {
              if (e.key !== "ArrowRight" || disabled) return;
              e.preventDefault();
              e.currentTarget.click();
            }
          : undefined
      }
      title={title}
      style={style}
    >
      {icon ? (
        <span className="td-menu-item-icon">
          <Icon name={icon} size={16} color={iconColor} />
        </span>
      ) : null}
      <span className="td-menu-item-label">{children}</span>
      {hasTrail ? (
        <span className="td-menu-item-trail">
          {trailing}
          {shortcut ? <kbd className="td-kbd">{shortcut}</kbd> : null}
          {drill ? <Icon name="chevron-right" size={13} /> : null}
        </span>
      ) : null}
      {checked ? <Icon name={checked === "mixed" ? "minus" : "check"} size={14} className="td-menu-item-check" data-after-trail={hasTrail ? "true" : "false"} /> : null}
    </BaseMenu.Item>
  );
}

export function MenuDivider() {
  return <BaseMenu.Separator className="td-menu-divider" />;
}

/** 11/15 --ink-400 explanatory text; wraps at 220px */
export function MenuNote({ children, title }: { children?: ReactNode; title?: string }) {
  return (
    <div className="td-menu-note" title={title}>
      {children}
    </div>
  );
}

const InMenuGroup = createContext(false);

/** A set of rows announced as one group (role="group"), named by the MenuHeading inside it — e.g. the options of a choice. */
export function MenuGroup({ children }: { children?: ReactNode }) {
  return (
    <InMenuGroup value>
      <BaseMenu.Group className="td-menu-group">{children}</BaseMenu.Group>
    </InMenuGroup>
  );
}

/** A drill view's head inside a menu: Back (a menu row, so arrow keys reach it) and the view's title (the group label). Render it first inside MenuGroup. */
export function MenuDrillHead({ title, onBack }: { title: ReactNode; onBack: () => void }) {
  return (
    <div className="td-project-picker-head" data-menu-drill-head="">
      <BaseMenu.Item nativeButton closeOnClick={false} onClick={onBack} render={<IconButton name="arrow-left" label="Back" size={22} iconSize={14} />} />
      <BaseMenu.GroupLabel render={<span />} className="td-project-picker-head-title">
        {title}
      </BaseMenu.GroupLabel>
    </div>
  );
}

/** An icon-only row of the menu inside something else (the Share menu's link field): arrow keys reach it, Enter or a
 * click runs it, and the menu stays open. */
export function MenuIconButton({ icon, label, tooltip, onSelect, size = 26, className, "aria-describedby": describedBy }: { icon: IconName; label: string; tooltip?: string; onSelect: () => void; /** px @default 26 */ size?: number; className?: string; "aria-describedby"?: string }) {
  return <BaseMenu.Item nativeButton closeOnClick={false} onClick={onSelect} aria-describedby={describedBy} render={<IconButton name={icon} label={label} tooltip={tooltip} tooltipSide="bottom" size={size} iconSize={size > 30 ? 16 : 14} className={className} />} />;
}

/** A menu's drill views (Export…, Move to project…, Move to › another project): the view shown, and the `shouldClose`
 * for its MenuPopover / MenuButton — Escape in a drill view steps back to `main` instead of closing. Return to `main`
 * when the menu closes (onOpenChange). */
export function useMenuDrill<V extends string | null>(main: V) {
  const [view, setView] = useState<V>(main);
  const back = useCallback(() => setView(main), [main]);
  const shouldClose = (reason: PopoverCloseReason) => {
    if (reason !== "escape" || view === main) return true;
    setView(main);
    return false;
  };
  return { view, setView, back, shouldClose };
}

/** Uppercase 11px group label: names its MenuGroup; outside one it is decoration only. */
export function MenuHeading({ children }: { children?: ReactNode }) {
  return useContext(InMenuGroup) ? (
    <BaseMenu.GroupLabel className="td-menu-heading">{children}</BaseMenu.GroupLabel>
  ) : (
    <div className="td-menu-heading" role="presentation">
      {children}
    </div>
  );
}

export interface MenuPopoverProps {
  /** The trigger element; its click toggles the menu */
  trigger: ReactElement;
  /** The menu's accessible name — required (it replaces Base UI's default of the trigger's name) */
  label: string;
  open?: boolean;
  disabled?: boolean;
  onOpenChange?: (open: boolean, reason?: PopoverCloseReason) => void;
  /** Return false to keep the menu open for this close (Escape in a drill view steps back instead) */
  shouldClose?: (reason: PopoverCloseReason) => boolean;
  /** Selector of outside regions whose presses don't close it, as Popover's (the toolbar's ⋯, which a folded menu hangs from and which closes it itself) */
  keepOpenWithin?: string;
  /** @default "bottom-end" */
  placement?: PopoverPlacement;
  tier?: PopoverTier;
  /** Gap between the trigger and the menu, px @default 4 */
  offset?: number;
  width?: number | string;
  /** @default 184; null leaves the width to the menu's own class (Account and Create menus) */
  minWidth?: number | string | null;
  /** Full-width anchor */
  block?: boolean;
  /** Position against this element instead of the trigger (the Account menu aligns with the whole avatar + sidebar-toggle group) */
  anchor?: RefObject<Element | null>;
  /** MenuItem / MenuDivider / MenuNote / MenuGroup children, or a render function (close) => children; close() goes through Base UI's state and reports "select" */
  children?: ReactNode | ((close: () => void) => ReactNode);
  /** Where focus goes when the menu closes @default the trigger. Return an element (a field the choice opened) or true for the default. */
  finalFocus?: () => HTMLElement | boolean | null;
  style?: CSSProperties;
  className?: string;
}

/** A menu behind any trigger. Uncontrolled unless `open` is given. */
export function MenuPopover({ trigger, label, open, disabled, onOpenChange, placement = "bottom-end", tier = "menu", offset = 4, width, minWidth = 184, block, anchor, shouldClose, keepOpenWithin, children, finalFocus, style, className }: MenuPopoverProps) {
  const vp = useViewport();
  const container = usePortalContainer();
  const isSheet = vp.phone;
  const [popupEl, setPopupEl] = useState<HTMLDivElement | null>(null);
  const { side, align } = placementToSide(placement);
  const actionsRef = useRef<BaseMenu.Root.Actions>(null);
  // Render-function children get a close() through Base UI's own state. It is the only imperative close and
  // follows a choice, so it reports "select".
  const handleOpenChange = useCallback(
    (next: boolean, details: { reason?: string; event?: Event; cancel?: () => void }) => {
      const reason = details.reason === "imperative-action" ? "select" : closeReasonOf(details.reason);
      const ev = details.event;
      const target = reason === "focus-out" && ev instanceof FocusEvent ? ev.relatedTarget : reason === "outside" ? ev?.target : null;
      if (!next && ((keepOpenWithin && target instanceof Element && target.closest(keepOpenWithin)) || (shouldClose && !shouldClose(reason)))) {
        details.cancel?.();
        return;
      }
      onOpenChange?.(next, next ? undefined : reason);
    },
    [onOpenChange, shouldClose, keepOpenWithin],
  );
  const close = useCallback(() => actionsRef.current?.close(), []);
  const { dragging, handleProps } = useSheetSwipe(close);
  return (
    <BaseMenu.Root open={open} onOpenChange={handleOpenChange} modal={isSheet} actionsRef={actionsRef}>
      <BaseMenu.Trigger render={trigger} disabled={disabled} data-block={block ? "true" : undefined} />
      <BaseMenu.Portal container={container ?? undefined}>
        {isSheet ? <BaseMenu.Backdrop className="td-sheet-backdrop" /> : null}
        <BaseMenu.Positioner
          className="td-popover-positioner"
          data-tier={tier}
          data-sheet={isSheet ? "true" : undefined}
          side={side}
          align={align}
          sideOffset={offset}
          anchor={isSheet ? undefined : anchor}
          collisionPadding={8}
          positionMethod={tier === "detached" ? "fixed" : "absolute"}
        >
          <BaseMenu.Popup
            ref={setPopupEl}
            className={["td-popover", "td-menu", dragging ? "is-dragging" : "", className ?? ""].filter(Boolean).join(" ")}
            data-sheet={isSheet ? "true" : undefined}
            // Suggest shortcuts: a menu from a navbar button names its keys (ShortcutHint › menu)
            data-td-hint={isNavbarTier(tier) ? "menu" : undefined}
            // Base UI names the popup after its trigger; the caller's label is the menu's own name.
            aria-label={label}
            aria-labelledby={undefined}
            finalFocus={finalFocus}
            // A bottom sheet spans the screen, as Popover's: the anchored width would leave it short of the right edge.
            style={{ ...(width != null && !isSheet ? { width } : null), ...(minWidth != null && !isSheet ? { minWidth } : null), ...style }}
          >
            {isSheet ? <div className="td-sheet-handle" aria-hidden {...handleProps} /> : null}
            <PortalContainerContext value={isSheet ? popupEl : container}>
              {typeof children === "function" ? <MenuChildren render={children} close={close} /> : children}
            </PortalContainerContext>
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

/** Calls the render function only once the popup mounts its content. */
function MenuChildren({ render, close }: { render: (close: () => void) => ReactNode; close: () => void }) {
  return <>{render(close)}</>;
}

export interface MenuButtonProps extends Omit<MenuPopoverProps, "trigger"> {
  /** Trigger glyph @default "ellipsis" */
  icon?: IconName;
  /** Class on the trigger button (className styles the popup) */
  triggerClassName?: string;
  /** The trigger button, for returning focus to it */
  triggerRef?: Ref<HTMLButtonElement>;
  tooltip?: string;
  tooltipSide?: TooltipSide;
  /** IconButton variant @default "ghost" */
  variant?: "ghost" | "chrome";
  /** Trigger size in px @default 32 */
  size?: number;
  iconSize?: number;
}

/** Trigger + Popover + Menu in one: the ⋯ menu. */
export function MenuButton({ icon = "ellipsis", label, tooltip, tooltipSide, variant = "ghost", size = 32, iconSize, triggerClassName, triggerRef, ...rest }: MenuButtonProps) {
  return <MenuPopover label={label} trigger={<IconButton ref={triggerRef} name={icon} label={label} tooltip={tooltip} tooltipSide={tooltipSide} variant={variant} size={size} iconSize={iconSize} className={triggerClassName} />} {...rest} />;
}
