import { describe, expect, it } from "vitest";

import { focusOf, focusPosition, formatFocus, parseFocus, saliencyOf } from "./focus";

type Colour = [number, number, number, number?];
type Shape = { x: number; y: number; w: number; h: number; colour: Colour };

/** A small image: a ground (a colour, or one per pixel) with rectangles on it, as fractions of its size. */
function picture(w: number, h: number, ground: Colour | ((x: number, y: number) => Colour), shapes: Shape[] = []) {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let c = typeof ground === "function" ? ground(x, y) : ground;
      for (const s of shapes) if (x >= s.x * w && x < (s.x + s.w) * w && y >= s.y * h && y < (s.y + s.h) * h) c = s.colour;
      px.set([c[0], c[1], c[2], c[3] ?? 255], (y * w + x) * 4);
    }
  return px;
}
const SKY: Colour = [128, 130, 136];
const RED: Colour = [214, 40, 30];
/** The same noise every run */
const noise = (x: number, y: number) => ((Math.imul(x * 73856093, 1) ^ Math.imul(y * 19349663, 1)) >>> 0) % 255;

describe("focusOf", () => {
  it("finds a subject low in a plain image (the helicopter under a grey sky)", () => {
    const focus = focusOf(96, 100, picture(96, 100, SKY, [{ x: 0.2, y: 0.6, w: 0.7, h: 0.25, colour: RED }]));
    expect(focus.y).toBeGreaterThanOrEqual(65);
    expect(focus.y).toBeLessThanOrEqual(80);
    expect(focus.x).toBeGreaterThanOrEqual(48);
    expect(focus.x).toBeLessThanOrEqual(62);
  });

  it("finds one to a side of a wide image, and one high in a tall image", () => {
    expect(focusOf(100, 30, picture(100, 30, SKY, [{ x: 0.75, y: 0.2, w: 0.15, h: 0.6, colour: RED }])).x).toBeGreaterThan(70);
    expect(focusOf(40, 100, picture(40, 100, SKY, [{ x: 0.3, y: 0.08, w: 0.4, h: 0.15, colour: RED }])).y).toBeLessThan(25);
  });

  it("finds a small subject too, but not a speck or a mark in a corner", () => {
    // 2% of the image, low: a strip across the middle would miss it entirely
    expect(focusOf(100, 100, picture(100, 100, SKY, [{ x: 0.4, y: 0.85, w: 0.2, h: 0.1, colour: RED }])).y).toBeGreaterThan(80);
    expect(focusOf(100, 100, picture(100, 100, SKY, [{ x: 0.48, y: 0.9, w: 0.02, h: 0.02, colour: RED }]))).toEqual({ x: 50, y: 50 });
    expect(focusOf(100, 100, picture(100, 100, SKY, [{ x: 0.9, y: 0.9, w: 0.08, h: 0.06, colour: RED }]))).toEqual({ x: 50, y: 50 });
  });

  it("still finds a subject that runs off one side", () => {
    const focus = focusOf(100, 66, picture(100, 66, SKY, [{ x: 0.6, y: 0.55, w: 0.4, h: 0.3, colour: RED }]));
    expect(focus.y).toBeGreaterThan(58);
  });

  it("stays in the middle for an image with no subject: one colour, a gradient, noise, a pattern to the edges", () => {
    const middle = (w: number, h: number, ground: Parameters<typeof picture>[2]) => {
      const { x, y } = focusOf(w, h, picture(w, h, ground));
      expect(Math.abs(x - 50)).toBeLessThanOrEqual(8);
      expect(Math.abs(y - 50)).toBeLessThanOrEqual(8);
    };
    middle(100, 60, [250, 250, 250]);
    middle(100, 60, (x, y) => [x * 2, y * 3, 120]);
    middle(80, 100, (x, y) => [noise(x, y), noise(y, x), noise(x + 7, y + 3)]);
    middle(100, 100, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? [30, 30, 30] : [230, 230, 230]);
  });

  it("shows a subject taller than the strip from its top", () => {
    // A figure down most of a landscape image: the strip can't hold it, so the head end wins over the middle
    const focus = focusOf(100, 66, picture(100, 66, SKY, [{ x: 0.4, y: 0.06, w: 0.2, h: 0.9, colour: RED }]));
    expect(focus.y).toBeLessThan(50);
  });

  it("takes what a transparent image draws as its subject, and the sides of an opaque one as its ground", () => {
    const clear: Colour = [0, 0, 0, 0];
    expect(focusOf(100, 100, picture(100, 100, clear, [{ x: 0.1, y: 0.7, w: 0.5, h: 0.2, colour: [20, 20, 20] }])).y).toBeGreaterThan(65);
    // Sky over grass: neither band is a subject, the red on the grass is
    const landscape = picture(100, 66, (_x, y) => (y < 30 ? [120, 170, 230] : [70, 130, 60]), [{ x: 0.1, y: 0.6, w: 0.2, h: 0.25, colour: RED }]);
    const map = saliencyOf(100, 66, landscape);
    expect(map[48 * 100 + 20]).toBeGreaterThan(10 * (map[10 * 100 + 70]! + map[55 * 100 + 80]! + 1e-6));
  });

  it("always answers, in whole percentages", () => {
    expect(focusOf(0, 0, [])).toEqual({ x: 50, y: 50 });
    expect(focusOf(1, 1, [9, 9, 9, 255])).toEqual({ x: 50, y: 50 });
    expect(focusOf(10, 10, new Uint8Array(8))).toEqual({ x: 50, y: 50 });
    const focus = focusOf(100, 2, picture(100, 2, SKY, [{ x: 0.8, y: 0, w: 0.1, h: 1, colour: RED }]));
    for (const v of [focus.x, focus.y]) expect(Number.isInteger(v) && v >= 0 && v <= 100).toBe(true);
  });
});

describe("a stored focus", () => {
  it("round-trips as x,y and refuses anything else", () => {
    expect(formatFocus({ x: 61.6, y: 55.2 })).toBe("62,55");
    expect(parseFocus("62,55")).toEqual({ x: 62, y: 55 });
    expect(parseFocus("0,100")).toEqual({ x: 0, y: 100 });
    for (const bad of [null, undefined, "", "62", "62,55,1", "101,50", "-1,50", "a,b", "62, 55", "6.2,55"]) expect(parseFocus(bad)).toBeNull();
  });
});

describe("focusPosition", () => {
  it("centres the focus down the strip, clamped to the image's edges, and keeps its share across", () => {
    expect(focusPosition({ x: 62, y: 55 }, "96px")).toBe("62% clamp(100%, 55% + 96px * -0.05, 0%)");
    expect(focusPosition({ x: 50, y: 50 }, "var(--h)")).toBe("50% clamp(100%, 50% + var(--h) * 0, 0%)");
    expect(focusPosition({ x: 0, y: 100 }, "82px")).toBe("0% clamp(100%, 100% + 82px * -0.5, 0%)");
    expect(focusPosition({ x: 140, y: -3 }, "82px")).toBe("100% clamp(100%, 0% + 82px * 0.5, 0%)");
  });
});
