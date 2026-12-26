// Embridge (https://github.com/embridge-foundation/embridge), the Markdown item-list format todoi reads
// and writes. Parsing is the reference parser's, so todoi reads exactly what the spec's conformance suite
// pins; this module adds what tooling needs on top of the parse tree: canonical field names and order,
// identity repair, the quoting rule writers must keep and the titles a reader would take for attachments.
// The writer is ./write.ts.
import { parseEmbridge as parseReference } from "embridge";

import type { EmbridgeDocument, EmbridgeItem, EmbridgeList } from "./types";

export type * from "./types";

export const EMBRIDGE_VERSION = "0.3.0";
export const EMBRIDGE_FORMAT = `Embridge v${EMBRIDGE_VERSION}, github.com/embridge-foundation/embridge`;

/** Parse Embridge Markdown (BOM, CRLF and CR tolerated). Never throws; problems land in `diagnostics`. */
export function parseEmbridge(markdown: string): EmbridgeDocument {
  return parseReference(markdown);
}

/** Canonical item field names → the aliases readers accept (spec › Standard Fields). */
export const FIELD_ALIASES: Readonly<Record<string, readonly string[]>> = {
  description: ["desc", "descr"],
  status: [],
  prio: ["priority"],
  tags: ["keywords"],
  assignee: ["owner", "assigned"],
  created: ["date", "createddate"],
  updated: ["modified", "mod"],
  on: ["ondate", "on-date", "scheduled"],
  due: ["duedate"],
  id: [],
};
/** The order writers emit standard fields in; custom fields follow in their own order. */
export const CANONICAL_FIELD_ORDER = Object.keys(FIELD_ALIASES);

const canonicalByAlias = new Map<string, string>(Object.entries(FIELD_ALIASES).flatMap(([key, aliases]) => [[key, key] as const, ...aliases.map((a) => [a, key] as const)]));

/** "Prio" → "prio", "duedate" → "due", "Ref" → "ref": standard keys fold their aliases, every key lowercases. */
export const canonicalKey = (key: string) => {
  const lower = key.toLowerCase();
  return canonicalByAlias.get(lower) ?? lower;
};

/**
 * Fields under canonical names, last value winning when a key and its alias both appear (the spec's
 * repeated-field rule). Empty values are dropped: `id:` with nothing after it identifies nothing.
 */
export function canonicalFields(fields: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    const k = canonicalKey(key);
    if (value.trim() === "") continue;
    delete out[k];
    out[k] = value.trim();
  }
  return out;
}

/** Fields by `rank` of their name, those of the same rank as they came. */
const ranked = (fields: Readonly<Record<string, string>>, rank: (k: string) => number): Array<[string, string]> =>
  Object.entries(fields).map((e, i) => ({ e, i })).sort((a, b) => rank(a.e[0]) - rank(b.e[0]) || a.i - b.i).map(({ e }) => e);

/** Standard fields first, in canonical order, then custom ones as they came. */
export function orderFields(fields: Readonly<Record<string, string>>): Array<[string, string]> {
  return ranked(fields, (k) => {
    const i = CANONICAL_FIELD_ORDER.indexOf(k);
    return i < 0 ? CANONICAL_FIELD_ORDER.length : i;
  });
}

/** `tags: "backend, api"` → ["backend", "api"]. */
export const splitList = (value: string | undefined) => (value ?? "").split(",").map((t) => t.trim()).filter(Boolean);

/** `assignee: "@alice, team-backend"` → ["alice", "team-backend"]. */
export const splitPeople = (value: string | undefined) => splitList(value).map((p) => p.replace(/^@/, ""));

/** The attachment fields (spec › Attachments), in the order writers put them after the link: before the standard fields. */
const ATTACHMENT_FIELDS = ["caption", "cover", "type"] as const;

/** Attachment fields first, then the standard ones in canonical order, custom ones as they came, and the id last (spec › Attachments › Output). */
export function orderAttachmentFields(fields: Readonly<Record<string, string>>): Array<[string, string]> {
  const order: readonly string[] = [...ATTACHMENT_FIELDS, ...CANONICAL_FIELD_ORDER.filter((k) => k !== "id")];
  return ranked(fields, (k) => (k === "id" ? order.length + 1 : order.includes(k) ? order.indexOf(k) : order.length));
}

// ── Quotes pair up (spec › Quoted values) ─────────────────────────────────────────────────────────────
// A quoted value ends at the first `"` with an even number of quotes since the opening one that is followed by the
// end of the line, or by a comma and then the end of the line or a `key:`. There is no escape: a value with an odd
// number of quotes, or one where a quote opening an inner pair stands right before `, key:`, can't be written.
const AFTER_QUOTE = /\s*(?:$|,\s*(?:$|[A-Za-z][A-Za-z0-9-]*\s*:))/y;

/** Whether `"value"` reads back as exactly `value`: the closing quote the reader finds is the last one (lines carry the count). */
export function quotedReadsBack(value: string): boolean {
  if (value.includes("\r")) return false;
  const lines = `"${value}"`.split("\n");
  let odd = false;
  for (const [n, line] of lines.entries()) {
    for (let i = line.indexOf('"', n ? 0 : 1); i >= 0; i = line.indexOf('"', i + 1)) {
      AFTER_QUOTE.lastIndex = i + 1;
      if (!odd && AFTER_QUOTE.test(line)) return n === lines.length - 1 && i === line.length - 1;
      odd = !odd;
    }
  }
  return false;
}

/**
 * Every straight double quote of a value as a typographic one: ″ after a digit (an inch mark), “ where a quote opens,
 * ” elsewhere. The way todoi writes a value the quoting rule can't hold (way 1 of the v0.3.0 proposal, "swap"): with no
 * straight quote left, it always reads back. Labels and the like that aren't quoted never need it.
 */
export const typographicQuotes = (value: string): string =>
  value.replace(/"/g, (_q, i: number) => {
    const before = value[i - 1];
    if (before !== undefined && /\d/.test(before)) return "″";
    return before === undefined || /[\s([{\u2014\u2013-]/.test(before) ? "“" : "”";
  });

/** A value as todoi writes it quoted: as typed when it reads back, else with its quotes swapped (typographicQuotes). */
export const quotableText = (value: string): string => (quotedReadsBack(value) ? value : typographicQuotes(value));

/** A list title as a heading and the `lists:` line can hold it: quotes in pairs (spec › List Sections), else swapped. */
export function listTitleText(title: string): string {
  const pairs = ((title.match(/"/g) ?? []).length & 1) === 0;
  return pairs && registryReads([{ title, id: "x" }]) ? title : typographicQuotes(title);
}

const REGISTRY_ENTRY = /\s*"((?:[^"]|"[^"]*")*?)"\s+([^\s,"]+)\s*(?:,(?=\s*")|$)/y;
/** Whether a `lists:` value written from these entries reads back as the same titles and ids (spec › List registry pair). */
export function registryReads(entries: ReadonlyArray<{ title: string; id: string }>): boolean {
  const value = entries.map((e) => `"${e.title}" ${e.id}`).join(", ");
  const re = new RegExp(REGISTRY_ENTRY.source, "y");
  let n = 0;
  while (re.lastIndex < value.length) {
    const m = re.exec(value);
    if (!m || m[1] !== entries[n]?.title || m[2] !== entries[n]?.id) return false;
    n++;
  }
  return n === entries.length;
}

// ── Titles the reader takes for attachments ───────────────────────────────────────────────────────────
// An item whose whole title is one Markdown link or image is an attachment, at any depth; text after the link that
// reads as fields becomes its fields. An Item todoi writes must come back as the same Item, so a title the reader
// would take otherwise is written with its first bracket escaped (`\[`), which Markdown shows as written.

/** How the reader takes `- [ ] <title>`: the item, and whether it said nothing about it. */
function readTitle(title: string): { item: EmbridgeItem | undefined; clean: boolean } {
  const doc = parseReference(`- [ ] ${title}`);
  return { item: doc.lists[0]?.items[0], clean: !doc.diagnostics.length };
}

/** Whether an Item title is one Markdown link or image, alone: what a reader takes for an attachment. */
export function isAttachmentTitle(title: string): boolean {
  return /^!?\[/.test(title) && !!readTitle(title).item?.attachment;
}

/**
 * Whether an Item or Subitem titled so, written as it is at `depth` (0 = an Item), would come back as something else:
 * at any depth a link with fields after it, or one the reader warns about; below an Item, any attachment title, since
 * an attachment there belongs to the Item above. A plain link as an Item's title stays: the reader keeps it an Item.
 */
export function titleNeedsEscape(title: string, depth: number): boolean {
  if (!/^!?\[/.test(title)) return false;
  const { item, clean } = readTitle(title);
  if (!item?.attachment) return !clean;
  return depth > 0 || !clean || item.title !== title || Object.keys(item.fields).length > 0 || item.description !== null;
}

/** `[Docs](x) fix: y` → `\[Docs](x) fix: y`. */
export const escapeTitle = (title: string): string => title.replace(/^(!?)\[/, "$1\\[");

/** The writer's escape undone, and only what the writer would have escaped: a title someone wrote as `\[…` otherwise stays. */
export function unescapeTitle(title: string, depth: number): string {
  const m = /^(!?)\\\[/.exec(title);
  if (!m) return title;
  const plain = `${m[1]}[${title.slice(m[0].length)}`;
  return titleNeedsEscape(plain, depth) ? plain : title;
}

// ── Identity ──────────────────────────────────────────────────────────────────────────────────────────
const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** A fresh 7-character lowercase id, the spec's recommended default. */
export function newEmbridgeId(random: () => number = Math.random): string {
  let id = "";
  for (let i = 0; i < 7; i++) id += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)];
  return id;
}

/** Depth-first, in file order: every item and subitem with the list it sits in and its depth (0 = top level). */
export function* walkItems(lists: readonly EmbridgeList[]): Generator<{ item: EmbridgeItem; list: EmbridgeList; depth: number; parent: EmbridgeItem | null }> {
  function* walk(items: readonly EmbridgeItem[], list: EmbridgeList, depth: number, parent: EmbridgeItem | null): Generator<{ item: EmbridgeItem; list: EmbridgeList; depth: number; parent: EmbridgeItem | null }> {
    for (const item of items) {
      yield { item, list, depth, parent };
      yield* walk(item.subitems, list, depth + 1, parent ?? item);
    }
  }
  for (const list of lists) yield* walk(list.items, list, 0, null);
}

/**
 * Item ids must be unique before they're used for matching (spec › id conformance). Keeps the first
 * occurrence, gives later duplicates a fresh id and returns one message per repair. Mutates `doc`.
 */
export function repairDuplicateIds(doc: EmbridgeDocument, newId: () => string = newEmbridgeId): string[] {
  const seen = new Set<string>();
  const messages: string[] = [];
  for (const { item } of walkItems(doc.lists)) {
    const key = Object.keys(item.fields).find((k) => k.toLowerCase() === "id" && item.fields[k]!.trim());
    if (!key) continue;
    const id = item.fields[key]!.trim();
    if (!seen.has(id)) {
      seen.add(id);
      continue;
    }
    let fresh = newId();
    while (seen.has(fresh)) fresh = newId();
    seen.add(fresh);
    for (const k of Object.keys(item.fields)) if (k.toLowerCase() === "id") delete item.fields[k];
    item.fields.id = fresh;
    messages.push(`“${item.title}” shared the id “${id}” with an earlier item, so it now has “${fresh}”`);
  }
  return messages;
}

/** Document metadata keys the reference parser reads (document-metadata.js); a block with none of them isn't metadata. */
const DOCUMENT_KEYS = new Set(["title", "sync", "uuid", "lists", "fields", "syntax", "format", "embridge"]);
/** What a document's metadata says besides what todoi reads: `fields:` and keys no reader knows, in the file's order. */
export type DocumentExtras = Array<[key: string, value: string]>;

/**
 * The document metadata lines todoi has no use for, from the block the reference parser reads its metadata from: the
 * last full block among the comments at either end of the file. The spec keeps them: "unknown document fields are
 * ignored semantically but preserved on edit". So is `fields:` (it advertises custom keys), listed first. A key keeps its spelling;
 * written twice, the last value wins (as for item fields) in the later place. An inline format tag (`<!-- Embridge
 * v0.3.0 -->`) holds none. Not kept: what todoi writes itself (title, uuid, lists, format), `sync:` (another tool's
 * timestamp, stale once todoi writes the file) and `syntax:` (todoi writes marker mode); nor a line that isn't `key: value`.
 */
export function documentExtras(markdown: string): DocumentExtras {
  const lines = markdown.replace(/^﻿/, "").split(/\r?\n/);
  const blocks = new Map<number, string[]>();
  /** The standalone comment starting (or ending) at line i, as its start line and content lines. */
  const at = (i: number, step: 1 | -1): { start: number; end: number; content: string[] } | null => {
    const single = /^\s*<!--([\s\S]*?)-->\s*$/.exec(lines[i]!);
    if (single) return { start: i, end: i, content: [single[1]!] };
    const open = (n: number) => /^\s*<!--\s*$/.test(lines[n]!), close = (n: number) => lines[n]!.trim() === "-->";
    if (step === 1 ? !open(i) : !close(i)) return null;
    // Down, the first "-->" line closes it; up, the first "<!--" line opens it.
    for (let n = i + step; n >= 0 && n < lines.length; n += step) {
      if (step === 1 ? close(n) : open(n)) return step === 1 ? { start: i, end: n, content: lines.slice(i + 1, n) } : { start: n, end: i, content: lines.slice(n + 1, i) };
    }
    return null;
  };
  for (const step of [1, -1] as const) {
    for (let i = step === 1 ? 0 : lines.length - 1; i >= 0 && i < lines.length; i += step) {
      if (!lines[i]!.trim()) continue;
      const c = at(i, step);
      if (!c) break;
      blocks.set(c.start, c.content);
      i = step === 1 ? c.end : c.start;
    }
  }
  let picked: DocumentExtras | null = null;
  for (const [, content] of [...blocks].sort(([a], [b]) => a - b)) {
    const text = content.join("\n").trim();
    // An inline format tag is a format declaration, not a block (the parser's isInlineFormatTag).
    if (!text || /^embridge\s+v\d+\.\d+\.\d+(?:,\s*.+)?$/i.test(text) || /^format\s*:\s*.+$/i.test(text)) continue;
    const pairs = content.flatMap((l) => {
      const m = /^([A-Za-z][A-Za-z0-9-]*)\s*:\s*(.*)$/.exec(l.trim());
      return m ? [[m[1]!, m[2]!.trim()] as [string, string]] : [];
    });
    if (!pairs.some(([k]) => DOCUMENT_KEYS.has(k.toLowerCase()))) continue;
    const kept = new Map<string, [string, string]>();
    for (const [k, v] of pairs) {
      const lower = k.toLowerCase();
      if (DOCUMENT_KEYS.has(lower) && lower !== "fields") continue;
      kept.delete(lower);
      kept.set(lower, [k, v]);
    }
    // `fields:` first, where writers put it, so the file a writer made reads back as the same list.
    picked = [...kept.values()].sort(([a], [b]) => Number(b.toLowerCase() === "fields") - Number(a.toLowerCase() === "fields"));
  }
  return picked ?? [];
}
