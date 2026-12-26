// Tooltip — the one styled hover hint for icon-only controls. Deliberately CSS-only (attribute +
// pseudo-elements). Scroll-clipped anchors opt into Base UI's positioned portal. Rules:
// 2–4 words, sentence case, never the only label, never on text,
// never on disabled controls. Spec: DESIGN.md › Tooltips.
import { Children, cloneElement, isValidElement, useEffect, useRef, useState, type ReactElement } from "react";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";

import { usePortalContainer } from "./portalContainer";

import "./Tooltip.css";

/** How long a hint stays up once it shows. Then it fades and stays down until the pointer leaves the control and comes back,
 * or focus moves on and returns, so a pointer left resting on a control (an hour away from the tab) never pins it. The hint never holds the only copy of what it says: the control's name or aria-description has it too. */
export const TIP_LINGER_MS = 6000;
/** The delay before a hint shows (--duration-slow, the floating hint's delay). */
const TIP_DELAY_MS = 400;

export type TooltipSide = "bottom" | "bottom-end" | "bottom-start" | "top" | "left";

export interface TipAttributes {
  className: string;
  "data-tip"?: string;
  "data-tip-side"?: TooltipSide;
}

/** Props for any element that should carry the shared hint; spread onto a control and merge the className. */
export function tipProps(text?: string, side?: TooltipSide, labeled?: boolean): TipAttributes {
  if (!text) return { className: "" };
  return {
    className: "td-tooltip" + (labeled ? " td-tooltip-labeled" : ""),
    "data-tip": text,
    "data-tip-side": side && side !== "bottom" ? side : undefined,
  };
}

export interface TooltipProps {
  /** 2–4 words. Nothing renders when empty. */
  text?: string;
  /** @default "bottom" */
  side?: TooltipSide;
  /** Hide while true (a menu is open, a drag is in progress) */
  off?: boolean;
  /** Escape a scrolling ancestor using the existing floating-layer container. */
  portal?: boolean;
  /** Exactly one element; it must accept className and data-* attributes */
  children: ReactElement<{ className?: string }>;
}

export function Tooltip({ text, side, off, portal, children }: TooltipProps) {
  const child = Children.only(children);
  if (!text || !isValidElement(child)) return child;
  if (portal) return <FloatingTooltip text={text} side={side} off={off}>{child}</FloatingTooltip>;
  const props = child.props as { className?: string };
  return cloneElement(child, {
    className: [props.className ?? "", "td-tooltip"].join(" ").trim(),
    "data-tip": text,
    "data-tip-side": side && side !== "bottom" ? side : undefined,
    "data-tip-off": off ? "true" : undefined,
  } as Partial<typeof props>);
}

function FloatingTooltip({ text, side = "bottom", off, children }: TooltipProps) {
  const container = usePortalContainer();
  const [edge, align = "center"] = side.split("-") as ["bottom" | "top" | "left", "start" | "end" | "center"];
  const disabled = off || (children.props as { disabled?: boolean }).disabled;
  // Controlled only to time the hint out (TIP_LINGER_MS): once it has, Base UI's requests to reopen are ignored until the
  // pointer enters or leaves the trigger or focus leaves it, the same rule as the CSS hints below.
  const [open, setOpen] = useState(false);
  const spent = useRef(false);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => { spent.current = true; setOpen(false); }, TIP_LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  const rearm = () => { spent.current = false; };
  return (
    <BaseTooltip.Root disabled={disabled} open={open && !disabled} onOpenChange={(next) => setOpen(next && !spent.current)}>
      {/* data-tip-float: Tooltip.css hides the other hints while this one's control is hovered (one hint at a time) */}
      <BaseTooltip.Trigger render={children} delay={TIP_DELAY_MS} onPointerEnter={rearm} onPointerLeave={rearm} onBlur={rearm} data-tip-float="" />
      <BaseTooltip.Portal container={container ?? undefined}>
        <BaseTooltip.Positioner className="td-tooltip-positioner" positionMethod="fixed" side={edge} align={align} sideOffset={6} collisionPadding={8}>
          <BaseTooltip.Popup className="td-tooltip-popup">
            <BaseTooltip.Arrow className="td-tooltip-arrow" />
            {text}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}

// Press-to-dismiss (Tooltip.css `[data-tip-pressed]`): one set of delegated listeners per document. Pressing a
// hinted control (pointer, Enter, Space) hides its hint immediately; it stays hidden until the pointer leaves and
// focus has moved on. Focus that lands on a control without Tab / arrow navigation (a menu handing focus back) counts
// as pressed too. CSS-only hints have no React handler to hook, so the document listens once.
const PRESSED = "data-tip-pressed";
// Timed out (TIP_LINGER_MS) or put away with Escape: the hint fades and stays down under the same rule as a press,
// cleared together with it.
const SPENT = "data-tip-spent";
const dismissInstalled = new WeakSet<Document>();
const tipOf = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>(".td-tooltip[data-tip]") : null);

export function installTipDismiss(doc: Document): void {
  if (dismissInstalled.has(doc)) return;
  dismissInstalled.add(doc);
  let nav = false;
  const press = (el: HTMLElement | null) => el?.setAttribute(PRESSED, "");
  const clear = (el: HTMLElement) => { el.removeAttribute(PRESSED); el.removeAttribute(SPENT); };
  const timers = new WeakMap<HTMLElement, number>();
  const view = doc.defaultView;
  // Starts (or restarts) the countdown of a hint that is about to show; it ends only while its control is still
  // hovered or focused, since a hint that already went away needs no timing out.
  const arm = (el: HTMLElement | null) => {
    if (!el || !view) return;
    view.clearTimeout(timers.get(el));
    el.removeAttribute(SPENT);
    timers.set(el, view.setTimeout(() => {
      timers.delete(el);
      if (el.matches(":hover") || el.contains(doc.activeElement)) el.setAttribute(SPENT, "");
    }, TIP_DELAY_MS + TIP_LINGER_MS));
  };
  // A control can come to sit under a resting pointer without a pointerover (a dialog opening there, a row re-mounted
  // with a new key): its hint starting to show starts the countdown too, unless one already runs.
  doc.addEventListener("transitionrun", (e) => {
    if (e.pseudoElement !== "::after" || e.propertyName !== "opacity") return;
    const el = e.target instanceof HTMLElement && e.target.matches(".td-tooltip[data-tip]") ? e.target : null;
    if (!el || timers.has(el) || el.hasAttribute(SPENT) || el.hasAttribute(PRESSED)) return;
    if (el.matches(":hover") || el.contains(doc.activeElement)) arm(el);
  }, true);
  doc.addEventListener("pointerdown", (e) => {
    nav = false;
    const el = tipOf(e.target);
    doc.querySelectorAll(`[${PRESSED}]`).forEach((o) => o !== el && o.removeAttribute(PRESSED));
    press(el);
  }, true);
  doc.addEventListener("keydown", (e) => {
    nav = e.key === "Tab" || e.key.startsWith("Arrow");
    if (e.key === "Enter" || e.key === " ") press(tipOf(e.target));
    // Escape puts away a hint that shows (WCAG 1.4.13 "dismissible"), whatever else it closes
    if (e.key === "Escape") {
      doc.querySelectorAll<HTMLElement>(".td-tooltip[data-tip]:hover").forEach((el) => el.setAttribute(SPENT, ""));
      tipOf(doc.activeElement)?.setAttribute(SPENT, "");
    }
  }, true);
  doc.addEventListener("focusin", (e) => {
    const el = tipOf(e.target);
    if (!nav) press(el);
    else if (el && !el.contains(e.relatedTarget as Node | null) && !el.matches(":hover")) arm(el);
  }, true);
  doc.addEventListener("focusout", (e) => {
    const el = tipOf(e.target);
    if (el && !el.contains(e.relatedTarget as Node | null) && !el.matches(":hover")) clear(el);
  }, true);
  doc.addEventListener("pointerout", (e) => {
    if (e.pointerType === "touch") return;
    const el = tipOf(e.target);
    if (el && !el.contains(e.relatedTarget as Node | null) && !el.contains(doc.activeElement)) clear(el);
  }, true);
  doc.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    const el = tipOf(e.target);
    if (!el || el.contains(e.relatedTarget as Node | null)) return;
    el.removeAttribute(PRESSED);
    arm(el);
  }, true);
}

if (typeof document !== "undefined") installTipDismiss(document);
