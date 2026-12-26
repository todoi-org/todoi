// Checks a file gets before a parser sees it. A parser keeps the last of two equal property names
// and replaces bytes that aren't UTF-8, both without a word, and it reports a Git conflict as a syntax error at a
// column. These checks name the line and the cause instead, in words a person can act on.
import { ProjectFileError } from "./file";

/** Project file limit shared between downloads and Review. */
export const MAX_PROJECT_FILE_BYTES = 5 * 1024 * 1024;
export const projectFileSizeProblem = (bytes: number): string | null =>
  bytes > MAX_PROJECT_FILE_BYTES ? `The file is ${bytes.toLocaleString("en")} bytes; project files can be at most 5 MiB (5,242,880 bytes)` : null;
/** The same limit for text about to be read or downloaded, counted as the UTF-8 bytes it is in a file. */
export const textSizeProblem = (text: string): string | null => projectFileSizeProblem(new TextEncoder().encode(text).byteLength);

/** The byte offset of the first sequence that isn't UTF-8, or -1 (overlong forms and surrogates count as invalid). */
function firstInvalidUtf8(b: Uint8Array): number {
  for (let i = 0; i < b.length; ) {
    const x = b[i]!;
    const need = x < 0x80 ? 0 : x >= 0xc2 && x <= 0xdf ? 1 : x >= 0xe0 && x <= 0xef ? 2 : x >= 0xf0 && x <= 0xf4 ? 3 : -1;
    if (need < 0 || i + need >= b.length) return i;
    const second = b[i + 1] ?? 0;
    // The second byte's range narrows for E0 (no overlong), ED (no surrogates), F0 (no overlong) and F4 (≤ U+10FFFF).
    const [lo, hi] = x === 0xe0 ? [0xa0, 0xbf] : x === 0xed ? [0x80, 0x9f] : x === 0xf0 ? [0x90, 0xbf] : x === 0xf4 ? [0x80, 0x8f] : [0x80, 0xbf];
    if (need && (second < lo || second > hi)) return i;
    for (let k = 2; k <= need; k++) if (((b[i + k] ?? 0) & 0xc0) !== 0x80) return i;
    i += need + 1;
  }
  return -1;
}

/** Thrown for bytes that aren't UTF-8 text; `line` is where the first bad byte is. */
export class NotUtf8Error extends Error {
  constructor(readonly line: number) {
    super(`Line ${line} isn't UTF-8 text. Save the file as UTF-8 and try again`);
    this.name = "NotUtf8Error";
  }
}

const strictDecoder = new TextDecoder("utf-8", { fatal: true });

/** A file's bytes as text. A leading byte order mark is dropped; bytes that aren't UTF-8 throw NotUtf8Error. */
export function decodeUtf8(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return strictDecoder.decode(b);
  } catch {
    const at = firstInvalidUtf8(b);
    let line = 1;
    for (let i = 0; i < Math.max(at, 0); i++) if (b[i] === 0x0a) line++;
    throw new NotUtf8Error(line);
  }
}

/** "Line 10 has an unresolved Git conflict (<<<<<<<) …", or null: what a merge left when both sides were kept. */
export function conflictMarker(text: string): string | null {
  // Lines end at LF, CRLF or CR only: JSON and YAML write U+2028 and U+2029 inside strings, and those aren't line breaks here.
  const m = /(?:^|[\n\r])(<{7}|={7}|>{7})(?=[ \t\r\n]|$)/.exec(text);
  if (!m) return null;
  const start = m.index + m[0].length - 7;
  const line = (text.slice(0, start).match(/\r\n|\r|\n/g)?.length ?? 0) + 1;
  return `Line ${line} has an unresolved Git conflict (${m[1]}). Keep the lines you want, remove the conflict markers and try again`;
}

/**
 * A file's text as the JSON and YAML readers start from it: without a leading byte order mark (Windows editors add
 * one), and refused, with the line, when a Git merge left its conflict markers in it.
 */
export function checkedSource(text: string): string {
  const source = text.replace(/^\uFEFF/, "");
  const conflict = conflictMarker(source);
  if (conflict) throw new ProjectFileError([conflict]);
  return source;
}

/** No project file needs more: Project › Lists › Item › Subitems › Subitem › Comments › Comment is 9 levels. */
export const MAX_DEPTH = 32;
/** A file nested deeper than MAX_DEPTH, said the same by both readers (JSON knows the line, YAML's parser doesn't say). */
export const tooDeepProblem = (line?: number): string => `${line ? `Line ${line}: the file` : "The file"} nests more than ${MAX_DEPTH} levels deep. A project file never needs that many`;

export interface JsonScan {
  /** Property names that appear twice in one object: where (a path into the data) and on which line the second one is */
  repeated: Array<{ line: number; path: Array<string | number>; name: string }>;
  /** Where the nesting first goes past MAX_DEPTH, if it does (the scan stops there) */
  tooDeep: { line: number } | null;
}

/**
 * One pass over text that JSON.parse already accepted: property names that repeat in an object (compared after
 * unescaping, so "due" and "due" are the same name) and nesting beyond MAX_DEPTH.
 */
export function scanJson(text: string): JsonScan {
  type Frame = { kind: "object"; path: Array<string | number>; names: Set<string>; expectName: boolean; name: string | null } | { kind: "array"; path: Array<string | number>; index: number };
  const stack: Frame[] = [];
  const out: JsonScan = { repeated: [], tooDeep: null };
  let line = 1;
  const childPath = (): Array<string | number> => {
    const top = stack.at(-1);
    if (!top) return [];
    return top.kind === "object" ? [...top.path, top.name ?? ""] : [...top.path, top.index];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "\n") line++;
    else if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      const top = stack.at(-1);
      if (top?.kind === "object" && top.expectName) {
        const name = JSON.parse(text.slice(i, j + 1)) as string;
        if (top.names.has(name)) out.repeated.push({ line, path: top.path, name });
        top.names.add(name);
        top.name = name;
        top.expectName = false;
      }
      i = j;
    } else if (ch === "{" || ch === "[") {
      const path = childPath();
      stack.push(ch === "{" ? { kind: "object", path, names: new Set(), expectName: true, name: null } : { kind: "array", path, index: 0 });
      // Deeper than any project file goes: refused anyway, so the scan stops (paths that deep would cost memory).
      if (stack.length > MAX_DEPTH) return { ...out, tooDeep: { line } };
    } else if (ch === "}" || ch === "]") stack.pop();
    else if (ch === ",") {
      const top = stack.at(-1);
      if (top?.kind === "object") top.expectName = true;
      else if (top) top.index++;
    }
  }
  return out;
}
