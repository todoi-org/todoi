// Red stays readable (WCAG 1.4.3): white ink on the solid red of an overdue pill or a danger button in
// every theme and mode, Minimal's red words (an overdue date) on every paper its Appearance menu offers, and Rounded's on
// every card color, also on the fills a red row or button has there: a menu's Delete hovered, Settings' Delete.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { MINIMAL_DARK_BACKGROUNDS, MINIMAL_LIGHT_BACKGROUNDS, ROUNDED_DARK_FOREGROUNDS } from "../core/themes";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** A fill on a surface: `rgba(…)`, or the share of an opaque color that a color-mix with transparent keeps */
const over = (fill: string, surface: string, share?: number) => {
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [r, g, b, a] = share === undefined ? fill.match(/[\d.]+/g)!.map(Number) : [...channels(fill), share];
  return `#${channels(surface).map((v, i) => Math.round([r!, g!, b!][i]! * a! + v * (1 - a!)).toString(16).padStart(2, "0")).join("")}`;
};
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
/** A theme's two scopes in file order (dark, then light), each as its token → value map */
function scopes(theme: "rounded" | "minimal") {
  const blocks = [...read(`themes/${theme}.css`).matchAll(/\{color-scheme:(dark|light);([\s\S]*?)\n\}/g)];
  const tokens = (body: string) => Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
  return Object.fromEntries(blocks.map((b) => [b[1]!, tokens(b[2]!)])) as Record<"dark" | "light", Record<string, string>>;
}
const inverse = /--text-inverse:(#[0-9a-f]{6})/i.exec(read("colors.css"))![1]!;

describe("danger contrast", () => {
  for (const theme of ["rounded", "minimal"] as const) {
    for (const mode of ["dark", "light"] as const) {
      it(`${theme} ${mode}: inverse ink on --danger-solid is at least 4.5:1`, () => {
        const solid = scopes(theme)[mode]["danger-solid"]!;
        expect(contrast(inverse, solid), `${inverse} on ${solid}`).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  for (const [mode, papers] of [["dark", MINIMAL_DARK_BACKGROUNDS], ["light", MINIMAL_LIGHT_BACKGROUNDS]] as const) {
    it(`minimal ${mode}: --danger words are at least 4.5:1 on every paper`, () => {
      const danger = scopes("minimal")[mode].danger!;
      for (const paper of papers) expect(contrast(danger, paper.value), `${danger} on ${paper.value}`).toBeGreaterThanOrEqual(4.5);
    });
  }
  const tint = Number(/\.td-settings-danger:is\(:hover, :active\) \{\s*background: color-mix\(in srgb, var\(--danger\) (\d+)%, transparent\)/.exec(read("../settings/SettingsShell.css"))![1]) / 100;
  for (const mode of ["dark", "light"] as const) {
    it(`rounded ${mode}: --danger words are at least 4.5:1 on every card, on a row's hover fill and on Settings' red tint`, () => {
      const tokens = scopes("rounded")[mode];
      const danger = tokens.danger!;
      const subtle = tokens["action-subtle"]!.replace(/^var\(--(.+)\)$/, (_, name: string) => tokens[name]!);
      const cards = [tokens["surface-card"]!, ...(mode === "dark" ? ROUNDED_DARK_FOREGROUNDS.map((f) => f.card) : [])];
      for (const card of cards) {
        for (const fill of [card, over(subtle, card), over(danger, card, tint)]) expect(contrast(danger, fill), `${danger} on ${fill} (card ${card})`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
