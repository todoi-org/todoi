// The Embridge writer: round-trip-safe, canonical output (spec › Tooling export/rewrite normalization).
// Lists as `# ` headings, every item with a checkbox (attachments without), one metadata line in canonical
// field order with the description as `"…"` shorthand, comments after it, children indented to the
// parent's content column, and the document metadata block last. An attachment is its link or image with
// its fields after it on the same line (spec › Attachments › Output). Quoted values follow "quotes pair up":
// one the rule can't hold is written with typographic quotes instead (quotableText). Deterministic: the same
// document always gives the same bytes, and writing what was parsed from this writer's output changes nothing.
import { parseEmbridge } from "embridge";

import { EMBRIDGE_FORMAT, canonicalFields, escapeTitle, isAttachmentTitle, listTitleText, orderAttachmentFields, orderFields, quotableText, registryReads, titleNeedsEscape, typographicQuotes } from "./index";
import type { EmbridgeAttachment, EmbridgeComment, EmbridgeMarker } from "./types";

/** An attachment to write: the parse tree's, with the tooltip optional. */
export type WritableAttachment = Omit<EmbridgeAttachment, "linkTitle"> & { linkTitle?: string | null };

/** What the writer needs: the parse tree's shape, with everything optional that it can default. */
export interface WritableItem {
  title: string;
  completed: boolean | null;
  marker?: EmbridgeMarker;
  /** Written as an attachment line: the link or image, then its fields */
  attachment?: WritableAttachment | null;
  fields?: Readonly<Record<string, string>>;
  description?: string | null;
  comments?: readonly EmbridgeComment[];
  subitems?: readonly WritableItem[];
}
export interface WritableList {
  title: string | null;
  id?: string;
  items: readonly WritableItem[];
}
export interface WritableDocument {
  title?: string | null;
  sync?: string | null;
  uuid?: string | null;
  fields?: readonly string[] | null;
  /** Document metadata the writer has no field for, kept from the file (documentExtras): written after `fields:`, as they came */
  extras?: ReadonlyArray<readonly [string, string]> | null;
  lists: readonly WritableList[];
}

const quote = (v: string) => `"${quotableText(v)}"`;
/** A value folded onto one line, as the writer writes every one but a description. */
export const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ").trim();
/**
 * A value quoted when `needs` says so, decided on the text as written: once quotableText swapped quotes the rule
 * can't hold (`2"` → `2″`), what is left may go bare, as it reads back the next time (written twice, the same bytes).
 */
const valueText = (flat: string, needs: (s: string) => boolean) => {
  if (!needs(flat)) return flat;
  const text = quotableText(flat);
  return needs(text) ? `"${text}"` : text;
};
/** Only a description may span lines; a field value is folded onto one. Below an item, a value with no comma, quote or outer space goes bare. */
const fieldValue = (v: string) => valueText(oneLine(v), (s) => s === "" || /[,"]/.test(s) || /^\s|\s$/.test(s));
/** After a link, a bare value is one word: anything else is quoted, and so is one starting with `//` (spec › Attachments). */
const tailValue = (v: string) => valueText(oneLine(v), (s) => s === "" || /[\s,"]/.test(s) || s.startsWith("//"));

function markerText(marker: EmbridgeMarker | undefined): string {
  return marker?.type === "ordered" && Number.isInteger(marker.number) && marker.number >= 0 ? `${marker.number}. ` : "- ";
}

/** The item's description and fields as the writer puts them: the item's description wins over a `description:` field. */
function described(item: WritableItem): { description: string | null; fields: Record<string, string> } {
  const fields = canonicalFields(item.fields ?? {});
  const description = item.description ?? fields.description ?? null;
  delete fields.description;
  return { description: description === "" || description === null ? null : description.replace(/\r\n?/g, "\n"), fields };
}

function metadataLine(item: WritableItem): string | null {
  const { description, fields } = described(item);
  const rest = orderFields(fields).map(([k, v]) => `${k}: ${fieldValue(v)}`);
  const parts = description !== null ? [quote(description), ...rest] : rest;
  return parts.length ? parts.join(", ") : null;
}

/** Whether a link reads back as this very attachment, tooltip included. */
function readsBackAs(link: string, a: WritableAttachment): boolean {
  const back = parseEmbridge(`- ${link}`).lists[0]?.items[0]?.attachment;
  return !!back && back.kind === a.kind && back.label === a.label && back.destination === a.destination && back.linkTitle === (a.linkTitle ?? null);
}

/**
 * `![Label](path)`, `[Label](<path with spaces>)`, `[Label](path "Tooltip")`: brackets and backslashes escaped, a
 * destination with spaces, parentheses or angle brackets between `<…>`. A tooltip that would read as fields can't be
 * a tooltip; it is left out (it says what a field would).
 */
function attachmentLink(raw: WritableAttachment): string {
  const a: WritableAttachment = { kind: raw.kind, label: oneLine(raw.label), destination: oneLine(raw.destination), linkTitle: raw.linkTitle == null ? null : oneLine(raw.linkTitle) };
  const label = a.label.replace(/[\\[\]]/g, "\\$&");
  let path = a.destination.replace(/\\/g, "\\\\");
  if (/[\s()<>]/.test(path)) path = `<${path.replace(/>/g, "\\>")}>`;
  const link = (tooltip: string | null | undefined) => `${a.kind === "image" ? "!" : ""}[${label}](${path}${tooltip == null ? "" : ` "${tooltip.replace(/["\\]/g, "\\$&")}"`})`;
  const withTooltip = link(a.linkTitle);
  if (a.linkTitle == null || readsBackAs(withTooltip, a)) return withTooltip;
  return link(null);
}

/** The attachment line after its marker: the link, a one-line description as `, "…"` shorthand, then its fields. */
function attachmentLine(item: WritableItem & { attachment: WritableAttachment }): { line: string; below: string | null } {
  const { description, fields } = described(item);
  const tail = orderAttachmentFields(fields).map(([k, v]) => `${k}: ${tailValue(v)}`);
  const inline = description !== null && !description.includes("\n") ? description : null;
  const head = [attachmentLink(item.attachment), ...(inline !== null ? [quote(inline)] : [])].join(", ");
  return { line: tail.length ? `${head}${inline !== null ? ", " : " "}${tail.join(", ")}` : head, below: description !== null && inline === null ? quote(description) : null };
}

function commentLines(c: EmbridgeComment, indent: string): string[] {
  const marker = ">".repeat(Math.max(1, Math.floor(c.replyDepth) || 1));
  const prefix = c.author && c.timestamp ? `@${c.author} [${c.timestamp}]: ` : c.author ? `@${c.author}: ` : c.timestamp ? `[${c.timestamp}]: ` : "";
  return c.text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line, i) => `${indent}${marker} ${i === 0 ? prefix : ""}${line}`.trimEnd());
}

function writeItem(out: string[], item: WritableItem, indent: number, depth: number) {
  const pad = " ".repeat(indent);
  const marker = markerText(item.marker);
  if (item.attachment) {
    // An attachment has no checkbox (spec › Attachments): it is content, not a task.
    const { line, below } = attachmentLine(item as WritableItem & { attachment: WritableAttachment });
    out.push(`${pad}${marker}${line}`);
    if (below) out.push(`${pad}${below}`);
  } else {
    const title = oneLine(item.title);
    // A title the reader would take for an attachment (or warn about) is escaped; a plain link as an Item's title
    // stays as written, with a box only when ticked: a reader keeps the box, and adds none to an attachment.
    const escaped = titleNeedsEscape(title, depth);
    const linkOnly = !escaped && isAttachmentTitle(title);
    const checkbox = item.completed ? "[x] " : linkOnly ? "" : "[ ] ";
    out.push(`${pad}${marker}${checkbox}${escaped ? escapeTitle(title) : title}`);
    const meta = metadataLine(item);
    if (meta) out.push(`${pad}${meta}`);
  }
  for (const c of item.comments ?? []) out.push(...commentLines(c, pad));
  for (const sub of item.subitems ?? []) writeItem(out, sub, indent + marker.length, depth + 1);
}

/** What a document key the writer writes itself is called, whatever its case: an extra with one of these names isn't written again. */
const WRITTEN_KEYS = new Set(["title", "sync", "uuid", "lists", "fields", "syntax", "format", "embridge"]);

/** Kept metadata lines: a name a reader takes as a key, not one of the writer's own, on one line; the last of a repeated name. */
function extraLines(extras: WritableDocument["extras"]): string[] {
  const out = new Map<string, string>();
  for (const [key, value] of extras ?? []) {
    const lower = key.toLowerCase();
    if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(key) || WRITTEN_KEYS.has(lower)) continue;
    out.delete(lower);
    out.set(lower, `${key}: ${oneLine(value)}`.trimEnd());
  }
  return [...out.values()];
}

/** Serialize a document. List ids go to the `lists:` registry in the metadata block, not inline. */
export function writeEmbridge(doc: WritableDocument): string {
  const out: string[] = [];
  // A heading and its registry entry say the same title, with quotes in pairs (listTitleText).
  let titles = doc.lists.map((l) => (l.title === null ? null : listTitleText(oneLine(l.title) || "Untitled")));
  const entries = () => doc.lists.flatMap((l, i) => (l.id && titles[i] !== null ? [{ title: titles[i]!, id: l.id }] : []));
  // Titles that pair up alone can still run together on one line: then none keeps a straight quote.
  if (!registryReads(entries())) titles = titles.map((t) => (t === null ? null : typographicQuotes(t)));
  const registry = entries();
  for (const [i, list] of doc.lists.entries()) {
    if (out.length) out.push("");
    if (titles[i] !== null) out.push(`# ${titles[i]}`);
    for (const item of list.items) writeItem(out, item, 0, 0);
  }
  const meta = [
    doc.title && `title: ${oneLine(doc.title)}`,
    doc.sync && `sync: ${doc.sync}`,
    doc.uuid && `uuid: ${doc.uuid}`,
    registry.length && `lists: ${registry.map((e) => `"${e.title}" ${e.id}`).join(", ")}`,
    doc.fields?.length && `fields: ${doc.fields.join(", ")}`,
    ...extraLines(doc.extras),
    `format: ${EMBRIDGE_FORMAT}`,
  ].filter((x): x is string => !!x);
  if (out.length) out.push("");
  // A metadata line always starts with "key:", so it can never be the block's closing "-->" line.
  out.push("<!--", ...meta, "-->");
  return `${out.join("\n")}\n`;
}
