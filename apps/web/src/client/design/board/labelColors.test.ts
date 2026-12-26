// Label colors: sixteen, the same names in every theme and mode, each mode with its own shade. The
// eight deep ones carry white ink at 4.5:1 in both modes and, as a bare bar or a swatch, stand 3:1 off every card, List
// and Background of their mode; and no two colors of a mode are so near that they read as one.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { BRIGHT_COLORS, LABEL_COLORS } from "../../../shared/enums";
import { labelInk } from "../core/labelInk";
import { MINIMAL_DARK_BACKGROUNDS, MINIMAL_LIGHT_BACKGROUNDS, ROUNDED_DARK_FOREGROUNDS, ROUNDED_LIGHT_FOREGROUNDS } from "../core/themes";

const linear = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
const luminance = (hex: string) => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
const oklab = (hex: string) => {
  const [r, g, b] = linear(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s] as const;
};
/** How far apart two colors look (OKLab × 100): the bright eight's nearest pair, orange and red, is 10.8 */
const apart = (a: string, b: string) => {
  const [p, q] = [oklab(a), oklab(b)];
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

const read = (body: string) => Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
function scopes(theme: "rounded" | "minimal") {
  const css = readFileSync(new URL(`../tokens/themes/${theme}.css`, import.meta.url), "utf8");
  return Object.fromEntries([...css.matchAll(/\{color-scheme:(dark|light);([\s\S]*?)\n\}/g)].map((b) => [b[1]!, read(b[2]!)])) as Record<"dark" | "light", Record<string, string>>;
}
const EXTRA = {
  rounded: { dark: ROUNDED_DARK_FOREGROUNDS.flatMap((f) => [f.card, f.list, f.panel]), light: ROUNDED_LIGHT_FOREGROUNDS.flatMap((f) => [f.card, f.list, f.panel]) },
  minimal: { dark: MINIMAL_DARK_BACKGROUNDS.map((b) => b.value), light: MINIMAL_LIGHT_BACKGROUNDS.map((b) => b.value) },
} as const;
/** The ink itself: --text-inverse, the same in every theme and mode */
const WHITE = /--text-inverse:(#[0-9a-f]{6})/i.exec(readFileSync(new URL("../tokens/colors.css", import.meta.url), "utf8"))![1]!;
const DEEP = LABEL_COLORS.slice(BRIGHT_COLORS.length);

describe("label colors", () => {
  it("are eight bright ones and eight deep ones, a pickers' row each, with white ink on every deep one", () => {
    expect(LABEL_COLORS).toHaveLength(16);
    expect(new Set(LABEL_COLORS).size).toBe(16);
    for (const c of DEEP) expect(labelInk(c), c).toBe("light");
  });

  for (const theme of ["rounded", "minimal"] as const) {
    for (const mode of ["dark", "light"] as const) {
      const tokens = scopes(theme)[mode];
      const surfaces = [...["surface-card", "surface-list", "surface-panel"].map((k) => tokens[k]!).filter((v) => /^#[0-9a-f]{6}$/i.test(v)), ...EXTRA[theme][mode]];

      it(`${theme} ${mode}: white reads on every deep color, and each stands off every surface`, () => {
        expect(surfaces.length).toBeGreaterThan(0);
        for (const c of DEEP) {
          const fill = tokens[`label-${c}`]!;
          expect(fill, `--label-${c}`).toMatch(/^#[0-9a-f]{6}$/i);
          expect(contrast(WHITE, fill), `white on ${c} ${fill}`).toBeGreaterThanOrEqual(4.5);
          for (const bg of surfaces) expect(contrast(fill, bg), `${c} ${fill} on ${bg}`).toBeGreaterThanOrEqual(3);
        }
      });

      it(`${theme} ${mode}: no two colors read as one`, () => {
        for (const [i, a] of LABEL_COLORS.entries()) for (const b of LABEL_COLORS.slice(i + 1)) expect(apart(tokens[`label-${a}`]!, tokens[`label-${b}`]!), `${a} and ${b}`).toBeGreaterThanOrEqual(8.5);
      });
    }
  }
});
