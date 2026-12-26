// SkipLink — the first Tab stop of the app frame, hidden until focused: it moves focus past the page header and the
// toolbar to the content, onto the collection's current row when there is one (the roving Tab stop arrows and J / K
// go on from), else to the content itself.
import type { RefObject } from "react";

import "./SkipLink.css";

export interface SkipLinkProps {
  /** The content region to skip to */
  target: RefObject<HTMLElement | null> | (() => HTMLElement | null);
  /** @default "Skip to content" */
  label?: string;
}

/**
 * Where a Tab into the content would land: the current row of a list or board, or the current day of a calendar grid
 * (its chips are not Tab stops, the day is); else the first row; else the content.
 */
export function skipTarget(main: HTMLElement): HTMLElement {
  return main.querySelector<HTMLElement>('[data-drag-id][tabindex="0"], [role="grid"] [role="gridcell"][tabindex="0"]') ?? main.querySelector<HTMLElement>("[data-drag-id]") ?? main;
}

export function SkipLink({ target, label = "Skip to content" }: SkipLinkProps) {
  return (
    <a
      className="td-skip"
      href="#content"
      onClick={(e) => {
        e.preventDefault();
        const main = typeof target === "function" ? target() : target.current;
        if (!main) return;
        const to = skipTarget(main);
        // The content itself takes focus only from here (tabIndex -1: no extra Tab stop)
        if (to === main && !main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
        to.focus();
        to.scrollIntoView?.({ block: "nearest" });
      }}
    >
      {label}
    </a>
  );
}
