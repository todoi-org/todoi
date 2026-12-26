// shortcutSearch — the ? dialog's search: which sections and rows a typed query leaves.
// A term matches whole word starts (so "g" finds G, Go and Group, not every word with a g inside) in a row's
// description, its section's title (without the parenthetical) or its keys, spoken as well as drawn: "esc" is
// also "escape", "↵" also "enter", "ctrl" also "cmd". Every term must match; terms are split on spaces and "+".
import type { ShortcutSection } from "../core/shortcuts";

const KEY_WORDS: Record<string, string[]> = {
  ctrl: ["control", "cmd", "command", "⌘"],
  esc: ["escape"],
  "↵": ["enter", "return"],
  "⌫": ["backspace", "delete"],
  space: ["spacebar"],
  "←": ["left", "arrow"],
  "→": ["right", "arrow"],
  "↑": ["up", "arrow"],
  "↓": ["down", "arrow"],
};
const SEPARATORS = new Set(["+", "–"]);

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}?/[\]#@!>]+/u).filter(Boolean);

const queryTerms = (query: string): string[] => query.toLowerCase().split(/[\s+]+/).filter(Boolean);

/** The words a row answers to: its description, its section's title and its keys (as drawn and as spoken). */
function rowWords(section: ShortcutSection, keys: ReadonlyArray<string>, description: string): string[] {
  const title = section.title.replace(/\s*\(.*\)\s*/g, " ");
  const keyWords = keys.filter((k) => !SEPARATORS.has(k)).flatMap((k) => [k.toLowerCase(), ...(KEY_WORDS[k.toLowerCase()] ?? [])]);
  return [...wordsOf(title), ...wordsOf(description), ...keyWords];
}

/** The sections with only the rows every term of the query matches; sections left empty are dropped. A blank query keeps all. */
export function filterShortcutSections(sections: ReadonlyArray<ShortcutSection>, query: string): ShortcutSection[] {
  const terms = queryTerms(query);
  if (!terms.length) return [...sections];
  return sections
    .map((section) => ({ ...section, rows: section.rows.filter(([keys, description]) => {
      const words = rowWords(section, keys, description);
      return terms.every((t) => words.some((w) => w.startsWith(t)));
    }) }))
    .filter((section) => section.rows.length);
}
