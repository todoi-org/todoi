// The Search page's one-line snippet around a match (SearchResults). Pure, so it is unit-tested on its own.

import { findMatch } from "../../../shared/searchMatch";

export { findMatch };

/**
 * A description or comment as text to read, not Markdown to parse: task boxes become ☐ / ☑, list marks a
 * bullet, links and images their text; headings, quotes, emphasis, code ticks and escapes lose their marks.
 */
export function plainText(md: string): string {
  return md
    .replace(/^\s*```.*$/gm, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+\[([ xX])\]\s+/gm, (_m, x: string) => (x === " " ? "☐ " : "☑ "))
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(?=\S)([^]*?\S)\1/g, "$2")
    .replace(/~~(?=\S)([^]*?\S)~~/g, "$1")
    .replace(/(^|[^\p{L}\p{N}*_])([*_])(?=\S)([^*_\n]*?\S)\2(?![\p{L}\p{N}])/gu, "$1$3")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1");
}

/**
 * One line around the first match: whitespace collapsed, cut at a word before the match, an ellipsis where text was
 * left out. `hit` is "" when the text has no match; null when there is no text.
 */
export function searchSnippet(text: string | null | undefined, query: string, { lead = 36, max = 140 }: { lead?: number; max?: number } = {}): { pre: string; hit: string; post: string } | null {
  const flat = plainText(String(text ?? "")).replace(/\s+/g, " ").trim();
  if (!flat) return null;
  const m = findMatch(flat, query);
  if (!m) return { pre: flat.slice(0, max) + (flat.length > max ? "…" : ""), hit: "", post: "" };
  let start = Math.max(0, m.at - lead);
  if (start > 0) {
    const sp = flat.indexOf(" ", start);
    if (sp >= 0 && sp < m.at) start = sp + 1;
  }
  const end = Math.max(Math.min(flat.length, start + max), m.at + m.length);
  return { pre: (start > 0 ? "…" : "") + flat.slice(start, m.at), hit: flat.slice(m.at, m.at + m.length), post: flat.slice(m.at + m.length, end) + (end < flat.length ? "…" : "") };
}
