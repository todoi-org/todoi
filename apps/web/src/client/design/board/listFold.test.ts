import { describe, expect, it } from "vitest";

import { holdAt, reachableAt } from "./listFold";

describe("holdAt", () => {
  it("scrolls a heading to where it is held", () => {
    // 2000px down the page, held 400px from the view's top
    expect(holdAt(2000, 400, 3000)).toEqual({ scroll: 1600, lead: 0, tail: 0 });
    expect(holdAt(400, 400, 3000)).toEqual({ scroll: 0, lead: 0, tail: 0 });
  });
  it("asks for blank space above a heading nearer the page's start than that", () => {
    expect(holdAt(150, 400, 3000)).toEqual({ scroll: 0, lead: 250, tail: 0 });
  });
  it("asks for blank space below where the page is too short to scroll that far", () => {
    expect(holdAt(700, 400, 120)).toEqual({ scroll: 300, lead: 0, tail: 180 });
    // A page that doesn't fill the view needs the rest of it too
    expect(holdAt(700, 400, -80)).toEqual({ scroll: 300, lead: 0, tail: 380 });
  });
});

describe("reachableAt", () => {
  it("is the place asked for where the page scrolls that far", () => {
    expect(reachableAt(2000, 400, 3000)).toBe(400);
  });
  it("is the nearest place without blank space at either end of the page", () => {
    // The first List can't go lower than the page's start, the last no higher than its end
    expect(reachableAt(150, 400, 3000)).toBe(150);
    expect(reachableAt(2000, 400, 1200)).toBe(800);
    expect(reachableAt(300, 100, -80)).toBe(300);
  });
});
