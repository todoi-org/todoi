import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef } from "react";
import { expect, fn, waitFor } from "storybook/test";

import { TOUCH_DRAG_DEFAULTS, useTouchDrag, type TouchDragOptions } from "./touchDrag";

const ROWS = Array.from({ length: 30 }, (_, i) => `Inspect rotor blade ${i + 1}`);

function TouchDragSpecimen(args: Pick<TouchDragOptions, "onLift" | "onDrop" | "onCancel">) {
  const root = useRef<HTMLDivElement>(null);
  useTouchDrag(root, args);
  return (
    <div ref={root} data-testid="scroller" tabIndex={0} role="region" aria-label="Rotor checks" style={{ height: 240, overflowY: "auto", background: "var(--surface-list)" }}>
      {ROWS.map((t, i) => (
        <div key={t} data-drag-id={`r${i}`} draggable style={{ padding: 12, background: "var(--surface-card)", marginBottom: 2 }}>
          {t} {i === 0 ? <button type="button">Open</button> : null}
        </div>
      ))}
    </div>
  );
}

const meta = {
  title: "Core/Touch drag",
  component: TouchDragSpecimen,
  args: { onLift: fn(), onDrop: fn(), onCancel: fn() },
  parameters: {
    docs: {
      description: {
        component:
          "The long-press drag layer (`useTouchDrag`) that Board, List, Checklist and Calendar bind beside native drag and drop. Scrolling wins: only a still, single-finger press of 500ms lifts, never one that moves past 8px, one caught from a fling or one under way while its scroller moves. A ring fills in from 150ms while the press arms; Android Chrome's own long-press drag is held off for touch and pen.",
      },
    },
  },
} satisfies Meta<typeof TouchDragSpecimen>;
export default meta;
type Story = StoryObj<typeof meta>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let nextId = 10;
function pointer(el: Element, type: string, opts: { id: number; x?: number; y?: number; kind?: string }) {
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: opts.id,
    pointerType: opts.kind ?? "touch",
    isPrimary: true,
    button: type === "pointermove" ? -1 : 0,
    clientX: opts.x ?? r.left + 20,
    clientY: opts.y ?? r.top + 10,
  }));
}
const row = (c: HTMLElement, i: number) => c.querySelector<HTMLElement>(`[data-drag-id="r${i}"]`)!;
const holdLonger = TOUCH_DRAG_DEFAULTS.delay + 120;
/** Let any mount-time scroll settle, so a press arms */
const settled = () => sleep(TOUCH_DRAG_DEFAULTS.settle + 50);

/** A still long-press lifts; a ring arms the row before it does */
export const LongPressLifts: Story = {
  async play({ args, canvasElement }) {
    await settled();
    const el = row(canvasElement, 1);
    const id = nextId++;
    pointer(el, "pointerdown", { id });
    await expect(el).toHaveClass("td-touch-drag-press");
    await sleep(holdLonger);
    await expect(args.onLift).toHaveBeenCalledTimes(1);
    await expect(el).toHaveClass("td-drag-src");
    pointer(el, "pointerup", { id });
    await expect(args.onDrop).toHaveBeenCalledTimes(1);
  },
};

/** A tap, or a hold shorter than the platform long-press, never lifts */
export const ShortPressDoesNotLift: Story = {
  async play({ args, canvasElement }) {
    await settled();
    const el = row(canvasElement, 2);
    const id = nextId++;
    pointer(el, "pointerdown", { id });
    await expect(el).toHaveClass("td-touch-drag-press");
    await sleep(350);
    pointer(el, "pointerup", { id });
    await sleep(holdLonger - 350);
    await expect(args.onLift).not.toHaveBeenCalled();
    await expect(el).not.toHaveClass("td-touch-drag-press");
  },
};

/** Moving past the slop (the start of a swipe) hands the gesture to scrolling */
export const MovingFingerScrolls: Story = {
  async play({ args, canvasElement }) {
    await settled();
    const el = row(canvasElement, 3);
    const r = el.getBoundingClientRect();
    const id = nextId++;
    pointer(el, "pointerdown", { id, x: r.left + 20, y: r.top + 10 });
    await expect(el).toHaveClass("td-touch-drag-press");
    pointer(el, "pointermove", { id, x: r.left + 20, y: r.top + 22 });
    await sleep(holdLonger);
    await expect(args.onLift).not.toHaveBeenCalled();
  },
};

/** The scroller moving under a still finger (slow drag-scroll, momentum) cancels the pending press */
export const ScrollDuringPressCancels: Story = {
  async play({ args, canvas, canvasElement }) {
    await settled();
    const scroller = canvas.getByTestId("scroller");
    const el = row(canvasElement, 4);
    const id = nextId++;
    pointer(el, "pointerdown", { id });
    await expect(el).toHaveClass("td-touch-drag-press");
    await sleep(100);
    scroller.scrollTop += 40;
    await waitFor(() => expect(el).not.toHaveClass("td-touch-drag-press"));
    await sleep(holdLonger);
    await expect(args.onLift).not.toHaveBeenCalled();
    pointer(el, "pointerup", { id });
  },
};

/** Touching to catch a fling stops the scroll; holding on afterwards still does not lift */
export const CatchingAFlingDoesNotLift: Story = {
  async play({ args, canvas, canvasElement }) {
    await settled();
    const scroller = canvas.getByTestId("scroller");
    scroller.scrollTop = 60;
    await new Promise((r) => scroller.addEventListener("scroll", r, { once: true }));
    const el = row(canvasElement, 6);
    const id = nextId++;
    pointer(el, "pointerdown", { id });
    await sleep(holdLonger);
    await expect(args.onLift).not.toHaveBeenCalled();
    pointer(el, "pointerup", { id });
  },
};

/** A second finger (pinch-zoom, two-finger pan) ends the press */
export const SecondFingerCancels: Story = {
  async play({ args, canvasElement }) {
    await settled();
    const el = row(canvasElement, 2);
    const a = nextId++;
    const b = nextId++;
    pointer(el, "pointerdown", { id: a });
    await expect(el).toHaveClass("td-touch-drag-press");
    pointer(row(canvasElement, 3), "pointerdown", { id: b });
    await sleep(holdLonger);
    await expect(args.onLift).not.toHaveBeenCalled();
    pointer(el, "pointerup", { id: a });
    pointer(el, "pointerup", { id: b });
  },
};

/** The mouse keeps native drag at once; touch never starts native drag (Android Chrome would, on long-press) */
export const NativeDragOnlyForMouse: Story = {
  async play({ args, canvasElement }) {
    await settled();
    const el = row(canvasElement, 5);
    const drag = () => {
      const e = new DragEvent("dragstart", { bubbles: true, cancelable: true });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const t = nextId++;
    pointer(el, "pointerdown", { id: t });
    await expect(drag()).toBe(true);
    pointer(el, "pointercancel", { id: t });
    const m = nextId++;
    pointer(el, "pointerdown", { id: m, kind: "mouse" });
    await expect(drag()).toBe(false);
    await sleep(holdLonger);
    await expect(args.onLift).not.toHaveBeenCalled();
    pointer(el, "pointerup", { id: m, kind: "mouse" });
  },
};

/** Buttons, checkboxes and links inside a row never lift (they keep their tap) */
export const ButtonsNeverLift: Story = {
  async play({ args, canvas }) {
    await settled();
    const btn = canvas.getByRole("button", { name: "Open" });
    const id = nextId++;
    pointer(btn, "pointerdown", { id });
    await sleep(holdLonger);
    await expect(args.onLift).not.toHaveBeenCalled();
    pointer(btn, "pointerup", { id });
  },
};
