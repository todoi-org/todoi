// Touch drag layer beside native drag-and-drop. Scrolling wins by default: only a deliberate long-press
// (500ms, ≤8px slop, no scroll under way, one finger) lifts; anything else is left to the browser. A press
// that may become a drag shows a ring from 150ms on. Native DnD is held off for touch and pen (Android
// Chrome would otherwise start its own drag from the same long-press). The lift a raised clone that follows the finger, the source dims, edge zones
// auto-scroll the nearest scroller, release drops. It draws no slot cue of its own: the screen
// reuses the same cue logic it runs for dragover (`onMove` gets the point). Spec: DESIGN.md › Touch drag.
import { useEffect, useRef, type RefObject } from "react";

import "./touchDrag.css";

const IGNORE = 'button,input,textarea,select,label,a[href],[contenteditable="true"],[role^="menu"],.td-popover';

export interface TouchDragOptions {
  /** @default "[data-drag-id]" */
  selector?: string;
  ignore?: string;
  /** "coarse" lifts only for touch / pen; "any" also for the mouse (specimens) @default "coarse" */
  pointer?: "coarse" | "any";
  /** Long-press before the lift, ms @default 500 (the platform long-press; shorter lifts on a resting thumb) */
  delay?: number;
  /** Movement allowed during the press, px @default 8 */
  slop?: number;
  /** A press within this long of the last scroll (a fling being caught) never lifts, ms @default 250 */
  settle?: number;
  /** Auto-scroll zone at a scroller's edges, px @default 40 */
  edge?: number;
  /** Max auto-scroll per frame, px @default 14 */
  speed?: number;
  ghost?: boolean;
  /** Return false to refuse the lift */
  onLift?: (el: HTMLElement, p: { x: number; y: number }) => false | void;
  onMove?: (p: { x: number; y: number; target: Element | null }, drag: TouchDragState) => void;
  onDrop?: (p: { x: number; y: number; target: Element | null }, drag: TouchDragState) => void;
  onCancel?: (drag: TouchDragState) => void;
  disabled?: boolean;
}

export interface TouchDragState {
  el: HTMLElement;
  id: number;
  dragId: string | null;
  x: number;
  y: number;
}

export const TOUCH_DRAG_DEFAULTS = { selector: "[data-drag-id]", ignore: IGNORE, pointer: "coarse" as const, delay: 500, slop: 8, settle: 250, edge: 40, speed: 14, ghost: true };

interface Scroller {
  n: HTMLElement;
  sx: boolean;
  sy: boolean;
  win?: boolean;
}

/** Imperative form. Returns detach(). */
export function attachTouchDrag(root: HTMLElement, opts: TouchDragOptions): () => void {
  // Drop unset options before merging: the hook forwards every option, and `delay: undefined` over the default
  // made setTimeout fire at 0ms, so any touch on a card or row lifted at once instead of after the long-press.
  const set = Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) as TouchDragOptions;
  const o = { ...TOUCH_DRAG_DEFAULTS, ...set };
  let press: { el: HTMLElement; id: number; x: number; y: number; t: ReturnType<typeof setTimeout> } | null = null;
  let drag: (TouchDragState & { ox: number; oy: number; ghost: HTMLElement | null; target: Element | null }) | null = null;
  let raf = 0;
  let suppressClick = false;
  let lastScroll = -Infinity;
  let lastDownType = "";
  const edges: Record<string, HTMLDivElement> = {};
  root.setAttribute("data-tdrag-root", "");
  const ramp = (v: number) => Math.min(o.speed, Math.max(2, Math.ceil((v / o.edge) * o.speed)));
  const scrollers = (el: Element | null): Scroller[] => {
    const out: Scroller[] = [];
    let n: Element | null = el;
    while (n && n !== document.documentElement) {
      const h = n as HTMLElement;
      const cs = getComputedStyle(h);
      const sx = /(auto|scroll)/.test(cs.overflowX) && h.scrollWidth > h.clientWidth + 1;
      const sy = /(auto|scroll)/.test(cs.overflowY) && h.scrollHeight > h.clientHeight + 1;
      if (sx || sy) out.push({ n: h, sx, sy });
      n = n.parentElement;
    }
    const se = document.scrollingElement as HTMLElement | null;
    if (se && (se.scrollHeight > innerHeight + 1 || se.scrollWidth > innerWidth + 1)) out.push({ n: se, sx: se.scrollWidth > innerWidth + 1, sy: se.scrollHeight > innerHeight + 1, win: true });
    return out;
  };
  const edge = (k: string, st: Record<string, string> | null) => {
    let e = edges[k];
    if (!st) {
      if (e) e.style.display = "none";
      return;
    }
    if (!e) {
      e = edges[k] = document.createElement("div");
      e.className = "td-touch-drag-edge";
      e.setAttribute("aria-hidden", "true");
      document.body.appendChild(e);
    }
    Object.assign(e.style, { display: "block", ...st });
  };
  const hideEdges = () => {
    edge("x", null);
    edge("y", null);
  };
  const cancelPress = () => {
    if (press) {
      clearTimeout(press.t);
      press.el.classList.remove("td-touch-drag-press");
      press.el.style.removeProperty("--td-touch-arm");
      press = null;
    }
  };
  const update = () => {
    const d = drag;
    if (!d) return;
    if (d.ghost) d.ghost.style.transform = `translate(${d.x - d.ox}px, ${d.y - d.oy}px)`;
    d.target = document.elementFromPoint(d.x, d.y);
    o.onMove?.({ x: d.x, y: d.y, target: d.target }, d);
  };
  const step = () => {
    const d = drag;
    if (!d) return;
    let moved = false;
    let ex: Record<string, string> | null = null;
    let ey: Record<string, string> | null = null;
    for (const s of scrollers(d.target ?? root)) {
      const r = s.win ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : s.n.getBoundingClientRect();
      if (s.sx && !ex) {
        let v = 0;
        if (d.x < r.left + o.edge && s.n.scrollLeft > 0) v = -ramp(r.left + o.edge - d.x);
        else if (d.x > r.right - o.edge && s.n.scrollLeft < s.n.scrollWidth - s.n.clientWidth - 1) v = ramp(d.x - (r.right - o.edge));
        if (v) {
          s.n.scrollLeft += v;
          moved = true;
          ex = { top: `${r.top}px`, height: `${r.bottom - r.top}px`, width: "3px", left: `${v < 0 ? r.left : r.right - 3}px` };
        }
      }
      if (s.sy && !ey) {
        let v = 0;
        if (d.y < r.top + o.edge && s.n.scrollTop > 0) v = -ramp(r.top + o.edge - d.y);
        else if (d.y > r.bottom - o.edge && s.n.scrollTop < s.n.scrollHeight - s.n.clientHeight - 1) v = ramp(d.y - (r.bottom - o.edge));
        if (v) {
          s.n.scrollTop += v;
          moved = true;
          ey = { left: `${r.left}px`, width: `${r.right - r.left}px`, height: "3px", top: `${v < 0 ? r.top : r.bottom - 3}px` };
        }
      }
    }
    edge("x", ex);
    edge("y", ey);
    if (moved) update();
    raf = requestAnimationFrame(step);
  };
  const lift = () => {
    const p = press;
    if (!p) return;
    press = null;
    p.el.classList.remove("td-touch-drag-press");
    p.el.style.removeProperty("--td-touch-arm");
    if (o.onLift?.(p.el, { x: p.x, y: p.y }) === false) return;
    const r = p.el.getBoundingClientRect();
    let ghost: HTMLElement | null = null;
    if (o.ghost) {
      ghost = p.el.cloneNode(true) as HTMLElement;
      ghost.classList.add("td-touch-drag-ghost");
      ghost.classList.remove("td-drag-src", "td-touch-drag-press");
      ghost.removeAttribute("id");
      Object.assign(ghost.style, { position: "fixed", top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0", pointerEvents: "none", boxSizing: "border-box" });
      document.body.appendChild(ghost);
    }
    drag = { el: p.el, id: p.id, dragId: p.el.getAttribute("data-drag-id"), ox: p.x, oy: p.y, x: p.x, y: p.y, ghost, target: null };
    p.el.classList.add("td-drag-src");
    root.classList.add("is-touch-dragging");
    document.documentElement.classList.add("td-touch-drag-active");
    try {
      navigator.vibrate?.(8);
    } catch {
      /* no haptics */
    }
    try {
      p.el.setPointerCapture(p.id);
    } catch {
      /* capture unsupported */
    }
    update();
    raf = requestAnimationFrame(step);
  };
  const finish = (d: NonNullable<typeof drag>, dropped: boolean) => {
    cancelAnimationFrame(raf);
    hideEdges();
    d.ghost?.remove();
    d.el.classList.remove("td-drag-src");
    root.classList.remove("is-touch-dragging");
    document.documentElement.classList.remove("td-touch-drag-active");
    try {
      d.el.releasePointerCapture(d.id);
    } catch {
      /* already released */
    }
    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 400);
    if (dropped) o.onDrop?.({ x: d.x, y: d.y, target: document.elementFromPoint(d.x, d.y) }, d);
    else o.onCancel?.(d);
  };
  // Which pointer pressed last, for onNativeDragStart. In the capture phase: a child that stops its pointerdown (a
  // title link) must not leave a touch recorded under a mouse drag on a touch-and-mouse device.
  const onDownType = (e: PointerEvent) => {
    lastDownType = e.pointerType;
  };
  const onDown = (e: PointerEvent) => {
    // A second finger (pinch, two-finger scroll) means this was never a drag
    if (press && e.pointerId !== press.id) return cancelPress();
    if (e.button !== 0 || press || drag) return;
    if (o.pointer !== "any" && e.pointerType === "mouse") return;
    // Catching a fling (or touching while content still moves) is a scroll gesture, not a pick-up
    if (performance.now() - lastScroll < o.settle) return;
    const el = (e.target as HTMLElement).closest?.(o.selector) as HTMLElement | null;
    if (!el || !root.contains(el)) return;
    let n = e.target as HTMLElement | null;
    while (n && n !== el) {
      if (n.matches?.(o.ignore)) return;
      n = n.parentElement;
    }
    el.classList.add("td-touch-drag-press");
    el.style.setProperty("--td-touch-arm", `${Math.max(0, o.delay - 150)}ms`);
    press = { el, id: e.pointerId, x: e.clientX, y: e.clientY, t: setTimeout(lift, o.delay) };
  };
  const onMove = (e: PointerEvent) => {
    if (press && e.pointerId === press.id) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > o.slop) cancelPress();
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    drag.x = e.clientX;
    drag.y = e.clientY;
    update();
  };
  const onUp = (e: PointerEvent) => {
    if (press && e.pointerId === press.id) {
      cancelPress();
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    const d = drag;
    drag = null;
    finish(d, e.type === "pointerup");
  };
  // Any scroll (the list, a board column, the board itself, the page) ends a pending press: the browser took the gesture
  const onScroll = (e: Event) => {
    const t = e.target;
    if (!(t instanceof Node) || !(t === document || t.contains(root) || root.contains(t))) return;
    lastScroll = performance.now();
    if (press) cancelPress();
  };
  // Android Chrome starts native HTML5 drag from a long-press too; for touch and pen this layer is the only drag
  const onNativeDragStart = (e: DragEvent) => {
    if (o.pointer !== "any" && lastDownType && lastDownType !== "mouse") e.preventDefault();
  };
  const onTouchMove = (e: TouchEvent) => {
    if (drag) e.preventDefault();
  };
  const onContext = (e: Event) => {
    if (press || drag) e.preventDefault();
  };
  const onClick = (e: MouseEvent) => {
    if (suppressClick) {
      e.stopPropagation();
      e.preventDefault();
      suppressClick = false;
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && drag) {
      const d = drag;
      drag = null;
      finish(d, false);
    }
  };
  root.addEventListener("pointerdown", onDownType, true);
  root.addEventListener("pointerdown", onDown);
  root.addEventListener("pointermove", onMove);
  root.addEventListener("pointerup", onUp);
  root.addEventListener("pointercancel", onUp);
  root.addEventListener("touchmove", onTouchMove, { passive: false });
  root.addEventListener("contextmenu", onContext);
  root.addEventListener("click", onClick, true);
  root.addEventListener("dragstart", onNativeDragStart, true);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    cancelPress();
    if (drag) {
      const d = drag;
      drag = null;
      finish(d, false);
    }
    Object.values(edges).forEach((e) => e.remove());
    root.removeAttribute("data-tdrag-root");
    root.removeEventListener("pointerdown", onDownType, true);
    root.removeEventListener("pointerdown", onDown);
    root.removeEventListener("pointermove", onMove);
    root.removeEventListener("pointerup", onUp);
    root.removeEventListener("pointercancel", onUp);
    root.removeEventListener("touchmove", onTouchMove);
    root.removeEventListener("contextmenu", onContext);
    root.removeEventListener("click", onClick, true);
    root.removeEventListener("dragstart", onNativeDragStart, true);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("scroll", onScroll, true);
  };
}

/** Hook form: bind to a container ref; callbacks always see the latest render. */
export function useTouchDrag(rootRef: RefObject<HTMLElement | null>, opts: TouchDragOptions = {}) {
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });
  const { disabled, selector, pointer, delay, ignore } = opts;
  useEffect(() => {
    if (disabled || !rootRef.current) return;
    return attachTouchDrag(rootRef.current, {
      selector,
      pointer,
      delay,
      ignore,
      onLift: (el, p) => latest.current.onLift?.(el, p),
      onMove: (p, d) => latest.current.onMove?.(p, d),
      onDrop: (p, d) => latest.current.onDrop?.(p, d),
      onCancel: (d) => latest.current.onCancel?.(d),
    });
  }, [disabled, selector, pointer, delay, ignore, rootRef]);
}
