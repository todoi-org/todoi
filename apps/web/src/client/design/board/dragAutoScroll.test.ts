// The edge auto-scroll's speed for a dragged card: a column of cards from y 100 to 500 (zone 72px)
// under a heading from y 60, with room to scroll both ways.
import { describe, expect, it } from "vitest";

import { edgeSpeed } from "./dragAutoScroll";

const column = { start: 100, end: 500, outerStart: 60, outerEnd: 540, scroll: 200, maxScroll: 800 };

describe("edgeSpeed", () => {
  it("stays still in the middle of the column and outside it", () => {
    expect(edgeSpeed(300, column)).toBe(0);
    expect(edgeSpeed(172, column)).toBe(0);
    expect(edgeSpeed(428, column)).toBe(0);
    expect(edgeSpeed(50, column)).toBe(0);
    expect(edgeSpeed(560, column)).toBe(0);
  });

  it("scrolls up near the top and down near the bottom, faster the deeper the pointer", () => {
    const shallow = edgeSpeed(170, column);
    const deep = edgeSpeed(110, column);
    expect(shallow).toBeLessThan(0);
    expect(deep).toBeLessThan(shallow);
    expect(edgeSpeed(430, column)).toBeGreaterThan(0);
    expect(edgeSpeed(490, column)).toBeGreaterThan(edgeSpeed(430, column));
    expect(Math.abs(edgeSpeed(171.9, column))).toBeLessThan(70);
  });

  it("keeps growing over the heading and the footer, full only at the column's outer edge", () => {
    expect(edgeSpeed(100, column)).toBeGreaterThan(-900);
    expect(edgeSpeed(80, column)).toBeLessThan(edgeSpeed(100, column));
    expect(edgeSpeed(60, column)).toBe(-900);
    expect(edgeSpeed(520, column)).toBeLessThan(900);
    expect(edgeSpeed(540, column)).toBe(900);
  });

  it("stops at either end of the scroll", () => {
    expect(edgeSpeed(80, { ...column, scroll: 0 })).toBe(0);
    expect(edgeSpeed(530, { ...column, scroll: 800 })).toBe(0);
    expect(edgeSpeed(80, { ...column, scroll: 800 })).toBeLessThan(0);
    expect(edgeSpeed(530, { ...column, scroll: 0 })).toBeGreaterThan(0);
  });

  it("keeps a usable zone in a short column (a fifth of it, at least 32px)", () => {
    const short = { start: 100, end: 200, outerStart: 60, outerEnd: 240, scroll: 50, maxScroll: 300 };
    expect(edgeSpeed(130, short)).toBeLessThan(0);
    expect(edgeSpeed(133, short)).toBe(0);
    expect(edgeSpeed(170, short)).toBeGreaterThan(0);
  });

  it("never scrolls a short scroller the wrong way where its zones overlap", () => {
    const tiny = { start: 100, end: 150, outerStart: 60, outerEnd: 190, scroll: 0, maxScroll: 300 };
    expect(edgeSpeed(80, tiny)).toBe(0);
    expect(edgeSpeed(120, tiny)).toBe(0);
    expect(edgeSpeed(130, tiny)).toBeGreaterThan(0);
    expect(edgeSpeed(120, { ...tiny, scroll: 50 })).toBeLessThan(0);
  });
});
