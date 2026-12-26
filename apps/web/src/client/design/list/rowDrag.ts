// A List view row in the hand and how it lands (useItemDnd with `rows`). Picked up by its grip or anywhere on it, a row is
// carried as a compact card, so the slot line stays in sight on either side of it. Let go, the row slides from the hand into
// its place while the rows around it close up or make room.
// Spec: DESIGN.md › Drag & drop.
import type { DragEvent } from "react";

import { coverView, slideFrom } from "../board/dragLanding";
import "./rowDrag.css";

/** The widest card a row is carried as */
const CARD_MAX = 360;
const SLIDE_MS = 180;
/** A drop that hasn't moved anything by then was refused, or changed nothing here */
const LAND_MS = 400;
/** Rows this far off the screen don't slide */
const NEAR = 200;

const GROUP = ".td-list-row-group";
/** What stands in a List under its heading, one after the other, and the Subitems in an Item's group */
const PARTS = `${GROUP}, .td-list-section-add, .td-list-section-addrow, .td-list-section-empty, .td-list-row-sub`;

/**
 * Carries a row by a card with its grip, checkbox, title and key, held where the row itself was picked up. Chrome crops a
 * drag image to its box, so the card sits in a clear frame with room for its shadow (listHeader.css). Returns that frame:
 * out of sight, it stays on the page until the drag ends.
 */
export function carryRow(e: DragEvent, row: HTMLElement): HTMLElement {
  const image = document.createElement("div");
  image.className = "td-list-drag-image";
  image.setAttribute("aria-hidden", "true");
  const card = document.createElement("div");
  card.className = "td-list-row-carried";
  for (const part of [".td-list-row-grip", ".td-list-row-check", ".td-list-row-from", ".td-list-row-title", ".td-list-row-idkey"]) {
    const el = row.querySelector(part);
    if (el) card.append(el.cloneNode(true));
  }
  card.style.maxWidth = `${CARD_MAX}px`;
  image.append(card);
  document.body.append(image);
  const at = (el: Element) => el.getBoundingClientRect();
  const [own, title, box, carried, frame] = [at(row), at(row.querySelector(".td-list-row-title")!), at(card), at(card.querySelector(".td-list-row-title")!), at(image)];
  // By the title the pointer keeps its place on the words, by the grip it holds the card's
  const x = Math.min(box.right - 12, Math.max(box.left + 12, e.clientX < own.left ? 0 : e.clientX - title.left + carried.left));
  const y = Math.min(box.bottom - 8, Math.max(box.top + 8, e.clientY - title.top + carried.top));
  e.dataTransfer.setDragImage(image, x - frame.left, y - frame.top);
  return image;
}

export interface RowLanding {
  /** Ends the landing here and now, also halfway its slide: everything is in its place, and the view takes the pointer again */
  finish: () => void;
}

/**
 * The row was let go at `y`, `drop` asks for its new place. Until the page shows it, the drag's marks stay, so nothing jumps
 * back in between; `settle` takes them off. `spot`: where the pointer was before the drag (coverView).
 */
export function landRow(root: HTMLElement, o: { id: string; y: number; spot: { x: number; y: number }; listSelector: string; settle: () => void; drop: () => void }): RowLanding {
  const itemOf = (el: HTMLElement) => el.dataset.dragId ?? el.querySelector<HTMLElement>("[data-drag-id]")?.dataset.dragId;
  /** Every List and what stands in it, outermost first: a name that lasts through the new order, and where it is */
  const measure = () =>
    [...root.querySelectorAll<HTMLElement>(o.listSelector)].flatMap((list) => {
      const name = list.dataset.listId ?? list.dataset.groupId ?? "";
      const at = (el: HTMLElement, key: string) => ({ el, key, rect: el.getBoundingClientRect() });
      return [at(list, name), ...[...list.querySelectorAll<HTMLElement>(PARTS)].map((el) => at(el, `${name} ${itemOf(el) ?? el.className}`))];
    });
  const before = new Map(measure().map((p) => [p.key, p.rect.top]));
  const own = o.id.split("/").at(-1);
  const cover = coverView(root, o.spot);
  let done = false;
  let sliding: Animation[] = [];
  const over = () => {
    delete root.dataset.rowLanding;
    root.querySelectorAll(".td-list-row-landing").forEach((n) => n.classList.remove("td-list-row-landing"));
    cover.landed();
  };
  const slide = (parts: ReturnType<typeof measure>) => {
    // A Subitem that lands gets its Item's id in front of its own, or loses it
    const landed = parts.filter((p) => itemOf(p.el)?.split("/").at(-1) === own && p.el.matches(`${GROUP}, .td-list-row-sub`));
    // Grouped by label an Item stands in several groups: the one that just came is the one let go
    const dropped = landed.find((p) => !before.has(p.key)) ?? landed[0];
    // How far off its place each part starts, on the page; a part inside another moves with it already
    const off = new Map<Element, number>();
    const moves = parts.flatMap(({ el, key, rect }): Array<readonly [HTMLElement, number, number]> => {
      const outer = off.get(el.parentElement?.closest(`${GROUP}, ${o.listSelector}`) as Element) ?? 0;
      const was = before.get(key);
      // From the hand, which holds the card by its first line; its Subitems come along
      const from = el === dropped?.el ? o.y - Math.min(18, rect.height / 2) : dropped?.el.contains(el) ? undefined : was;
      const by = from === undefined ? outer : from - rect.top;
      off.set(el, by);
      const near = Math.min(rect.top, rect.top + by) < innerHeight + NEAR && Math.max(rect.bottom, rect.bottom + by) > -NEAR;
      return near ? [[el, 0, by - outer]] : [];
    });
    dropped?.el.classList.add("td-list-row-landing");
    // The Lists clip their rows (they fold): not while rows pass from where they were
    root.dataset.rowLanding = "";
    sliding = slideFrom(moves, SLIDE_MS);
    void Promise.allSettled(sliding.map((a) => a.finished)).then(over);
  };
  const land = (parts?: ReturnType<typeof measure>) => {
    if (done) return;
    done = true;
    seen.disconnect();
    clearTimeout(late);
    o.settle();
    if (parts) slide(parts);
    else over();
  };
  // The new order renders in one go, and this runs before it is painted
  const seen = new MutationObserver((changes) => {
    // The drop took the last row a filter showed, and a note stands in the view's place
    if (!root.isConnected) return land();
    const inside = changes.filter((c) => root.contains(c.target));
    if (!inside.length) return;
    const parts = measure();
    if (parts.length !== before.size || parts.some((p) => before.get(p.key) !== p.rect.top)) land(parts);
    // The row says something else now, but stays where it was (a repeating Item that is done moves on to its next date)
    else if (inside.some((c) => c.target.parentElement?.closest<HTMLElement>("[data-drag-id]")?.dataset.dragId?.split("/").at(-1) === own)) land();
  });
  seen.observe(document.body, { childList: true, characterData: true, subtree: true });
  const late = setTimeout(() => land(), LAND_MS);
  o.drop();
  return {
    finish: () => {
      land();
      sliding.forEach((a) => a.finish());
      over();
    },
  };
}
