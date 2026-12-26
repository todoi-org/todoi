// The List view folds its sections to their headings while a List is carried (useListReorder): a section can be thousands
// of px tall, so the next gap was often off screen. The fold is CSS on the view root (data-lists-folded, ListSection.css);
// this holds one heading still on screen while the page around it shrinks and grows: the page scrolls to keep it there,
// and where it is too short to scroll that far, blank space above the first List or below the last makes up the rest.
// Spec: DESIGN.md › Reordering lists.

/** Time for the rows of a List that opens to be drawn and measured (VirtualRows) */
const DRAW_MS = 150;

/** What puts a heading at `y` on screen: the scroll, and the blank space it needs before the first List (`lead`) or after
 * the last (`tail`). `offset`: the heading's place on screen with the page at its start; `room`: how far the page scrolls,
 * below 0 where it doesn't fill the view. Both without any blank space. */
export function holdAt(offset: number, y: number, room: number): { scroll: number; lead: number; tail: number } {
  const want = offset - y;
  return { scroll: Math.max(0, want), lead: Math.max(0, -want), tail: want > 0 ? Math.max(0, want - room) : 0 };
}

/** The place nearest `y` a heading can have without blank space */
export function reachableAt(offset: number, y: number, room: number): number {
  return offset - Math.min(Math.max(0, offset - y), Math.max(0, room));
}

export interface ListFold {
  /** "folded" once the headings have come to rest, where a gap between them can be shown */
  readonly state: "open" | "folding" | "folded";
  /** Fold around `el`, which stays where it is; `then` runs once they are folded */
  fold: (el: HTMLElement, then: () => void) => void;
  /** Unfold with `el` where it is now, or back at the place it had before the fold (`home`), as far as the page allows;
   * `then` runs once they are open */
  unfold: (el: HTMLElement, home: boolean, then: () => void) => void;
  /** Open at once, with nothing moving */
  reset: () => void;
}

/** `topOf`: where a section starts on screen, as laid out */
export function createListFold(root: HTMLElement, topOf: (el: HTMLElement) => number): ListFold {
  // Ends the newest fold or unfold
  let release = () => {};
  let home = 0;
  let state: ListFold["state"] = "open";
  /** The Lists' parent: the page inside the view, which takes the blank space */
  let page: HTMLElement | null = null;
  const blank = () => ({ lead: parseFloat(page!.style.paddingTop) || 0, tail: parseFloat(page!.style.paddingBottom) || 0 });
  const setBlank = (lead: number, tail: number) => {
    page!.style.paddingTop = lead ? `${lead}px` : "";
    page!.style.paddingBottom = tail ? `${tail}px` : "";
  };
  /** How far the page scrolls without its blank space */
  const room = () => {
    const { lead, tail } = blank();
    const edge = getComputedStyle(root);
    return page!.getBoundingClientRect().height - lead - tail + parseFloat(edge.paddingTop) + parseFloat(edge.paddingBottom) - root.clientHeight;
  };
  const offsetOf = (el: HTMLElement) => topOf(el) + root.scrollTop - blank().lead;
  // As they were before the fold, to know where the page ends up once it opens again
  let open: { heights: Map<Element, number>; room: number } | null = null;

  /** Holds `el` at the place `at` gives (0 to 1 through the fold transition) on every frame until the transition ends, and
   * for `atLeast` ms */
  const hold = (el: HTMLElement, at: (progress: number) => number, atLeast: number, then: () => void) => {
    release();
    let frame = 0;
    let progress = 0;
    const scroll = () => {
      root.scrollTop += topOf(el) - at(progress);
    };
    const step = () => {
      const { lead, tail } = holdAt(offsetOf(el), at(progress), room());
      setBlank(lead, tail);
      scroll();
    };
    // Between a frame's step and its paint a long List may draw other rows, measure them and correct the scroll for them
    // itself (VirtualRows), which showed the heading elsewhere for that frame
    const drawn = new ResizeObserver(scroll);
    const done = () => {
      cancelAnimationFrame(frame);
      drawn.disconnect();
      root.style.removeProperty("overflow-anchor");
      release = () => {};
    };
    release = done;
    // The browser's own scroll anchoring would answer every step as well
    root.style.setProperty("overflow-anchor", "none");
    step();
    const folds = root.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition && a.transitionProperty === "grid-template-rows");
    const tick = () => {
      progress = folds[0]?.effect?.getComputedTiming().progress ?? 1;
      step();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    drawn.observe(page!);
    const end = () => {
      if (release !== done) return;
      progress = 1;
      step();
      done();
      then();
    };
    // In the frame's own callback: Chrome can call a transition finished while the page still measures as before it (seen
    // under reduced motion, where a List let go on the way was measured against open sections and went back)
    void Promise.allSettled([...folds.map((a) => a.finished), new Promise((r) => setTimeout(r, atLeast))]).then(() => requestAnimationFrame(end));
  };
  const reset = () => {
    release();
    state = "open";
    root.removeAttribute("data-lists-folded");
    if (page) setBlank(0, 0);
  };
  return {
    get state() {
      return state;
    },
    fold(el, then) {
      page = el.parentElement!;
      home = topOf(el);
      open = { heights: new Map([...page.children].map((s) => [s, s.getBoundingClientRect().height])), room: room() };
      state = "folding";
      root.setAttribute("data-lists-folded", "true");
      hold(el, () => home, 0, () => {
        state = "folded";
        then();
      });
    },
    unfold(el, back, then) {
      const from = topOf(el);
      let offset = offsetOf(el);
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) {
        const height = s.getBoundingClientRect().height;
        offset += (open!.heights.get(s) ?? height) - height;
      }
      const to = reachableAt(offset, back ? home : from, open!.room);
      state = "open";
      root.removeAttribute("data-lists-folded");
      // Long Lists that open are still drawing their rows when nothing animates (reduced motion)
      hold(el, (progress) => from + (to - from) * progress, DRAW_MS, () => {
        setBlank(0, 0);
        then();
      });
    },
    reset,
  };
}
