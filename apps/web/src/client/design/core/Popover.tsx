// Popover — the one anchored floating surface every dropdown, picker and panel sits on. Base UI owns
// outside-press close, Escape (nested first), collision flip, focus return and the portal; this file
// owns the look (td-popover), the z-tier, and the phone bottom sheet. Menus use MenuButton (Base UI Menu);
// reach for Popover directly only for a custom panel (Share, Style, Save view, pickers).
// Spec: DESIGN.md › Inline editing primitives · Responsive › Popover → bottom sheet.
import { Popover as BasePopover } from "@base-ui/react/popover";
import { useCallback, useState, type CSSProperties, type ReactElement, type ReactNode, type RefObject } from "react";

import { PortalContainerContext, usePortalContainer } from "./portalContainer";
import { useSheetSwipe } from "./sheetSwipe";
import { trapTab } from "./tabTrap";
import { useViewport } from "./viewport";
import "./Popover.css";

/** right-start: beside the anchor (a board card's ⋯ menu, so the card's details row stays in view) */
export type PopoverPlacement = "bottom-start" | "bottom-end" | "top-start" | "top-end" | "right-start";
/** menu → --z-menu (default) · nav → sidebar / page header · detached → anchors inside scroll or transform ancestors · toolbar → app-bar dropdowns */
export type PopoverTier = "menu" | "nav" | "detached" | "toolbar";
/** The tiers of the popups that hang from the navbars' buttons (sidebar top and page header: nav, SubNavbar and the views row: toolbar) */
export const isNavbarTier = (tier: PopoverTier | undefined) => tier === "nav" || tier === "toolbar";
export type PopoverCloseReason = "outside" | "escape" | "select" | "swipe" | "trigger" | "focus-out" | "other";

export function placementToSide(placement: PopoverPlacement) {
  const [side, align] = placement.split("-") as ["bottom" | "top" | "right", "start" | "end"];
  return { side, align };
}

export function closeReasonOf(reason: string | undefined): PopoverCloseReason {
  switch (reason) {
    case "outside-press":
      return "outside";
    case "escape-key":
      return "escape";
    case "item-press":
    case "close-press":
      return "select";
    case "trigger-press":
    case "trigger-hover":
      return "trigger";
    case "focus-out":
      return "focus-out";
    default:
      return "other";
  }
}

export interface PopoverProps {
  open: boolean;
  /** Called with (false, reason) when the popover wants to close, and (true) when a trigger opens it */
  onOpenChange: (open: boolean, reason?: PopoverCloseReason) => void;
  /** The element that opens it (a Button, an IconButton…): rendered through Base UI's trigger so a click on it toggles */
  trigger?: ReactElement;
  /** Anchor elsewhere than the trigger (a card, a row) */
  anchorRef?: RefObject<HTMLElement | null>;
  /** @default "bottom-start" */
  placement?: PopoverPlacement;
  /** @default "menu" */
  tier?: PopoverTier;
  /** Gap to the anchor in px @default 4 */
  offset?: number;
  width?: number | string;
  minWidth?: number | string;
  /** Leave unset for a plain panel; "dialog" for pickers and custom panels with their own fields */
  role?: "dialog";
  "aria-label"?: string;
  /** Bottom sheet on phones. "auto" follows useViewport() @default "auto"; false keeps the anchored card on every device (it then scrolls inside the room Base UI leaves it below desktop) */
  sheet?: boolean | "auto";
  /** Full-width trigger wrapper */
  block?: boolean;
  /** Initial focus inside the popup; false keeps focus on the trigger (Base UI default moves it in) */
  initialFocus?: boolean | RefObject<HTMLElement | null>;
  /** Where focus goes when it closes @default the trigger. Return an element, true for the default, or false to leave
   * focus where it is (a panel that hangs from another button gives focus back there, unless it has moved on) */
  finalFocus?: () => HTMLElement | boolean | null;
  children?: ReactNode;
  style?: CSSProperties;
  className?: string;
  /** Class on the trigger wrapper */
  anchorClassName?: string;
  /** Selector of outside regions whose presses don't close it (the chip row a toolbar menu drives) */
  keepOpenWithin?: string;
  /** Id on the popup, for the opener's aria-controls */
  id?: string;
  /** Tab stays inside on every device, as in a sheet: for a panel holding typed work that tabbing away would lose */
  keepTab?: boolean;
}

export function Popover({
  open,
  onOpenChange,
  trigger,
  anchorRef,
  placement = "bottom-start",
  tier = "menu",
  offset = 4,
  width,
  minWidth,
  role,
  sheet = "auto",
  block,
  initialFocus,
  finalFocus,
  children,
  style,
  className,
  anchorClassName,
  keepOpenWithin,
  id,
  keepTab,
  ...rest
}: PopoverProps) {
  const vp = useViewport();
  const container = usePortalContainer();
  const isSheet = sheet === true || (sheet === "auto" && vp.phone);
  const compact = sheet === false && !vp.desktop;
  const { side, align } = placementToSide(placement);
  const [popupEl, setPopupEl] = useState<HTMLDivElement | null>(null);
  const { dragging, handleProps } = useSheetSwipe(() => onOpenChange(false, "swipe"));

  const handleOpenChange = useCallback(
    (next: boolean, details: { reason?: string; event?: Event }) => {
      const ev = details.event;
      const target = details.reason === "focus-out" && ev instanceof FocusEvent ? ev.relatedTarget : details.reason === "outside-press" ? ev?.target : null;
      if (!next && keepOpenWithin && target instanceof Element && target.closest(keepOpenWithin)) return;
      // Triggerless: a press on the anchor is the opener's own (it toggles), not an outside press
      if (!next && !trigger && target instanceof Node && anchorRef?.current?.contains(target)) return;
      onOpenChange(next, next ? undefined : closeReasonOf(details.reason));
    },
    [onOpenChange, keepOpenWithin, trigger, anchorRef],
  );

  // A bottom sheet spans the screen: the anchored width would leave it short of the right edge.
  const popupStyle: CSSProperties = { ...(width != null && !isSheet ? { width } : null), ...(minWidth != null && !isSheet ? { minWidth } : null), ...style };
  const popupCls = ["td-popover", dragging ? "is-dragging" : "", className ?? ""].filter(Boolean).join(" ");

  return (
    <BasePopover.Root open={open} onOpenChange={handleOpenChange} modal={isSheet}>
      {trigger ? <BasePopover.Trigger render={trigger} className={anchorClassName} data-block={block ? "true" : undefined} /> : null}
      <BasePopover.Portal container={container ?? undefined}>
        {isSheet ? <BasePopover.Backdrop className="td-sheet-backdrop" /> : null}
        <BasePopover.Positioner
          className="td-popover-positioner"
          data-tier={tier}
          data-sheet={isSheet ? "true" : undefined}
          anchor={anchorRef}
          side={side}
          align={align}
          sideOffset={offset}
          collisionPadding={8}
          positionMethod={tier === "detached" ? "fixed" : "absolute"}
        >
          <BasePopover.Popup
            ref={setPopupEl}
            id={id}
            className={popupCls}
            data-sheet={isSheet ? "true" : undefined}
            data-compact={compact ? "true" : undefined}
            role={role}
            // Suggest shortcuts: a panel from a navbar button names its keys (ShortcutHint › panel)
            data-td-hint={role === "dialog" && isNavbarTier(tier) ? "panel" : undefined}
            aria-label={rest["aria-label"]}
            style={popupStyle}
            initialFocus={initialFocus}
            finalFocus={finalFocus}
            // A sheet is modal: Tab wraps inside it (tabTrap.ts); an anchored card lets Tab move on, as Base UI does
            onKeyDown={isSheet || keepTab ? trapTab : undefined}
          >
            {isSheet ? <div className="td-sheet-handle" aria-hidden {...handleProps} /> : null}
            <PortalContainerContext value={isSheet ? popupEl : container}>{children}</PortalContainerContext>
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}

/** Open state for a controlled Popover; one call per popover. */
export function usePopover(initial = false) {
  const [open, setOpen] = useState(initial);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const close = useCallback(() => setOpen(false), []);
  return { open, setOpen, toggle, close };
}

/** The open/close props every picker (DatesPicker, LabelPicker, MemberPicker, Select) shares. */
export interface PickerOpenProps {
  /** Controlled open state; leave unset for the picker's own trigger to drive it */
  open?: boolean;
  /** Every open or close, with the close reason */
  onOpenChange?: (open: boolean, reason?: PopoverCloseReason) => void;
  /** Open on mount (uncontrolled) */
  defaultOpen?: boolean;
  /** Triggerless form: no trigger is rendered and the panel anchors to this element (a Board card's quick-action icon) */
  anchorRef?: RefObject<HTMLElement | null>;
  /** Id on the panel, for the opener's aria-controls */
  id?: string;
  /** Where focus goes when it closes, as Popover's `finalFocus`: false leaves it to the opener (the phone Item sheet's
   * Details chips hand it back in the same commit, before the surrounding dialog can take it) */
  finalFocus?: () => HTMLElement | boolean | null;
}

/** A picker's open state: its own (from defaultOpen) unless `open` is given, and every change reported with its reason. */
export function usePickerOpen({ open, onOpenChange, defaultOpen = false }: Pick<PickerOpenProps, "open" | "onOpenChange" | "defaultOpen">) {
  const [own, setOwn] = useState(defaultOpen);
  const isOpen = open ?? own;
  const setOpen = (next: boolean, reason?: PopoverCloseReason) => {
    if (open === undefined) setOwn(next);
    onOpenChange?.(next, next ? undefined : reason);
  };
  return { open: isOpen, setOpen };
}

/** A control inside a Popover's body that closes it when clicked (and still runs its own onClick), e.g. a row that opens a dialog. */
export function PopoverClose({ render }: { render: ReactElement }) {
  return <BasePopover.Close render={render} />;
}
