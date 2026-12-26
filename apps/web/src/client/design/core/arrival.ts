// An Item that has just been made by the person at the keyboard (⇧ C's copy) takes focus where it lands and flashes
// once, so the next key acts on it and the eye finds it. Cards and rows are found by data-drag-id.
import "./arrival.css";

/** How long to wait for the Item to reach the page (the copy arrives with the server's answer) */
const WAIT_MS = 3000;
/** How long the flash shows (arrival.css) */
const FLASH_MS = 900;

/**
 * Focus the card or row of Item `id` once it is on the page, scroll it into view and flash it. Gives up when it doesn't
 * come, or when the person has moved on meanwhile (into a field, a menu or a window, or to another Item).
 */
export function focusArrival(id: string, from: Element | null = document.activeElement) {
  const until = performance.now() + WAIT_MS;
  const look = () => {
    const at = document.activeElement;
    if (at && at !== document.body && at !== from) return;
    const el = document.querySelector<HTMLElement>(`[data-drag-id="${CSS.escape(id)}"]`);
    if (el && !el.closest("[inert]")) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      el.dataset.arrived = "";
      setTimeout(() => delete el.dataset.arrived, FLASH_MS);
      return;
    }
    if (performance.now() < until) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

/** How long a refusal's shake lasts (arrival.css) */
const SHAKE_MS = 360;

/**
 * A move the view refused (an Item onto Overdue): the focused card or row shakes once beside the toast that says why,
 * so a keyboard user sees it as well as hears it. Reduced motion leaves the toast alone.
 */
export function shakeRefused(el: Element | null = document.activeElement) {
  const item = el instanceof HTMLElement ? el.closest<HTMLElement>("[data-drag-id]") : null;
  if (!item) return;
  item.dataset.refused = "";
  setTimeout(() => delete item.dataset.refused, SHAKE_MS);
}
