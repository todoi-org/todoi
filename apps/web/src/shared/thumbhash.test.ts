import { describe, expect, it } from "vitest";

import { rgbaToThumbHash, thumbHashFromBase64, thumbHashToApproximateAspectRatio, thumbHashToAverageRGBA, thumbHashToBase64, thumbHashHasAlpha, thumbHashToDataURL, thumbHashToRGBA } from "./thumbhash";

/** A gradient, optionally with a wave of transparency: enough structure for every coefficient to matter. */
function image(w: number, h: number, alpha = false) {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      px[i] = ((x * 255) / w) & 255;
      px[i + 1] = ((y * 255) / h) & 255;
      px[i + 2] = ((x + y) * 3) & 255;
      px[i + 3] = alpha ? Math.round(255 * Math.abs(Math.sin((x + y) / 17))) : 255;
    }
  return px;
}

describe("ThumbHash", () => {
  it("encodes as the reference implementation does (evanw/thumbhash js/thumbhash.js)", () => {
    expect(thumbHashToBase64(rgbaToThumbHash(100, 75, image(100, 75)))).toBe("3wcKPZqBhoeAdXhnl3iHd3BzCPiI");
  });

  it("decodes to a small image of roughly the same shape, and a PNG data URL of it", () => {
    const landscape = rgbaToThumbHash(100, 50, image(100, 50));
    const { w, h, rgba } = thumbHashToRGBA(landscape);
    expect(Math.max(w, h)).toBe(32);
    expect(w / h).toBeCloseTo(2, 0);
    expect(rgba).toHaveLength(w * h * 4);
    expect(thumbHashToApproximateAspectRatio(landscape)).toBeCloseTo(2, 0);
    expect(thumbHashToApproximateAspectRatio(rgbaToThumbHash(50, 100, image(50, 100)))).toBeCloseTo(0.5, 0);
    expect(thumbHashToDataURL(landscape)).toMatch(/^data:image\/png;base64,iVBORw0KGgo/);
  });

  it("says whether the image has transparency, from the header", () => {
    expect(thumbHashHasAlpha(rgbaToThumbHash(40, 40, image(40, 40)))).toBe(false);
    expect(thumbHashHasAlpha(rgbaToThumbHash(40, 40, image(40, 40, true)))).toBe(true);
  });

  it("keeps transparency, and the average colour without decoding", () => {
    const opaque = thumbHashToAverageRGBA(rgbaToThumbHash(40, 40, image(40, 40)));
    expect(opaque.a).toBe(1);
    expect(thumbHashToAverageRGBA(rgbaToThumbHash(40, 40, image(40, 40, true))).a).toBeLessThan(1);
    for (const c of [opaque.r, opaque.g, opaque.b]) expect(c).toBeGreaterThan(0);
  });

  it("refuses an image larger than 100px a side, or pixels that don't match its size", () => {
    expect(() => rgbaToThumbHash(101, 10, image(101, 10))).toThrow();
    expect(() => rgbaToThumbHash(10, 10, new Uint8Array(12))).toThrow();
  });

  it("travels as base64, and anything else isn't read as one", () => {
    const hash = rgbaToThumbHash(60, 45, image(60, 45));
    expect(thumbHashFromBase64(thumbHashToBase64(hash))).toEqual(hash);
    for (const junk of ["", "abc", "not base64!", "A".repeat(200)]) expect(thumbHashFromBase64(junk)).toBeNull();
  });
});
