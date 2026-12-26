// Edge auto-scroll for native (mouse) item drags. Holding a dragged card near the top of a Board
// column, over its heading included, scrolls the column's cards up; near the bottom, over "Add Item" included, scrolls
// them down, so a slot further along the column comes into view and takes the drop. Off a column with a scroller of its
// own (the List view's sections), the nearest scrolling area does the same at its own edges.
//
// The browser's own drag scroll only wakes within ~20px of a scroller's edge, under the column's heading line, which is
// hard to find. Here the zone is up to 72px deep inside the scroller and runs on over the heading (or footer); the speed
// grows with depth, slow at the zone's inner edge and full only at the column's outer edge, so how close to the edge the
// card is held sets the pace. It waits DWELL_MS and then eases in over EASE_MS, so a card carried across the tops of
// columns on its way elsewhere leaves them where they were. While it scrolls, the touch layer's thin blue bar marks the
// edge. A frame loop keeps it going while the pointer rests (a real drag repeats dragover only every ~50ms, a scripted one
// not at all), and `move`'s callback lets the screen move its slot cue with the cards.
// A dragged List (useListReorder) takes the same zones at the edges of the view that holds the Lists: left and right on the
// Board (`axis: "x"`), top and bottom in the List view.
// Spec: DESIGN.md › Drag & drop. Touch drags have their own edge zones (core/touchDrag).
import "../core/touchDrag.css";

/** Deepest zone at a scroller's edge, px; a short scroller gets a fifth of its length (at least MIN_ZONE). */
const MAX_ZONE = 72;
const MIN_ZONE = 32;
/** Speed at the zone's inner edge and at full depth, px per second */
const MIN_SPEED = 60;
const MAX_SPEED = 900;
/** A drag repeats dragover while it lasts, at rest too (Chrome every ~50ms, the spec 350±200ms): this long without one,
 * the drag ended unseen (its card left the page, so no dragend reached the view) and the loop stops. */
const QUIET_MS = 1000;
/** Time in a zone before it scrolls, then the time to reach the full speed for the depth */
const DWELL_MS = 150;
const EASE_MS = 1000;

export type Axis = "x" | "y";

export interface EdgeScrollOptions {
  /** The way it scrolls @default "y" */
  axis?: Axis;
  /** A dragged card's lists: the container (Board column, List section) and its cards, which scroll in a Board column.
   * Without them the nearest scrolling area scrolls */
  lists?: { listSelector: string; cardsSelector: string };
}

export interface EdgeScroll {
  /** The pointer moved (dragover) over the view `root`: start or keep scrolling from this point (only a scroller inside
   * the view, or one it sits in); `onScroll` runs after each step that moved something, to re-resolve the drop cue */
  move: (x: number, y: number, root: HTMLElement, onScroll: (x: number, y: number) => void) => void;
  /** The drag ended or left the view */
  stop: () => void;
}

/** What an axis reads: a box's two edges and an element's lengths along it */
const edgesOf = (r: DOMRect, axis: Axis) => (axis === "x" ? [r.left, r.right] : [r.top, r.bottom]) as [number, number];
const roomOf = (el: HTMLElement, axis: Axis) => (axis === "x" ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight);
const scrolls = (el: HTMLElement, axis: Axis) => /(auto|scroll)/.test(getComputedStyle(el)[axis === "x" ? "overflowX" : "overflowY"]) && roomOf(el, axis) > 1;

/** A scroller along its axis: its own edges, and how far out its zones may reach */
interface Band {
  start: number;
  end: number;
  outerStart: number;
  outerEnd: number;
}

/** The scroller a point drives and the band its zones may reach. */
function scrollerAt(x: number, y: number, root: HTMLElement, { axis = "y", lists }: EdgeScrollOptions): (Band & { el: HTMLElement }) | null {
  const hit = document.elementFromPoint(x, y);
  if (!hit || !root.contains(hit)) return null;
  const list = lists && hit.closest<HTMLElement>(lists.listSelector);
  const cards = list?.querySelector<HTMLElement>(lists!.cardsSelector);
  if (list && cards && scrolls(cards, axis)) {
    // A Board column: the zones run on past the cards into the heading above and the footer below.
    const [start, end] = edgesOf(cards.getBoundingClientRect(), axis);
    const [outerStart, outerEnd] = edgesOf(list.getBoundingClientRect(), axis);
    return { el: cards, start, end, outerStart, outerEnd };
  }
  const screen = axis === "x" ? innerWidth : innerHeight;
  for (let n: HTMLElement | null = hit as HTMLElement; n && n !== document.body; n = n.parentElement) {
    if (!scrolls(n, axis) || !(root.contains(n) || n.contains(root))) continue;
    const [from, to] = edgesOf(n.getBoundingClientRect(), axis);
    const start = Math.max(from, 0);
    const end = Math.min(to, screen);
    return { el: n, start, end, outerStart: start, outerEnd: end };
  }
  const se = document.scrollingElement as HTMLElement | null;
  if (se && roomOf(se, axis) > 1) return { el: se, start: 0, end: screen, outerStart: 0, outerEnd: screen };
  return null;
}

/** Speed (px/s, signed) for a point in a scroller's band: 0 outside its zones or when it can't scroll that way. A zone
 * runs from `zone` px inside the scroller's edge out to the band's outer edge (a column's heading or footer included),
 * the speed growing over that whole depth. */
export function edgeSpeed(at: number, s: Band & { scroll: number; maxScroll: number }): number {
  if (at < s.outerStart || at > s.outerEnd) return 0;
  const zone = Math.max(MIN_ZONE, Math.min(MAX_ZONE, (s.end - s.start) / 5));
  const speed = (depth: number) => MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.min(1, Math.max(0, depth)) ** 2;
  const start = s.start + zone;
  const end = s.end - zone;
  // In a scroller too short for both zones they overlap: the half the point is in picks the way.
  const first = at < (s.start + s.end) / 2;
  if (first && at < start && s.scroll > 0) return -speed((start - at) / (start - s.outerStart));
  if (!first && at > end && s.scroll < s.maxScroll - 1) return speed((at - end) / (s.outerEnd - end));
  return 0;
}

/** The thin bar at the edge that is scrolling (the touch layer's, core/touchDrag.css) */
function edgeBar(axis: Axis): { show: (s: Band & { el: HTMLElement }, dir: number) => void; hide: () => void } {
  let bar: HTMLDivElement | null = null;
  return {
    show(s, dir) {
      if (!bar) {
        bar = document.createElement("div");
        bar.className = "td-touch-drag-edge";
        bar.setAttribute("aria-hidden", "true");
      }
      if (!bar.isConnected) document.body.appendChild(bar);
      const r = s.el.getBoundingClientRect();
      const at = `${dir < 0 ? s.start : s.end - 3}px`;
      Object.assign(bar.style, axis === "x" ? { top: `${r.top}px`, height: `${r.height}px`, width: "3px", left: at } : { left: `${r.left}px`, width: `${r.width}px`, height: "3px", top: at });
    },
    hide() {
      bar?.remove();
    },
  };
}

export function createEdgeScroll(o: EdgeScrollOptions = {}): EdgeScroll {
  const { axis = "y" } = o;
  const offset = axis === "x" ? "scrollLeft" : "scrollTop";
  let x = 0;
  let y = 0;
  let raf = 0;
  let last = 0;
  let root: HTMLElement | null = null;
  let heard = 0;
  let onScroll: (x: number, y: number) => void = () => {};
  // When the pointer entered the current zone, and which scroller and way it was
  let since = 0;
  let zoneKey: { el: HTMLElement; dir: number } | null = null;
  // Sub-pixel steps carried over, so a slow speed still moves at a high frame rate
  let carry = 0;
  const bar = edgeBar(axis);
  // Entering an element, Chrome fires dragenter and holds dragover back to the next drag update: while the loop runs,
  // dragenter moves the point too, so a card swept on past a column's top never leaves a stale point in its zone.
  const track = (e: DragEvent) => {
    x = e.clientX;
    y = e.clientY;
    heard = performance.now();
  };
  const halt = () => {
    document.removeEventListener("dragenter", track, true);
    cancelAnimationFrame(raf);
    raf = 0;
    zoneKey = null;
    carry = 0;
    bar.hide();
  };
  const frame = (now: number) => {
    raf = 0;
    if (now - heard > QUIET_MS) return halt();
    const s = root ? scrollerAt(x, y, root, o) : null;
    const v = s ? edgeSpeed(axis === "x" ? x : y, { ...s, scroll: s.el[offset], maxScroll: roomOf(s.el, axis) }) : 0;
    if (!s || !v) return halt();
    const dir = Math.sign(v);
    if (zoneKey?.el !== s.el || zoneKey.dir !== dir) {
      zoneKey = { el: s.el, dir };
      since = now;
      last = now;
      carry = 0;
    }
    const dt = Math.min(64, now - last);
    last = now;
    const ease = Math.max(0, Math.min(1, (now - since - DWELL_MS) / EASE_MS));
    carry += v * ease * (dt / 1000);
    const step = Math.trunc(carry);
    if (step) {
      carry -= step;
      const before = s.el[offset];
      s.el[offset] = before + step;
      if (s.el[offset] !== before) {
        bar.show(s, dir);
        onScroll(x, y);
      }
    }
    raf = requestAnimationFrame(frame);
  };
  return {
    move(nx, ny, view, then) {
      x = nx;
      y = ny;
      root = view;
      onScroll = then;
      heard = performance.now();
      if (raf) return;
      document.addEventListener("dragenter", track, true);
      raf = requestAnimationFrame(frame);
    },
    stop: halt,
  };
}
