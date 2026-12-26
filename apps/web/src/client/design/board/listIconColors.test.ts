// The icon colors of lists and projects: each theme has its own eleven, and each of them
// stays legible in both modes on every surface an icon can sit on there: the theme's own card and list, and every
// Foreground or paper the Appearance menu offers. Rounded's bright set keeps the 3:1 an icon needs; Minimal's muted set
// reaches 4.5:1. A project's icon also sits on the sidebar's chrome, which only Rounded paints in color: there each
// color keeps 3:1 on every Background, hovered (the plain --chrome-hover wash over it) or not, and on the selected row,
// with a deep shade of its own on the light chrome.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { BRIGHT_COLORS, ICON_COLORS, projectIconColor } from "../../../shared/enums";
import { getTheme, MINIMAL_DARK_BACKGROUNDS, MINIMAL_LIGHT_BACKGROUNDS, ROUNDED_DARK_BACKGROUNDS, ROUNDED_DARK_FOREGROUNDS, ROUNDED_LIGHT_BACKGROUNDS, ROUNDED_LIGHT_FOREGROUNDS } from "../core/themes";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

/** The theme's two scopes in file order (dark, then light), each as its token → value map */
const css = (theme: "rounded" | "minimal") => readFileSync(new URL(`../tokens/themes/${theme}.css`, import.meta.url), "utf8");
const read = (body: string) => Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
function scopes(theme: "rounded" | "minimal") {
  const blocks = [...css(theme).matchAll(/\{color-scheme:(dark|light);([\s\S]*?)\n\}/g)];
  return Object.fromEntries(blocks.map((b) => [b[1]!, read(b[2]!)])) as Record<"dark" | "light", Record<string, string>>;
}
/** The icon colors the sidebar draws on a mode's chrome: the mode's own, with Rounded light's `.td-sidebar` deep shades over them */
function chromeIcons(mode: "dark" | "light") {
  const own = scopes("rounded")[mode];
  if (mode === "dark") return own;
  const block = /\[data-mode="light"\] \.td-sidebar\{([\s\S]*?)\n\}/.exec(css("rounded"));
  expect(block, "Rounded light .td-sidebar icon shades").not.toBeNull();
  return { ...own, ...read(block![1]!) };
}
/** `bg` under a translucent `rgba(r,g,b,a)` wash, as a hovered sidebar row paints it */
const over = (bg: string, wash: string) => {
  const m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(wash.replace(/\s/g, ""));
  expect(m, `a wash: ${wash}`).not.toBeNull();
  const a = Number(m![4]);
  return "#" + [1, 3, 5].map((i, k) => Math.round(parseInt(bg.slice(i, i + 2), 16) * (1 - a) + Number(m![k + 1]) * a).toString(16).padStart(2, "0")).join("");
};
const surfaces = (t: Record<string, string>) => ["surface-card", "surface-list", "surface-panel"].map((k) => t[k]!).filter((v) => /^#[0-9a-f]{6}$/i.test(v));

const THEMES = {
  rounded: { min: 3, extra: { dark: ROUNDED_DARK_FOREGROUNDS.flatMap((f) => [f.card, f.list, f.panel]), light: ROUNDED_LIGHT_FOREGROUNDS.flatMap((f) => [f.card, f.list, f.panel]) } },
  minimal: { min: 4.5, extra: { dark: MINIMAL_DARK_BACKGROUNDS.map((b) => b.value), light: MINIMAL_LIGHT_BACKGROUNDS.map((b) => b.value) } },
} as const;

describe("icon colors", () => {
  for (const [theme, { min, extra }] of Object.entries(THEMES) as Array<[keyof typeof THEMES, (typeof THEMES)[keyof typeof THEMES]]>) {
    for (const mode of ["dark", "light"] as const) {
      it(`${theme} ${mode}: all eleven, each at least ${min}:1 on every surface`, () => {
        const tokens = scopes(theme)[mode];
        const on = [...surfaces(tokens), ...extra[mode]];
        expect(on.length).toBeGreaterThan(0);
        for (const c of ICON_COLORS) {
          const value = tokens[`icon-${c}`];
          expect(value, `--icon-${c}`).toMatch(/^#[0-9a-f]{6}$/i);
          for (const bg of on) expect(contrast(value!, bg), `${theme} ${mode} --icon-${c} ${value} on ${bg}`).toBeGreaterThanOrEqual(min);
        }
      });
    }
  }

  it("each theme draws the colors in its own shades", () => {
    const r = scopes("rounded").light, m = scopes("minimal").light;
    for (const c of ICON_COLORS) expect(r[`icon-${c}`]).not.toBe(m[`icon-${c}`]);
  });

  // Project icons
  it("only Rounded paints project colors; Minimal draws every glyph in its one ink", () => {
    expect(getTheme("rounded").projectIcons).toBe(true);
    expect(getTheme("minimal").projectIcons).toBe(false);
  });

  for (const mode of ["dark", "light"] as const) {
    it(`rounded ${mode}: a project's icon color keeps 3:1 on the sidebar's chrome, every Background (hovered too) and the selected row`, () => {
      const tokens = chromeIcons(mode);
      const own = scopes("rounded")[mode];
      const canvases = [own["chrome-canvas"]!, ...(mode === "dark" ? ROUNDED_DARK_BACKGROUNDS : ROUNDED_LIGHT_BACKGROUNDS).map((b) => b.value)];
      const on = [...canvases, ...canvases.map((bg) => over(bg, own["chrome-hover"]!)), own["chrome-selected"]!, own["chrome-selected-hover"]!];
      for (const bg of on) expect(bg).toMatch(/^#[0-9a-f]{6}$/i);
      for (const c of ICON_COLORS) {
        const value = tokens[`icon-${c}`];
        expect(value, `--icon-${c}`).toMatch(/^#[0-9a-f]{6}$/i);
        for (const bg of on) expect(contrast(value!, bg), `rounded ${mode} chrome --icon-${c} ${value} on ${bg}`).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it("every label color a project stored before icon colors has an icon color (yellow reads as amber)", () => {
    for (const c of BRIGHT_COLORS) expect(projectIconColor(c), c).not.toBeNull();
    expect(projectIconColor("yellow")).toBe("amber");
    expect(projectIconColor("lime")).toBe("lime");
    expect(projectIconColor("purple")).toBeNull();
    expect(projectIconColor(null)).toBeNull();
  });
});
