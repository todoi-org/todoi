// Import parsers — pure: Markdown in the Embridge format (what Export writes), the todoi file (JSON or YAML), a
// Trello board's JSON export, and CSV with a header row. Each yields the plan the Review step shows. A Trello board,
// a CSV file and an older Markdown export are created from that plan: lists with items (title, description, dates,
// labels, assignee names, Status, done, comments, subitems). An Embridge or todoi file is created from its project
// document, which the plan carries (docToPlan).
import type { ItemPriority, LabelColor } from "../../shared/enums";
import { importDocProblems, tidyImportDoc, type ImportPlan, type PlanItem, type PlanList } from "../../shared/import";
import { readDoc, type FileFormat } from "../../shared/projectDoc/codecs";
import { clashText, creditOf, type DocCredit } from "../../shared/projectDoc/credit";
import { bulletsAsItems, plainBulletLines } from "../../shared/projectDoc/embridge";
import { ProjectFileError } from "../../shared/projectDoc/file";
import { cut, docEntries, isAttachmentLink, type DocSubitem, type ProjectDoc } from "../../shared/projectDoc/model";
import { textSizeProblem } from "../../shared/projectDoc/strict";
import { parseDateValue, toISO } from "../design/core/dates";
import { isClosedStatus } from "../../shared/item-status";
import { suggestedRoleForTitle as roleFor } from "../design/core/statuses";
import { count } from "../design/core/text";

export type { ImportPlan, PlanItem, PlanList };
/** A plan as Review shows it; from a todoi file or an Embridge file, with the document Create sends instead of the plan. */
export type ReviewPlan = ImportPlan & {
  doc?: ProjectDoc;
  /** Embridge `*` / `+` bullet lines left out as free text, which Review offers to import as Items (bulletsAsItems) */
  plainBullets?: number;
  /** Items whose author line and creator details name different people or AIs: Review asks which is right before Create */
  credits?: Array<{ /** Its place among the document's Items (settleCredits) */ at: number; title: string; line: DocCredit; details: DocCredit }>;
};

const PRIORITY_WORDS: Record<string, ItemPriority> = { urgent: "URGENT", high: "HIGH", medium: "MEDIUM", low: "LOW" };
const isoOf = (v: string | null | undefined) => (v ? toISO(parseDateValue(v)) : null);
const blank = (): ImportPlan => ({ name: "", lists: [], labels: [], warnings: [] });
const addLabel = (plan: ImportPlan, name: string, color?: LabelColor) => {
  if (!plan.labels.some((l) => l.name.toLowerCase() === name.toLowerCase())) plan.labels.push({ name, color });
};

const NO_TITLE = "The file has no title, so name the Project above";

/** Earlier exports from this app put the project in a `# ` heading and lists in `## ` headings. */
const isLegacyMarkdown = (text: string) => /^## \S/m.test(text) && (text.match(/^# \S/gm)?.length ?? 0) <= 1 && !/<!--[\s\S]*format:\s*embridge/i.test(text);

/**
 * What Review shows for a todoi file or an Embridge file, and the document itself, which is what Create sends: the
 * server applies it (importDocument.ts), so nothing of the file is left out. What todoi has no
 * screen for yet (custom fields, names of people outside the Project) is kept with the Item and
 * written back by every export; the warnings say so. Assignees are counted by the Import screen,
 * which knows who is importing.
 */
export function docToPlan(source: ProjectDoc, warnings: string[], fallbackName: string): ReviewPlan {
  const doc = tidyImportDoc(source);
  const plan: ReviewPlan = { ...blank(), name: doc.title || fallbackName, warnings: [...warnings], doc };
  const problems = importDocProblems(doc);
  if (problems.length) return { ...blank(), name: plan.name, warnings: problems };
  const fields = new Set<string>();
  let attached = 0;
  const entry = (x: DocSubitem) => {
    // Who made it shows in the Item's window.
    Object.keys(creditOf(x).rest).forEach((k) => fields.add(k));
    attached += x.attachments.filter((a) => isAttachmentLink(a.url)).length;
    return { title: x.title, done: x.done, comments: x.comments.map((c) => ({ text: c.text, depth: c.depth })) };
  };
  for (const l of doc.lists) {
    const list: PlanList = { name: l.name, statusRole: roleFor(l.name), items: [] };
    for (const it of l.items) {
      it.labels.forEach((n) => addLabel(plan, n));
      it.subitems.forEach((s) => s.labels.forEach((n) => addLabel(plan, n)));
      list.items.push({ ...entry(it), labels: it.labels, subitems: it.subitems.map(entry) });
    }
    plan.lists.push(list);
  }
  // An Item whose credit says two things is a question, asked under the warnings.
  const credits = docEntries(doc).flatMap((it, at) => {
    const { credit: line, clash: details } = creditOf(it);
    return details ? [{ at, title: it.title, line, details }] : [];
  });
  if (credits.length) {
    plan.credits = credits;
    const asked = new Set(docEntries(doc).map(clashText));
    plan.warnings = plan.warnings.filter((w) => !asked.has(w));
  }
  if (fields.size) plan.warnings.push(`Fields Todoi doesn't show yet are kept with their Items for export: ${[...fields].sort().join(", ")}`);
  if (attached) plan.warnings.push(`${count(attached, "attachment link")} ${attached === 1 ? "comes" : "come"} along as ${attached === 1 ? "a link" : "links"}. The files themselves aren't copied`);
  return plan;
}

/** A file's name without its extension: the Project's name when the file names none. */
const baseName = (fileName?: string | null) => fileName?.replace(/\.[^.]+$/, "") ?? "";

/** An Embridge or todoi file as Review shows it; too large or refused, the reason why. */
function planFromFile(format: FileFormat, text: string, fallback: string): ReviewPlan {
  const sizeProblem = textSizeProblem(text);
  if (sizeProblem) return { ...blank(), name: fallback, warnings: [sizeProblem] };
  try {
    const { doc, warnings } = readDoc(format, text);
    const plan = docToPlan(doc, warnings, fallback);
    if (!plan.name) plan.warnings.push(NO_TITLE);
    return plan;
  } catch (e) {
    if (!(e instanceof ProjectFileError)) throw e;
    return { ...blank(), name: fallback, warnings: e.problems };
  }
}

/**
 * Embridge Markdown (github.com/embridge-foundation/embridge): `# List` headings, `- [ ]` items, metadata lines, `>` comments.
 * `bullets: true` reads `*` and `+` bullets as Items too (Review's "Import these lines as Items"); by default they are
 * left out with a warning, as the spec reads them.
 */
export function parseMarkdown(text: string, fileName?: string | null, { bullets = false }: { bullets?: boolean } = {}): ReviewPlan {
  const fallback = baseName(fileName);
  if (isLegacyMarkdown(text)) {
    const plan = parseLegacyMarkdown(text);
    return plan.name || !fallback ? plan : { ...plan, name: fallback, warnings: plan.warnings.filter((w) => w !== NO_TITLE) };
  }
  if (bullets) return planFromFile("embridge", bulletsAsItems(text), fallback);
  const plan = planFromFile("embridge", text, fallback);
  const plainBullets = plan.doc ? plainBulletLines(text).length : 0;
  return plainBullets ? { ...plan, plainBullets } : plan;
}

/** The dialect this app exported before it wrote Embridge: `# Project` · `## List` · `- [ ] KEY Title — High · due 2026-09-12 · #design` (keys are dropped) · indented `- [ ]` subitems. */
function parseLegacyMarkdown(text: string): ImportPlan {
  const plan = blank();
  let list: PlanList | null = null;
  let item: PlanItem | null = null;
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (const raw of lines) {
    const h1 = /^#\s+(.+)$/.exec(raw);
    if (h1) {
      plan.name = h1[1]!.trim();
      continue;
    }
    const h2 = /^##\s+(.+)$/.exec(raw);
    if (h2) {
      list = { name: h2[1]!.trim(), statusRole: roleFor(h2[1]!), items: [] };
      plan.lists.push(list);
      item = null;
      continue;
    }
    const sub = /^(\s{2,}|\t)-\s+\[( |x|X)\]\s+(.+)$/.exec(raw);
    if (sub && item) {
      item.subitems.push({ title: sub[3]!.trim(), done: sub[2] !== " " });
      continue;
    }
    const li = /^-\s+\[( |x|X)\]\s+(.+)$/.exec(raw);
    if (li) {
      if (!list) {
        list = { name: "Imported", items: [] };
        plan.lists.push(list);
      }
      const [body, meta] = li[2]!.split(/\s+—\s+/);
      let title = body!.trim();
      const key = /^[A-Z][A-Z0-9]{1,5}-\d+\s+/.exec(title);
      if (key) title = title.slice(key[0].length);
      item = { title, labels: [], done: li[1] !== " ", subitems: [] };
      for (const part of (meta ?? "").split(/\s+·\s+/).map((p) => p.trim()).filter(Boolean)) {
        if (part.startsWith("#")) {
          item.labels.push(part.slice(1));
          addLabel(plan, part.slice(1));
        } else if (/^due\s+/i.test(part)) item.due = isoOf(part.replace(/^due\s+/i, ""));
        else if (PRIORITY_WORDS[part.toLowerCase()]) item.priority = PRIORITY_WORDS[part.toLowerCase()];
        else if (part.startsWith("@")) item.assignee = part.slice(1);
        else plan.warnings.push(`“${title}”: “${part}” isn't a property Todoi reads, so it's left out`);
      }
      list.items.push(item);
      continue;
    }
    if (item && raw.trim() && !raw.startsWith("#")) item.description = `${item.description ? item.description + "\n" : ""}${raw.trim()}`;
    else if (!item && !list && raw.trim() && plan.name) plan.description = `${plan.description ? plan.description + "\n" : ""}${raw.trim()}`;
  }
  if (!plan.name) plan.warnings.push(NO_TITLE);
  return plan;
}

/** A todoi project file (schema/project-v1.json) in JSON or YAML; `{` first means JSON. */
const NOT_JSON = "This isn't JSON. Todoi reads its project file as JSON";

/**
 * A todoi file, in the formats switched on (comingSoon.ts): with one, the text is read as that format and its reader
 * says what's wrong; with both, a text that opens with { or [ is JSON and any other YAML.
 */
export function parseProjectFile(text: string, fileName?: string | null, formats: ReadonlyArray<"json" | "yaml"> = ["json", "yaml"]): ReviewPlan {
  const fallback = baseName(fileName);
  const json = /^\s*[{[]/.test(text);
  // While YAML isn't offered, a text that isn't JSON is said to be that, not given the JSON reader's syntax error.
  if (!json && !formats.includes("yaml")) return { ...blank(), name: fallback, warnings: [NOT_JSON] };
  return planFromFile(formats.length === 1 ? formats[0]! : json ? "json" : "yaml", text, fallback);
}

interface TrelloBoard {
  name?: string;
  desc?: string;
  lists?: Array<{ id: string; name: string; closed?: boolean; pos?: number }>;
  cards?: Array<{ id: string; name: string; desc?: string; idList: string; closed?: boolean; due?: string | null; dueComplete?: boolean; labels?: Array<{ name?: string; color?: string | null }>; idChecklists?: string[]; idMembers?: string[] }>;
  checklists?: Array<{ id: string; idCard: string; checkItems?: Array<{ name: string; state: string; pos?: number }> }>;
  members?: Array<{ id: string; fullName?: string; username?: string }>;
}
const TRELLO_COLORS: Record<string, LabelColor> = { green: "green", yellow: "yellow", orange: "orange", red: "red", purple: "purple", blue: "blue", sky: "teal", lime: "lime", pink: "pink", black: "gray" };

/** A Trello board export (Menu › More › Print and export › Export as JSON). */
export function parseTrello(json: string): ImportPlan {
  const plan = blank();
  let b: TrelloBoard;
  try {
    b = JSON.parse(json) as TrelloBoard;
  } catch {
    plan.warnings.push("Not valid JSON");
    return plan;
  }
  plan.name = b.name ?? "Trello import";
  plan.description = b.desc || undefined;
  const members = new Map((b.members ?? []).map((m) => [m.id, m.fullName ?? m.username ?? "Member"]));
  const checklists = new Map((b.checklists ?? []).map((c) => [c.id, c]));
  const lists = (b.lists ?? []).filter((l) => !l.closed).sort((a, c) => (a.pos ?? 0) - (c.pos ?? 0));
  const byList = new Map(lists.map((l) => [l.id, { name: l.name, statusRole: roleFor(l.name), items: [] as PlanItem[] }]));
  let skipped = 0;
  for (const c of b.cards ?? []) {
    const target = byList.get(c.idList);
    if (!target || c.closed) {
      skipped++;
      continue;
    }
    const labels = (c.labels ?? []).map((l) => l.name?.trim() || (l.color ?? "label")).filter(Boolean);
    labels.forEach((n, i) => addLabel(plan, n, TRELLO_COLORS[c.labels?.[i]?.color ?? ""]));
    const subs = (c.idChecklists ?? []).flatMap((id) => (checklists.get(id)?.checkItems ?? []).sort((x, y) => (x.pos ?? 0) - (y.pos ?? 0)).map((ci) => ({ title: ci.name, done: ci.state === "complete" })));
    target.items.push({ title: c.name, description: c.desc || undefined, due: isoOf(c.due ?? null), labels, assignee: c.idMembers?.[0] ? members.get(c.idMembers[0]) : null, done: !!c.dueComplete, subitems: subs });
  }
  plan.lists = [...byList.values()];
  if (skipped) plan.warnings.push(`${count(skipped, "archived card")} left out`);
  if ((b.cards ?? []).some((c) => (c.idMembers?.length ?? 0) > 1)) plan.warnings.push("Cards with several members keep only the first as assignee");
  return plan;
}

/** RFC 4180-ish CSV → rows of cells. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const src = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (q) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const COLS: Record<string, string[]> = { title: ["title", "name", "item", "card", "summary"], list: ["list", "column", "status", "stage"], start: ["start", "start date"], due: ["due", "due date", "deadline"], labels: ["labels", "label", "tags"], assignee: ["assignee", "assigned", "owner", "member"], priority: ["priority"], description: ["description", "notes", "body"], done: ["done", "completed", "complete"] };

/**
 * Header row names the columns (Title, List, Start, Due, Labels, Assignee, Priority, Description, Done); the rest are ignored.
 * Status is the List when there is no List column; beside one (todoi's own CSV export) it is the Item's Status, and Done marks it done.
 * With Id and Parent columns, as todoi 0.1.0 exports them, a row whose Parent is another row's Id is that Item's Subitem.
 */
export function parseCsv(text: string, name = "CSV import"): ImportPlan {
  const plan = blank();
  plan.name = name;
  const rows = parseCsvRows(text);
  const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  const col = (k: string) => header.findIndex((h) => COLS[k]!.includes(h));
  const ti = col("title");
  if (ti < 0) {
    plan.warnings.push("No Title column — the first row must name the columns");
    return plan;
  }
  // Status names the List only when no other List column is there, in whichever order the columns come.
  const placed = header.findIndex((h) => h !== "status" && COLS.list!.includes(h));
  const li = placed >= 0 ? placed : col("list"), di = col("due"), lbi = col("labels"), ai = col("assignee"), pi = col("priority"), dsi = col("description"), doi = col("done");
  const si = placed >= 0 ? header.indexOf("status") : -1;
  const sti = col("start");
  const nested = header.includes("id") && header.includes("parent");
  const ii = nested ? header.indexOf("id") : -1, pai = nested ? header.indexOf("parent") : -1;
  const ignored = header.filter((h, i) => ![ti, li, si, sti, di, lbi, ai, pi, dsi, doi, ii, pai].includes(i) && h);
  if (ignored.length) plan.warnings.push(`Ignored column${ignored.length === 1 ? "" : "s"}: ${ignored.join(", ")}`);
  const entries: Array<{ item: PlanItem; listName: string; id: string; parent: string }> = [];
  for (const r of rows.slice(1)) {
    const title = r[ti]?.trim();
    if (!title) continue;
    const labels = lbi >= 0 ? (r[lbi] ?? "").split(/[;,]/).map((x) => x.trim()).filter(Boolean) : [];
    labels.forEach((n) => addLabel(plan, n));
    const doneRaw = doi >= 0 ? (r[doi] ?? "").trim().toLowerCase() : "";
    const status = si >= 0 ? roleFor(r[si] ?? "") : null;
    // An export joins several assignees with "; ": the first is kept, as Trello's first member is. A comma stays ("Doe, Jane").
    const assignee = ai >= 0 ? (r[ai] ?? "").split(";")[0]!.trim() || null : null;
    const due = di >= 0 ? isoOf(r[di]) : null;
    let start = sti >= 0 ? isoOf(r[sti]) : null;
    if (start && due && start > due) {
      plan.warnings.push(`“${cut(title, 40)}” started after it was due, so its start date is left out`);
      start = null;
    }
    const item: PlanItem = { title, description: dsi >= 0 ? r[dsi]?.trim() || undefined : undefined, start, due, labels, assignee, priority: pi >= 0 ? (PRIORITY_WORDS[(r[pi] ?? "").trim().toLowerCase()] ?? null) : null, status, done: ["yes", "true", "1", "x", "done"].includes(doneRaw) || isClosedStatus(status), subitems: [] };
    entries.push({ item, listName: (li >= 0 && r[li]?.trim()) || "Imported", id: r[ii]?.trim() ?? "", parent: r[pai]?.trim() ?? "" });
  }
  const byId = new Map(entries.filter((e) => e.id).map((e) => [e.id, e]));
  /** The Item a row sits under, however deep; null for an Item of its own, and for rows that name each other in a circle. */
  const topOf = (entry: (typeof entries)[number]) => {
    const seen = new Set([entry]);
    let top = entry;
    for (let up = byId.get(top.parent); up; up = byId.get(top.parent)) {
      if (seen.has(up)) return null;
      seen.add(up);
      top = up;
    }
    return top === entry ? null : top;
  };
  const byList = new Map<string, PlanList>();
  for (const entry of entries) {
    const { item, listName } = entry;
    const top = topOf(entry);
    if (top) {
      const { subitems: _none, ...subitem } = item;
      top.item.subitems.push(subitem);
      if (byId.get(entry.parent) !== top) plan.warnings.push(`“${cut(item.title, 40)}” was a Subitem of a Subitem, so it's now a Subitem of “${cut(top.item.title, 40)}”. Todoi has two levels: Items and Subitems`);
      continue;
    }
    let list = byList.get(listName);
    if (!list) {
      list = { name: listName, statusRole: roleFor(listName), items: [] };
      byList.set(listName, list);
    }
    list.items.push(item);
  }
  plan.lists = [...byList.values()];
  return plan;
}

export const planCounts = (plan: ImportPlan) => {
  const items = plan.lists.reduce((n, l) => n + l.items.length, 0);
  const subitems = plan.lists.reduce((n, l) => n + l.items.reduce((m, it) => m + it.subitems.length, 0), 0);
  const comments = plan.lists.reduce((n, l) => n + l.items.reduce((m, it) => m + (it.comments?.length ?? 0) + it.subitems.reduce((k, s) => k + (s.comments?.length ?? 0), 0), 0), 0);
  return { lists: plan.lists.length, items, subitems, labels: plan.labels.length, comments };
};
