// The ink on a label color: white on red, pink, blue and every deep color, navy on the other bright ones. One ink per
// color for both modes: a deep color's light and dark shades are picked so that white reads on each (labelColors.test.ts).
const LIGHT_INK: ReadonlySet<string> = new Set(["red", "pink", "blue", "forest", "olive", "brown", "maroon", "purple", "navy", "ocean", "gray"]);

export const labelInk = (color: string): "light" | "dark" => (LIGHT_INK.has(color) ? "light" : "dark");
/** The same as a CSS color, for a check on a swatch */
export const labelInkVar = (color: string) => (labelInk(color) === "light" ? "var(--text-inverse)" : "var(--label-text)");
