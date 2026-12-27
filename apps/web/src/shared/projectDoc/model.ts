// The project document: one project as a file sees it, in every format todoi reads and writes (Embridge
// Markdown, JSON, YAML). Import and export both convert through this one model, so a format is
// only a codec (`parse` text → document, `serialize` document → text) and merging never touches text.
// Hierarchy: Project › Lists › Items › Subitems, no deeper (DESIGN.md › Storage & sync).
import { z } from "zod";

import { ITEM_PRIORITIES, type ItemPriority } from "../enums";
import { ITEM_STATUSES, readTitle, type ItemStatus } from "../item-status";
import { isRealISODate } from "../dates";
import { LIMITS } from "../limits";
import { AI_PARTS, aiFits, CREATOR_NAME } from "../creator";

const isoDate = z.string().refine(isRealISODate, "Use a real date written as YYYY-MM-DD");
/** A time of day, 24-hour: "09:05", "23:59" (the app's own due time, shared/items.ts timeSchema). */
export const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

export const docCommentSchema = z.object({
  /** Who wrote it, as the file names them (no "@") */
  author: z.string().nullable(),
  /** When, in UTC: "2026-09-20 14:30", or a day for a Comment that came with only a day; any other text is kept as written */
  at: z.string().nullable(),
  text: z.string(),
  /** 1 = a comment, 2 = a reply to the comment above, … */
  depth: z.number().int().min(1),
});

export const docAttachmentSchema = z.object({
  label: z.string(),
  url: z.string().min(1),
  /** Written as an image (`![…](…)`) */
  image: z.boolean(),
  // What a file says about an attachment besides its link (Embridge v0.3.0 attachment fields, and a project file's). Each
  // is absent when it says nothing: canonicalAttachment gives the one form documents compare in.
  /** Its Item's cover (Embridge `cover: true`): the first marked one is the cover */
  cover: z.boolean().optional(),
  /** Short text to show with it (Embridge `caption`) */
  caption: z.string().optional(),
  /** A hint at what it is: image, video, audio, file, link, a MIME type or another word (Embridge `type`) */
  type: z.string().optional(),
  /** Its id in the file, if the file gives one: kept, never needed (todoi tells attachments apart by address) */
  id: z.string().optional(),
  /** Longer notes about it */
  description: z.string().optional(),
  /** The link's tooltip (Embridge `[Manual](manual.pdf "Service guide")`) */
  tooltip: z.string().optional(),
  /** Its other fields, kept verbatim */
  fields: z.record(z.string(), z.string()).optional(),
});

/** Who made an Item, in detail, as a project file's `creator` gives it (./credit.ts); the same credit in words is in its fields. */
export const docCreatorSchema = z.object({
  /** The person, by name. Absent when an agent worked alone */
  person: z.string().optional(),
  /** The agent, by name: "Scout", or with who answers for it. A file's short form stays as the file wrote it */
  agent: z.union([z.string(), z.object({ name: z.string(), for: z.string().optional() })]).optional(),
  /** The AI, in the parts that are known */
  ai: z.object({ provider: z.string().optional(), model: z.string().optional(), version: z.string().optional() }).optional(),
});

const itemShape = {
  /** Stable id inside the file; null until the item is first written by a tool */
  id: z.string().min(1).nullable(),
  /** The Item's key as todoi shows it ("WEB-12"): todoi writes it, and reading a file never changes it */
  key: z.string().nullable(),
  title: z.string().min(1),
  done: z.boolean(),
  status: z.enum(ITEM_STATUSES).nullable(),
  priority: z.enum(ITEM_PRIORITIES).nullable(),
  start: isoDate.nullable(),
  due: isoDate.nullable(),
  /** "14:30": the wall-clock time the Item is due on its due day, 24-hour, no zone; only with `due` */
  dueTime: z.string().regex(TIME_OF_DAY).nullable(),
  labels: z.array(z.string()),
  /** Names or handles, as the file writes them (no "@") */
  assignees: z.array(z.string()),
  description: z.string().nullable(),
  comments: z.array(docCommentSchema),
  attachments: z.array(docAttachmentSchema),
  /** Fields todoi has no place for, kept verbatim so a round trip doesn't drop them. `author` and `author-agent` are the Item's credit in words */
  fields: z.record(z.string(), z.string()),
  /** The credit's details; absent when its words are all there is */
  creator: docCreatorSchema.optional(),
};

export const docSubitemSchema = z.object(itemShape);
export const docItemSchema = z.object({ ...itemShape, subitems: z.array(docSubitemSchema) });
export const docListSchema = z.object({
  id: z.string().min(1).nullable(),
  name: z.string().min(1),
  items: z.array(docItemSchema),
});
/** What a file holds: the whole Project, or a selection of it (a view or an Item) that says nothing of what it leaves out. */
export const FILE_SCOPES = ["project", "selection"] as const;
export type FileScope = (typeof FILE_SCOPES)[number];
export const projectDocSchema = z.object({
  title: z.string(),
  /** The document's identity across copies (Embridge `uuid:`) */
  uuid: z.string().nullable(),
  /** What it holds: null when a file doesn't say, as Embridge files and older ones don't */
  scope: z.enum(FILE_SCOPES).nullable().optional(),
  /** The address a file named for its schema (`$schema`), kept when todoi writes that file again; absent, todoi names its own */
  schema: z.string().optional(),
  /**
   * What the file says about itself that todoi has no use for, kept so writing the file again doesn't drop it: an
   * Embridge file's own document metadata (`fields:`, keys no reader knows), in its order. Absent when there is none.
   */
  extras: z.array(z.tuple([z.string(), z.string()])).optional(),
  lists: z.array(docListSchema),
});

export type DocComment = z.infer<typeof docCommentSchema>;
export type DocAttachment = z.infer<typeof docAttachmentSchema>;
export type DocCreator = z.infer<typeof docCreatorSchema>;
export type DocSubitem = z.infer<typeof docSubitemSchema>;
export type DocItem = z.infer<typeof docItemSchema>;
export type ProjectDoc = z.infer<typeof projectDocSchema>;

/** What an attachment can say besides its link, in the order files write them. */
export const ATTACHMENT_TEXTS = ["caption", "type", "id", "description", "tooltip"] as const;

/**
 * An attachment in its one form: `cover` only when true, texts only when they say something, `fields` only when there
 * are some.
 */
export function canonicalAttachment(a: DocAttachment): DocAttachment {
  const out: DocAttachment = { label: a.label, url: a.url, image: a.image };
  if (a.cover) out.cover = true;
  for (const k of ATTACHMENT_TEXTS) if (typeof a[k] === "string" && a[k] !== "") out[k] = a[k];
  if (a.fields && Object.keys(a.fields).length) out.fields = { ...a.fields };
  return out;
}

/** What an attachment says besides its name, place and kind: what todoi keeps with a file it holds (attachments.sync_extra). */
export type DocAttachmentExtra = Omit<DocAttachment, "label" | "url" | "image">;

/** A blank item with only a title: the starting point for codecs and tests. */
export const docSubitem = (title: string, over: Partial<DocSubitem> = {}): DocSubitem => ({
  id: null,
  key: null,
  title,
  done: false,
  status: null,
  priority: null,
  start: null,
  due: null,
  dueTime: null,
  labels: [],
  assignees: [],
  description: null,
  comments: [],
  attachments: [],
  fields: {},
  ...over,
});
export const docItem = (title: string, over: Partial<DocItem> = {}): DocItem => ({ ...docSubitem(title), subitems: [], ...over });

/** Every Item and Subitem of a document, in file order: each Item followed by its Subitems. */
export const docEntries = (doc: Pick<ProjectDoc, "lists">): Array<DocItem | DocSubitem> => doc.lists.flatMap((l) => l.items.flatMap((it) => [it, ...it.subitems]));

/**
 * A Comment's time as the document keeps it: "2026-09-20 14:30" (UTC, to the minute) or a day. Read from Embridge's
 * "2026-09-20 14:30" (UTC by definition), from an RFC 3339 moment, "T" or a space between day and time
 * ("2026-09-20T14:30:00Z", "…T16:30:45+02:00", "2026-09-20 14:30:00Z", a leap second too: the minute it falls in, in
 * UTC), or a day; null for anything else, which a reader keeps as written and warns about. A "T" time without Z or an
 * offset says no zone, so it is anything else too; so is a moment that lands past the year 9999.
 */
export function commentTime(v: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:([T ])([01]\d|2[0-3]):([0-5]\d)(?::(?:[0-5]\d|60)(?:\.\d+)?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/i.exec(v.trim());
  if (!m || !isRealISODate(m[1]!)) return null;
  const [, day, sep, hh, mm, zone] = m;
  if (!hh) return day!;
  if (sep!.toUpperCase() === "T" && !zone) return null;
  // Seconds don't matter: the minute is what's kept.
  const ms = Date.parse(`${day}T${hh}:${mm}:00${(zone ?? "Z").toUpperCase()}`);
  const iso = Number.isNaN(ms) ? "" : new Date(ms).toISOString();
  return /^\d{4}-/.test(iso) ? iso.slice(0, 16).replace("T", " ") : null;
}

/** A moment as the JSON file writes it: "2026-09-20 14:30" → "2026-09-20T14:30:00Z"; a day or other text as it is. */
export const commentTimeForJson = (at: string): string => (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(at) ? `${at.replace(" ", "T")}:00Z` : at);

/**
 * How todoi writes a Comment's author in a file: as a handle, the same in every format. Embridge writes `@author`,
 * which ends at a space, "[" or ":", so those become "-": "Ann Lee" is "Ann-Lee". A name with nothing left ("[:", " : ")
 * is no author. JSON and YAML keep a file's own author as written; Embridge writes it as a handle too.
 */
export const authorHandle = (name: string): string | null => name.trim().replace(/[\s[:]+/g, "-").replace(/^-+|-+$/g, "") || null;

/** When a Comment was written, as todoi writes it in a file: to the minute, in UTC. */
export const commentTimeOf = (d: Date): string => d.toISOString().slice(0, 16).replace("T", " ");

/** Comments in thread order: each one followed by all of its replies, siblings in the order given. */
function threadOrder<T>(nodes: ReadonlyArray<{ id: string; parent: string | null; value: T }>): Array<{ value: T; depth: number }> {
  const known = new Set(nodes.map((n) => n.id));
  const children = new Map<string | null, Array<(typeof nodes)[number]>>();
  for (const n of nodes) {
    const p = n.parent && known.has(n.parent) ? n.parent : null;
    children.set(p, [...(children.get(p) ?? []), n]);
  }
  const out: Array<{ value: T; depth: number }> = [];
  const walk = (parent: string | null, depth: number) => {
    for (const n of children.get(parent) ?? []) {
      out.push({ value: n.value, depth });
      walk(n.id, depth + 1);
    }
  };
  walk(null, 1);
  return out;
}

/**
 * Stored Comments (oldest first, replies naming the Comment they answer) as a file writes them: each one followed by
 * its replies, with its depth. `toDoc` says who, when and what; the row comes along for whoever stores them back.
 */
export function storedComments<R extends { id: string; replyToId: string | null }>(rows: readonly R[], toDoc: (r: R) => Omit<DocComment, "depth">): Array<{ row: R; comment: DocComment }> {
  return threadOrder(rows.map((r) => ({ id: r.id, parent: r.replyToId, value: r }))).map(({ value, depth }) => ({ row: value, comment: { ...toDoc(value), depth } }));
}

/**
 * An address as a browser reads it: tabs and line breaks anywhere are dropped, and spaces and control characters at
 * either end (the WHATWG URL parser does both), so "java\tscript:" is seen for the "javascript:" it is.
 */
// oxlint-disable-next-line no-control-regex -- control characters are what this drops
export const addressText = (url: string): string => url.replace(/[\t\n\r]/g, "").replace(/^[\u0000-\u0020\u00a0\ufeff]+|[\u0000-\u0020\u00a0\ufeff]+$/g, "");

/** A path relative to the file: no scheme, and not a site-absolute or protocol-relative address, a query or an anchor. */
function isRelativeAddress(url: string): boolean {
  const u = addressText(url);
  return !!u && !/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^[/\\?#]/.test(u);
}

/**
 * Whether todoi treats an attachment's address as a link (after the Embridge attachment proposal's
 * destination rule): an http(s) address, or a relative path to a file beside the data file. Anything else
 * (javascript:, data:, file:, mailto:, a site-absolute or protocol-relative address) is kept as written and shown as
 * text, never opened.
 */
export const isAttachmentLink = (url: string): boolean => /^https?:\/\/[^\s/?#\\]/i.test(addressText(url)) || isRelativeAddress(url);

/**
 * What every reader does to an Item's Comments, Labels and attachments, warning as it goes: a reply depth
 * that skips a level is lowered to fit, a Comment time todoi can't read is kept as written, a Label that is there twice
 * (compared without case, composed and decomposed forms alike) counts once, and an attachment address that isn't a
 * link is said to be text.
 */
export function tidyItem<T extends DocSubitem>(it: T, warn: (w: string) => void): T {
  let prev = 0;
  const comments = it.comments.map((c) => {
    const depth = Math.min(c.depth, prev + 1);
    const quoted = `“${cut(c.text, 30)}”`;
    if (depth < c.depth) warn(depth === 1 ? `“${it.title}”: the reply ${quoted} has no Comment above it to answer, so it's a Comment of its own` : `“${it.title}”: the reply ${quoted} skipped a level, so it answers the Comment just above it`);
    prev = depth;
    const at = c.at === null ? null : (commentTime(c.at) ?? c.at);
    if (c.at !== null && !commentTime(c.at)) warn(`“${it.title}”: the Comment time “${c.at}” isn't a date Todoi reads (2026-09-20 14:30), so it's kept as written`);
    return { ...c, depth, at };
  });
  const seen = new Set<string>();
  const labels = it.labels.filter((l) => {
    const k = l.normalize("NFC").toLowerCase();
    if (!seen.has(k)) return seen.add(k), true;
    warn(`“${it.title}”: the Label “${l}” is there twice, so it counts once`);
    return false;
  });
  for (const a of it.attachments)
    if (!isAttachmentLink(a.url)) warn(`“${it.title}”: the attachment ${a.label ? `“${cut(a.label, 30)}” ` : ""}points at “${cut(a.url, 40)}”, which isn't a web link or a file path, so it's kept as text and never opened`);
  return { ...it, comments, labels };
}

const PRIORITY_IN: Readonly<Record<string, ItemPriority>> = { urgent: "URGENT", critical: "URGENT", high: "HIGH", "1": "HIGH", med: "MEDIUM", medium: "MEDIUM", "2": "MEDIUM", low: "LOW", "3": "LOW" };
/** A priority word as every reader reads it ("high", "med", "critical", "1"), or null for one todoi doesn't know. */
export function priorityOfWord(word: string): ItemPriority | null {
  const key = word.trim().toLowerCase();
  return Object.hasOwn(PRIORITY_IN, key) ? PRIORITY_IN[key]! : null;
}
/**
 * A Status word as every reader reads it: one of the five or a way of saying it ("in progress", "ongoing", "completed"), or null.
 * One they only come close to ("blocked", "in review") is null too: a List may take the closest Status from such a
 * name, an Item's own Status may not.
 */
export function statusOfWord(word: string): ItemStatus | null {
  const read = readTitle(word);
  return read && (!read.kind || read.kind === "ongoing") ? read.role : null;
}

/** Custom field names that would change an object's behaviour in JavaScript instead of naming a value. */
export const RESERVED_FIELD_NAMES: readonly string[] = ["__proto__", "constructor", "prototype"];
/** A List's or Item's id in a file: up to 64 characters, no spaces or commas (Embridge lists values with commas). */
export const MAX_ID_LENGTH = 64;
/** A web address in a file (the schema address): the length browsers and servers reliably accept. */
export const MAX_ADDRESS_LENGTH = 2000;

/** A text's length as the app's own checks count it (zod's max counts code points): an emoji is one character. */
export function charCount(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++, n++) if (s.charCodeAt(i) >= 0xd800 && s.charCodeAt(i) <= 0xdbff && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) i++;
  return n;
}

/** The start of a text to quote in a message: at most n characters, never half of one, with "…" when cut. */
export function cut(s: string, n: number): string {
  const chars = Array.from(s.length > n * 2 + 2 ? s.slice(0, n * 2 + 2) : s);
  return chars.length > n ? `${chars.slice(0, n).join("")}…` : s;
}

/** Why a text can't be stored as it is: a NUL (PostgreSQL text can't hold one), half a surrogate pair, or a noncharacter. */
export function textProblem(s: string): string | null {
  if (s.includes("\u0000")) return "contains a NUL character (\\u0000)";
  // An unpaired surrogate: what a broken \ud800 escape or a cut emoji leaves.
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s)) return "contains half of a character (an unpaired surrogate)";
  const non = /[﷐-﷯￾￿]|[\uD83F\uD87F\uD8BF\uD8FF\uD93F\uD97F\uD9BF\uD9FF\uDA3F\uDA7F\uDABF\uDAFF\uDB3F\uDB7F\uDBBF\uDBFF][\uDFFE\uDFFF]/.exec(s);
  if (non) return `contains a Unicode noncharacter (U+${non[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")})`;
  return null;
}

/**
 * Text quoted from a file, safe to show and to store: a NUL (which PostgreSQL text and jsonb can't hold) and half a
 * surrogate pair are written as their escapes. For messages and warnings, never for the document itself.
 */
// oxlint-disable-next-line no-control-regex -- the NUL is what this finds
export const printable = (s: string): string => s.replace(/\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/**
 * Everything in a document the app itself would refuse: text past the app's limits (shared/limits.ts), empty titles
 * and names, ids too long or with spaces, reserved custom field names, characters that aren't text. Every codec's
 * document is checked, so the limits hold for Embridge, JSON and YAML files alike.
 * `place` "path" names places as a JSON or YAML file has them (lists[0].items[1]); "title" by List and Item names.
 */
export function docProblems(doc: ProjectDoc, place: "path" | "title" = "title"): string[] {
  const out: string[] = [];
  const say = (where: { path: string; title: string }, what: string) => out.push(place === "path" ? `${where.path}: ${what}` : `${where.title}: ${what}`);
  const chars = (where: { path: string; title: string }, s: string | null | undefined) => {
    const p = s ? textProblem(s) : null;
    if (p) say(where, p);
  };
  const length = (where: { path: string; title: string }, s: string, max: number, what: string) => {
    const n = s.length > max ? charCount(s) : 0;
    if (n > max) say(where, `${what} is ${n.toLocaleString("en")} characters long; the most is ${max.toLocaleString("en")}`);
  };
  const id = (where: { path: string; title: string }, value: string | null) => {
    if (value === null) return;
    const n = charCount(value);
    if (n > MAX_ID_LENGTH) say(where, `the id “${cut(value, MAX_ID_LENGTH)}” is ${n} characters long; the most is ${MAX_ID_LENGTH}`);
    else if (/[\s,]/.test(value)) say(where, `the id “${printable(value)}” has ${/,/.test(value) ? "a comma" : / /.test(value) ? "a space" : /\t/.test(value) ? "a tab" : /[\n\r]/.test(value) ? "a line break" : "a space-like character"} in it; an id has no spaces or commas`);
  };
  const top = { path: "title", title: "The Project's title" };
  length(top, doc.title, LIMITS.name, "it");
  chars(top, doc.title);
  chars({ path: "uuid", title: "The Project's uuid" }, doc.uuid);
  if (doc.schema !== undefined) {
    const where = { path: "$schema", title: "The schema address" };
    length(where, doc.schema, MAX_ADDRESS_LENGTH, "it");
    chars(where, doc.schema);
  }
  const item = (it: DocSubitem, path: string, list: string) => {
    const name = it.title.trim() ? `“${cut(it.title, 40)}”` : "An Item without a title";
    const at = (prop: string) => ({ path: `${path}.${prop}${it.title.trim() ? ` ${name}` : ""}`, title: `${name} in ${list}` });
    if (!it.title.trim()) say(at("title"), "the title is empty");
    length(at("title"), it.title.trim(), LIMITS.title, "the title");
    chars(at("title"), it.title);
    id(at("id"), it.id);
    chars(at("id"), it.id);
    if (it.key !== null) {
      length(at("key"), it.key, MAX_ID_LENGTH, "the key");
      chars(at("key"), it.key);
    }
    if (it.description !== null) {
      length(at("description"), it.description, LIMITS.description, "the description");
      chars(at("description"), it.description);
    }
    if (it.labels.length > LIMITS.labelsPerItem) say(at("labels"), `has ${it.labels.length} Labels; the most is ${LIMITS.labelsPerItem}`);
    for (const l of it.labels) {
      if (!l.trim()) say(at("labels"), "a Label has no name");
      length(at("labels"), l.trim(), LIMITS.label, `the Label “${cut(l, 20)}”`);
      chars(at("labels"), l);
    }
    for (const a of it.assignees) {
      const p = textProblem(a);
      if (p) say(at("assignees"), `the assignee “${printable(cut(a, 20))}” ${p}`);
    }
    const by = it.creator;
    const said: Array<[string, string | undefined]> = by ? [["person", by.person], ...(typeof by.agent === "string" ? [["agent", by.agent] as [string, string]] : [["agent.name", by.agent?.name], ["agent.for", by.agent?.for]] as Array<[string, string | undefined]>), ["ai.provider", by.ai?.provider], ["ai.model", by.ai?.model], ["ai.version", by.ai?.version]] : [];
    for (const [prop, s] of said) {
      if (!s) continue;
      // Who answers may be a chain of agents, each with its model: as long as `author-agent` may be.
      if (prop !== "agent.for") length(at(`creator.${prop}`), s, CREATOR_NAME, "it");
      chars(at(`creator.${prop}`), s);
    }
    if (by?.ai && !aiFits(by.ai) && AI_PARTS.every((k) => charCount(by.ai?.[k] ?? "") <= CREATOR_NAME)) say(at("creator.ai"), `its provider, model and version take more than ${CREATOR_NAME} characters together`);
    it.comments.forEach((c, i) => {
      const where = at(`comments[${i}]`);
      if (!c.text.trim()) say(where, "a Comment has no text");
      length(where, c.text.trim(), LIMITS.comment, "the Comment");
      for (const s of [c.author, c.at, c.text]) chars(where, s);
    });
    it.attachments.forEach((a, i) => {
      // Places as a project file names them (an attachment's label is its "name" there).
      const where = (prop: string) => at(`attachments[${i}].${prop}`);
      const texts: Array<[string, string | undefined]> = [["name", a.label], ["url", a.url], ...ATTACHMENT_TEXTS.map((k): [string, string | undefined] => [k, a[k]])];
      for (const [prop, s] of texts) chars(where(prop), s);
      id(where("id"), a.id ?? null);
      if (a.description) length(where("description"), a.description, LIMITS.description, "the attachment's description");
      if (a.caption) length(where("caption"), a.caption, LIMITS.caption, "the attachment's caption");
      for (const [k, v] of Object.entries(a.fields ?? {})) {
        if (RESERVED_FIELD_NAMES.includes(k.toLowerCase())) say(where("fields"), `“${k}” can't be the name of a custom field`);
        chars(where("fields"), k);
        chars(where("fields"), v);
      }
    });
    for (const [k, v] of Object.entries(it.fields)) {
      // Without case too: Embridge field names are, so "Constructor" would be "constructor" there.
      if (RESERVED_FIELD_NAMES.includes(k.toLowerCase())) say(at("fields"), `“${k}” can't be the name of a custom field`);
      chars(at("fields"), k);
      chars(at("fields"), v);
    }
  };
  doc.lists.forEach((l, i) => {
    const where = { path: `lists[${i}]`, title: l.name.trim() ? `The List “${l.name}”` : `List ${i + 1}` };
    if (!l.name.trim()) say({ path: `lists[${i}].name`, title: where.title }, "the List has no name");
    length({ path: `lists[${i}].name`, title: where.title }, l.name.trim(), LIMITS.name, "the name");
    chars({ path: `lists[${i}].name`, title: where.title }, l.name);
    id({ path: `lists[${i}].id`, title: where.title }, l.id);
    chars({ path: `lists[${i}].id`, title: where.title }, l.id);
    const list = l.name.trim() ? `“${l.name}”` : `List ${i + 1}`;
    l.items.forEach((it, j) => {
      item(it, `lists[${i}].items[${j}]`, list);
      it.subitems.forEach((s, k) => item(s, `lists[${i}].items[${j}].subitems[${k}]`, list));
    });
  });
  return out;
}

/** What a project file (JSON or YAML) says about itself; Embridge files have no such header. */
export interface ProjectFileInfo {
  version: number;
  minor: number;
  /** Written by a newer todoi (a higher minor): read for a preview, but a tool that rewrites the file must pause */
  newer: boolean;
}

/** What a codec hands back: the document plus what the reader should know (repairs, flattening, unreadable values). */
export interface DocParse {
  doc: ProjectDoc;
  warnings: string[];
  /** The project file's header, when the format has one */
  file?: ProjectFileInfo;
}
