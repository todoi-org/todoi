// The project file: how a project document is written as data (JSON and YAML share this one shape and
// one JSON Schema). Compact and deterministic — keys in a fixed order, empty values left out, Status
// and priority as the lowercase words Embridge uses — and strict on read, so an agent or CI job can
// validate an edit against the published schema before it pushes.
import { z } from "zod";

import { basePathOf } from "../basePath";
import { ITEM_PRIORITIES } from "../enums";
import { ITEM_STATUSES, isClosedStatus, statusForDone } from "../item-status";
import { CREATOR_NAME } from "../creator";
import { LIMITS } from "../limits";
import { AI_FIELDS, checkCredit, creditOf, fileCreator } from "./credit";
import { canonicalAttachment, commentTimeForJson, docItem, docProblems, docSubitem, FILE_SCOPES, MAX_ADDRESS_LENGTH, MAX_ID_LENGTH, printable, priorityOfWord, statusOfWord, tidyItem, TIME_OF_DAY, type DocCreator, type DocItem, type DocParse, type DocSubitem, type ProjectDoc, type ProjectFileInfo } from "./model";

export const PROJECT_FILE_FORMAT = "todoi.project";
/** The major version: a file with a higher one is refused ("made by a newer todoi"). */
export const PROJECT_FILE_VERSION = 1;
/**
 * Additions inside version 1 (new optional properties or words), each raising it by one. A file with a higher minor
 * is read for a preview with what this todoi doesn't know left out, and tools that rewrite the file pause on it. So a
 * file says the lowest minor that has everything in it (docToFile): 1 only with an Item's `creator`, else 0, which
 * every reader of version 1 takes whole.
 */
export const PROJECT_FILE_MINOR = 1;
/** Where every deployment serves the JSON Schema (public/schema/, generated from this file by its test). */
export const PROJECT_FILE_SCHEMA_PATH = "/schema/project-v1.json";

let schemaOrigin: string | null = null;
/**
 * Where files say their schema is ("$schema"): at the deployment writing them, from its own address (the server's
 * APP_URL, the page's origin and base path in the browser). No domain is fixed in the format: every deployment
 * names its own, and serves it (src/server/schemaFiles.ts). Unset, as in tests, files name none.
 */
export function setSchemaOrigin(origin: string | null): void {
  schemaOrigin = origin ? new URL(origin).origin + basePathOf(origin) : null;
}
export const schemaUrl = (): string | null => (schemaOrigin ? `${schemaOrigin}${PROJECT_FILE_SCHEMA_PATH}` : null);

/** An enum's values as the lowercase words files use ("DOING" → "doing"). */
const lowercase = <T extends string>(values: readonly [T, ...T[]]) => values.map((v) => v.toLowerCase()) as [Lowercase<T>, ...Array<Lowercase<T>>];
const STATUS_WORDS = lowercase(ITEM_STATUSES);
const PRIORITY_WORDS = lowercase(ITEM_PRIORITIES);

const text = z.string();
// A real calendar day; the published schema carries the same rule as format "date" plus its pattern.
const isoDate = z.iso.date({ error: "must be a real date, YYYY-MM-DD" });

/**
 * A property as the published schema shows it: what it is and an example (editors show both on hover and suggest the
 * examples). `extra` adds JSON Schema keywords the reader checks itself, with its own messages (lengths, counts), so
 * parsing never depends on them.
 */
const about = <T extends z.ZodType>(schema: T, description: string, examples: unknown[], extra: Record<string, unknown> = {}): T => schema.meta({ description, examples, ...extra });
// What docProblems checks, said in the schema too: an id is short and has no spaces or commas.
const ID_RULES = { maxLength: MAX_ID_LENGTH, pattern: "^[^\\s,]+$" };
// Text that isn't only spaces: the reader trims a title, a name, a Label and a Comment, and refuses one left empty.
const SOME_TEXT = "\\S";

const fileComment = z
  .object({
    author: about(text.nullish(), "Who wrote it, as a name or handle without @", ["sam"]),
    at: about(text.nullish(), "When it was written, in UTC to the minute (2026-09-20T14:30:00Z), or a day (2026-09-20). 2026-09-20 14:30 is read too; other text is kept as written", ["2026-09-20T14:30:00Z"]),
    text: about(text.min(1), "The Comment, in Markdown", ["Looks good. Ship it"], { maxLength: LIMITS.comment, pattern: SOME_TEXT }),
    depth: about(z.number().int().min(1).nullish(), "1 (the default) for a Comment, 2 for a reply to the Comment above it, 3 for a reply to that reply, …", [2]),
  })
  .strict()
  .meta({ id: "Comment", description: "A Comment on an Item. Replies follow the Comment they answer" });
const fileAttachment = z
  .object({
    id: about(text.min(1).nullish(), "Its id in the file, if you give one. Todoi tells attachments apart by url and keeps the id as it is", ["att-hero"], ID_RULES),
    name: about(text.nullish(), "The name to show", ["Hero photo"]),
    url: about(text.min(1), "An http(s) link, or a path relative to this file. Use the exact filename, including its extension. Any other address is kept as text and never opened", ["files/hero.jpg", "https://todoi.org/"]),
    image: about(z.boolean().nullish(), "true when it's a picture to show", [true]),
    cover: about(z.boolean().nullish(), "true for the Item's cover. When several are, the first one is", [true]),
    caption: about(text.nullish(), "Short text to show with it", ["The front, before the paint"], { maxLength: LIMITS.caption }),
    type: about(text.nullish(), "A hint at what it is: image, video, audio, file or link, a MIME type, or your own word", ["image", "video/mp4"]),
    description: about(text.nullish(), "Longer notes about it, in Markdown", ["Shot on the pad, morning light."], { maxLength: LIMITS.description }),
    tooltip: about(text.nullish(), "The link's tooltip", ["Service guide"]),
    fields: about(z.record(text, text).nullish(), "Your own values about it, by name. Todoi keeps them as they are", [{ credit: "Sam" }]),
  })
  .strict()
  .meta({ id: "Attachment", description: "A file or link attached to an Item" });
const NAME_RULES = { maxLength: CREATOR_NAME };
const fileAgent = z
  .object({
    name: about(text.min(1), "Its name, without the word agent", ["Scout"], NAME_RULES),
    for: about(text.nullish(), "Who answers for it: a person as @name", ["@martin"]),
  })
  .strict()
  .meta({ id: "Agent", description: "The agent that made an Item, or helped a person make it" });
const fileAi = z
  .object({
    provider: about(text.nullish(), "The name readers see", ["Claude", "GPT"], NAME_RULES),
    model: about(text.nullish(), "The model's name, without its version", ["Opus"], NAME_RULES),
    version: about(text.nullish(), 'Its version, as text: "5.10" is not 5.1', ["5.6"], NAME_RULES),
  })
  .strict()
  .meta({ id: "Ai", description: "The AI behind an Item, in the parts that are known. Leave out what isn't" });
const fileCredit = z
  .object({
    person: about(text.nullish(), "The person, by name or handle. Leave it out when an agent worked alone", ["Robin"], NAME_RULES),
    agent: about(z.union([text, fileAgent]).nullish(), "The agent, with who answers for it. Its name alone is read too", [{ name: "Scout", for: "@martin" }, "Scout"]),
    ai: about(fileAi.nullish(), "The AI, in its parts", [{ provider: "Claude", model: "Opus", version: "5.6" }]),
  })
  .strict()
  .meta({ id: "Creator", description: "Who made an Item, in detail. fields.author says the same in words" });
const itemFields = {
  id: about(text.min(1).nullish(), "Stable within the file: tools add one when they first write the Item, and match on it", ["k3f9q2a"], ID_RULES),
  key: about(text.nullish(), "The Item's key as Todoi shows it. Todoi writes it; changing it in the file changes nothing in Todoi", ["WEB-12"], { maxLength: MAX_ID_LENGTH }),
  title: about(text.min(1), "What to do", ["Ship the hero section"], { maxLength: LIMITS.title, pattern: SOME_TEXT }),
  done: about(z.boolean().nullish(), "Whether it's done. When the status says otherwise, done wins", [false]),
  status: about(text.min(1).nullish(), `Where it stands: ${STATUS_WORDS.join(", ")}. When it disagrees with done, done wins. Another word is kept under fields as "status"`, STATUS_WORDS),
  priority: about(text.min(1).nullish(), `${PRIORITY_WORDS.join(", ")}, from most to least urgent. Another word is kept under fields as "prio"`, PRIORITY_WORDS),
  start: about(isoDate.nullish(), "The day work starts, YYYY-MM-DD", ["2026-10-01"]),
  due: about(isoDate.nullish(), "The day it's due, YYYY-MM-DD", ["2026-10-03"]),
  dueTime: about(text.regex(TIME_OF_DAY, { error: "must be a time from 00:00 to 23:59, HH:MM" }).nullish(), "The time on the due day, 24-hour HH:MM, as Todoi shows it (no time zone). Only with due", ["14:30"]),
  labels: about(z.array(text.min(1).meta({ maxLength: LIMITS.label, pattern: SOME_TEXT })).nullish(), `Label names, at most ${LIMITS.labelsPerItem}. A name written twice (case aside) counts once`, [["design", "web"]], { maxItems: LIMITS.labelsPerItem }),
  assignees: about(z.array(text.min(1)).nullish(), "Who it's assigned to, as names or handles without @", [["sam", "Robin Ito"]]),
  description: about(text.nullish(), "Notes, in Markdown", ["Use the **new** photos from the shoot."], { maxLength: LIMITS.description }),
  comments: about(z.array(fileComment).nullish(), "Comments, oldest first, each followed by its replies", [[{ author: "sam", at: "2026-09-20T14:30:00Z", text: "Looks good" }]]),
  attachments: about(z.array(fileAttachment).nullish(), "Files and links. Use name for the display label. Set cover only when requested. Omit image and cover for documents.", [[{ name: "Map", url: "todo/files/map.v2.final.PNG", image: true, cover: true }]]),
  fields: about(z.record(text, text).nullish(), "Your own values, by name. Todoi keeps them as they are. author and author-agent say who made the Item", [{ sprint: "12" }, { author: "Robin with Claude Opus 5.6", "author-agent": "Scout" }]),
  creator: about(fileCredit.nullish(), "Who made it, in detail, beside the same credit in fields. Since 1.1", [{ person: "Robin", agent: { name: "Scout" }, ai: { provider: "Claude", model: "Opus", version: "5.6" } }]),
};
const fileSubitem = z.object(itemFields).strict().meta({ id: "Subitem", description: "A subitem. Todoi has two levels, Items and subitems, so a subitem has no subitems" });
const fileItem = z
  .object({ ...itemFields, subitems: about(z.array(fileSubitem).nullish(), "Its subitems, in order", [[{ title: "Pick the photo" }]]) })
  .strict()
  .meta({ id: "Item", description: "An Item in a List" });
const fileList = z
  .object({
    id: about(text.min(1).nullish(), "Stable within the file, like an Item's id", ["w7q2e1b"], ID_RULES),
    name: about(text.min(1), "The List's name", ["Doing"], { maxLength: LIMITS.name, pattern: SOME_TEXT }),
    items: about(z.array(fileItem).nullish(), "Its Items, in order", [[{ title: "Ship the hero section", due: "2026-10-03" }]]),
  })
  .strict()
  .meta({ id: "List", description: "A List of Items" });

export const projectFileSchema = z
  .object({
    $schema: about(text.nullish(), "Where this schema is, for editors: at the Todoi that wrote the file", [`https://todoi.org${PROJECT_FILE_SCHEMA_PATH}`], { maxLength: MAX_ADDRESS_LENGTH }),
    format: about(z.literal(PROJECT_FILE_FORMAT), "What the file is", [PROJECT_FILE_FORMAT]),
    version: about(z.literal(PROJECT_FILE_VERSION), "The format's version. A file of a version this Todoi doesn't know is refused whole", [PROJECT_FILE_VERSION], { type: "integer" }),
    minor: about(z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullish(), "Additions since version 1 (0 when absent). A reader that knows a lower minor reads what it knows and leaves out the rest", [PROJECT_FILE_MINOR]),
    scope: about(z.enum(FILE_SCOPES).nullish(), "What the file holds: the whole Project, or a selection of it (a view or an Item) that says nothing about what it leaves out.", ["project"]),
    title: about(text.nullish(), "The Project's name", ["Website relaunch"], { maxLength: LIMITS.name }),
    uuid: about(text.nullish(), "The Project's identity across copies of the file, kept as written", ["0f8fad5b-d9cb-469f-a165-70867728950e"]),
    lists: about(z.array(fileList), "The Project's Lists, in order", [[{ name: "Doing", items: [{ title: "Ship the hero section" }] }]]),
  })
  .strict()
  .meta({ title: "Todoi project file", description: "A Todoi Project: its Lists, Items and subitems. The format: https://github.com/todoi-org/todoi/blob/main/docs/guide/project-file.md" });
export type ProjectFile = z.infer<typeof projectFileSchema>;

/**
 * One schema node made plain: `anyOf: [{type: "string", …}, {type: "null"}]` (what an optional value that may be null
 * becomes) is written `type: ["string", "null"]`, and a node reads description, its rules, then examples.
 */
function plain(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(plain);
  if (!node || typeof node !== "object") return node;
  // A map of names to schemas (properties, $defs) keeps its order: it is the file's, not a schema's own keywords.
  const names = (m: unknown) => Object.fromEntries(Object.entries(m as Record<string, unknown>).map(([k, v]) => [k, plain(v)]));
  const o = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, k === "examples" ? v : k === "properties" || k === "$defs" ? names(v) : plain(v)])) as Record<string, unknown>;
  const any = o.anyOf as Array<Record<string, unknown>> | undefined;
  let out = o;
  if (any?.length === 2 && typeof any[0]?.type === "string" && any[1]?.type === "null" && Object.keys(any[1]).length === 1) {
    const { anyOf: _drop, ...rest } = o;
    // An enum lists null too, or a validator refuses the null the reader takes for absent.
    out = { ...any[0], ...rest, type: [any[0].type, "null"], ...(Array.isArray(any[0].enum) ? { enum: [...any[0].enum, null] } : {}) };
  }
  const { title, description, type, examples, ...rules } = out;
  const some = (k: string, v: unknown) => (v === undefined ? {} : { [k]: v });
  return { ...some("title", title), ...some("description", description), ...some("type", type), ...rules, ...some("examples", examples) };
}

/**
 * The JSON Schema agents and editors validate against (draft 2020-12): shared shapes under $defs. It has no $id: its
 * address is where it was fetched from, so each deployment's copy stands on its own.
 */
export const projectFileJsonSchema = (): { $schema: string; properties: Record<string, unknown>; $defs: Record<string, unknown>; [k: string]: unknown } => {
  const { $schema, ...generated } = z.toJSONSchema(projectFileSchema, { target: "draft-2020-12", io: "input" }) as Record<string, unknown>;
  return { $schema: String($schema), ...(plain(generated) as { properties: Record<string, unknown>; $defs: Record<string, unknown> }) };
};

/** A file that isn't a valid project file: says where and what, in words a person can act on. */
export class ProjectFileError extends Error {
  /** Each problem as a sentence; text quoted from the file is printable (a NUL is shown as \u0000, never stored as one) */
  readonly problems: string[];
  /** The version of a file from a newer todoi, even if its content could not be read. */
  readonly newer: string | null;
  constructor(problems: string[], newer: string | null = null) {
    const shown = problems.map(printable);
    super(shown.join("; "));
    this.problems = shown;
    this.newer = newer;
    this.name = "ProjectFileError";
  }
}

const pathText = (path: ReadonlyArray<PropertyKey>) => path.reduce<string>((s, p) => (typeof p === "number" ? `${s}[${p}]` : `${s}${s ? "." : ""}${String(p)}`), "");

/** Unknown properties that include a Subitem's own "subitems": never an addition (todoi has two levels), so refused even in a newer file. */
const nestsSubitems = (path: ReadonlyArray<PropertyKey>, keys: readonly string[]) => keys.includes("subitems") && /subitems\[\d+\]$/.test(pathText(path));

const valueAt = (data: unknown, path: ReadonlyArray<PropertyKey>): unknown => path.reduce<unknown>((node, p) => (node && typeof node === "object" ? (node as Record<PropertyKey, unknown>)[p] : undefined), data);

/** Document order for places in the file: by position in arrays, by the order properties are written in objects. */
const byPlace = (data: unknown) => (a: ReadonlyArray<PropertyKey>, b: ReadonlyArray<PropertyKey>): number => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i]!, y = b[i]!;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x - y;
    const parent = valueAt(data, a.slice(0, i));
    const keys = parent && typeof parent === "object" ? Object.keys(parent) : [];
    return keys.indexOf(String(x)) - keys.indexOf(String(y));
  }
  return a.length - b.length;
};

/** The title of the item at `path` (or the nearest one above it), so a message names it as well as its place. */
function titleAt(data: unknown, path: ReadonlyArray<PropertyKey>): string | null {
  let node: unknown = data, title: string | null = null;
  for (const p of path) {
    node = node && typeof node === "object" ? (node as Record<PropertyKey, unknown>)[p] : undefined;
    const t = node && typeof node === "object" && !Array.isArray(node) ? (node as Record<string, unknown>).title : undefined;
    if (typeof t === "string" && t) title = t;
  }
  return title;
}

/** An object in the file as a person names it: “Ship the hero”, the List “Doing”, a Comment on “Ship the hero”, the file. */
export function placeText(data: unknown, path: ReadonlyArray<PropertyKey>): string {
  if (!path.length) return "the file";
  const owner = path.findLast((p) => typeof p === "string");
  const title = titleAt(data, path);
  const name = valueAt(data, [...path, "name"]);
  if (owner === "lists" && typeof path.at(-1) === "number") return typeof name === "string" && name ? `the List “${name}”` : pathText(path);
  if ((owner === "items" || owner === "subitems") && typeof path.at(-1) === "number" && title) return `“${title}”`;
  if (owner === "comments" && title) return `a Comment on “${title}”`;
  if (owner === "attachments" && title) return `an attachment of “${title}”`;
  if (owner === "fields" && title) return `the fields of “${title}”`;
  if (path.includes("creator") && title) return `the creator of “${title}”`;
  return `${pathText(path)}${title ? ` (“${title}”)` : ""}`;
}

/** The properties an object at `path` may have, by what the path ends in (lists[0].items[2] → an Item's). */
function knownAt(path: ReadonlyArray<PropertyKey>): readonly string[] {
  const owner = path.findLast((p) => typeof p === "string");
  const shapes: Record<string, z.ZodObject> = { lists: fileList, items: fileItem, subitems: fileSubitem, comments: fileComment, attachments: fileAttachment, creator: fileCredit, agent: fileAgent, ai: fileAi };
  return Object.keys((owner ? shapes[owner as string] : undefined)?.shape ?? projectFileSchema.shape);
}

/** Names other tools use for a property the project file has (Todoist, Trello, Asana, the archive). */
const ALIASES: Readonly<Record<string, string>> = {
  duedate: "due", due_date: "due", deadline: "due", startdate: "start", start_date: "start", tags: "labels", label: "labels", assignee: "assignees", owner: "assignees", prio: "priority",
  notes: "description", note: "description", desc: "description", body: "description", checked: "done", completed: "done", complete: "done", state: "status", children: "subitems", subtasks: "subitems", tasks: "items", cards: "items", content: "text", comment: "comments", attachment: "attachments", field: "fields", custom: "fields",
};

/** Edit distance counting a swap of two neighbours as one edit, for a near miss ("titel" → "title"). */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (__, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  return d[a.length]![b.length]!;
}

/** The property an unknown name most likely meant, if one is close enough to say so. */
export function didYouMean(name: string, known: readonly string[]): string | null {
  const lower = name.toLowerCase();
  const exact = known.find((k) => k.toLowerCase() === lower);
  if (exact) return exact;
  const alias = ALIASES[lower];
  if (alias && known.includes(alias)) return alias;
  // "name" on an Item is its title; "title" on a List is its name.
  if (lower === "name" && known.includes("title")) return "title";
  if (lower === "title" && known.includes("name")) return "name";
  let best: string | null = null, bestScore = Infinity;
  // Two-letter properties (id, at) are only ever suggested for a different case of themselves.
  for (const k of known.filter((x) => x.length > 2)) {
    const d = distance(lower, k.toLowerCase());
    if (d < bestScore) [best, bestScore] = [k, d];
  }
  // Short names are too easily one edit from anything: two letters only match exactly, up to five need
  // the same first letter and one edit, longer ones may be two edits away.
  if (!best || lower.length <= 2) return null;
  if (lower.length <= 5) return bestScore <= 1 && best[0]!.toLowerCase() === lower[0] ? best : null;
  return bestScore <= 2 ? best : null;
}

/** The property an unknown name at `path` most likely meant, unless the object has that property already. */
function suggestion(data: unknown, path: ReadonlyArray<PropertyKey>, name: string): string | null {
  const meant = didYouMean(name, knownAt(path));
  const here = valueAt(data, path);
  return meant && !(here && typeof here === "object" && Object.hasOwn(here, meant)) ? meant : null;
}

/**
 * What is wrong inside a property that may be written two ways (an agent's name, or an object with it): the problem of
 * the way it was written in. zod gives both ways' problems as one.
 */
const settled = (issue: z.core.$ZodIssue): z.core.$ZodIssue => {
  if (issue.code !== "invalid_union") return issue;
  const inner = issue.errors.flat().find((i) => i.path.length);
  return inner ? ({ ...inner, path: [...issue.path, ...inner.path] } as z.core.$ZodIssue) : issue;
};
const issuesOf = (e: z.ZodError): z.core.$ZodIssue[] => e.issues.map(settled);

function explain(issue: z.core.$ZodIssue, data: unknown): string {
  const at = pathText(issue.path);
  const itemPath = issue.code === "unrecognized_keys" ? issue.path : issue.path.slice(0, -1);
  const title = titleAt(data, itemPath);
  const where = `${at || "The file"}${title ? ` “${title}”` : ""}`;
  if (issue.code === "unrecognized_keys") {
    if (nestsSubitems(issue.path, issue.keys)) {
      const parent = titleAt(data, issue.path.slice(0, -2));
      return `${where}: a subitem can't have its own subitems. Make them subitems of “${parent ?? "its item"}” or items in the list`;
    }
    const hints = issue.keys.map((k) => [k, suggestion(data, issue.path, k)] as const);
    if (hints.length === 1 && hints[0]![1]) return `${where}: “${hints[0]![0]}” isn't a project file property. Did you mean “${hints[0]![1]}”?`;
    const names = issue.keys.map((k) => `“${k}”`).join(", ");
    const meant = hints.filter(([, m]) => m).map(([k, m]) => `“${k}” → “${m}”`);
    return `${where}: ${names} ${issue.keys.length === 1 ? "isn't a project file property" : "aren't project file properties"}. ${meant.length ? `Did you mean ${meant.join(", ")}? Otherwise remove` : "Remove"} ${issue.keys.length === 1 ? "it" : "them"}, or keep ${issue.keys.length === 1 ? "it" : "them"} in the file under fields`;
  }
  if (issue.code === "invalid_type" && valueAt(data, issue.path) === undefined) {
    const owner = issue.path.slice(0, -1), ownerTitle = titleAt(data, owner);
    return `${pathText(owner) || "The file"}${ownerTitle ? ` “${ownerTitle}”` : ""}: “${String(issue.path.at(-1))}” is missing`;
  }
  if (issue.code === "too_small" && issue.origin === "string" && Number(issue.minimum) === 1) return `${where}: “${String(issue.path.at(-1))}” is empty`.replace(/: “(\d+)” is empty$/, ": is empty");
  if (issue.code === "invalid_type" && issue.expected === "boolean") return `${where}: must be true or false`;
  if (issue.code === "invalid_union") return `${where}: must be the agent's name, or an object with it ({ "name": "Scout" })`;
  if (issue.code === "invalid_type" && issue.expected === "string") return `${where}: must be text${issue.path.includes("creator") && typeof valueAt(data, issue.path) === "number" ? ", in quotes" : ""}`;
  if (issue.code === "invalid_type" && issue.expected === "array") return `${where}: must be a list ([…])`;
  if (issue.code === "invalid_type" && (issue.expected === "object" || issue.expected === "record")) return `${where}: must be an object ({…})`;
  if (issue.code === "invalid_value" && issue.path.at(-1) === "format") return `format: must be "${PROJECT_FILE_FORMAT}"`;
  if (issue.code === "invalid_value" && issue.path.at(-1) === "version") return `version: must be ${PROJECT_FILE_VERSION}`;
  if (issue.code === "invalid_value" && issue.path.length === 1 && issue.path[0] === "scope") return `scope: must be ${FILE_SCOPES.map((v) => `"${v}"`).join(" or ")}`;
  if (issue.path.length === 1 && issue.path[0] === "minor") return "minor: must be a whole number, 0 or more";
  if (issue.code === "invalid_type" && (issue.expected === "number" || issue.expected === "int")) return `${where}: must be a whole number`;
  const message = issue.message.charAt(0).toLowerCase() + issue.message.slice(1);
  return `${where}: ${message}`;
}

/** "1.3": a version as people read it. */
export const versionText = (version: number, minor: number): string => `${version}.${minor}`;

/**
 * The header, checked before anything else: a file from a newer major version is refused whole (its shape may have
 * changed), one from a newer minor is read with what this todoi doesn't know left out.
 */
function versionOf(data: unknown): { version: number; minor: number } {
  const o = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  if (o.format !== PROJECT_FILE_FORMAT) return { version: PROJECT_FILE_VERSION, minor: 0 };
  const { version, minor } = o;
  return {
    version: typeof version === "number" && Number.isSafeInteger(version) ? version : PROJECT_FILE_VERSION,
    minor: typeof minor === "number" && Number.isSafeInteger(minor) && minor >= 0 ? minor : 0,
  };
}

export function newerFileVersion(data: unknown): string | null {
  const { version, minor } = versionOf(data);
  return version > PROJECT_FILE_VERSION || (version === PROJECT_FILE_VERSION && minor > PROJECT_FILE_MINOR) ? versionText(version, minor) : null;
}

function readHeader(data: unknown): ProjectFileInfo {
  const { version, minor } = versionOf(data);
  if (version > PROJECT_FILE_VERSION)
    throw new ProjectFileError([`This file was made by a newer Todoi (${versionText(version, minor)}). This Todoi reads version ${PROJECT_FILE_VERSION} files, so it can't open it`], versionText(version, minor));
  return { version, minor, newer: version === PROJECT_FILE_VERSION && minor > PROJECT_FILE_MINOR };
}

/** A copy of `data` without the properties at the given places (what a newer minor added that this todoi doesn't know). */
function withoutKeys(data: unknown, drop: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; keys: readonly string[] }>): unknown {
  // Only the objects on the way to a dropped property are copied (a property is copied as data, "__proto__" too).
  const copies = new Map<object, Record<PropertyKey, unknown>>();
  const copyOf = (node: object) => {
    let c = copies.get(node);
    if (!c) copies.set(node, (c = (Array.isArray(node) ? [...node] : Object.defineProperties({}, Object.getOwnPropertyDescriptors(node))) as Record<PropertyKey, unknown>));
    return c;
  };
  if (!data || typeof data !== "object") return data;
  const root = copyOf(data);
  for (const { path, keys } of drop) {
    let source: unknown = data, copy: Record<PropertyKey, unknown> | null = root;
    for (const p of path) {
      const child = (source as Record<PropertyKey, unknown>)[p];
      if (!child || typeof child !== "object") {
        copy = null;
        break;
      }
      copy![p] = copyOf(child);
      [source, copy] = [child, copies.get(child)!];
    }
    if (copy) for (const k of keys) delete copy[k];
  }
  return root;
}

/** One line per property a newer file has that this todoi left out: where it first appears in the file, and how often. */
function leftOut(drop: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; keys: readonly string[] }>, data: unknown, version: string): string[] {
  const places = drop.flatMap(({ path, keys }) => keys.map((k) => ({ path, key: k }))).sort((a, b) => byPlace(data)([...a.path, a.key], [...b.path, b.key]));
  const byName = new Map<string, string[]>();
  for (const { path, key } of places) {
    const title = titleAt(data, path);
    byName.set(key, [...(byName.get(key) ?? []), `${pathText(path) || "the file"}${title ? ` “${title}”` : ""}`]);
  }
  return [...byName].map(([name, at]) => `This file was made by a newer Todoi (${version}). Left out: “${name}” (${at[0]}${at.length > 1 ? ` and ${at.length - 1} more` : ""})`);
}

/** At most `max` problems, then how many more there are. */
export function capProblems(problems: string[], max = 8): string[] {
  return problems.length > max ? [...problems.slice(0, max), `…and ${problems.length - max} more problem${problems.length - max === 1 ? "" : "s"}`] : problems;
}

/** Custom fields named "__proto__", which the shape check would drop without a word: where they are. */
function reservedProto(data: unknown): string[] {
  const out: string[] = [];
  const check = (node: unknown, path: Array<string | number>) => {
    const fields = node && typeof node === "object" ? (node as Record<string, unknown>).fields : null;
    if (fields && typeof fields === "object" && Object.hasOwn(fields, "__proto__")) {
      const title = titleAt(data, path);
      out.push(`${pathText([...path, "fields"])}${title ? ` “${title}”` : ""}: “__proto__” can't be the name of a custom field`);
    }
    // An attachment's own fields too.
    const attachments = node && typeof node === "object" && path.at(-2) !== "attachments" ? (node as Record<string, unknown>).attachments : null;
    if (Array.isArray(attachments)) attachments.forEach((a, n) => check(a, [...path, "attachments", n]));
  };
  const lists = data && typeof data === "object" ? (data as { lists?: unknown }).lists : null;
  if (Array.isArray(lists))
    lists.forEach((l: { items?: unknown }, i) => {
      if (Array.isArray(l?.items))
        l.items.forEach((it: { subitems?: unknown }, j) => {
          check(it, ["lists", i, "items", j]);
          if (Array.isArray(it?.subitems)) it.subitems.forEach((sub, k) => check(sub, ["lists", i, "items", j, "subitems", k]));
        });
    });
  return out;
}

/** Validate parsed data (from JSON or YAML) and turn it into a project document. Throws ProjectFileError. */
export function fileToDoc(data: unknown): DocParse {
  const header = readHeader(data);
  const newer = header.newer ? versionText(header.version, header.minor) : null;
  const warnings: string[] = [];
  let parsed = projectFileSchema.safeParse(data);
  // A newer minor may add properties: leave out what this todoi doesn't know (and say so), then read the rest strictly.
  let dropped: Array<{ path: ReadonlyArray<PropertyKey>; keys: string[] }> = [];
  if (!parsed.success && header.newer) {
    dropped = issuesOf(parsed.error).flatMap((i) => (i.code === "unrecognized_keys" && !nestsSubitems(i.path, i.keys) ? [{ path: i.path, keys: i.keys }] : []));
    if (dropped.length) {
      warnings.push(...leftOut(dropped, data, versionText(header.version, header.minor)));
      parsed = projectFileSchema.safeParse(withoutKeys(data, dropped));
    }
  }
  if (!parsed.success) {
    // A missing property that an unknown one next to it was probably meant to be ("title" on a List, "name" missing) is said once:
    // as the unknown one's typo. In a newer file the unknown one was left out, so its hint goes with the missing one.
    const found = issuesOf(parsed.error);
    const unknown = [...found.flatMap((i) => (i.code === "unrecognized_keys" ? [{ path: i.path, keys: i.keys }] : [])), ...dropped];
    const meantBy = new Map<string, string>(unknown.flatMap(({ path, keys }) => keys.map((k): [string, string] => [`${pathText(path)}|${suggestion(data, path, k)}`, k])));
    const missing = (i: z.core.$ZodIssue) => (i.code === "invalid_type" && valueAt(data, i.path) === undefined ? `${pathText(i.path.slice(0, -1))}|${String(i.path.at(-1))}` : null);
    // A value of the wrong type is said to be that, once: not also too short ("status": [] is not text, not an empty list).
    const wrongType = new Set(found.filter((i) => i.code === "invalid_type").map((i) => pathText(i.path)));
    const issues = found.filter((i) => !(header.newer ? false : meantBy.has(missing(i) ?? ""))).filter((i) => i.code === "invalid_type" || !wrongType.has(pathText(i.path)));
    throw new ProjectFileError(
      capProblems([
        ...new Set(
          issues.map((i) => {
            const typo = header.newer ? meantBy.get(missing(i) ?? "") : undefined;
            if (!typo) return explain(i, data);
            const owner = i.path.slice(0, -1), title = titleAt(data, owner);
            return `${pathText(owner) || "The file"}${title ? ` “${title}”` : ""}: “${typo}” isn't a project file property. Did you mean “${String(i.path.at(-1))}”?`;
          }),
        ),
      ]),
      newer,
    );
  }
  const seenItems = new Set<string>(), seenLists = new Set<string>();
  const repeatedId = (id: string | null | undefined, kind: "List" | "Item") => {
    if (!id) return false;
    const seen = kind === "List" ? seenLists : seenItems;
    if (seen.has(id)) return true;
    seen.add(id);
    return false;
  };
  const problems: string[] = [];
  const item = <T extends DocSubitem>(src: z.infer<typeof fileSubitem>, base: T, path: string): T => {
    // Warnings name the Item as todoi will show it: trimmed.
    const title = src.title.trim();
    const repeated = repeatedId(src.id, "Item");
    if (repeated) warnings.push(`“${title}” repeats the id “${src.id}”, so Todoi treats it as a new item`);
    const fields = { ...(src.fields ?? {}) };
    // A Status or priority word todoi doesn't know is kept under fields, as Embridge keeps it. Known words
    // are every reader's (model.ts): "in progress" is doing, "1" is high, in JSON, YAML and Embridge alike.
    const unknown = (value: string, key: string, what: string) => {
      if (fields[key] !== undefined && fields[key] !== value) problems.push(`${path} “${title}”: Todoi doesn't know the ${what} “${value}”, and fields already has ${key} “${fields[key]}”. Keep one of them`);
      else {
        fields[key] = value;
        warnings.push(`“${title}”: Todoi doesn't know the ${what} “${value}”, so it's kept under fields`);
      }
    };
    const creator = creditFrom(src.creator);
    const status = src.status ? statusOfWord(src.status) : null;
    if (src.status && !status) unknown(src.status, "status", "status");
    const priority = src.priority ? priorityOfWord(src.priority) : null;
    if (src.priority && !priority) unknown(src.priority, "prio", "priority");
    const statusWord = src.status?.trim();
    const done = src.done ?? isClosedStatus(status);
    // Two properties for one fact: done decides, and says so when the Status disagrees.
    if (src.done === false && isClosedStatus(status)) warnings.push(`“${title}”: done is false but the status is “${statusWord}”, so Todoi follows done: it's open`);
    if (src.done === true && status && !isClosedStatus(status)) warnings.push(`“${title}”: done is true but the status is “${statusWord}”, so Todoi follows done: it's done`);
    const start = src.start && src.due && src.start > src.due ? null : (src.start ?? null);
    if (src.start && !start) warnings.push(`“${title}”: the start (${src.start}) is after the due date, so only the due date is used`);
    if (src.dueTime && !src.due) warnings.push(`“${title}”: the due time (${src.dueTime}) has no due date, so it's left out`);
    const tidied = tidyItem(
      {
        ...base,
        id: repeated ? null : (src.id ?? null),
        key: src.key?.trim() || null,
        done,
        status: statusForDone(done, status),
        priority,
        start,
        due: src.due ?? null,
        dueTime: src.due ? (src.dueTime ?? null) : null,
        labels: (src.labels ?? []).map((l) => l.trim()),
        assignees: (src.assignees ?? []).map((a) => a.trim().replace(/^@/, "")),
        description: src.description ?? null,
        // An empty author or time is none: the writer leaves it out, so the next read agrees.
        comments: (src.comments ?? []).map((c) => ({ author: c.author?.trim() || null, at: c.at?.trim() || null, text: c.text, depth: c.depth ?? 1 })),
        attachments: (src.attachments ?? []).map((a) =>
          canonicalAttachment({ label: a.name ?? "", url: a.url, image: !!a.image, cover: !!a.cover, caption: a.caption ?? undefined, type: a.type ?? undefined, id: a.id ?? undefined, description: a.description ?? undefined, tooltip: a.tooltip ?? undefined, fields: a.fields ?? undefined }),
        ),
        fields,
        ...(creator ? { creator } : {}),
      },
      (w) => warnings.push(w),
    );
    return checkCredit(tidied, (w) => warnings.push(w));
  };
  const file = parsed.data;
  /** `creator` with what it says, in the way it says it (an agent's short form stays short); null for one that says nothing. */
  const creditFrom = (c: z.infer<typeof fileCredit> | null | undefined): DocCreator | null => {
    const said = <T extends Record<string, string | null | undefined>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v?.trim())) as { [K in keyof T]?: string };
    const agent = typeof c?.agent === "string" ? c.agent.trim() && c.agent : c?.agent && { name: c.agent.name, ...said({ for: c.agent.for }) };
    const ai = said({ provider: c?.ai?.provider, model: c?.ai?.model, version: c?.ai?.version });
    const out: DocCreator = { ...said({ person: c?.person }), ...(agent ? { agent } : {}), ...(Object.keys(ai).length ? { ai } : {}) };
    return Object.keys(out).length ? out : null;
  };
  const doc: ProjectDoc = {
    title: file.title?.trim() ?? "",
    uuid: file.uuid ?? null,
    ...(file.scope ? { scope: file.scope } : {}),
    ...(file.$schema ? { schema: file.$schema } : {}),
    lists: file.lists.map((l, i) => {
      const name = l.name.trim();
      const repeated = repeatedId(l.id, "List");
      if (repeated) warnings.push(`The List “${name}” repeats the id “${l.id}”, so Todoi treats it as a new List`);
      return {
        id: repeated ? null : (l.id ?? null),
        name,
        // Titles, names and Labels are trimmed, as the app trims them.
        items: (l.items ?? []).map((it, j): DocItem => ({ ...item(it, docItem(it.title.trim()), `lists[${i}].items[${j}]`), subitems: (it.subitems ?? []).map((s, k) => item(s, docSubitem(s.title.trim()), `lists[${i}].items[${j}].subitems[${k}]`)) })),
      };
    }),
  };
  // What the app would refuse, refused here with its place; a "__proto__" field is looked for in the data, since the shape check drops it.
  problems.push(...reservedProto(data), ...docProblems(doc, "path"));
  if (problems.length) throw new ProjectFileError(capProblems([...new Set(problems)]), newer);
  return { doc, warnings, file: header };
}

/** An array index ("0", "10"): JavaScript lists such keys first, in numeric order, whatever order they were added in. */
const isIndex = (k: string) => /^(0|[1-9]\d{0,9})$/.test(k) && Number(k) < 2 ** 32 - 1;
/**
 * Custom field names in the order a JavaScript object enumerates them, so every writer gives the same bytes: array
 * indexes first by number, then the rest by UTF-16 code unit, which no locale changes.
 */
export const byKey = (a: string, b: string): number => (isIndex(a) && isIndex(b) ? Number(a) - Number(b) : isIndex(a) ? -1 : isIndex(b) ? 1 : a < b ? -1 : a > b ? 1 : 0);

export interface WriteFileOptions {
  schema?: boolean;
  /**
   * The newest minor the file may say. 0 writes a credit's details as Item fields (`author-provider`, `author-model`,
   * `author-version`), for tools that read 1.0 alone. 1.1 reads them back the same, but for a version beside no provider or model: that stays a field.
   */
  minor?: number;
}

/** A project document as file data: fixed key order, nothing empty, ready for JSON.stringify or YAML. */
export function docToFile(doc: ProjectDoc, opts: WriteFileOptions = {}): Record<string, unknown> {
  const upTo = opts.minor ?? PROJECT_FILE_MINOR;
  let minor = 0;
  const credited = (it: DocSubitem): { fields: Record<string, string>; creator?: Record<string, unknown> } => {
    const creator = fileCreator(it.creator);
    if (creator && upTo >= 1) {
      minor = 1;
      return { fields: it.fields, creator: prune({ person: creator.person, agent: typeof creator.agent === "string" ? creator.agent : creator.agent && prune({ name: creator.agent.name, for: creator.agent.for }), ai: creator.ai && prune({ provider: creator.ai.provider, model: creator.ai.model, version: creator.ai.version }) }) };
    }
    // A chain of agents (fileCreator) stays in the readable fields in every version; 1.0's have a place for its AI too.
    if (!creator && (upTo >= 1 || !it.creator?.ai)) return { fields: it.fields };
    const { credit, clash, rest } = creditOf(it);
    const { author, agent, ai: parts } = clash ?? credit;
    // Someone's own `author-version` would be read as the AI's beside its other parts: the author line alone names the AI then.
    const ai = AI_FIELDS.version in rest ? null : parts;
    const said = { author, "author-agent": agent, [AI_FIELDS.provider]: ai?.provider, [AI_FIELDS.model]: ai?.model, [AI_FIELDS.version]: ai?.version };
    return { fields: { ...rest, ...(prune(said) as Record<string, string>) } };
  };
  const prune = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length) && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length)));
  const item = (it: DocSubitem): Record<string, unknown> =>
    prune({
      id: it.id,
      key: it.key,
      title: it.title,
      done: it.done,
      // Done is the checkbox; a Status word says anything else: an open Item's, or canceled for a done one (done wins
      // when they disagree).
      status: ((s) => (s && s !== "DONE" ? s.toLowerCase() : null))(statusForDone(it.done, it.status)),
      priority: it.priority?.toLowerCase(),
      start: it.start,
      due: it.due,
      dueTime: it.due ? it.dueTime : null,
      labels: [...it.labels].sort(),
      assignees: [...it.assignees].sort(),
      description: it.description,
      comments: it.comments.map((c) => prune({ author: c.author, at: c.at === null ? null : commentTimeForJson(c.at), text: c.text, depth: c.depth > 1 ? c.depth : null })),
      attachments: it.attachments.map((a) => prune({ id: a.id, name: a.label, url: a.url, image: a.image || null, cover: a.cover || null, caption: a.caption, type: a.type, description: a.description, tooltip: a.tooltip, fields: a.fields && Object.fromEntries(Object.entries(a.fields).sort(([x], [y]) => byKey(x, y))) })),
      ...sortedFields(credited(it)),
    });
  const sortedFields = ({ fields, creator }: ReturnType<typeof credited>) => ({ fields: Object.fromEntries(Object.entries(fields).sort(([a], [b]) => byKey(a, b))), creator });
  // The Items first: what they hold decides the minor the header says.
  const lists = doc.lists.map((l) => prune({ id: l.id, name: l.name, items: l.items.map((it) => prune({ ...item(it), subitems: it.subitems.map(item) })) }));
  return {
    ...prune({ $schema: opts.schema === false ? null : (doc.schema ?? schemaUrl()), format: PROJECT_FILE_FORMAT, version: PROJECT_FILE_VERSION, minor, scope: doc.scope, title: doc.title, uuid: doc.uuid }),
    // Always present, even empty: the schema requires it.
    lists,
  };
}
