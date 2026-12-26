// fitLevel — a measured fit ladder for a one-line row (the compact project toolbar). The row's content
// varies (buttons come and go, themes space them differently), so fixed breakpoints would be wrong in one case or
// another: the row measures what it holds and steps to a denser level until it fits, and back while the roomier
// level it measured before fits again. Level 0 is the roomiest. Spec: DESIGN.md › Responsive.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

/**
 * The level to show next. `need[l]` is the width level `l` was last measured to take (undefined until it has been
 * shown); `avail` is the row's width. Steps one denser level while the current one overflows (up to `max`), and one
 * roomier level only once that level's recorded width fits, so it never steps into a level it knows will overflow.
 */
export function nextFitLevel(level: number, need: ReadonlyArray<number | undefined>, avail: number, max: number): number {
  const content = need[level];
  if (content === undefined) return level;
  if (content > avail) return level < max ? level + 1 : level;
  const roomier = level > 0 ? need[level - 1] : undefined;
  return roomier !== undefined && roomier <= avail ? level - 1 : level;
}

/** The width the row's content takes on one line: its children (those that render a box), the column gaps between
 * them and the row's side padding. A child's auto margin is free space, not content, so it is not counted; a negative
 * one (a group that hangs into the padding) gives that room back. */
export function fitContentWidth(row: HTMLElement): number {
  const cs = getComputedStyle(row);
  let sum = 0;
  let boxes = 0;
  for (const child of Array.from(row.children)) {
    if (child.getClientRects().length === 0) continue;
    const m = getComputedStyle(child);
    sum += child.getBoundingClientRect().width + Math.min(0, parseFloat(m.marginLeft) || 0) + Math.min(0, parseFloat(m.marginRight) || 0);
    boxes++;
  }
  const gap = parseFloat(cs.columnGap) || 0;
  return Math.ceil(sum + gap * Math.max(0, boxes - 1) + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) - 0.01);
}

export interface FitLevelOptions {
  /** The densest level */
  max: number;
  /** Off: level 0, nothing measured or observed */
  enabled: boolean;
  /** What the row holds (its buttons, theme, touch…): a new key starts again from level 0 */
  key: string;
}

/**
 * The level at which the row in `ref` fits on one line. A new `key` starts again from level 0 in the same render (no
 * paint at a stale level); the row is measured and stepped whenever the key or the level changes (a layout effect, so
 * the browser never paints the overflowing level). A ResizeObserver on the row and on each child catches the size
 * changes that come without either (the window, a button's content); a web font arriving starts again from level 0.
 * The levels should show and hide what the row holds, not mount it: the ladder renders each level on its way.
 */
export function useFitLevel(ref: RefObject<HTMLElement | null>, { max, enabled, key }: FitLevelOptions): number {
  const [state, setState] = useState({ key, level: 0 });
  let level = state.level;
  if (state.key !== key) {
    level = 0;
    setState({ key, level: 0 });
  }
  if (level > max) level = max;
  // Widths measured per level, for the content `key` names.
  const need = useRef<{ key: string; widths: number[] }>({ key, widths: [] });
  const current = useRef({ key, level, max, enabled });
  // The decision, run when the key or level changes and on every observed resize; returns the level to show.
  const decide = useRef((row: HTMLElement) => {
    const c = current.current;
    if (need.current.key !== c.key) need.current = { key: c.key, widths: [] };
    need.current.widths[c.level] = fitContentWidth(row);
    return nextFitLevel(c.level, need.current.widths, row.clientWidth, c.max);
  });
  // What the row holds is named by the key, so a render that keeps the key and the level keeps the widths too; one that
  // still changes a size (a longer word) reaches the ResizeObserver below. It sets state only when the level must
  // change, and nextFitLevel settles, so it never loops.
  useLayoutEffect(() => {
    current.current = { key, level, max, enabled };
    if (!enabled || !ref.current) return;
    const next = decide.current(ref.current);
    if (next !== level) setState({ key, level: next });
  }, [key, level, max, enabled, ref]);
  useEffect(() => {
    const row = ref.current;
    if (!enabled || !row || typeof ResizeObserver === "undefined") return;
    const apply = (sync: boolean) => {
      const c = current.current;
      const next = decide.current(row);
      if (next === c.level) return;
      const update = () => setState({ key: c.key, level: next });
      if (sync) flushSync(update);
      else update();
    };
    // The row's own resize is answered before paint (flushSync). A child's is answered in the next render: changing
    // the children's sizes inside their own notification would leave it undelivered (a "ResizeObserver loop" error).
    const observer = new ResizeObserver((entries) => apply(entries.some((e) => e.target === row)));
    const watched = new Set<Element>();
    const watch = () => {
      for (const el of [row, ...Array.from(row.children)]) {
        if (watched.has(el)) continue;
        watched.add(el);
        observer.observe(el);
      }
    };
    watch();
    // Children come and go with renders (Members once the Project loads, Sync once it is synced).
    const children = new MutationObserver(watch);
    children.observe(row, { childList: true });
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    // A web font that has arrived may set the words narrower than the fallback the roomier levels were measured in:
    // forget those widths and climb again from level 0 (each step is measured before the browser paints).
    const onFonts = () => {
      const c = current.current;
      need.current = { key: c.key, widths: [] };
      if (c.level === 0) apply(false);
      else setState({ key: c.key, level: 0 });
    };
    fonts?.addEventListener("loadingdone", onFonts);
    return () => {
      observer.disconnect();
      children.disconnect();
      fonts?.removeEventListener("loadingdone", onFonts);
    };
  }, [enabled, ref]);
  return enabled ? level : 0;
}
