// A Project's background: one of the icon colors, which the theme draws as a soft
// floor of its own per mode (`--project-bg-<name>` in tokens/themes/<theme>.css). The element that wears
// `data-project-bg` (Minimal: the page beside the sidebar; Rounded: the sidebar, since its page is white) takes it as its --chrome-canvas, so the
// views' floors, sticky headers and fades follow; Minimal's paper surfaces follow too (minimal-components.css).
import { ICON_COLORS, type IconColor } from "../../../shared/enums";
import "./projectBackground.css";

/** A stored background as an icon color; anything else (a peer's write, an old reply) is none */
export const projectBackground = (c: string | null | undefined): IconColor | null => (c && (ICON_COLORS as readonly string[]).includes(c) ? (c as IconColor) : null);

/** The background as CSS for the current theme and mode, or null for none */
export const projectBackgroundVar = (c: string | null | undefined): string | null => {
  const bg = projectBackground(c);
  return bg ? `var(--project-bg-${bg})` : null;
};

/** The attribute that paints a Project's background behind what the element holds; nothing for none */
export const projectBackgroundProps = (c: string | null | undefined): { "data-project-bg"?: IconColor } => {
  const bg = projectBackground(c);
  return bg ? { "data-project-bg": bg } : {};
};
