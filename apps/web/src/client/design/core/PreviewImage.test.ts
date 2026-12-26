import { describe, expect, it } from "vitest";

import { rgbaToThumbHash, thumbHashToBase64 } from "../../../shared/thumbhash";
import { decodePlaceholder } from "./PreviewImage";

/** A 16×16 image: a centred square of `ink` on a transparent field, or the colour edge to edge when `opaque` */
function hashOf(ink: [number, number, number], opaque = false) {
  const rgba = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      const inside = opaque || (x >= 4 && x < 12 && y >= 4 && y < 12);
      rgba.set(inside ? [...ink, 255] : [0, 0, 0, 0], i);
    }
  return thumbHashToBase64(rgbaToThumbHash(16, 16, rgba));
}

describe("a transparent image's backdrop", () => {
  it("is light behind dark ink and dark behind light ink", () => {
    expect(decodePlaceholder(hashOf([20, 24, 40]))?.backdrop).toBe("light");
    expect(decodePlaceholder(hashOf([245, 245, 240]))?.backdrop).toBe("dark");
  });
  it("isn't chosen for an image without transparency", () => {
    expect(decodePlaceholder(hashOf([20, 24, 40], true))).toMatchObject({ alpha: false, backdrop: undefined });
  });
});
