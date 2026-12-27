// Favicons, one per theme × mode, and in Rounded light one per Background (spec: DESIGN.md › Iconography — a
// the capital T, design 6, in each theme's tile: 64px PNGs in public/favicon/). index.html ships a static `<link rel="icon"
// data-td-favicon>` and its pre-paint script points it at the stored theme × mode and Background; the appearance
// store calls applyFavicon whenever it applies theme, mode or Background, so the tab icon follows the Appearance menu.
import { atBase } from "../../basePath";
import { ROUNDED_LIGHT_BACKGROUNDS, type ModeId, type ThemeId } from "./themes";

export const FAVICONS: Record<`${ThemeId}-${ModeId}`, string> = {
  "minimal-light": "/favicon/minimal-light.v2.png",
  "minimal-dark": "/favicon/minimal-dark.v2.png",
  "rounded-light": "/favicon/rounded-light.v2.png",
  "rounded-dark": "/favicon/rounded-dark.v2.png",
};

/**
 * Rounded light's tile in the picked Background, by its value: the default (Powder) is rounded-light.v2.png, the others
 * rounded-light-<label>.v2.png. index.html's pre-paint script repeats the labels, so the first paint shows the same.
 */
export const ROUNDED_LIGHT_FAVICONS: Readonly<Record<string, string>> = Object.fromEntries(
  ROUNDED_LIGHT_BACKGROUNDS.map((b, i) => [b.value, i === 0 ? FAVICONS["rounded-light"] : `/favicon/rounded-light-${b.label.toLowerCase()}.v2.png`]),
);

export const faviconFor = (theme: ThemeId, mode: ModeId, background?: string | null) =>
  (theme === "rounded" && mode === "light" && background ? ROUNDED_LIGHT_FAVICONS[background] : undefined) ?? FAVICONS[`${theme}-${mode}`];

export function applyFavicon(theme: ThemeId, mode: ModeId, background?: string | null) {
  if (typeof document === "undefined") return;
  const href = atBase(faviconFor(theme, mode, background));
  let link = document.querySelector<HTMLLinkElement>("link[data-td-favicon]");
  if (!link) {
    document.querySelectorAll('link[rel~="icon"]').forEach((n) => n.remove());
    link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/png";
    link.setAttribute("data-td-favicon", "");
    document.head.appendChild(link);
  }
  if (link.getAttribute("href") !== href) link.setAttribute("href", href);
}
