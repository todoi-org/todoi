// Table pages (Projects, Project groups): ↑↓ on a focused row step to the neighbouring row, Home / End to the first and
// last, as the sidebar's rows do (SHORTCUTS.rowStep; Alt+↑↓ is the groups' reorder). Spec: DESIGN.md › Shortcut suggestions.
import { useEffect, type KeyboardEvent } from "react";

import { SHORTCUTS } from "../design/core/shortcuts";

/** On the row itself (not a control in it): moves focus and returns true when the key was a step. */
export function stepTableRow(e: KeyboardEvent<HTMLElement>): boolean {
  const row = e.currentTarget;
  if (e.target !== row) return false;
  const move = SHORTCUTS.focusMove(e);
  const step = move === "up" || move === "down" ? move : SHORTCUTS.rowStep(e);
  if (!step) return false;
  const rows = [...(row.parentElement?.children ?? [])].filter((r): r is HTMLElement => r instanceof HTMLElement && r.matches(".td-table-row"));
  const at = rows.indexOf(row);
  const to = step === "first" ? rows[0] : step === "last" ? rows.at(-1) : rows[at + (step === "up" ? -1 : 1)];
  e.preventDefault();
  to?.focus();
  return true;
}

/** Nothing has focus (a fresh page, a click on empty space): ↓ / J start at the first row in sight and ↑ / K at the last, as
 * KeyNav does on the Item views, so the keys Suggest shortcuts names work from the start. */
export function useTableRowPageKeys(): void {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const main = document.querySelector("main");
      const at = document.activeElement;
      // Under an open window (the page behind it is inert) the keys are the window's
      if (e.defaultPrevented || !main || main.closest('[inert], [aria-hidden="true"]') || (at && at !== document.body && at !== main)) return;
      const dir = SHORTCUTS.focusMove(e);
      if (dir !== "up" && dir !== "down") return;
      const rows = [...main.querySelectorAll<HTMLElement>(".td-table-row[data-td-hint]")];
      // The first or last row in sight, as KeyNav starts: no jump to the far end of a long table
      const seen = rows.filter((r) => {
        const b = r.getBoundingClientRect();
        return b.height > 0 && b.bottom > 0 && b.top < window.innerHeight;
      });
      const to = dir === "down" ? (seen[0] ?? rows[0]) : (seen.at(-1) ?? rows.at(-1));
      if (!to) return;
      e.preventDefault();
      to.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
