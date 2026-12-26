// useListReorder — drag a List by the space around its name to put it elsewhere: a Board column
// sideways (axis "x"), a List view section up or down ("y"). Native drag and drop on the view root, beside useItemDnd
// (which only takes drags that start on a card or row). ListGrip (listHeader) is the one part of a header that lifts, so a
// press on the icon or the name is always a click. The lifted List stays as a faint placeholder and its heading goes with
// the pointer as a card; the gap it would land in opens a little with a line in it (data-list-shift, data-list-drop), and
// the drop hands the new order of the visible lists to `onReorder`. When the new order renders, the dropped List slides to
// its place from where the card was let go and the others from where they were (FLIP), unless reduced motion is asked for.
// The List view folds to its headings while one is carried (listFold); held at the view's edge, a List scrolls it
// (dragAutoScroll). Touch and keyboard use ⋯ › Move left / right (up / down).
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import { createEdgeScroll, type Axis } from "./dragAutoScroll";
import { coverView, slideFrom } from "./dragLanding";
import { createListFold } from "./listFold";

const LIST_DRAG_TYPE = "application/x-todoi-list";
/** The drag carries a List, not an Item or a file */
export const isListDrag = (e: DragEvent) => !!e.dataTransfer?.types.includes(LIST_DRAG_TYPE);
const GRIP = ".td-list-grip";
const HEAD = ".td-list-column-head, .td-list-section-head";
const LISTS: Record<Axis, string> = { x: ".td-list-column[data-list-id]", y: ".td-list-section[data-list-id]" };
/** The List view folds once the pointer is this far off the heading's grip, so a slip near the name never folds the page */
const FOLD_SLOP = 8;
/** The widest card a heading is carried as */
const CARD_MAX = 320;
/** A new order that hasn't rendered by then was refused: the lists go back */
const LAND_MS = 1000;
/** The landing line's length on the Board, read by listHeader.css */
const LINE = "--td-list-line-length";

export interface ListReorderOptions {
  axis: Axis;
  /** Off while the lists are sorted by a view setting, the project is read-only, or there is nothing to reorder */
  enabled: boolean;
  /** The visible lists' ids in their current order */
  order: readonly string[];
  /** The visible lists' ids in their new order, and which one moved */
  onReorder: (ids: string[], moved: string) => void;
}

/** `ids` with `moved` taken out and put back before or after `target` */
export function placeList(ids: readonly string[], moved: string, target: string, side: "before" | "after"): string[] {
  const rest = ids.filter((id) => id !== moved);
  const at = rest.indexOf(target);
  if (at < 0) return [...ids];
  rest.splice(side === "before" ? at : at + 1, 0, moved);
  return rest;
}

/** The gap nearest a point along the axis: before the first List whose middle lies past it, else after the last */
export function gapAt<T extends { start: number; size: number }>(at: number, others: readonly T[]): { list: T; side: "before" | "after" } | null {
  const next = others.find((l) => at < l.start + l.size / 2);
  if (next) return { list: next, side: "before" };
  const last = others.at(-1);
  return last ? { list: last, side: "after" } : null;
}

/** Carries a List by its heading: icon, name and count, on a raised card as wide as the space that lifts it, with the name
 * where it was under the pointer. Chrome crops a drag image to its box, so the card sits in a clear frame
 * that leaves room for its shadow. `hold`: where the List's own corner is from the pointer while the card is held. */
function carryHeading(e: DragEvent, list: HTMLElement, grip: HTMLElement): Pick<ListDrag, "image" | "hold"> {
  const head = grip.parentElement!;
  const image = document.createElement("div");
  image.className = "td-list-drag-image";
  image.setAttribute("aria-hidden", "true");
  const card = head.cloneNode(true) as HTMLElement;
  const count = head.querySelector(".td-list-column-count, .td-list-section-count");
  card.querySelectorAll(".td-list-grip, .td-list-name-pencil, .td-list-column-count, .td-list-column-more, .td-list-section-actions").forEach((n) => n.remove());
  if (count) card.append(count.cloneNode(true));
  card.style.width = `${Math.min(CARD_MAX, grip.offsetWidth)}px`;
  // The List's own color where it has one, so a colorized column is known by its card
  const { backgroundColor } = getComputedStyle(list);
  if (backgroundColor !== "rgba(0, 0, 0, 0)") card.style.backgroundColor = backgroundColor;
  image.append(card);
  document.body.append(image);
  const nameIn = (el: HTMLElement) => el.querySelector(".td-list-name-btn, .td-list-section-name, .td-list-column-name")!.getBoundingClientRect();
  const [from, to, box, frame, own] = [nameIn(head), nameIn(card), card.getBoundingClientRect(), image.getBoundingClientRect(), list.getBoundingClientRect()];
  const x = Math.min(box.right, Math.max(box.left, e.clientX - from.left + to.left));
  const y = Math.min(box.bottom, Math.max(box.top, e.clientY - from.top + to.top));
  e.dataTransfer!.setDragImage(image, x - frame.left, y - frame.top);
  return { image, hold: { x: to.left - x - (from.left - own.left), y: to.top - y - (from.top - own.top) } };
}

interface ListDrag {
  id: string;
  el: HTMLElement;
  /** Where the grip was when it was picked up: leaving it folds the List view */
  grip: DOMRect;
  /** The card's element. The browser only needs it at the lift, but it stays, out of sight, until the List is let go */
  image: HTMLElement;
  /** From the pointer to the List's corner, while its card is held */
  hold: { x: number; y: number };
  x: number;
  y: number;
  /** The pointer has left the view: no gap opens for it, also when the List view has folded in the meantime */
  away?: boolean;
  /** Let go over the view: it lands once the List view has folded */
  dropped?: boolean;
  /** The new order is asked for: the cue stays until it renders, so nothing jumps back in between */
  landing?: ReturnType<typeof setTimeout>;
}

interface ListReorder {
  /** Where each list is now, for the slide once `moved` has its new place */
  remember: (moved: string) => void;
  /** A new order has rendered */
  rendered: () => void;
  detach: () => void;
}

function attachListReorder(root: HTMLElement, axis: Axis, latest: RefObject<Pick<ListReorderOptions, "order" | "onReorder">>): ListReorder {
  const lists = () => [...root.querySelectorAll<HTMLElement>(LISTS[axis])];
  // As laid out: what the cue and the hand move it by (`translate`) is left out, so showing a gap never changes which gap
  // is nearest
  const place = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const [x = 0, y = 0] = getComputedStyle(el).translate.split(" ").map((v) => parseFloat(v) || 0);
    return { x: r.left - x, y: r.top - y, width: r.width, height: r.height };
  };
  const along = (el: HTMLElement) => {
    const p = place(el);
    return axis === "x" ? { start: p.x, size: p.width } : { start: p.y, size: p.height };
  };
  const fold = createListFold(root, (el) => place(el).y);
  const edges = createEdgeScroll({ axis });
  let drag: ListDrag | null = null;
  // Where the pointer last moved outside a drag
  let pointer = { x: 0, y: 0 };
  let cover: ReturnType<typeof coverView> | null = null;
  // Where each list was just before a new order, for the slide once it renders
  let before: { moved: string; at: Map<string, { x: number; y: number }> } | null = null;
  const remember = (moved: string) => {
    before = { moved, at: new Map(lists().map((el) => [el.dataset.listId!, place(el)])) };
  };

  /** The gap under the pointer: none off the view or while the page still folds, nor where a drop would leave the order as
   * it is */
  const target = (d: ListDrag) => {
    if (d.away || (axis === "y" && fold.state !== "folded")) return null;
    const gap = gapAt(axis === "x" ? d.x : d.y, lists().filter((el) => el !== d.el).map((el) => ({ el, ...along(el) })));
    if (!gap) return null;
    const ids = latest.current.order;
    const next = placeList(ids, d.id, gap.list.el.dataset.listId!, gap.side);
    return next.some((id, i) => id !== ids[i]) ? { ...gap, next } : null;
  };
  /** What the Lists stand in line with: themselves and the view's tail */
  const inLine = () => [...(lists()[0]?.parentElement?.children ?? [])] as HTMLElement[];
  const mark = (el: HTMLElement, name: string, value: string | null) => {
    if (el.getAttribute(name) === value) return;
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  };
  /** Opens a gap, or closes it: what lies before it and after it moves apart, marked one by one (listHeader.css). A `:has()`
   * for the same made the browser work out the whole view again at each change of gap. */
  const cue = (gap: ReturnType<typeof target>) => {
    const all = inLine();
    const at = gap ? all.indexOf(gap.list.el) + (gap.side === "after" ? 1 : 0) : 0;
    // On the Board the line is as long as a List can be, also beside an empty one
    const { paddingTop, paddingBottom } = getComputedStyle(root);
    const length = root.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
    all.forEach((el, i) => {
      mark(el, "data-list-shift", !gap ? "" : i < at ? "before" : "after");
      mark(el, "data-list-drop", el === gap?.list.el ? gap.side : null);
      if (axis === "x" && el === gap?.list.el) el.style.setProperty(LINE, `${length}px`);
      else el.style.removeProperty(LINE);
    });
  };
  /** The List that moves lies over the others, on the page's own surface, until its slide ends (listHeader.css) */
  const MOVING = "td-list-moving";
  let sliding: Animation[] = [];
  /** Slides Lists to their places from the px each is off it, `el` over the others (MOVING until then); `then` runs once
   * they are there */
  const slide = (el: HTMLElement, moves: Array<[HTMLElement, number, number]>, then: () => void) => {
    const slides = slideFrom(moves, 220);
    sliding = slides;
    void Promise.allSettled(slides.map((a) => a.finished)).then(() => {
      if (sliding !== slides) return;
      el.classList.remove(MOVING);
      then();
    });
  };
  const stopSliding = () => {
    for (const a of sliding) a.cancel();
    sliding = [];
    for (const el of lists()) el.classList.remove(MOVING);
  };
  /** Where the hand holds the carried List's corner */
  const hand = (d: ListDrag) => ({ x: d.x + d.hold.x, y: d.y + d.hold.y });

  const letGo = (d: ListDrag) => {
    d.image.remove();
    cover ??= coverView(root, pointer);
  };
  /** Takes the drag's marks off the Lists */
  const settle = (d: ListDrag) => {
    clearTimeout(d.landing);
    cue(null);
    d.el.classList.remove("td-list-drag-src");
    d.el.style.removeProperty("translate");
  };
  /** Nothing moves any more */
  const over = () => {
    for (const el of inLine()) mark(el, "data-list-shift", null);
    root.style.removeProperty("overflow-x");
    cover?.landed();
    cover = null;
  };
  /** Opens the List view again around the List. `home`: the drag was called off, so the page returns to where it was */
  const end = (d: ListDrag, home: boolean) => {
    drag = null;
    if (fold.state !== "open" && d.el.isConnected) return fold.unfold(d.el, home, over);
    fold.reset();
    over();
  };
  /** Called off: the List goes back, from the hand if it was let go already */
  const cancel = () => {
    const d = drag;
    if (!d) return;
    edges.stop();
    before = null;
    letGo(d);
    settle(d);
    if (!d.dropped || !d.el.isConnected) return end(d, true);
    const [from, to] = [hand(d), place(d.el)];
    slide(d.el, [[d.el, from.x - to.x, from.y - to.y]], () => {
      if (drag === d) end(d, true);
    });
  };
  /** Back to rest at once: another drag begins, or the view goes */
  const reset = () => {
    edges.stop();
    if (drag) settle(drag);
    drag?.image.remove();
    drag = before = null;
    stopSliding();
    fold.reset();
    cover?.remove();
    cover = null;
    over();
  };
  /** Takes its new place, if where it was let go is one */
  const land = (d: ListDrag) => {
    const gap = target(d);
    if (!gap) return cancel();
    cue(gap);
    // The gap stays open without its line, which showed at the corners of the List now over it
    mark(gap.list.el, "data-list-drop", null);
    remember(d.id);
    d.landing = setTimeout(cancel, LAND_MS);
    latest.current.onReorder(gap.next, d.id);
  };
  /** The pointer is here now: off the heading, the List view folds */
  const follow = (d: ListDrag, e: DragEvent) => {
    d.x = e.clientX;
    d.y = e.clientY;
    d.away = false;
    if (axis === "x" || fold.state !== "open" || (d.y >= d.grip.top - FOLD_SLOP && d.y <= d.grip.bottom + FOLD_SLOP)) return;
    fold.fold(d.el, () => (d.dropped ? land(d) : cue(target(d))));
  };

  const onStart = (e: DragEvent) => {
    const grip = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(GRIP);
    const el = grip?.closest<HTMLElement>(LISTS[axis]);
    // Held off for touch and pen (core/touchDrag)
    if (!grip || !el || !e.dataTransfer || e.defaultPrevented) return;
    reset();
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(LIST_DRAG_TYPE, el.dataset.listId!);
    const d: ListDrag = { id: el.dataset.listId!, el, grip: grip.getBoundingClientRect(), ...carryHeading(e, el, grip), x: e.clientX, y: e.clientY };
    drag = d;
    // After the browser has taken its drag image: a page that changes under dragstart ends the drag in Chrome
    setTimeout(() => {
      if (drag !== d) return;
      el.classList.add("td-list-drag-src");
      cue(null);
    }, 0);
  };
  // Entering an element, Chrome answers with dragenter alone, and one that isn't cancelled takes no drop (useItemDnd)
  const onOver = (e: DragEvent) => {
    const d = drag;
    if (!d || d.dropped) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    follow(d, e);
    if (axis === "x" || fold.state === "folded") edges.move(d.x, d.y, root, () => cue(target(d)));
    cue(target(d));
  };
  const onLeave = (e: DragEvent) => {
    if (!drag || drag.dropped || root.contains(e.relatedTarget as Node | null)) return;
    // Safari leaves relatedTarget empty inside the view too: only a point off the view has left it
    const r = root.getBoundingClientRect();
    if (!e.relatedTarget && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) return;
    drag.away = true;
    edges.stop();
    cue(null);
  };
  const onDrop = (e: DragEvent) => {
    const d = drag;
    if (!d || d.dropped) return;
    e.preventDefault();
    follow(d, e);
    // Let go on the heading it was picked up by
    if (axis === "y" && fold.state === "open") return cancel();
    edges.stop();
    d.dropped = true;
    letGo(d);
    // The card is gone: the List itself takes its place in the hand, where it may reach past the view's edge
    if (root.scrollWidth <= root.clientWidth) root.style.overflowX = "hidden";
    const [to, at] = [hand(d), place(d.el)];
    d.el.classList.replace("td-list-drag-src", MOVING);
    d.el.style.translate = `${to.x - at.x}px ${to.y - at.y}px`;
    // A quick flick: the gaps are where they will be once the List view has folded
    if (fold.state !== "folding") land(d);
  };
  const onEnd = () => {
    if (!drag?.dropped) cancel();
  };

  const rendered = () => {
    const was = before;
    const d = drag;
    before = null;
    // Another change to the lists while one is carried: a List that left the page gets no dragend, so its drag ends here
    if (d && !d.landing && !d.el.isConnected) return cancel();
    if (!was) return;
    stopSliding();
    const el = lists().find((l) => l.dataset.listId === was.moved);
    if (!el) return cancel();
    // First of all: what the hand moved it by would close as a gap does, on top of the slide
    el.classList.add(MOVING);
    if (d) settle(d);
    // Moved with ⋯: its heading and the button that has the focus stay in view, past a List of any length
    else (axis === "x" ? el : el.querySelector(HEAD)!).scrollIntoView({ block: "nearest", inline: "nearest" });
    const moves = lists().map((l): [HTMLElement, number, number] => {
      const to = place(l);
      const from = was.at.get(l.dataset.listId!) ?? to;
      if (d?.id === was.moved && l === el) return [l, hand(d).x - to.x, hand(d).y - to.y];
      return axis === "x" ? [l, from.x - to.x, 0] : [l, 0, from.y - to.y];
    });
    // The sections open around the List once it has come to rest
    slide(el, moves, () => {
      if (d && drag === d) end(d, false);
    });
  };

  const onMove = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
  };
  const events = [["dragstart", onStart], ["dragenter", onOver], ["dragover", onOver], ["dragleave", onLeave], ["drop", onDrop], ["dragend", onEnd]] as const;
  for (const [type, on] of events) root.addEventListener(type, on);
  root.addEventListener("pointermove", onMove);
  return {
    remember,
    rendered,
    detach: () => {
      for (const [type, on] of events) root.removeEventListener(type, on);
      root.removeEventListener("pointermove", onMove);
      reset();
    },
  };
}

/** Returns `remember`: call it with the List that moves before reordering another way (⋯ › Move left / right, up / down),
 * so that move slides too. */
export function useListReorder(rootRef: RefObject<HTMLElement | null>, { axis, enabled, order, onReorder }: ListReorderOptions): { remember: (moved: string) => void } {
  const latest = useRef({ order, onReorder });
  const reorder = useRef<ListReorder | null>(null);
  useLayoutEffect(() => {
    latest.current = { order, onReorder };
  });
  useEffect(() => {
    if (!rootRef.current || !enabled) return;
    const attached = attachListReorder(rootRef.current, axis, latest);
    reorder.current = attached;
    return () => {
      attached.detach();
      reorder.current = null;
    };
  }, [rootRef, axis, enabled]);
  // The new order is on screen
  const key = order.join(" ");
  useLayoutEffect(() => {
    reorder.current?.rendered();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `key` is the order on screen: the slide runs exactly when a new order has rendered
  }, [key]);
  return { remember: (moved) => reorder.current?.remember(moved) };
}
