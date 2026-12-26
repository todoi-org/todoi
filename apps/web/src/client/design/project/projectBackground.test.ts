// A Project's background: every theme and mode draws each icon color as a floor of its
// own, and what stands on that floor keeps its contrast there. In Rounded the floor is the canvas under the chrome ink,
// the focus ring and the Lists; in Minimal it is the paper itself, so the ink and every icon color sit on it too.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ICON_COLORS } from "../../../shared/enums";
import { projectBackground, projectBackgroundProps, projectBackgroundVar } from "./projectBackground";

const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
const file = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const read = (body: string) => Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
function scopes(theme: "rounded" | "minimal") {
  const blocks = [...file(`../tokens/themes/${theme}.css`).matchAll(/\{color-scheme:(dark|light);([\s\S]*?)\n\}/g)];
  return Object.fromEntries(blocks.map((b) => [b[1]!, read(b[2]!)])) as Record<"dark" | "light", Record<string, string>>;
}
/** A token's hex, following one var() hop (Rounded light's --focus-ring is var(--blue-500)) */
const hex = (t: Record<string, string>, name: string) => {
  const v = t[name]!;
  const ref = /^var\(--([a-z0-9-]+)\)$/.exec(v);
  return ref ? t[ref[1]!]! : v;
};

describe("project backgrounds", () => {
  for (const theme of ["rounded", "minimal"] as const) {
    for (const mode of ["dark", "light"] as const) {
      it(`${theme} ${mode}: a floor for each of the eleven, apart from one another, under ink that keeps 4.5:1 and a focus ring that keeps 3:1`, () => {
        const t = scopes(theme)[mode];
        const floors = ICON_COLORS.map((c) => t[`project-bg-${c}`]!);
        for (const [i, c] of ICON_COLORS.entries()) {
          const bg = floors[i]!;
          expect(bg, `--project-bg-${c}`).toMatch(/^#[0-9a-f]{6}$/i);
          for (const ink of ["chrome-text", "chrome-text-dim", ...(theme === "minimal" ? ["ink-900"] : [])]) {
            const value = hex(t, ink);
            // Minimal light's --chrome-text-dim is the ink; Rounded's is a translucent navy or white over the floor
            if (!/^#[0-9a-f]{6}$/i.test(value)) continue;
            expect(contrast(value, bg), `${theme} ${mode} --${ink} on --project-bg-${c}`).toBeGreaterThanOrEqual(4.5);
          }
          expect(contrast(hex(t, "focus-ring"), bg), `${theme} ${mode} focus ring on --project-bg-${c}`).toBeGreaterThanOrEqual(3);
        }
        expect(new Set(floors).size).toBe(ICON_COLORS.length);
      });
    }
    // Minimal's surfaces take the tinted paper (minimal-components.css), so its muted icon colors sit on it
    if (theme === "minimal") {
      for (const mode of ["dark", "light"] as const) {
        it(`minimal ${mode}: every icon color keeps 4.5:1 on every tinted paper`, () => {
          const t = scopes("minimal")[mode];
          for (const c of ICON_COLORS) for (const icon of ICON_COLORS) expect(contrast(t[`icon-${icon}`]!, t[`project-bg-${c}`]!), `--icon-${icon} on --project-bg-${c}`).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }

  it("Rounded keeps its cream Lists and white cards apart from every floor in light mode", () => {
    const t = scopes("rounded").light;
    for (const c of ICON_COLORS) expect(contrast(t["surface-list"]!, t[`project-bg-${c}`]!), c).toBeGreaterThanOrEqual(1.3);
  });

  it("the stylesheet maps each icon color to its floor, and Minimal's paper surfaces follow it", () => {
    const css = file("./projectBackground.css");
    for (const c of ICON_COLORS) expect(css).toContain(`[data-project-bg="${c}"] {\n    --chrome-canvas: var(--project-bg-${c});`);
    expect(file("../tokens/themes/minimal-components.css")).toContain('html[data-theme="minimal"] [data-project-bg]{--surface-list:var(--chrome-canvas);--surface-card:var(--chrome-canvas);--surface-panel:var(--chrome-canvas)}');
  });

  it("reads a stored value as an icon color or none", () => {
    expect(projectBackground("teal")).toBe("teal");
    for (const v of [null, undefined, "", "yellow", "chartreuse"]) expect(projectBackground(v)).toBeNull();
    expect(projectBackgroundVar("pink")).toBe("var(--project-bg-pink)");
    expect(projectBackgroundVar(null)).toBeNull();
    expect(projectBackgroundProps("sky")).toEqual({ "data-project-bg": "sky" });
    expect(projectBackgroundProps("nope")).toEqual({});
  });
});
