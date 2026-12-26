// A bottom sheet's grab handle (.td-sheet-handle, a direct child of its sheet): dragging it down carries the sheet with
// the finger, and letting go past SWIPE_CLOSE_PX closes it; short of that it settles back. Popover's phone sheets use it.
import { useRef, useState, type MouseEvent, type PointerEvent } from "react";

export const SWIPE_CLOSE_PX = 80;

export function useSheetSwipe(onClose: () => void) {
  const swipe = useRef<{ y: number; id: number; dy: number; sheet: HTMLElement } | null>(null);
  const [dragging, setDragging] = useState(false);
  const end = (e: PointerEvent<HTMLElement>) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    swipe.current = null;
    setDragging(false);
    s.sheet.style.transform = "";
    if (e.type === "pointerup" && s.dy > SWIPE_CLOSE_PX) onClose();
  };
  return {
    dragging,
    handleProps: {
      // Chrome may retarget a touch to an adjacent clickable option unless the handle accepts clicks.
      onClick: (e: MouseEvent<HTMLElement>) => e.preventDefault(),
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        const sheet = e.currentTarget.parentElement;
        if (!sheet) return;
        swipe.current = { y: e.clientY, id: e.pointerId, dy: 0, sheet };
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const s = swipe.current;
        if (!s || e.pointerId !== s.id) return;
        s.dy = Math.max(0, e.clientY - s.y);
        s.sheet.style.transform = `translateY(${s.dy}px)`;
      },
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  };
}
