// Tab trap — Tab and Shift+Tab wrap inside a modal popup (Dialog, the item overlay's Modal, a phone bottom sheet) in
// the same keystroke. Base UI traps focus with guards around the popup, but a guard passes focus back in a frame
// later (enqueueFocus → requestAnimationFrame): a second Tab inside that frame (a held key, a busy main thread) went
// on from the guard into the page behind. Pass `trapTab` as the popup's onKeyDown. Spec: DESIGN.md › Dialog.
import { isComposing } from "./shortcuts";
import type { KeyboardEvent } from "react";

const CANDIDATES = 'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable]:not([contenteditable="false"])';
const PORTAL = "[data-base-ui-portal]";

/** A radio is a Tab stop when it is its group's checked one, or the group's first while none is checked. */
function radioStop(el: HTMLInputElement, scope: HTMLElement) {
  if (el.checked || !el.name) return true;
  const group = [...scope.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(el.name)}"]`)];
  return !group.some((r) => r.checked) && group[0] === el;
}

/** The popup's own Tab stops, in order: not those of a popup nested inside it (Popovers portal into their modal),
 *  nor Base UI's focus guards. The app toast portals into the topmost modal and is one of its stops. */
function tabStops(popup: HTMLElement): HTMLElement[] {
  const portal = popup.closest(PORTAL);
  return [...popup.querySelectorAll<HTMLElement>(CANDIDATES)].filter((el) => {
    const index = el.hasAttribute("tabindex") || !el.isContentEditable ? el.tabIndex : 0;
    if (index < 0 || el.matches(':disabled, [data-base-ui-focus-guard], input[type="hidden"]')) return false;
    if (el.closest("[inert]") || el.closest(PORTAL) !== portal) return false;
    if (el instanceof HTMLInputElement && el.type === "radio" && !radioStop(el, popup)) return false;
    return el.checkVisibility({ visibilityProperty: true });
  });
}

/** onKeyDown for a modal popup: from its last Tab stop Tab goes to its first, from its first (or the popup itself)
 *  Shift+Tab to its last. Focus inside a nested popup or another dialog is left to that one. */
export function trapTab(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab" || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || isComposing(e)) return;
  const popup = e.currentTarget;
  const active = popup.ownerDocument.activeElement;
  if (!active || !popup.contains(active) || active.closest(PORTAL) !== popup.closest(PORTAL)) return;
  const stops = tabStops(popup);
  // No stops: Base UI already keeps Tab from leaving
  if (!stops.length) return;
  const after = (s: HTMLElement) => s !== active && !!(active.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING);
  const before = (s: HTMLElement) => s !== active && !!(active.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_PRECEDING);
  const target = e.shiftKey ? (stops.some(before) ? null : stops.at(-1)) : stops.some(after) ? null : stops[0];
  if (!target) return;
  e.preventDefault();
  target.focus();
}
