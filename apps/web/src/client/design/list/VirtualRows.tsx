// Long lists draw only the rows near the screen: a list section with more rows than
// VIRTUAL_FROM renders those in and around the scroll container's viewport, with spacers holding the others' height.
// Rows are measured as they render (subitems make them taller), so the scrollbar stays true. Shorter lists render
// every row as before. Keyboard movement steps through the rows in the page, so the rows around the focused one are
// always drawn too, before the next key press (focusin is handled synchronously), wherever the list is scrolled.
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { flushSync } from "react-dom";
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Above this many rows in one list, only the visible ones are drawn (projects of up to ~1,500 items) */
export const VIRTUAL_FROM = 150;
/** Rows drawn on either side of the focused one, so a held arrow key never runs out of rows */
const NEAR_FOCUS = 15;
const ignoreMeasure = () => {};

export interface VirtualRowsProps {
  count: number;
  /** Stable per row, so measurements follow a row when the order changes */
  keyOf: (index: number) => string;
  /** The row at `index`; `ref` goes on its outer element so it can be measured */
  renderRow: (index: number, ref: (el: HTMLElement | null) => void) => ReactNode;
  /** The scrolling element that holds the list @default ".td-list-view" */
  scroller?: string;
  /** Row height before it is measured */
  estimate?: number;
  /** A row to bring into view (todoi's find): its index */
  reveal?: number;
}

export function VirtualRows({ count, keyOf, renderRow, scroller = ".td-list-view", estimate = 41, reveal }: VirtualRowsProps) {
  const [printing, setPrinting] = useState(() => window.matchMedia("print").matches);
  useLayoutEffect(() => {
    const media = window.matchMedia("print");
    const start = () => flushSync(() => setPrinting(true));
    const end = () => setPrinting(false);
    const change = () => setPrinting(media.matches);
    window.addEventListener("beforeprint", start);
    window.addEventListener("afterprint", end);
    media.addEventListener("change", change);
    return () => {
      window.removeEventListener("beforeprint", start);
      window.removeEventListener("afterprint", end);
      media.removeEventListener("change", change);
    };
  }, []);
  const top = useRef<HTMLDivElement | null>(null);
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  // Where these rows start inside the scrolling element: lists above them, headers, the page's padding.
  const [offset, setOffset] = useState(0);
  useLayoutEffect(() => {
    const el = top.current?.closest<HTMLElement>(scroller) ?? null;
    setScrollEl(el);
    if (!el || !top.current) return;
    const measure = () => setOffset(top.current ? top.current.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop : 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el.firstElementChild ?? el);
    return () => observer.disconnect();
  }, [scroller]);
  // A flex container's gap sits around every child, the spacers included: the virtualizer counts it between rows and
  // each spacer cancels its own with a negative margin.
  const [gap, setGap] = useState(0);
  useLayoutEffect(() => {
    const rows = top.current?.parentElement;
    if (rows) setGap(parseFloat(getComputedStyle(rows).rowGap) || 0);
  }, []);
  const [focused, setFocused] = useState<number | null>(null);
  useLayoutEffect(() => {
    const rows = top.current?.parentElement;
    if (!rows) return;
    const onFocus = (event: FocusEvent) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
      if (row && row.parentElement === rows) setFocused(Number(row.dataset.index));
    };
    rows.addEventListener("focusin", onFocus);
    return () => rows.removeEventListener("focusin", onFocus);
  }, []);
  const rangeExtractor = (range: Range) => {
    const shown = defaultRangeExtractor(range);
    if (focused === null) return shown;
    const near = Array.from({ length: 2 * NEAR_FOCUS + 1 }, (_, i) => focused - NEAR_FOCUS + i).filter((i) => i >= 0 && i < count);
    return [...new Set([...shown, ...near])].sort((a, b) => a - b);
  };
  // oxlint-disable-next-line react/incompatible-library -- This build has no React Compiler (vite.config.ts: plain @vitejs/plugin-react), and the virtualizer is read fresh on every render.
  const virtualizer = useVirtualizer({ count, getScrollElement: () => scrollEl, estimateSize: () => estimate, overscan: 12, scrollMargin: offset, getItemKey: keyOf, rangeExtractor, gap });
  useLayoutEffect(() => {
    if (reveal !== undefined && scrollEl) virtualizer.scrollToIndex(reveal, { align: "center" });
  }, [reveal, scrollEl, virtualizer]);
  // One measuring ref per index, the same on every render: a row is measured when it mounts or its index changes (its
  // resizes are observed from then on), and a memoised row or card keeps its props.
  const [measureRefs] = useState(() => new Map<number, (el: HTMLElement | null) => void>());
  const measureRef = (index: number) => {
    let ref = measureRefs.get(index);
    if (!ref) {
      ref = (el) => {
        if (!el) return;
        el.dataset.index = String(index);
        virtualizer.measureElement(el);
      };
      measureRefs.set(index, ref);
    }
    return ref;
  };
  const items = virtualizer.getVirtualItems();
  const before = items.length ? items[0]!.start - offset : 0;
  const after = items.length ? virtualizer.getTotalSize() - (items.at(-1)!.end - offset) : 0;
  return (
    <>
      <div ref={top} aria-hidden="true" className="td-virtual-gap" style={{ height: Math.max(0, before), marginBottom: -gap }} />
      {printing ? Array.from({ length: count }, (_, index) => <Fragment key={keyOf(index)}>{renderRow(index, ignoreMeasure)}</Fragment>) : items.map((item, i) => (
        <Fragment key={item.key}>
          {/* The rows around focus may sit apart from those on screen: the ones between keep their height here. */}
          {i > 0 && item.start > items[i - 1]!.end + gap ? <div aria-hidden="true" className="td-virtual-gap" style={{ height: item.start - items[i - 1]!.end - gap, marginTop: -gap }} /> : null}
          {renderRow(item.index, measureRef(item.index))}
        </Fragment>
      ))}
      <div aria-hidden="true" className="td-virtual-gap" style={{ height: Math.max(0, after), marginTop: -gap }} />
    </>
  );
}
