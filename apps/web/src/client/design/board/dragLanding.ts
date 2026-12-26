// What follows a native drag's drop, shared by Lists (useListReorder) and List view rows (useItemDnd, list/rowDrag): the
// pane that keeps the still pointer from lighting up what passes under it, and the slide into place.

/** A clear pane over the view while a drop lands, so no hover lights up on what passes under a still pointer. Chrome also
 * takes the pointer to be where it last was before the drag (`spot`) until it next moves: the pane stays on that pixel
 * alone until then. */
export function coverView(root: HTMLElement, spot: { x: number; y: number }): { landed: () => void; remove: () => void } {
  const pane = document.createElement("div");
  pane.className = "td-list-landing";
  pane.setAttribute("aria-hidden", "true");
  const put = (left: number, top: number, width: number, height: number) => Object.assign(pane.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  const r = root.getBoundingClientRect();
  put(r.left, r.top, r.width, r.height);
  document.body.append(pane);
  let moved = false;
  let landed = false;
  const remove = () => {
    pane.remove();
    document.removeEventListener("pointermove", onMove, true);
  };
  const onMove = () => {
    moved = true;
    if (landed) remove();
  };
  document.addEventListener("pointermove", onMove, true);
  return {
    landed: () => {
      landed = true;
      if (moved) remove();
      else put(Math.floor(spot.x), Math.floor(spot.y), 1, 1);
    },
    remove,
  };
}

/** Slides elements to their places from the px each is off it: none under reduced motion, nor for less than half a px */
export function slideFrom(moves: ReadonlyArray<readonly [HTMLElement, number, number]>, duration: number): Animation[] {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return [];
  return moves
    .filter(([, x, y]) => Math.abs(x) > 0.5 || Math.abs(y) > 0.5)
    .map(([el, x, y]) => el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration, easing: "cubic-bezier(0.2, 0, 0, 1)" }));
}
