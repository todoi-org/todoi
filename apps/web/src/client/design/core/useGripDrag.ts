// useGripDrag — the drag behind a row's grip handle (SidebarOrder, the Project groups page): pointer events, so a finger,
// a pen and a mouse all drag it, and the scroller under the list scrolls while the pointer is within 40px of its edge.
// The host works out where the row would land from the pointer's y (`place`, also called as the page scrolls) and, on
// release, applies it (`end` with commit); a cancelled drag (`end` without: Escape, or the browser took the pointer)
// changes nothing. One drag at a time: only the pointer that started it moves and drops it, so a second finger on
// another grip does nothing.
// The grip needs `touch-action: none`, so the page doesn't scroll under a finger that drags it.
import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";

import { scrollParent } from "./scrollParent";

export interface GripDragOptions<T> {
  place: (subject: T, y: number) => void;
  end: (subject: T, commit: boolean) => void;
}

export function useGripDrag<T>(rootRef: RefObject<HTMLElement | null>, { place, end }: GripDragOptions<T>) {
  const drag = useRef<{ subject: T; pointer: number; y: number; raf: number; scroller: HTMLElement } | null>(null);
  const [active, setActive] = useState<T | null>(null);
  const dragging = active !== null;
  // The scroll loop and the handlers read the latest render's `place` and `end`
  const latest = useRef({ place, end });
  useEffect(() => {
    latest.current = { place, end };
  });
  const finish = useCallback((commit: boolean, pointer?: number) => {
    const d = drag.current;
    if (!d || (pointer !== undefined && pointer !== d.pointer)) return;
    cancelAnimationFrame(d.raf);
    drag.current = null;
    setActive(null);
    latest.current.end(d.subject, commit);
  }, []);
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dragging, finish]);
  /** The grip's pointer handlers for one row */
  const grip = (subject: T) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button || drag.current) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is already gone */
      }
      const d = { subject, pointer: e.pointerId, y: e.clientY, raf: 0, scroller: scrollParent(rootRef.current) };
      // Stops when the drag ends, and once the list has unmounted (its ref is then null)
      const tick = () => {
        if (drag.current !== d || !rootRef.current) return;
        const s = d.scroller;
        const b = s === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : s.getBoundingClientRect();
        const v = d.y < b.top + 40 ? -8 : d.y > b.bottom - 40 ? 8 : 0;
        if (v) {
          s.scrollTop += v;
          latest.current.place(d.subject, d.y);
        }
        d.raf = requestAnimationFrame(tick);
      };
      drag.current = d;
      d.raf = requestAnimationFrame(tick);
      setActive(() => subject);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointer) return;
      d.y = e.clientY;
      latest.current.place(d.subject, e.clientY);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => finish(true, e.pointerId),
    onPointerCancel: (e: PointerEvent<HTMLElement>) => finish(false, e.pointerId),
    onLostPointerCapture: (e: PointerEvent<HTMLElement>) => finish(false, e.pointerId),
  });
  return { active, grip };
}
