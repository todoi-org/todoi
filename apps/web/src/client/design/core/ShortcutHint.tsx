// ShortcutHint — the "Suggest shortcuts" nudge: one quiet pill with mono kbd chips at the bottom centre of the content
// area, the place of the Toast, the BulkBar and the TourBar (while one is up, the pill sits 8px above it). Desktop
// width only (≥1024px, not touch-first: useHintPill). Shown after a POINTER action a key could have done, or when the
// pointer rests on an item: dismissed by any keypress, one at a time, gone after 6s, each situation at most 3 times
// ever (localStorage td-hint-seen; re-enabling resets). Keyboard focus (:focus-visible) on a surface that names its
// keys shows them instead, with no budget or timer, for as long as focus stays there: a KeyNav item (Board, List,
// Inbox rows), a Projects or Project groups row, the Item window, the New Item window, a navbar menu or panel, the navbar search field.
// Never while typing, except in the Item window, the New Item window and the search field. Arriving on a page or a
// Project view shows that page’s keys (pageShortcuts.ts) until a key is pressed there. Any other hint, a menu,
// a dialog or a text field takes its place meanwhile. aria-hidden: a nudge, not an announcement.
// Spec: DESIGN.md › Shortcut suggestions.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { isReadOnly } from "../auth/GuestBar";
import { useThemePreference } from "./appearance";
import { takePageShortcuts, type PageContext, type PageHintId } from "./pageShortcuts";
import { inLayer, isTyping, keyLabel, SHORTCUT_KEYS } from "./shortcuts";
import { useViewport, type ViewportState } from "./viewport";
import "./ShortcutHint.css";
import "./kbd.css";
import "./text.css";

export type HintPart = [keys: string[], label: string];
export interface HintDef {
  parts: HintPart[];
  /** A focus hint's id while focus is in a text field there; without it the hint stays away while typing */
  typing?: string;
  /** A focus hint's id in a read-only view */
  readonly?: string;
  /** A focus hint's id for the focused element itself (a menu row that opens a sub-view) */
  refine?: (el: HTMLElement) => string | undefined;
  /** Only while focus is on the data-td-hint element itself, not on a control inside it (a table row) */
  self?: boolean;
}

const MOVE: HintPart = [["↑", "↓"], "navigate"];
const ALL: HintPart = [["?"], "all shortcuts"];
const ESC_CLOSE: HintPart = [["esc"], "close"];
const SAVE_CLOSE: HintPart = [["ctrl", "+", "↵"], "save and close"];

/** id → parts. Keys mirror the SHORTCUTS registry; ids name the SITUATION that triggers the nudge. */
export const SHORTCUT_HINTS: Record<string, HintDef> = {
  item: { parts: [[["↵"], "open"], [["E"], "rename"], [["D"], "done"], [["⌫"], "delete"]] },
  /** Keyboard focus on an item: its keys while focus stays there (no budget). */
  "item-focus": { parts: [[["↵"], "open"], [["E"], "rename"], [["D"], "done"], ALL], readonly: "item-focus-readonly" },
  /** The same in a read-only view, where only opening works. */
  "item-focus-readonly": { parts: [[["↵"], "open"], ALL] },
  /** An Inbox row (the ListView's data-td-item-hint): R and M are the Inbox's own. */
  "inbox-focus": { parts: [[["↵"], "open"], [["D"], "done"], [["R"], "read / unread"], [["M"], "move to a Project"], ALL], readonly: "item-focus-readonly" },
  /** A row of the Projects table */
  "table-row": { parts: [MOVE, [["↵"], "open"], ALL], self: true },
  /** A row of the Project groups table, where Alt+↑↓ reorders (with more than one group) */
  "group-row": { parts: [MOVE, [["↵"], "open"], [["alt", "+", "↑", "↓"], "reorder"], ALL], self: true },
  /** The open Item (ItemOverlay): its own keys, J / K to the neighbours of the view underneath */
  "overlay-focus": { parts: [[["J", "K"], "next / previous"], [["E"], "rename"], [["D"], "done"], ESC_CLOSE], typing: "overlay-typing", readonly: "overlay-focus-readonly" },
  "overlay-focus-readonly": { parts: [[["J", "K"], "next / previous"], ESC_CLOSE] },
  /** Typing in the open Item: the title, description, a new Subitem, a picker's search */
  "overlay-typing": { parts: [SAVE_CLOSE, [["esc"], "cancel"]], typing: "overlay-typing" },
  /** Typing a Comment in the open Item, where Escape closes the window (↵ send is in the composer's foot) */
  "overlay-comment": { parts: [SAVE_CLOSE, ESC_CLOSE], typing: "overlay-comment" },
  /** The New Item window (N), while typing its title too: its field pickers and the add key */
  "new-item-window": {
    parts: [[["alt", "+", "M"], "List"], [["alt", "+", "S"], "Status"], [["alt", "+", "P"], "Priority"], [["alt", "+", "D"], "Dates"], [["ctrl", "+", "↵"], "add"]],
    typing: "new-item-window",
  },
  /** A menu from a navbar button (MenuPopover, nav and toolbar tiers) */
  menu: {
    parts: [MOVE, [["↵"], "pick"], ESC_CLOSE],
    refine: (el) => (el.matches("[data-drill]") ? "menu-drill" : el.closest('[role="menu"]')?.querySelector("[data-menu-drill-head]") ? "menu-back" : undefined),
  },
  /** On a menu row that opens a sub-view */
  "menu-drill": { parts: [MOVE, [["→"], "open"], ESC_CLOSE] },
  /** In a menu's sub-view, where Escape steps back */
  "menu-back": { parts: [MOVE, [["↵"], "pick"], [["esc"], "back"]] },
  /** A panel from a navbar button (Filter, Sort, Appearance, Members, Views) */
  panel: { parts: [[["tab"], "navigate"], [["space"], "pick"], ESC_CLOSE] },
  /** The navbar search field and its suggestions */
  "search-field": { parts: [MOVE, [["↵"], "open"], ESC_CLOSE], typing: "search-field" },
  "add-item": { parts: [[SHORTCUT_KEYS.addItem, "adds an Item to the List you’re in"]] },
  "add-list": { parts: [[["shift", "+", "N"], "adds another List"]] },
  filter: { parts: [[SHORTCUT_KEYS.filter, "opens the filter menu"]] },
  sort: { parts: [[SHORTCUT_KEYS.sort, "opens the sort menu"]] },
  "clear-filters": { parts: [[["X"], "clears all filters"]] },
  "move-item": { parts: [[["ctrl", "+", "←", "→"], "moves the focused Item to the next List"]] },
  "reorder-item": { parts: [[["ctrl", "+", "↑", "↓"], "moves the focused Item within its List"]] },
  "view-board": { parts: [[SHORTCUT_KEYS.board, "Board view"]] },
  "view-list": { parts: [[SHORTCUT_KEYS.list, "List view"]] },
  "view-calendar": { parts: [[SHORTCUT_KEYS.calendar, "Calendar view"]] },
  search: { parts: [[["/"], "focuses search"]] },
  description: { parts: [[["ctrl", "+", "↵"], "save"], [["esc"], "cancel"]] },
  /** An Item opened with the pointer: its window's two keys, as a nudge */
  overlay: { parts: [SAVE_CLOSE, ESC_CLOSE] },
  help: { parts: [[["?"], "shows every shortcut"]] },
};

/** A situation's keys as plain text for a chip or menu footer: "N", "G then B" (⌘ on macOS). */
export const hintKeysText = (id: string): string | undefined => SHORTCUT_HINTS[id]?.parts[0]?.[0].map(keyLabel).join(" ");

/** The N chip at the end of an "Add Item" row while Suggest shortcuts is on; shown on hover or focus. */
export function AddItemKey() {
  const suggest = useThemePreference("suggestShortcuts");
  return suggest ? (
    <kbd className="td-kbd td-add-kbd" aria-hidden="true">
      {hintKeysText("add-item")}
    </kbd>
  ) : null;
}

/** Where the pill shows: desktop width (≥1024px) on a device that isn't touch-first. */
export const hintPillFits = (vp: ViewportState) => vp.desktop && !vp.touch;
/** The pill shows (Suggest shortcuts is on, and it fits). Where it doesn't, a popup's own key footer carries the keys
 * (the search dropdown). */
export function useHintPill(): boolean {
  const suggest = useThemePreference("suggestShortcuts");
  return hintPillFits(useViewport()) && suggest;
}

const STORE = "td-hint-seen";
const isFocusHint = (h: ActiveHint | null) => !!h?.focus;
/** An item of a KeyNav collection (the selector its root advertises), or null. */
const navItem = (t: EventTarget | null): HTMLElement | null => {
  if (!(t instanceof HTMLElement)) return null;
  const sel = t.closest<HTMLElement>("[data-td-keynav]")?.dataset.tdItems;
  return sel && t.matches(sel) ? t : null;
};
/** A picker or menu: inside a surface that names its keys, it isn't that surface's (its own keys apply). */
const POPUP = '.td-popover, [role="menu"], [role="listbox"]';
/** The page's read-only state reaches the windows over it (the Item window sits outside <main>). */
const readOnlyAt = (el: HTMLElement) => isReadOnly(el) || (!el.closest("main") && isReadOnly(document.querySelector("main")));

/**
 * The focus hint for an element: a KeyNav item's keys (its collection's data-td-item-hint, else "item-focus"), else
 * those of the closest data-td-hint around it, or null. `visible` false skips the :focus-visible check (focus is
 * only arriving there); a click's focus doesn't count, a text field only where the hint has a typing variant.
 */
export function focusHintFor(t: EventTarget | null, visible = true): string | null {
  if (!(t instanceof HTMLElement) || (visible && !t.matches(":focus-visible"))) return null;
  const item = navItem(t);
  let id = item ? (item.closest<HTMLElement>("[data-td-keynav]")?.dataset.tdItemHint ?? "item-focus") : undefined;
  if (!item) {
    const host = t.closest<HTMLElement>("[data-td-hint]");
    const popup = t.closest(POPUP);
    if (!host || (popup && popup !== host && host.contains(popup))) return null;
    id = host.dataset.tdHint;
    if (id && SHORTCUT_HINTS[id]?.self && host !== t) return null;
  }
  let def = id ? SHORTCUT_HINTS[id] : undefined;
  if (!def || !id) return null;
  const refined = def.refine?.(t);
  if (refined && SHORTCUT_HINTS[refined]) def = SHORTCUT_HINTS[(id = refined)]!;
  if (isTyping(t)) id = def.typing;
  else if (def.readonly && readOnlyAt(t)) id = def.readonly;
  return id && SHORTCUT_HINTS[id] ? id : null;
}
const SEPS = new Set(["+", "or", "then", "–"]);

/** A shortcut as kbd chips — "ctrl + K", "G then B" — shared by the hint, the ? dialog and Settings › Keyboard. */
export function Keys({ keys, className }: { keys: ReadonlyArray<string>; className?: string }) {
  return (
    <span className={["td-keys", className ?? ""].join(" ").trim()}>
      {keys.map((k, j) =>
        SEPS.has(k) ? (
          <span key={j} className="td-keys-separator">
            {k}
          </span>
        ) : (
          <kbd key={j} className="td-kbd">
            {keyLabel(k)}
          </kbd>
        ),
      )}
    </span>
  );
}
const readSeen = (): Record<string, number> => {
  try {
    return (JSON.parse(localStorage.getItem(STORE) ?? "{}") as Record<string, number>) || {};
  } catch {
    return {};
  }
};
const writeSeen = (s: Record<string, number>) => {
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* ignore */
  }
};

export interface UseShortcutHintsOptions {
  /** @default "[data-drag-id]" */
  hoverSelector?: string;
  /** ms the pointer rests on an item before the item hint @default 900 */
  hoverDelay?: number;
  /** ms a hint stays @default 6000 */
  duration?: number;
  /** Shows per situation, ever @default 3 */
  maxShows?: number;
  /** No pill for now (below desktop width), without counting as turning the option off: the budget stays */
  paused?: boolean;
  /** The page’s keys (pageShortcuts.ts): the set to show from, what makes a new arrival (the path and view), what the
   * page offers, and whether it is ready to say (a Project view once the Project, and so read-only, is known) */
  page?: { id: PageHintId; arrival: string; ready?: boolean } & PageContext;
  /** ms after an arrival before the page’s keys show @default 600 */
  pageDelay?: number;
}

export interface ActiveHint {
  id: string;
  parts: HintPart[];
  /** Shown for where keyboard focus is (no timer); goes when focus leaves */
  focus?: boolean;
}

/** Focus is where the page’s own keys wait: a menu, a dialog, a picker or a text field */
const pageKeysWait = (el: Element | null = document.activeElement) => inLayer(el) || isTyping(el);

export function useShortcutHints(enabled: boolean, { hoverSelector = "[data-drag-id]", hoverDelay = 900, duration = 6000, maxShows = 3, paused = false, page, pageDelay = 600 }: UseShortcutHintsOptions = {}) {
  const live = enabled && !paused;
  const [hint, setHint] = useState<ActiveHint | null>(null);
  // The page’s keys for this arrival, and whether focus is somewhere they wait (shown only when neither is in the way)
  const [pageHint, setPageHint] = useState<ActiveHint | null>(null);
  const [pageWaits, setPageWaits] = useState(false);
  const pageId = page?.id;
  const arrival = page?.arrival;
  // A new arrival drops the last page’s keys at once (the same path again included), before its own are taken
  const [hintArrival, setHintArrival] = useState(arrival);
  if (hintArrival !== arrival) {
    setHintArrival(arrival);
    setPageHint(null);
  }
  const pageReady = page?.ready ?? true;
  const pageCtx = useRef<PageContext>({});
  const pageCtxNow: PageContext = { readOnly: page?.readOnly, back: page?.back };
  useEffect(() => {
    pageCtx.current = pageCtxNow;
  });
  // One take per arrival: a key used on the page before it (pageUsed), or a take already made (the width or a
  // preference changing on the same page), leaves the cursor where it is. A new arrival (the same path again after
  // another page included) starts both over.
  const pageSeen = useRef<string | undefined>(undefined);
  const pageTaken = useRef(false);
  const pageUsed = useRef(false);
  useEffect(() => {
    if (pageSeen.current !== arrival) {
      pageSeen.current = arrival;
      pageTaken.current = false;
      pageUsed.current = false;
    }
    if (!live || !pageId || !pageReady || pageTaken.current) return;
    // Once the page has settled; read-only also by the page itself (a guest bar), known once <main> is up
    const t = setTimeout(() => {
      pageTaken.current = true;
      if (pageUsed.current) return;
      const ctx = pageCtx.current;
      const keys = takePageShortcuts(pageId, { ...ctx, readOnly: ctx.readOnly || isReadOnly(document.querySelector("main")) });
      setPageWaits(pageKeysWait());
      setPageHint(keys.length ? { id: `page-${pageId}`, parts: keys.map((k) => [k.keys, k.label]) } : null);
    }, pageDelay);
    return () => clearTimeout(t);
  }, [live, pageId, arrival, pageReady, pageDelay]);
  const showT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kb = useRef(false);
  const prevEnabled = useRef(enabled);
  const clear = useCallback(() => {
    if (showT.current) clearTimeout(showT.current);
    if (hideT.current) clearTimeout(hideT.current);
    setHint((h) => (h ? null : h));
  }, []);
  const suggest = useCallback(
    (id: string, delay = 0) => {
      if (!live || kb.current || isTyping()) return;
      const def = SHORTCUT_HINTS[id];
      if (!def || (readSeen()[id] ?? 0) >= maxShows) return;
      if (showT.current) clearTimeout(showT.current);
      showT.current = setTimeout(() => {
        if (kb.current || isTyping()) return;
        const s = readSeen();
        s[id] = (s[id] ?? 0) + 1;
        writeSeen(s);
        setHint({ id, parts: def.parts });
        if (hideT.current) clearTimeout(hideT.current);
        hideT.current = setTimeout(() => setHint(null), duration);
      }, delay);
    },
    [live, maxShows, duration],
  );
  const reset = useCallback(() => writeSeen({}), []);
  useEffect(() => {
    // Re-enabling starts the 3-show budget over.
    if (prevEnabled.current === false && enabled) reset();
    prevEnabled.current = enabled;
    if (!live) {
      // Disabled or paused: drop pending timers; the returned hint is derived null below.
      if (showT.current) clearTimeout(showT.current);
      if (hideT.current) clearTimeout(hideT.current);
      return;
    }
    let hv: ReturnType<typeof setTimeout> | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (/^(Shift|Control|Meta|Alt)$/.test(e.key)) return;
      kb.current = true;
      // A key used on the page itself: the page’s keys have done their job for this visit (Escape out of a menu or
      // window, or a key inside one, leaves them for when it closes)
      if (e.key !== "Escape" && !pageKeysWait(e.target instanceof Element ? e.target : null)) {
        pageUsed.current = true;
        setPageHint(null);
      }
      if (hv) clearTimeout(hv);
      // The focused surface's keys stay while focus is there (D, 1–4, typing in the search field…); anything else goes.
      if (!focusHintFor(document.activeElement)) return clear();
      if (showT.current) clearTimeout(showT.current);
      if (hideT.current) clearTimeout(hideT.current);
      setHint((h) => (h && !isFocusHint(h) ? null : h));
    };
    // Focus settles after the event (a closing menu hands it back next): read where it ended up
    let waitsT: ReturnType<typeof setTimeout> | null = null;
    const syncWaits = () => {
      if (waitsT) clearTimeout(waitsT);
      waitsT = setTimeout(() => setPageWaits(pageKeysWait()), 0);
    };
    const onFocusIn = (e: FocusEvent) => {
      syncWaits();
      const id = focusHintFor(e.target);
      if (!id) {
        // Focus a click put somewhere: no focus hint
        setHint((h) => (isFocusHint(h) ? null : h));
        // An Item opened with the pointer: its window's keys, as a budgeted nudge
        const t = e.target instanceof Element ? e.target : null;
        const win = t?.closest('[data-td-hint="overlay-focus"]');
        if (win && !(e.relatedTarget instanceof Node && win.contains(e.relatedTarget))) suggest("overlay", 300);
        return;
      }
      if (hv) clearTimeout(hv);
      if (showT.current) clearTimeout(showT.current);
      if (hideT.current) clearTimeout(hideT.current);
      setHint((h) => (h?.id === id ? h : { id, parts: SHORTCUT_HINTS[id]!.parts, focus: true }));
    };
    const onFocusOut = (e: FocusEvent) => {
      syncWaits();
      // Moving to another place with keys keeps the pill (no flash); focus going anywhere else drops it.
      if (!focusHintFor(e.relatedTarget, false)) setHint((h) => (isFocusHint(h) ? null : h));
    };
    const onPointer = () => {
      kb.current = false;
    };
    const onOver = (e: MouseEvent) => {
      const t = (e.target as Element | null)?.closest?.(hoverSelector);
      if (!t || focusHintFor(document.activeElement)) return;
      if (hv) clearTimeout(hv);
      hv = setTimeout(() => suggest("item"), hoverDelay);
    };
    const onOut = (e: MouseEvent) => {
      const t = (e.target as Element | null)?.closest?.(hoverSelector);
      if (t && !(e.relatedTarget && t.contains(e.relatedTarget as Node)) && hv) clearTimeout(hv);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("pointermove", onPointer, true);
    document.addEventListener("mouseover", onOver);
    document.addEventListener("mouseout", onOut);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    // Turning the option on while an item has keyboard focus shows its keys right away.
    if (document.activeElement) onFocusIn({ target: document.activeElement } as unknown as FocusEvent);
    return () => {
      if (hv) clearTimeout(hv);
      if (waitsT) clearTimeout(waitsT);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("pointermove", onPointer, true);
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mouseout", onOut);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [enabled, live, hoverSelector, hoverDelay, suggest, clear, reset]);
  useEffect(
    () => () => {
      if (showT.current) clearTimeout(showT.current);
      if (hideT.current) clearTimeout(hideT.current);
    },
    [],
  );
  const pageNow = pageWaits ? null : pageHint;
  return { hint: live ? (hint ?? pageNow) : null, suggest, clear, reset };
}

/** The bars that share the bottom centre: the pill sits above the highest one that is up. */
const BOTTOM_BARS = ".td-toast, .td-bulk, .td-tour, .td-notice-fixed";
const BAR_GAP = 8;

/** px from the window's bottom edge that clears the bars up now (their layout box: an entering bar's slide doesn't
 * count), or undefined with none; follows them while \`on\`. */
function useClearOfBars(on: boolean): number | undefined {
  const [bottom, setBottom] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!on) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      let top = 0;
      for (const bar of document.querySelectorAll<HTMLElement>(BOTTOM_BARS)) {
        const cs = getComputedStyle(bar);
        if (cs.position !== "fixed" || cs.visibility === "hidden" || !bar.offsetHeight) continue;
        top = Math.max(top, (parseFloat(cs.bottom) || 0) + bar.offsetHeight);
      }
      setBottom(top ? top + BAR_GAP : undefined);
    };
    measure();
    const later = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const mo = new MutationObserver(later);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    window.addEventListener("resize", later);
    return () => {
      mo.disconnect();
      window.removeEventListener("resize", later);
      cancelAnimationFrame(frame);
    };
  }, [on]);
  return on ? bottom : undefined;
}

/** The pill's margin from the edges of the area it is centred on */
const HINT_MARGIN = 16;
/** The width the pill may take: centred on the content area, or on the window while a window is open (as the CSS does) */
function hintRoom(pill: HTMLElement): number {
  const r = pill.getBoundingClientRect();
  const centre = r.left + r.width / 2;
  const area = document.body.querySelector(".td-modal, .td-dialog") ? null : document.getElementById("content")?.getBoundingClientRect();
  const [left, right] = area ? [area.left, area.right] : [0, window.innerWidth];
  return 2 * Math.min(centre - left, right - centre) - 2 * HINT_MARGIN;
}

/**
 * Where the area is too narrow for every part (a small desktop window with the sidebar open), the
 * pill shows the parts that fit, from the first, rather than squeezing them: the first part always shows.
 */
const NO_PARTS: HintPart[] = [];
function useFittedParts(hint: ActiveHint | null, ref: RefObject<HTMLDivElement | null>): HintPart[] {
  const parts = hint?.parts ?? NO_PARTS;
  const [fit, setFit] = useState({ parts, count: parts.length });
  if (fit.parts !== parts) setFit({ parts, count: parts.length });
  const count = fit.parts === parts ? fit.count : parts.length;
  useLayoutEffect(() => {
    const pill = ref.current;
    if (pill && count > 1 && pill.offsetWidth > hintRoom(pill)) setFit({ parts, count: count - 1 });
  }, [parts, count, ref]);
  useEffect(() => {
    if (!parts.length) return;
    // A wider window may have room for the parts left out: measure again from all of them
    const again = () => setFit({ parts, count: parts.length });
    window.addEventListener("resize", again);
    return () => window.removeEventListener("resize", again);
  }, [parts]);
  return parts.slice(0, count);
}

export function ShortcutHint({ hint, style }: { hint: ActiveHint | null; style?: CSSProperties }) {
  const shown = !!hint?.parts.length;
  const bottom = useClearOfBars(shown);
  const ref = useRef<HTMLDivElement>(null);
  const parts = useFittedParts(hint, ref);
  if (!hint || !shown) return null;
  return (
    <div ref={ref} className="td-hint" aria-hidden style={bottom != null ? { bottom, ...style } : style}>
      {parts.map((p, i) => (
        <span key={i} className="td-hint-part">
          {i ? <span className="td-hint-dot" /> : null}
          <Keys keys={p[0]} />
          {p[1] ? <span>{p[1]}</span> : null}
        </span>
      ))}
    </div>
  );
}

/**
 * While G waits for its second key (useAppShortcuts): a "G…" pill in the nudge's place, whatever Suggest shortcuts says,
 * and a polite announcement for screen readers. The live region stays mounted so the change is read out.
 */
export function ChordChip({ armed, style }: { armed: boolean; style?: CSSProperties }) {
  return (
    <>
      {armed ? (
        <div className="td-hint td-hint-chord" aria-hidden style={style}>
          <Keys keys={["G"]} />
          <span>…</span>
        </div>
      ) : null}
      <div className="td-sr-only" role="status">
        {armed ? "Go to: press the next key" : ""}
      </div>
    </>
  );
}
