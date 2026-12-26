import { describe, expect, it } from "vitest";

import { gapAt, placeList } from "./useListReorder";

describe("placeList", () => {
  const ids = ["a", "b", "c", "d"];
  it("puts a list before or after another", () => {
    expect(placeList(ids, "a", "c", "after")).toEqual(["b", "c", "a", "d"]);
    expect(placeList(ids, "d", "a", "before")).toEqual(["d", "a", "b", "c"]);
    expect(placeList(ids, "b", "d", "after")).toEqual(["a", "c", "d", "b"]);
  });
  it("leaves the order alone for a target it doesn't know", () => {
    expect(placeList(ids, "a", "x", "before")).toEqual(ids);
  });
});

describe("gapAt", () => {
  // Three Lists as laid out, 40px each and 10px apart
  const [a, b, c] = [{ start: 0, size: 40 }, { start: 50, size: 40 }, { start: 100, size: 40 }] as const;
  it("is the gap before the first List whose middle lies past the point", () => {
    expect(gapAt(19, [a, b, c])).toEqual({ list: a, side: "before" });
    expect(gapAt(21, [a, b, c])).toEqual({ list: b, side: "before" });
    // Between two Lists, on either side of the gap's middle
    expect(gapAt(44, [a, b, c])).toEqual({ list: b, side: "before" });
    expect(gapAt(46, [a, b, c])).toEqual({ list: b, side: "before" });
  });
  it("is after the last List past its middle, and the first gap in front of them all", () => {
    expect(gapAt(121, [a, b, c])).toEqual({ list: c, side: "after" });
    expect(gapAt(900, [a, b, c])).toEqual({ list: c, side: "after" });
    expect(gapAt(-50, [a, b, c])).toEqual({ list: a, side: "before" });
  });
  it("weighs a tall List by its middle, and has none without another List", () => {
    expect(gapAt(700, [{ start: 0, size: 2000 }, a])).toMatchObject({ list: { size: 2000 }, side: "before" });
    expect(gapAt(10, [])).toBeNull();
  });
});
