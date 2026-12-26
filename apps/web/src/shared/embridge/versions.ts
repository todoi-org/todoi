// The Embridge version a file declares, and reading a file by the rules of that version. A file declares it in
// its `format:` line (`format: Embridge v0.2.2, github.com/…`) or an inline tag (`<!-- embridge v0.2.0 -->`);
// one that declares none is read as the current version (spec › Versioning). v0.3.0 changed how two things
// read, so a file that declares an older version is read with the v0.2.2 reference parser: a quote doubled
// inside a quoted value is one quote (`"He said ""hi"""`), and a link with text after it is an Item's title
// (`[#412](url) fix: typo`), not an attachment with a field. todoi writes only the current version.
import { parseEmbridge as parseV022 } from "embridge-v0.2.2";

import { EMBRIDGE_VERSION, parseEmbridge } from "./index";
import type { EmbridgeDocument, EmbridgeDocumentV022, EmbridgeItem, EmbridgeItemV022 } from "./types";

/**
 * The Embridge version a format declaration names, as the reader gives it: "Embridge v0.2.2, github.com/…" (a `format:`
 * line, or `<!-- format: … -->`), "embridge v0.2.0" (the inline tag) or "embridge:0.2.2" (an `embridge:` line) → "0.2.2".
 * Null when it names none, or names another format's version.
 */
export function declaredVersion(format: string | null | undefined): string | null {
  const m = /^\s*embridge\s*:?\s*v?(\d+)\.(\d+)\.(\d+)(?![\d.])/i.exec(format ?? "");
  return m ? `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}` : null;
}

/** Semantic order of two "x.y.z" versions: negative when `a` is older. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** A file's declared version against the one todoi writes; null when the file declares none or the current one. */
export interface DeclaredVersion {
  /** "0.2.2" */
  declared: string;
  /** Older than the version todoi writes: read by v0.2.2's rules */
  older: boolean;
}
export function versionOf(tree: EmbridgeDocument): DeclaredVersion | null {
  const declared = declaredVersion(tree.documentMetadata?.format);
  const order = declared ? compareVersions(declared, EMBRIDGE_VERSION) : 0;
  return declared && order !== 0 ? { declared, older: order < 0 } : null;
}

/**
 * A v0.2.2 parse tree in v0.3.0's shape, by the rule todoi read v0.2.2 with: a subitem whose whole title is one link or
 * image is an attachment (an Item at the top stays an Item, whatever its title).
 */
function asCurrentTree(tree: EmbridgeDocumentV022): EmbridgeDocument {
  const item = (it: EmbridgeItemV022, depth: number): EmbridgeItem => ({ ...it, attachment: depth > 0 ? wholeLink(it.title) : null, subitems: it.subitems.map((sub) => item(sub, depth + 1)) });
  return { ...tree, lists: tree.lists.map((l) => ({ ...l, items: l.items.map((it) => item(it, 0)) })) };
}

/** `![Label](path)` or `[Label](path)` as a whole title, backslash escapes undone (todoi's v0.2.2 attachment rule); null for anything else. */
function wholeLink(title: string): EmbridgeItem["attachment"] {
  const m = /^(!?)\[((?:\\.|[^\]\\\n])*)\]\(((?:\\.|[^)\\\n])+)\)$/.exec(title.trim());
  const unescape = (s: string) => s.replace(/\\(.)/g, "$1");
  return m ? { kind: m[1] ? "image" : "link", label: unescape(m[2]!), destination: unescape(m[3]!), linkTitle: null } : null;
}

/** Parse a file by the rules of the version it declares: one older than v0.3.0 by v0.2.2's. */
export function parseDeclared(markdown: string): { tree: EmbridgeDocument; version: DeclaredVersion | null } {
  const tree = parseEmbridge(markdown);
  const version = versionOf(tree);
  return version?.older ? { tree: asCurrentTree(parseV022(markdown)), version } : { tree, version };
}
