// The tour's hand: a pointer drawn over the app that works its real controls. It glides to an element and then sends
// that element the events a mouse and keyboard would (pointer and click events, characters into the focused field,
// a native drag), so everything that happens on screen is the app answering, not a picture of it. While it works,
// the person's own mouse and keys are kept off the app (`guard`), except on the tour's bar.
import { POINTER_ARROW, STAGE_CLASS } from "../../design/overlay/TourBar";

/** Thrown through the story when the tour is left; run.ts tidies up */
export class TourStopped extends Error {}

export interface Control {
  /** Rest for `ms` (at the tour's pace), hold while paused, and end the story once the tour has been left */
  gate: (ms?: number) => Promise<void>;
  /** How long things take against the first showing: 1, or less for a Replay */
  pace: number;
  paused: () => boolean;
  /** Called with every pause and resume */
  onPause: (listener: (paused: boolean) => void) => () => void;
}

export interface Pointer {
  /** Wait for an element (the app renders after the server answers); the story ends if it never comes */
  find: <T extends Element = HTMLElement>(what: string | (() => T | null | undefined), timeout?: number) => Promise<T>;
  click: (el: Element) => Promise<void>;
  /** Type into the focused field and press Enter */
  type: (text: string) => Promise<void>;
  /** Pick `card` up, carry it to `to` and let go */
  drag: (card: HTMLElement, to: Element) => Promise<void>;
  hide: () => Promise<void>;
  remove: () => void;
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// ---------------------------------------------------------------------------------------------- the person's own input

/** True while the pointer is sending the app an event: the guard lets those through */
let acting = false;
function act<T>(send: () => T): T {
  acting = true;
  try {
    return send();
  } finally {
    acting = false;
  }
}

const HELD_BACK = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchend", "touchmove", "wheel", "keydown", "keyup", "keypress", "beforeinput", "paste", "cut", "dragstart", "dragover", "drop"] as const;

/**
 * Keep the person's mouse, touch and keys off the app while the pointer works, so a stray click cannot send the story
 * somewhere else. The tour's bar stays theirs for the mouse; from the keyboard, Escape leaves and Space pauses (the
 * focus stays where the story needs it, so Tab is held back too). Returns the release.
 */
export function guard({ bar, onEscape, onSpace, onHeldBack }: { bar: () => Element | null; onEscape: () => void; onSpace: () => void; /** A press or key of the person's was kept off the app */ onHeldBack?: () => void }): () => void {
  const hold = (e: Event) => {
    if (acting) return;
    const target = e.target instanceof Node ? e.target : null;
    if (target && bar()?.contains(target)) {
      // A press on the bar must not take the focus from the field the pointer is typing in (it would close).
      if (e.type === "mousedown") e.preventDefault();
      return;
    }
    if (e instanceof KeyboardEvent) {
      // The browser's own shortcuts (reload, a new tab, zoom) stay the person's.
      if (e.metaKey || e.ctrlKey || e.altKey) return e.stopImmediatePropagation();
      if (e.type === "keydown" && !e.repeat) {
        if (e.key === "Escape") onEscape();
        else if (e.key === " ") onSpace();
        else onHeldBack?.();
      }
    } else if (e.type === "pointerdown") onHeldBack?.();
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  };
  // A field that loses focus because the window did (another tab, another app) would save what is half typed in it.
  const keepField = (e: Event) => {
    if (!acting && !document.hasFocus()) e.stopImmediatePropagation();
  };
  const opts = { capture: true, passive: false } as const;
  for (const type of HELD_BACK) window.addEventListener(type, hold, opts);
  for (const type of ["blur", "focusout"]) window.addEventListener(type, keepField, opts);
  return () => {
    for (const type of HELD_BACK) window.removeEventListener(type, hold, opts);
    for (const type of ["blur", "focusout"]) window.removeEventListener(type, keepField, opts);
  };
}

// ---------------------------------------------------------------------------------------------- the pointer

export function createPointer(control: Control, { touch }: { touch: boolean }): Pointer {
  const stage = document.createElement("div");
  stage.className = STAGE_CLASS.stage;
  stage.setAttribute("aria-hidden", "true");
  const cursor = document.createElement("div");
  cursor.className = STAGE_CLASS.cursor;
  if (touch) cursor.dataset.touch = "true";
  else cursor.innerHTML = POINTER_ARROW;
  stage.append(cursor);
  document.body.append(stage);

  // Viewport coordinates of the pointer's tip. It comes in from the lower middle of the screen.
  const pos = { x: Math.round(window.innerWidth * 0.5), y: Math.round(window.innerHeight * 0.72) };
  const place = () => (cursor.style.transform = `translate(${pos.x}px,${pos.y}px)`);
  place();
  let shown = false;
  let moving: Animation | undefined;
  const stopPauses = control.onPause((paused) => (paused ? moving?.pause() : moving?.play()));

  async function show() {
    if (shown) return;
    shown = true;
    cursor.dataset.shown = "true";
    await control.gate(reducedMotion() ? 0 : 260);
  }

  /** Move the tip to a point, along a slight arc and slower over distance, as a hand does. `during` runs on the way. */
  async function glide(to: { x: number; y: number }, { slow = false, during }: { slow?: boolean; during?: () => void } = {}) {
    const from = { ...pos };
    const dx = to.x - from.x, dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    Object.assign(pos, to);
    if (distance < 2) return place();
    if (reducedMotion()) {
      // No travel: the pointer is simply at the next place.
      place();
      during?.();
      return control.gate(120);
    }
    const bow = Math.min(distance * 0.07, 26) * (dx >= 0 ? -1 : 1);
    const frames = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      const lift = Math.sin(Math.PI * t) * bow;
      return { transform: `translate(${from.x + dx * t + (-dy / distance) * lift}px,${from.y + dy * t + (dx / distance) * lift}px)` };
    });
    moving = cursor.animate(frames, { duration: Math.min((slow ? 520 : 240) + distance * 0.85, 1500) * control.pace, easing: "cubic-bezier(.3,.1,.2,1)" });
    if (control.paused()) moving.pause();
    place();
    const ticking = during ? setInterval(() => !control.paused() && during(), 70) : undefined;
    try {
      await moving.finished;
    } finally {
      clearInterval(ticking);
      moving = undefined;
    }
    await control.gate();
  }

  /**
   * Where the tip rests on an element: on its label (its middle, or near its start when it is wide: a row), and in the
   * lower part of a control, so the arrow hangs under the words instead of over them.
   */
  const pointOn = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + Math.min(r.width / 2, 64)), y: Math.round(r.top + r.height * (r.height <= 48 ? 0.68 : 0.5)) };
  };
  /** Where the tip is right now, also mid-glide */
  const tip = () => {
    const r = cursor.getBoundingClientRect();
    return { x: r.left, y: r.top };
  };

  async function moveTo(el: Element, { slow = false, at = pointOn, during }: { slow?: boolean; at?: (el: Element) => { x: number; y: number }; during?: () => void } = {}) {
    await show();
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    await glide(at(el), { slow, during });
    // The page may have settled under the pointer on the way (a toast, a list that grew).
    const now = at(el);
    if (Math.hypot(now.x - pos.x, now.y - pos.y) > 3) await glide(now, { during });
    await control.gate(140);
  }

  const mouse = (type: string, extra: MouseEventInit = {}): MouseEventInit => ({ bubbles: true, cancelable: true, composed: true, view: window, clientX: pos.x, clientY: pos.y, button: 0, buttons: type.endsWith("down") ? 1 : 0, ...extra });
  const send = (el: Element, event: Event) => act(() => el.dispatchEvent(event));

  async function press(down: boolean) {
    cursor.dataset.pressed = down ? "true" : "false";
    if (down) {
      const ring = document.createElement("div");
      ring.className = STAGE_CLASS.ring;
      ring.style.transform = `translate(${pos.x}px,${pos.y}px)`;
      ring.addEventListener("animationend", () => ring.remove());
      stage.insertBefore(ring, cursor);
    }
    await control.gate(down ? 130 : 60);
  }

  const find: Pointer["find"] = async <T extends Element>(what: string | (() => T | null | undefined), timeout = 8000) => {
    const look = typeof what === "string" ? () => document.querySelector<T>(what) : what;
    for (const started = performance.now(); ; ) {
      const el = look();
      if (el?.isConnected) return el;
      if (performance.now() - started > timeout) throw new Error(`The tour could not find ${typeof what === "string" ? what : "its next control"}`);
      await control.gate(60);
    }
  };

  return {
    find,
    async click(el) {
      await moveTo(el);
      await press(true);
      // A mouse's events on a touch screen too, where the pointer is drawn as a fingertip: the app's long-press drag
      // layer (touchDrag.ts) listens to touches, and a press this short must not start one.
      const pointer = { pointerId: 1, pointerType: "mouse", isPrimary: true };
      send(el, new PointerEvent("pointerdown", { ...mouse("pointerdown"), ...pointer }));
      send(el, new MouseEvent("mousedown", mouse("mousedown")));
      await press(false);
      send(el, new PointerEvent("pointerup", { ...mouse("pointerup"), ...pointer }));
      send(el, new MouseEvent("mouseup", mouse("mouseup")));
      send(el, new MouseEvent("click", mouse("click", { detail: 1 })));
    },
    async type(text) {
      const field = await find<HTMLInputElement>(() => (document.activeElement instanceof HTMLInputElement ? document.activeElement : null));
      // Hands go to the keyboard: the pointer drifts off the field it would otherwise cover, and again when the list
      // grows and brings the field under it.
      const stepAside = () => {
        const r = field.getBoundingClientRect();
        if (shown && !moving && pos.y > r.top - 6 && pos.y < r.bottom + 8) void glide({ x: pos.x + (pos.x < r.left + 140 ? 46 : 0), y: Math.round(r.bottom + 30) }).catch(() => undefined);
      };
      stepAside();
      await control.gate(260);
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      const put = (value: string, data: string | null) => {
        // React reads the field through its own setter: only the element's native one tells it the text changed.
        set.call(field, value);
        send(field, new InputEvent("input", { bubbles: true, data, inputType: data == null ? "deleteContentBackward" : "insertText" }));
      };
      // What is in the field (a list's old name, selected by the click) goes with the first key.
      if (field.value) put("", null);
      const whole = reducedMotion();
      for (let n = whole ? text.length : 1; n <= text.length; n++) {
        if (!field.isConnected) throw new Error("The field the tour was typing in closed");
        put(text.slice(0, n), whole ? text : text[n - 1]!);
        stepAside();
        await control.gate(whole ? 200 : text[n - 1] === " " ? 110 : 42 + Math.random() * 46);
      }
      await control.gate(320);
      const key = { key: "Enter", code: "Enter", bubbles: true, cancelable: true, composed: true };
      send(field, new KeyboardEvent("keydown", key));
      send(field, new KeyboardEvent("keyup", key));
      // The new row pushes a field that stays open down, under the pointer: out of its way once more.
      await control.gate(280);
      if (field.isConnected) stepAside();
    },
    async drag(card, to) {
      // Picked up near its top, as a hand takes a card: it hangs under the pointer and covers nothing above it.
      const grip = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + Math.min(r.width / 2, 140)), y: Math.round(r.top + Math.min(r.height / 2, 26)) };
      };
      await moveTo(card, { at: grip });
      await press(true);
      const data = new DataTransfer();
      const drag = (el: Element, type: string, at = pos) => send(el, new DragEvent(type, { ...mouse(type, { clientX: at.x, clientY: at.y }), dataTransfer: data }));
      // What the browser shows under the mouse during a drag: a see-through copy of the card.
      const r = card.getBoundingClientRect();
      const held = { x: pos.x - r.left, y: pos.y - r.top };
      const carried = card.cloneNode(true) as HTMLElement;
      carried.classList.add(STAGE_CLASS.carried);
      // Set here, not in the stylesheet: a theme's own rules for a card must not put the copy back in the flow.
      Object.assign(carried.style, { position: "absolute", left: `${-held.x}px`, top: `${-held.y}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0", background: "var(--surface-card)" });
      drag(card, "dragstart");
      cursor.prepend(carried);
      try {
        // The app dims the card a moment after the drag starts.
        await control.gate(220);
        const under = (at: { x: number; y: number }) => document.elementFromPoint(at.x, at.y) ?? to;
        // Carried to where it will lie: the copy's corner on the corner of its place in the list, the pointer still inside the list.
        const slot = (el: Element) => {
          const t = el.getBoundingClientRect();
          const list = (el.closest("[data-list-id]") ?? el).getBoundingClientRect();
          return { x: Math.round(t.left + parseFloat(getComputedStyle(el).paddingLeft) + held.x), y: Math.round(Math.min(t.top + parseFloat(getComputedStyle(el).paddingTop) + held.y, list.bottom - 6)) };
        };
        await moveTo(to, { slow: true, at: slot, during: () => drag(under(tip()), "dragover", tip()) });
        drag(under(pos), "dragover");
        await control.gate(320);
        drag(under(pos), "drop");
      } finally {
        carried.remove();
        if (card.isConnected) drag(card, "dragend");
        cursor.dataset.pressed = "false";
      }
      await control.gate(60);
    },
    async hide() {
      if (!shown) return;
      shown = false;
      cursor.dataset.shown = "false";
      await pause(reducedMotion() ? 0 : 220);
    },
    remove() {
      stopPauses();
      moving?.cancel();
      stage.remove();
    },
  };
}
