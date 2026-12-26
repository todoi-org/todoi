// J / K in an open item: the neighbour of that item in the view underneath, in the order the screen shows.

const ITEMS = ".td-card[data-drag-id], .td-list-row[data-drag-id], .td-calendar-chip[data-drag-id], .td-calendar-span[data-drag-id]";

/** The item after (1) or before (-1) `id` among the cards, rows or calendar chips on screen; null at either end, or when `id` is not there (a subitem). */
export function neighbourItemId(id: string, step: 1 | -1): string | null {
  const ids = [...new Set([...document.querySelectorAll<HTMLElement>(ITEMS)].map((el) => el.dataset.dragId ?? "").filter((x) => x && !x.includes("/")))];
  const at = ids.indexOf(id);
  return at < 0 ? null : (ids[at + step] ?? null);
}
