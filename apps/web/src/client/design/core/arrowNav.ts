// arrowNav — the arrow keys on the frame around the content (the page header's rows, the sidebar, a chip row): what
// counts as a stop there, which key was pressed, and the two ways to pick the next stop (along a row, or the nearest
// one in the row above or below).
// Spec: DESIGN.md › Interaction & keyboard.
import { isComposing } from "./shortcuts";
import type { KeyboardEvent } from "react";

export type ArrowKey = "left" | "right" | "up" | "down" | "first" | "last";

const KEYS: Record<string, ArrowKey> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", Home: "first", End: "last" };

/** The plain arrow, Home or End key of an event nothing else took; with a modifier the key is someone else's (Alt+↑↓ reorders, Shift extends) */
export function arrowKey(e: KeyboardEvent): ArrowKey | null {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isComposing(e)) return null;
  return KEYS[e.key] ?? null;
}

/** What the arrows stop at: buttons and links, never a field */
export const ARROW_STOP = 'button:not(:disabled), a[href], [role="button"][tabindex="0"]';
/** A menu, list of suggestions or window opened from the frame keeps its own keys */
const POPUP = '[role="menu"], [role="listbox"], [role="dialog"]:not(.td-sidebar-sheet)';

export const inPopup = (el: Element) => !!el.closest(POPUP);

/** The stops inside `root` that can take focus now, in reading order */
export function arrowStops(root: ParentNode | null | undefined): HTMLElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>(ARROW_STOP)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && !inPopup(el) && !el.closest("[inert]"));
}

/** Along a row: the stop before or after `at` (wrapping at the ends), or the first or last one */
export function stepStop(stops: HTMLElement[], at: HTMLElement, key: "left" | "right" | "first" | "last"): HTMLElement | undefined {
  if (key === "first") return stops[0];
  if (key === "last") return stops.at(-1);
  const i = stops.indexOf(at);
  return i < 0 ? undefined : stops[(i + (key === "left" ? -1 : 1) + stops.length) % stops.length];
}

/** Into another row: the stop whose middle is nearest to `from`'s, so ↑ and ↓ go straight up and down */
export function nearestStop(from: HTMLElement, stops: HTMLElement[]): HTMLElement | undefined {
  const mid = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return r.left + r.width / 2;
  };
  const x = mid(from);
  let best: HTMLElement | undefined;
  let gap = Infinity;
  for (const s of stops) {
    const d = Math.abs(mid(s) - x);
    if (d < gap) [best, gap] = [s, d];
  }
  return best;
}

/** The page header's rows that hold a stop now, top to bottom */
const headRows = (head: Element | null | undefined) => (head ? ([...head.children] as HTMLElement[]).filter((r) => arrowStops(r).length) : []);

/** ↑ out of the content: in the page header's lowest row, the view that is open (where you are), else the stop
 * nearest above `from`. ↓ from there comes back to the Item left behind (PageHeader). */
export function headerStopAbove(from: HTMLElement): HTMLElement | undefined {
  const row = headRows(from.closest(".td-app-page")?.querySelector(".td-pagehead")).at(-1);
  const stops = arrowStops(row);
  return stops.find((s) => s.getAttribute("aria-pressed") === "true") ?? nearestStop(from, stops);
}

/** Sideways between the page and a docked sidebar, which sit level: the title row's stop next to the sidebar's top
 * row, and the other way round. `toward` is the side being moved to. */
export function acrossFrame(to: "sidebar" | "page", toward: "left" | "right"): HTMLElement | undefined {
  const stops = arrowStops(document.querySelector(to === "sidebar" ? 'aside.td-sidebar[data-hidden="false"] .td-sidebar-toprow' : ".td-app-page .td-pagehead-row"));
  return toward === "right" ? stops[0] : stops.at(-1);
}
