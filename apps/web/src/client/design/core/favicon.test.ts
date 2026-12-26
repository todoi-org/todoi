import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { faviconFor, ROUNDED_LIGHT_FAVICONS } from "./favicon";
import { MODE_IDS, ROUNDED_DARK_BACKGROUNDS, ROUNDED_LIGHT_BACKGROUNDS, THEME_IDS } from "./themes";

const shipped = (href: string) => existsSync(new URL(`../../../../public${href}`, import.meta.url));

describe("favicons", () => {
  it("ships a public PNG for every theme × mode", () => {
    for (const theme of THEME_IDS) {
      for (const mode of MODE_IDS) {
        const href = faviconFor(theme, mode);
        expect(href).toBe(`/favicon/${theme}-${mode}.v2.png`);
        expect(shipped(href)).toBe(true);
      }
    }
  });

  it("ships one for every Rounded light Background, the default being the plain file", () => {
    for (const [i, { value, label }] of ROUNDED_LIGHT_BACKGROUNDS.entries()) {
      const href = faviconFor("rounded", "light", value);
      expect(href).toBe(i === 0 ? "/favicon/rounded-light.v2.png" : `/favicon/rounded-light-${label.toLowerCase()}.v2.png`);
      expect(shipped(href), label).toBe(true);
    }
  });

  it("keeps the theme × mode file for other modes, themes and Backgrounds no longer offered", () => {
    expect(faviconFor("rounded", "dark", ROUNDED_LIGHT_BACKGROUNDS[3]!.value)).toBe("/favicon/rounded-dark.v2.png");
    expect(faviconFor("minimal", "light", ROUNDED_LIGHT_BACKGROUNDS[3]!.value)).toBe("/favicon/minimal-light.v2.png");
    expect(faviconFor("rounded", "light", ROUNDED_DARK_BACKGROUNDS[1]!.value)).toBe("/favicon/rounded-light.v2.png");
    expect(faviconFor("rounded", "light", null)).toBe("/favicon/rounded-light.v2.png");
  });

  it("index.html's pre-paint script names the same Rounded light files", () => {
    const shell = readFileSync(new URL("../../../../index.html", import.meta.url), "utf8");
    const list = /slot === "rounded-light" && (\{[^}]*\})\[picked\]/.exec(shell)?.[1];
    expect(list).toBeDefined();
    // The file name's version as the pre-paint script spells it
    const suffix = /\(tint \? "-" \+ tint : ""\) \+ "([^"]+)"/.exec(shell)?.[1];
    expect(suffix).toBe(".v2.png");
    const fromShell = Object.fromEntries(Object.entries(JSON.parse(list!) as Record<string, string>).map(([value, tint]) => [value, `/favicon/rounded-light-${tint}${suffix}`]));
    const fromApp = Object.fromEntries(Object.entries(ROUNDED_LIGHT_FAVICONS).filter(([, href]) => href !== "/favicon/rounded-light.v2.png"));
    expect(fromShell).toEqual(fromApp);
  });
});
