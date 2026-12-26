// Small text helpers every surface needs: an email check, a pluralised count, a value trigger's name, an "a, b and c" list and a search-match highlighter.
import type { ReactNode } from "react";

import "./text.css";

export { validEmail } from "../../../shared/email";

/** "1 item", "3 items", "2 entries" — the one place the plural rule lives. */
export const count = (n: number, word: string, plural = `${word}s`) => `${n} ${n === 1 ? word : plural}`;

/** "a", "a and b", "a, b and c" — no Oxford comma, as the app's copy is written. */
/** A value trigger's name: its label plus the value it shows, so the visible text sits inside the name
 * (WCAG 2.5.3) — "Labels: Sales, Ops"; just the label while it shows the label as its placeholder. */
export const labelWithValue = (label: string, shown: string) => (shown && shown !== label ? `${label}: ${shown}` : label);

export const joinAnd = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? ""));

/** `text` with the first case-insensitive occurrence of `q` wrapped in <mark>; `q` is already lower-cased and trimmed. */
export function Mark({ text, q }: { text: string; q: string }): ReactNode {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="td-mark">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** A title in curly quotes, cut to `max` characters: toasts, dialog titles. */
export const quote = (title: string, max = 40) => "“" + (title.length > max ? title.slice(0, max - 1).trimEnd() + "…" : title) + "”";

/** A line shown on its own as a sentence ends with a full stop: notes written to be joined (" · ") get theirs here. */
export const sentence = (line: string) => (/[.!?…:]$/.test(line.trimEnd()) ? line : `${line.trimEnd()}.`);

/** Runs this long with no space (a link, a file path) get break hints; shorter words wrap as usual. */
const LONG_RUN = 24;
// After a separator (the last of a run, so "https://" stays whole), or before a dot that follows a letter or digit (a file's extension, a domain): where a typesetter breaks a URL.
const BREAK_AT = /(?<=[/\\_?&=#])(?=[^/\\_?&=#])|(?<=[\p{L}\p{N}])(?=\.\p{L})/u;

/** `text` with <wbr> hints inside long unbroken runs, so a link or path wraps at its own separators
 * ("docs/feature_development/" + "2026-12-01-pages.md") instead of overflowing or splitting mid-word. The text
 * (copying, a screen reader, textContent) is unchanged; `overflow-wrap: anywhere` on the box stays the fallback. */
export function softBreaks(text: string): ReactNode {
  if (text.length < LONG_RUN || !/\S{24}/.test(text)) return text;
  return text.split(/(\s+)/).flatMap((run, i) => {
    if (run.length < LONG_RUN || /\s/.test(run)) return [run];
    return run.split(BREAK_AT).flatMap((part, j) => (j ? [<wbr key={`${i}-${j}`} />, part] : [part]));
  });
}

// `code` and [text](url), the two marks that turn up in titles from todo.md and imports.
// The address may hold one level of brackets of its own (…/wiki/Foo_(bar)).
const TITLE_MARKS = /`([^`\n]+)`|\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;
/** Opens in a new tab only for a web or mail address; a relative path (docs/…) has nowhere to go in the app. */
const OPENABLE = /^(https?:\/\/|mailto:)/i;
const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/**
 * An Item title for display: `x` as inline code and [text](url) as its text, a link when it leads somewhere
 * (`links: false` inside a button: a link can't nest there). Long runs keep their break hints (softBreaks). The raw
 * title stays what the editor, search, copies and exports use.
 */
export function titleText(title: string, { links = true }: { links?: boolean } = {}): ReactNode {
  if (!title.includes("`") && !title.includes("](")) return softBreaks(title);
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of title.matchAll(TITLE_MARKS)) {
    if (m.index > last) out.push(softBreaks(title.slice(last, m.index)));
    const k = `t${m.index}`;
    if (m[1] != null) out.push(<code key={k} className="td-title-code">{softBreaks(m[1])}</code>);
    else if (links && OPENABLE.test(m[3]!))
      out.push(
        // A click follows the link without opening the Item or starting a drag
        <a key={k} className="td-title-link" href={m[3]} target="_blank" rel="noopener noreferrer" onClick={stop} onPointerDown={stop} onMouseDown={stop}>
          {softBreaks(m[2]!)}
        </a>,
      );
    else out.push(softBreaks(m[2]!));
    last = m.index + m[0].length;
  }
  if (last < title.length) out.push(softBreaks(title.slice(last)));
  return out;
}

/**
 * Where in the raw `title` the caret goes for a click at (x, y) on its titleText rendering in `root`: the offset the
 * browser would give inside the rendered text, mapped past the marks it doesn't show (` [ ](url)). The end when the
 * point isn't on the text.
 */
export function titleOffsetAt(root: Element, title: string, x: number, y: number): number {
  const doc = root.ownerDocument;
  let node: Node | null = null;
  let offset = 0;
  if (typeof doc.caretPositionFromPoint === "function") {
    const at = doc.caretPositionFromPoint(x, y);
    if (at) [node, offset] = [at.offsetNode, at.offset];
  } else if (typeof doc.caretRangeFromPoint === "function") {
    const at = doc.caretRangeFromPoint(x, y);
    if (at) [node, offset] = [at.startContainer, at.startOffset];
  }
  if (!node || !root.contains(node)) return title.length;
  const point = doc.createRange();
  point.setStart(node, offset);
  // Each rendered text node is a piece of the raw title, in order; marks only ever sit between them
  const walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let from = 0;
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const text = t.textContent ?? "";
    const at = title.indexOf(text, from);
    if (at < 0) break;
    if (t === node) return at + Math.min(offset, text.length);
    // The point fell between elements (offset counts child nodes): it sits before this piece
    if (point.comparePoint(t, 0) > 0) return at;
    from = at + text.length;
  }
  return title.length;
}
