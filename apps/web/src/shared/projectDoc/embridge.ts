// Embridge Markdown ⇄ project document. Reading is tolerant (the spec's reader guidance); writing is
// canonical and deterministic, so an unchanged document always gives the same bytes and diffs stay
// line-sized. Deeper nesting than Items › Subitems is flattened into subitems, with a warning per item.
// An attachment below an Item is the Item's, with what its line says (`cover: true`, `caption: "…"`, …).
import { parseDateValue, toISO } from "../dates";
import type { ItemPriority } from "../enums";
import { isClosedStatus, statusForDone, type ItemStatus } from "../item-status";
import { canonicalFields, canonicalKey, documentExtras, repairDuplicateIds, splitList, splitPeople, unescapeTitle, type EmbridgeDocument, type EmbridgeItem } from "../embridge";
import { parseDeclared } from "../embridge/versions";
import { writeEmbridge, type WritableItem } from "../embridge/write";
import { byKey } from "./file";
import { checkCredit } from "./credit";
import { authorHandle, canonicalAttachment, cut, docItem, priorityOfWord, statusOfWord, tidyItem, type DocAttachment, type DocComment, type DocItem, type DocParse, type DocSubitem, type ProjectDoc } from "./model";

/** What an Embridge file calls a list that has no heading. */
export const UNNAMED_LIST = "List";

const PRIORITY_OUT: Record<ItemPriority, string> = { URGENT: "urgent", HIGH: "high", MEDIUM: "med", LOW: "low" };
const STATUS_OUT: Record<ItemStatus, string> = { NEW: "new", BACKLOG: "backlog", TODO: "todo", DOING: "doing", REVIEW: "review", DONE: "done", CANCELED: "canceled" };
/** Fields this codec turns into item properties; every other field rides along in `fields`. */
const MAPPED = new Set(["id", "key", "description", "status", "prio", "tags", "assignee", "on", "due"]);
/** Fields this codec turns into attachment properties; the others ride along in the attachment's `fields`. */
const ATTACHMENT_MAPPED = new Set(["cover", "caption", "type", "id", "description"]);

const isoOf = (v: string) => {
  const d = parseDateValue(v);
  return d && /\d{4}/.test(v) ? toISO(d) : null;
};

/**
 * An `on` or `due` value as the reader takes it: the date, and a due date's time ("2026-10-03 14:30", the spelling
 * Comment times use; ":00" seconds too), or null for a value todoi can't read as one. A date with something after it
 * that isn't a time todoi reads ("2026-10-03 25:00", "Oct 3 2026 2pm") isn't read as the date alone.
 */
function readDate(key: "on" | "due", raw: string): { iso: string; time: string | null } | null {
  const timed = key === "due" ? /^(\d{4}-\d{1,2}-\d{1,2})(?:\s+|T)([01]?\d|2[0-3]):([0-5]\d)(?::00)?$/.exec(raw.trim()) : null;
  const iso = timed ? isoOf(timed[1]!) : /^\d{4}-\d{1,2}-\d{1,2}[\sT]/.test(raw.trim()) || /\d:\d\d|\d\s*[ap]\.?m\b/i.test(raw) ? null : isoOf(raw);
  return iso ? { iso, time: timed ? `${timed[2]!.padStart(2, "0")}:${timed[3]}` : null } : null;
}

export interface FromEmbridgeOptions {
  /** Ids for items whose id repeats an earlier one (default: the spec's 7-character ids) */
  newId?: () => string;
}

/**
 * Parse Embridge Markdown (or an already-parsed tree) into a project document. Markdown that declares an older version
 * is read by that version's rules (embridge/versions.ts).
 */
export function fromEmbridge(source: string | EmbridgeDocument, opts: FromEmbridgeOptions = {}): DocParse {
  const declared = typeof source === "string" ? parseDeclared(source) : null;
  const tree = declared?.tree ?? (source as EmbridgeDocument);
  const lines = typeof source === "string" ? source.replace(/\r\n?/g, "\n").split("\n") : [];
  // A repeated id is reported once, by the repair below, which also says what it became.
  const warnings = tree.diagnostics.filter((d) => !/^duplicate item id/i.test(d.message)).map((d) => readable(d.line, d.message, lines[d.line - 1]));
  const repairs = repairDuplicateIds(tree, opts.newId);
  warnings.push(...repairs);

  /** A value todoi can't use stays in the item's fields, verbatim, and the reader hears why. */
  const keep = (target: DocItem, key: string, value: string, warning: string) => {
    target.fields[key] = value;
    warnings.push(warning);
  };
  const item = (src: EmbridgeItem, where: string, depth: number): DocItem => {
    const f = canonicalFields(src.fields);
    // A title the writer escaped so it stays a title (`\[Docs](x) fix: y`) comes back as it was. A file in an older
    // version had no such escape: a `\[` there is what someone typed.
    const title = src.title.trim();
    const out = docItem((declared?.version?.older ? title : unescapeTitle(title, depth)) || "Untitled");
    out.id = f.id ?? null;
    out.key = f.key?.trim() || null;
    out.description = src.description ?? f.description ?? null;
    // The same words as every reader (model.ts): one todoi doesn't know stays as written, with a warning.
    out.priority = f.prio ? priorityOfWord(f.prio) : null;
    if (f.prio && !out.priority) keep(out, "prio", f.prio, `“${out.title}”${where}: Todoi doesn't know the priority “${f.prio}”, so it's kept as a field`);
    const status = f.status ? statusOfWord(f.status) : null;
    if (f.status && !status) keep(out, "status", f.status, `“${out.title}”${where}: Todoi doesn't know the status “${f.status}”, so it's kept as a field`);
    // The checkbox decides done; an explicit status: field decides the rest (spec › List Sections), and a disagreement is said.
    out.done = src.completed ?? isClosedStatus(status);
    if (src.completed === false && isClosedStatus(status)) warnings.push(`“${out.title}”${where}: the box isn't ticked but the status is “${f.status}”, so Todoi follows the box: it's open`);
    if (src.completed === true && status && !isClosedStatus(status)) warnings.push(`“${out.title}”${where}: the box is ticked but the status is “${f.status}”, so Todoi follows the box: it's done`);
    out.status = statusForDone(out.done, status);
    out.labels = splitList(f.tags);
    out.assignees = splitPeople(f.assignee);
    for (const key of ["on", "due"] as const) {
      if (!f[key]) continue;
      const date = readDate(key, f[key]);
      if (date) out[key === "on" ? "start" : "due"] = date.iso;
      else keep(out, key, f[key], `“${out.title}”${where}: “${f[key]}” (${key}) isn't a date Todoi can read`);
      if (date?.time) out.dueTime = date.time;
    }
    if (out.start && out.due && out.start > out.due) {
      keep(out, "on", out.start, `“${out.title}”${where}: the start (${out.start}) is after the due date, so only the due date is used`);
      out.start = null;
    }
    out.comments = src.comments.map((c) => ({ author: c.author, at: c.timestamp, text: c.text, depth: c.replyDepth }));
    for (const [k, v] of Object.entries(f)) if (!MAPPED.has(k)) out.fields[k] = v;
    return out;
  };

  /** An attachment line as an attachment: its link, and what its fields say (spec › Attachments). */
  const attachment = (src: EmbridgeItem & { attachment: NonNullable<EmbridgeItem["attachment"]> }, owner: string): DocAttachment => {
    const f = canonicalFields(src.fields);
    const a = src.attachment;
    const out: DocAttachment = { label: a.label, url: a.destination, image: a.kind === "image" };
    const name = `“${cut(a.label || a.destination, 30)}”`;
    // Only true marks a cover, in any case; false, or no cover field, doesn't (the concerns register leaves the rest to apps).
    if (f.cover !== undefined) {
      if (/^true$/i.test(f.cover)) out.cover = true;
      else if (!/^false$/i.test(f.cover)) warnings.push(`“${owner}”: the attachment ${name} says cover: ${f.cover}. Only true makes it the cover`);
    }
    out.caption = f.caption;
    out.type = f.type;
    out.id = f.id;
    out.description = src.description ?? f.description;
    out.tooltip = a.linkTitle ?? undefined;
    const rest = Object.entries(f).filter(([k]) => !ATTACHMENT_MAPPED.has(k));
    if (rest.length) out.fields = Object.fromEntries(rest);
    if (src.comments.length) warnings.push(`“${owner}”: Todoi keeps Comments on Items, so the ${src.comments.length === 1 ? "Comment" : `${src.comments.length} Comments`} on the attachment ${name} ${src.comments.length === 1 ? "isn't" : "aren't"} kept`);
    return canonicalAttachment(out);
  };

  const doc: ProjectDoc = { title: tree.documentMetadata?.title?.trim() ?? "", uuid: tree.documentMetadata?.uuid ?? null, lists: [] };
  // The file's own metadata todoi doesn't read stays with the document, so writing it again keeps it (spec › Document Metadata).
  const extras = typeof source === "string" ? documentExtras(source) : [];
  if (extras.length) doc.extras = extras;
  for (const list of tree.lists) {
    if (list.title === null && !list.items.length) continue;
    const name = list.title?.trim() || UNNAMED_LIST;
    const items: DocItem[] = [];
    for (const top of list.items) {
      // An attachment line at the top has no Item to belong to: it is an Item, titled with its link.
      const parent = item(top, "", 0);
      // Subitems and anything deeper, in file order: attachments attach to the item above them; the rest become subitems.
      const visit = (children: readonly EmbridgeItem[], owner: DocItem | DocSubitem, depth: number) => {
        for (const child of children) {
          if (child.attachment) {
            owner.attachments.push(attachment(child as EmbridgeItem & { attachment: NonNullable<EmbridgeItem["attachment"]> }, owner.title));
            if (child.subitems.length) visit(child.subitems, owner, depth + 1);
            continue;
          }
          const { subitems: _drop, ...sub } = item(child, ` (under “${parent.title}”)`, depth);
          if (depth > 1) warnings.push(`“${sub.title}” was ${depth === 2 ? "a Subitem of a Subitem" : `nested ${depth} levels under an Item`}, so it's now a Subitem of “${parent.title}”. Todoi has two levels: Items and Subitems`);
          parent.subitems.push(sub);
          visit(child.subitems, sub, depth + 1);
        }
      };
      visit(top.subitems, parent, 1);
      items.push(parent);
    }
    doc.lists.push({ id: list.id ?? null, name, items });
  }
  // Once every Item has its subitems and attachments: what every reader does (tidyItem).
  const warn = (w: string) => void warnings.push(w);
  const tidy = <T extends DocSubitem>(it: T): T => checkCredit(tidyItem(it, warn), warn);
  doc.lists = doc.lists.map((l) => ({ ...l, items: l.items.map((it) => ({ ...tidy(it), subitems: it.subitems.map(tidy) })) }));
  return { doc, warnings };
}

/** A `*` or `+` bullet line: Embridge reads only `-` and `1.` as list items, so the reader leaves these out as free-form text. */
const OTHER_BULLET = /^(\s*)[*+](\s+\S.*)$/;

/** The lines (1-based) the reader leaves out that are `*` or `+` bullets, which Import can offer to keep as Items. */
export function plainBulletLines(source: string): number[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  return parseDeclared(source).tree.diagnostics.filter((d) => /non-conformant free-form text/.test(d.message) && OTHER_BULLET.test(lines[d.line - 1] ?? "")).map((d) => d.line);
}

/**
 * Import only, on request: the same Markdown with those bullets written as `-` items, so each becomes
 * an Item (a Subitem when indented under one).
 */
export function bulletsAsItems(source: string): string {
  const at = new Set(plainBulletLines(source));
  return source.replace(/\r\n?/g, "\n").split("\n").map((line, i) => (at.has(i + 1) ? line.replace(OTHER_BULLET, "$1-$2") : line)).join("\n");
}

function readable(line: number, message: string, text: string | undefined): string {
  const quoted = text?.trim() ? `, “${cut(text.trim(), 40)}”` : "";
  if (/non-conformant free-form text/.test(message)) return `Line ${line}${quoted}: left out because it isn't a field, description or comment. To keep it, put it in quotes ("…") or start it with >`;
  return `Line ${line}${quoted}: ${message.charAt(0).toUpperCase()}${message.slice(1)}`;
}

/** The field line's own part: what todoi knows of the Item. */
function ownFields(it: DocItem | DocSubitem): Record<string, string> {
  const fields: Record<string, string> = {};
  // The box says done; a Status word says the rest: an open Item's, or Canceled for a ticked one (a ticked box with
  // "status: doing" would contradict it, and "status: done" would only repeat it).
  const status = statusForDone(it.done, it.status);
  if (status && status !== "DONE") fields.status = STATUS_OUT[status];
  if (it.priority) fields.prio = PRIORITY_OUT[it.priority];
  if (it.labels.length) fields.tags = it.labels.join(", ");
  if (it.assignees.length) fields.assignee = it.assignees.map((a) => `@${a}`).join(", ");
  if (it.start) fields.on = it.start;
  if (it.due) fields.due = it.dueTime ? `${it.due} ${it.dueTime}` : it.due;
  if (it.id) fields.id = it.id;
  if (it.key) fields.key = it.key;
  return fields;
}

/**
 * Whether a custom field's name can be written on an Embridge field line and read back as itself: the spec's names
 * are letters, digits and hyphens, read without case and with aliases ("Ref" comes back as "ref", "duedate" as
 * "due"). A JSON or YAML file may name a field "story points" or "Sprint"; written here, the first
 * would break the line and the rest of it, the second would come back renamed.
 */
export const embridgeCanName = (name: string): boolean => /^[a-z][a-z0-9-]*$/.test(name) && canonicalKey(name) === name;

/** A field the reader takes back as itself whatever its name means: one it can name, and a value with something in it, no space at either end and no line break. */
const plainField = (name: string, value: string) => embridgeCanName(name) && !!value.trim() && value === value.trim() && !/[\r\n]/.test(value);

/**
 * Whether the reader takes a custom field back as itself, same name, same value, and not as an Item property: a name
 * it can name (`embridgeCanName`), a value with no line break, no space at either end and something in it, and for a
 * standard name (status, prio, on, due) a value todoi can't use, which the reader keeps as a field.
 * The other standard names (tags, assignee, description, id, key) are always the Item's own.
 */
function readsBackAsField(name: string, value: string): boolean {
  if (!plainField(name, value)) return false;
  if (name === "status") return statusOfWord(value) === null;
  if (name === "prio") return priorityOfWord(value) === null;
  if (name === "on" || name === "due") return readDate(name, value) === null;
  return !MAPPED.has(name);
}

/** Whether an attachment's own field is written after its link and read back as itself: like an Item's, and not one its properties take. */
function attachmentFieldReadsBack(name: string, value: string): boolean {
  return plainField(name, value) && !ATTACHMENT_MAPPED.has(name);
}

/** What an attachment's line says after its link: caption, cover, type and id, and its other fields that read back, by name (the writer puts them in the spec's order). */
function attachmentFields(a: DocAttachment): Record<string, string> {
  const out: Record<string, string> = Object.fromEntries(Object.entries(a.fields ?? {}).sort(([x], [y]) => byKey(x, y)).filter(([k, v]) => attachmentFieldReadsBack(k, v)));
  if (a.caption) out.caption = a.caption;
  if (a.cover) out.cover = "true";
  if (a.type) out.type = a.type;
  if (a.id) out.id = a.id;
  return out;
}

function toWritable(it: DocItem | DocSubitem): WritableItem {
  const fields = ownFields(it);
  // Kept fields never overwrite what todoi itself knows, and only one the file reads back as itself is written: in
  // the order the JSON writer uses (byKey), so a document gives the same line whatever order its fields were stored in.
  for (const [k, v] of Object.entries(it.fields).sort(([a], [b]) => byKey(a, b))) if (!Object.hasOwn(fields, k) && readsBackAsField(k, v)) fields[k] = v;
  const attachments: WritableItem[] = it.attachments.map((a) => ({
    title: "",
    completed: null,
    attachment: { kind: a.image ? "image" : "link", label: a.label, destination: a.url, linkTitle: a.tooltip ?? null },
    fields: attachmentFields(a),
    description: a.description ?? null,
  }));
  const subs = "subitems" in it ? it.subitems.map(toWritable) : [];
  return {
    title: it.title,
    completed: it.done,
    fields,
    description: it.description,
    // `@author` ends at a space, "[" or ":": an author a JSON or YAML file wrote ("Ann Lee") is written as a handle.
    comments: it.comments.map(writableComment),
    subitems: [...subs, ...attachments],
  };
}

const writableComment = (c: DocComment) => ({ replyDepth: c.depth, author: c.author && authorHandle(c.author), timestamp: c.at, text: c.text });

export interface ToEmbridgeOptions {
  /** ISO 8601 instant of this write (the `sync:` line); omitted when absent so output stays deterministic */
  sync?: string | null;
}

/** Write a project document as canonical Embridge Markdown. */
export function toEmbridge(doc: ProjectDoc, opts: ToEmbridgeOptions = {}): string {
  const advertised = doc.extras?.findLast(([k]) => k.toLowerCase() === "fields");
  return writeEmbridge({
    title: doc.title || null,
    sync: opts.sync ?? null,
    uuid: doc.uuid,
    fields: advertised ? splitList(advertised[1]) : null,
    extras: doc.extras,
    lists: doc.lists.map((l) => ({ title: l.name, id: l.id ?? undefined, items: l.items.map(toWritable) })),
  });
}
