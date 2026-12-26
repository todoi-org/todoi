// Priority flags on Minimal's Board cards and List rows: each level's --priority-* keeps the 3:1 a
// glyph needs on every floor a card can stand on in that mode: the paper of every Background the Appearance menu offers,
// every Project background, and each of those under every Colorize wash (the Status washes and the 20 column tints, mixed
// from the paper as the theme mixes them). Rounded keeps its label colors, aliased so the token set stays identical.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { MINIMAL_DARK_BACKGROUNDS, MINIMAL_LIGHT_BACKGROUNDS } from "../core/themes";

const LEVELS = ["urgent", "high", "medium", "low"] as const;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** `color-mix(in srgb, paper keep%, hue)` */
const mix = (paper: string, hue: string, keep: number) => "#" + rgb(paper).map((v, i) => Math.round(v * keep + rgb(hue)[i]! * (1 - keep)).toString(16).padStart(2, "0")).join("");

const css = (theme: "rounded" | "minimal") => readFileSync(new URL(`../tokens/themes/${theme}.css`, import.meta.url), "utf8");
const read = (body: string) => Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
function scopes(theme: "rounded" | "minimal") {
  const blocks = [...css(theme).matchAll(/\{color-scheme:(dark|light);([\s\S]*?)\n\}/g)];
  return Object.fromEntries(blocks.map((b) => [b[1]!, read(b[2]!)])) as Record<"dark" | "light", Record<string, string>>;
}

/** Every Colorize wash of a mode as [hue, share of the paper kept]: the Status washes as their tokens mix them, then the column tints */
function washes(t: Record<string, string>): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const [name, value] of Object.entries(t)) {
    const m = /^color-mix\(in srgb,var\(--surface-list\) (\d+)%,var\(--([a-z0-9-]+)\)\)$/.exec(value);
    if (name.startsWith("status-") && m) out.push([t[m[2]!]!, Number(m[1]) / 100]);
  }
  const keep = parseFloat(t["column-tint-list-mix"]!) / 100;
  for (let i = 1; i <= 20; i++) out.push([t[`column-tint-${i}`]!, keep]);
  return out;
}

/** How far apart two colors look: OKLab distance × 100 (Todoi's palest neighbours, Done and New, are about 2.5 to 3 apart) */
function distance(a: string, b: string) {
  const lab = (hex: string) => {
    const [r, g, bl] = rgb(hex).map(lin) as [number, number, number];
    const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl].map(Math.cbrt) as [number, number, number];
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const [p, q] = [lab(a), lab(b)];
  return 100 * Math.hypot(...p.map((v, i) => v - q[i]!));
}

describe("priority flag colors", () => {
  const papers = { dark: MINIMAL_DARK_BACKGROUNDS.map((b) => b.value), light: MINIMAL_LIGHT_BACKGROUNDS.map((b) => b.value) };
  for (const mode of ["dark", "light"] as const) {
    it(`minimal ${mode}: each level at least 3:1 on every paper, Project background and Colorize wash`, () => {
      const t = scopes("minimal")[mode];
      const floors = new Set([t["surface-card"]!, ...papers[mode], ...Object.keys(t).filter((k) => k.startsWith("project-bg-")).map((k) => t[k]!)]);
      const w = washes(t);
      expect(w.length).toBe(26);
      for (const level of LEVELS) {
        const c = t[`priority-${level}`];
        expect(c, `--priority-${level}`).toMatch(/^#[0-9a-f]{6}$/i);
        for (const paper of floors) {
          expect(contrast(c!, paper), `${mode} --priority-${level} ${c} on ${paper}`).toBeGreaterThanOrEqual(3);
          for (const [hue, keep] of w) expect(contrast(c!, mix(paper, hue!, keep)), `${mode} --priority-${level} ${c} on ${paper} washed with ${hue}`).toBeGreaterThanOrEqual(3);
        }
      }
      expect(new Set(LEVELS.map((l) => t[`priority-${l}`])).size).toBe(4);
    });
  }

  it("Rounded's flags stay its label colors", () => {
    for (const mode of ["dark", "light"] as const) {
      const t = scopes("rounded")[mode];
      expect(LEVELS.map((l) => t[`priority-${l}`])).toEqual(["var(--label-red)", "var(--label-orange)", "var(--label-yellow)", "var(--label-blue)"]);
    }
  });
});

// Ongoing is a Doing List with a color of its own: the two often stand side by side, and looked the same until 2026-12-23
describe("Ongoing's Colorize color", () => {
  for (const theme of ["rounded", "minimal"] as const) {
    for (const mode of ["dark", "light"] as const) {
      it(`${theme} ${mode}: apart from Doing and from every other Status`, () => {
        const t = scopes(theme)[mode];
        const list = (role: string) => {
          const m = /^color-mix\(in srgb,var\(--surface-list\) (\d+)%,var\(--([a-z0-9-]+)\)\)$/.exec(t[`status-${role}-list`]!)!;
          // Rounded's Done is mixed from its success color, a var in the same scope
          return mix(t["surface-list"]!, t[m[2]!]!, Number(m[1]) / 100);
        };
        for (const role of ["new", "todo", "doing", "review", "done"]) expect(distance(list("ongoing"), list(role)), `Ongoing and ${role}`).toBeGreaterThanOrEqual(3);
      });
    }
  }
});
