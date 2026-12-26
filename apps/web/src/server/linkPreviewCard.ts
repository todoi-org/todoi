// The picture a chat app or social site shows beside a shared link (Open Graph `og:image`, linkPreview.ts says which
// card a link gets). A 1200×630 SVG in Rounded light on the Powder Background, Todoi's default look, drawn by
// services/svgDrawing.ts (librsvg in a child process, with only src/server/fonts) and served as a PNG.
//
// Everything in it is written here; the only text from outside is a Project's name, its inviter's name and counts,
// escaped. librsvg doesn't wrap text, so lines are broken by an estimate of Inter's widths that errs wide.
import { icons } from "lucide-react";

import { ICON_COLORS, projectIconColor } from "../shared/enums";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

/**
 * Rounded light (src/client/design/tokens/themes/rounded.css): Powder, the card and inks. Powder is the card's one
 * color: the frame, the brand tile (the default favicon's, public/favicon/rounded-light.v2.png) and a colorless Project's tile.
 */
const LOOK = { powder: "#a9c9ea", card: "#ffffff", ink: "#131f45", ink600: "#3b4a70", ink400: "#5a6a8c", tileInk: "#0b1233" };
/** The mark's T on its 64 px tile, the favicons' master path */
const MARK_T_PATH = "M19 16H45V21H35V48H29V21H19Z";
/** The light mode's icon colors (rounded.css › --icon-*), at least 3:1 on white */
const ICON_HEX: Record<(typeof ICON_COLORS)[number], string> = {
  gray: "#64748b",
  red: "#dc2626",
  orange: "#ea580c",
  amber: "#b45309",
  lime: "#4d7c0f",
  green: "#15803d",
  teal: "#0d9488",
  sky: "#0284c7",
  blue: "#2563eb",
  violet: "#7c3aed",
  pink: "#db2777",
};

/** A line of the card: its text, or [what is cut short when it runs long, what always follows it] */
export type CardLine = string | [cut: string, kept: string];

export interface Card {
  /** The small line over the title: "Robin invited you to", the name cut before the words */
  kicker?: CardLine | null;
  title: string;
  /** The line at the foot: "24 items · 3 members", a description before it cut before the counts */
  meta?: CardLine | null;
  /** A Project's glyph (a Lucide name) and stored color; left out, the card has no icon tile */
  icon?: { name: string | null; color: string | null } | null;
}

const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Text the card's fonts can draw (Inter, Liberation: Latin, Greek, Cyrillic): emoji and their joiners are dropped, and
 * null when what is left still has a letter of another script, which would come out as boxes. Control characters go.
 */
export function drawableText(text: string): string | null {
  const cleaned = text
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\uFE0E|\uFE0F|\u20E3/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  return /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]*$/u.test(cleaned) && !/[\u2E80-\u9FFF\uAC00-\uD7AF\uFF00-\uFFEF]/u.test(cleaned) ? cleaned : null;
}

/**
 * About how wide a character of Inter is, in ems: Bold as librsvg draws it here (measured 2026-12-19: lowercase 0.564,
 * narrow 0.284, wide 0.905, capitals 0.670, digits 0.584), a little over, so a line never runs off. Medium is 4% narrower.
 */
function charEm(c: string): number {
  if (c === " ") return 0.22;
  if ("iljfrtI.,:;'|!()[]{}·".includes(c)) return 0.3;
  if ("mwMW@%".includes(c)) return 0.93;
  if (/[A-Z]/.test(c)) return 0.69;
  if (/[0-9]/.test(c)) return 0.6;
  if (/[a-z]/.test(c)) return 0.58;
  return 0.75;
}

export const textWidth = (text: string, size: number, bold = false) => [...text].reduce((w, c) => w + charEm(c), 0) * size * (bold ? 1 : 0.96);

/**
 * The text in at most `maxLines` lines of `maxWidth`, broken between words (inside a word too long for a line). The
 * last line is filled and cut with "…": after a whole word when that keeps most of the line, inside the word otherwise.
 */
export function wrapLines(text: string, maxWidth: number, size: number, maxLines: number, bold = false): string[] {
  const fits = (line: string) => textWidth(line, size, bold) <= maxWidth;
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(" ")) {
    const tried = line ? `${line} ${word}` : word;
    if (fits(tried)) {
      line = tried;
      continue;
    }
    // The last line takes what follows whole: the cut below says how much of it is drawn
    if (lines.length === maxLines - 1) {
      line = tried;
      break;
    }
    if (line) lines.push(line);
    // A word wider than a line: as much as fits, the rest on the next
    while (!fits(word) && lines.length < maxLines - 1) {
      let cut = [...word].length - 1;
      while (cut > 1 && !fits([...word].slice(0, cut).join(""))) cut--;
      lines.push([...word].slice(0, cut).join(""));
      word = [...word].slice(cut).join("");
    }
    line = word;
  }
  if (!line) return lines;
  if (fits(line)) return [...lines, line];
  const chars = [...line];
  let kept = chars.length;
  while (kept > 0 && !fits(`${chars.slice(0, kept).join("")}…`)) kept--;
  let last = chars.slice(0, kept).join("");
  const space = last.lastIndexOf(" ");
  if (chars[kept] !== " " && space >= last.length * 0.6) last = last.slice(0, space);
  return [...lines, `${last.replace(/[\s.,:;·–-]+$/, "")}…`];
}

type GlyphNode = [string, Record<string, string | number>];
const SHAPES = new Set(["path", "circle", "rect", "line", "polyline", "polygon", "ellipse"]);
const pascal = (name: string) => name.replace(/(^|-)([a-z0-9])/g, (_m, _d, c: string) => c.toUpperCase());

/** A Lucide glyph's shapes by its name ("chart-line"), as the app draws a Project's icon; null for a name Lucide hasn't. */
export function lucideNodes(name: string): GlyphNode[] | null {
  if (!/^[a-z0-9-]{1,48}$/.test(name)) return null;
  const icon = (icons as Record<string, unknown>)[pascal(name)] as { render?: (props: object, ref: null) => { props?: { icon?: { node?: unknown } } } } | undefined;
  try {
    const node = icon?.render?.({}, null)?.props?.icon?.node;
    return Array.isArray(node) && node.length ? (node as GlyphNode[]) : null;
  } catch {
    return null;
  }
}

function glyphSvg(nodes: GlyphNode[]): string {
  return nodes
    .filter(([tag]) => SHAPES.has(tag))
    .map(([tag, attrs]) => {
      const list = Object.entries(attrs)
        .filter(([k, v]) => k !== "key" && /^[a-zA-Z][a-zA-Z0-9-]*$/.test(k) && (typeof v === "number" || typeof v === "string"))
        .map(([k, v]) => `${k}="${escapeXml(String(v))}"`)
        .join(" ");
      return `<${tag} ${list}/>`;
    })
    .join("");
}

const FONT = `font-family="Inter, sans-serif"`;
/** Inter's capitals over its size: what centres a line on something beside it */
const CAP = 0.727;

/**
 * One line of at most `width`, as a text element's content: a pair gives up its first part's end, never its second
 * part, and draws the first in `lead` (attributes) when it has one, as the inviter's name is.
 */
function oneLine(line: CardLine, width: number, size: number, lead = ""): string {
  if (typeof line === "string") return escapeXml(wrapLines(line, width, size, 1)[0] ?? "");
  const [cut, kept] = line;
  const room = width - textWidth(kept, size);
  if (room < size * 4) return escapeXml(wrapLines(cut + kept, width, size, 1)[0] ?? "");
  const first = escapeXml(wrapLines(cut, room, size, 1, true)[0] ?? "");
  return `${lead ? `<tspan ${lead}>${first}</tspan>` : first}${escapeXml(kept)}`;
}

/** The title's sizes, largest first, each with the lines it may take: a short name is drawn large, a long one whole. */
const TITLE_SIZES: Array<[size: number, lines: number]> = [
  [104, 1],
  [88, 1],
  [76, 2],
  [64, 2],
  [64, 3],
];

/**
 * The card as an SVG document, CARD_WIDTH × CARD_HEIGHT. Chat apps show it 300 to 420 px wide, a third of its size, so
 * nothing is under 38 px; the title and its tile sit in the middle of the room between the brand and the foot.
 */
export function cardSvg(card: Card): string {
  const edge = 40;
  const pad = edge + 64;
  const right = CARD_WIDTH - pad;
  const parts: string[] = [];
  parts.push(`<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${LOOK.powder}"/>`);
  parts.push(`<rect x="${edge}" y="${edge}" width="${CARD_WIDTH - 2 * edge}" height="${CARD_HEIGHT - 2 * edge}" rx="44" fill="${LOOK.card}"/>`);
  // The brand: the favicon's tile and the word
  parts.push(`<rect x="${pad}" y="${pad}" width="64" height="64" rx="16" fill="${LOOK.powder}"/>`);
  parts.push(`<path transform="translate(${pad} ${pad})" d="${MARK_T_PATH}" fill="${LOOK.tileInk}"/>`);
  parts.push(`<text x="${pad + 82}" y="${pad + 47}" ${FONT} font-size="42" font-weight="600" letter-spacing="-0.4" fill="${LOOK.ink}">Todoi</text>`);

  const metaSize = 38;
  const metaY = CARD_HEIGHT - edge - 64;
  if (card.meta) parts.push(`<text x="${pad}" y="${metaY}" ${FONT} font-size="${metaSize}" font-weight="500" fill="${LOOK.ink400}">${oneLine(card.meta, right - pad, metaSize)}</text>`);

  const nodes = card.icon ? (lucideNodes(card.icon.name ?? "kanban") ?? lucideNodes("kanban")) : null;
  const tile = 144;
  const left = nodes ? pad + tile + 40 : pad;
  const width = right - left;

  // The largest size the whole title fits at; a title too long for the smallest is cut there
  // Under a kicker there is room for two lines
  const maxLines = card.kicker ? 2 : 3;
  const whole = card.title.replace(/\s+/g, "");
  let titleSize = 0;
  let lines: string[] = [];
  for (const [size, most] of TITLE_SIZES) {
    if (most > maxLines) break;
    titleSize = size;
    lines = wrapLines(card.title, width, size, most, true);
    if (lines.join("").replace(/\s+/g, "") === whole) break;
  }
  // Lines of about one length: the narrowest column that breaks the whole title into as many
  if (lines.length > 1 && lines.join("").replace(/\s+/g, "") === whole) {
    for (let narrow = width - 16; narrow > width / 2; narrow -= 16) {
      const tried = wrapLines(card.title, narrow, titleSize, lines.length, true);
      if (tried.length !== lines.length || tried.join("").replace(/\s+/g, "") !== whole) break;
      lines = tried;
    }
  }
  const kickerSize = 40;
  const kickerGap = 28;
  const step = Math.round(titleSize * 1.14);
  const height = (card.kicker ? kickerSize * CAP + kickerGap : 0) + titleSize * CAP + (lines.length - 1) * step;
  // Between the brand's foot and the meta line's top (the card's own padding without one)
  const middle = (pad + 64 + (card.meta ? metaY - metaSize * CAP : CARD_HEIGHT - pad)) / 2;

  if (nodes) {
    const named = projectIconColor(card.icon?.color);
    const color = named ? ICON_HEX[named] : LOOK.ink600;
    const top = Math.round(middle - tile / 2);
    // The tile: the color as a 12% tint (any stronger and the orange glyph falls under 3:1 on it) inside a ring of it,
    // which keeps the shape at chat size; a Project without a color gets Powder, not a gray that reads as disabled
    const [tint, tintOpacity, ringOpacity] = named ? [color, 0.12, 0.3] : [LOOK.powder, 0.4, 1];
    parts.push(`<rect x="${pad + 1.5}" y="${top + 1.5}" width="${tile - 3}" height="${tile - 3}" rx="34.5" fill="${tint}" fill-opacity="${tintOpacity}" stroke="${tint}" stroke-opacity="${ringOpacity}" stroke-width="3"/>`);
    // Lucide's 24-unit grid, three and a half times over: 84px in the 144px tile
    parts.push(`<g transform="translate(${pad + 30} ${top + 30}) scale(3.5)" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${glyphSvg(nodes)}</g>`);
  }

  let y = middle - height / 2;
  if (card.kicker) {
    y += kickerSize * CAP;
    parts.push(`<text x="${left}" y="${Math.round(y)}" ${FONT} font-size="${kickerSize}" font-weight="500" fill="${LOOK.ink400}">${oneLine(card.kicker, width, kickerSize, `font-weight="600" fill="${LOOK.ink}"`)}</text>`);
    y += kickerGap;
  }
  y += titleSize * CAP;
  for (const line of lines) {
    parts.push(`<text x="${left}" y="${Math.round(y)}" ${FONT} font-size="${titleSize}" font-weight="700" letter-spacing="${(-0.02 * titleSize).toFixed(2)}" fill="${LOOK.ink}">${escapeXml(line)}</text>`);
    y += step;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">${parts.join("")}</svg>`;
}
