// Export builders: an item (with subitems, description, attachments, comments) as a Markdown document; the whole
// Project, a view (the items shown, filters and sort applied) or an Item as a project document, written as Embridge
// Markdown, YAML or JSON (all three import back); or rows of CSV (Title, List, Status, Priority, Due, Labels, Assignee,
// Key). Project documents come from the server's read of the Project (`fetchProjectFile`):
// a view or an Item is a selection of it. PDF goes through the browser print pipeline. The account-wide exports come
// from the server (`downloadAccountExport`). Spec: DESIGN.md › Export & print.
import { importDocProblems, tidyImportDoc } from "../../shared/import";
import { statusForDone } from "../../shared/item-status";
import { storedCredit } from "../../shared/projectDoc/credit";
import { fromEmbridge, UNNAMED_LIST, toEmbridge } from "../../shared/projectDoc/embridge";
import { fromJson, toJson } from "../../shared/projectDoc/json";
import { canonicalDoc } from "../../shared/projectDoc/normalize";
import { docEntries, docItem, docSubitem, docProblems, type DocAttachment, type DocComment, type DocItem, type DocParse, type DocSubitem, type ProjectDoc } from "../../shared/projectDoc/model";
import { textSizeProblem } from "../../shared/projectDoc/strict";
import { api, apiError, ApiError, errorMessage, type Item, type Label } from "../data/api";
import { STATUSES } from "../design/core/statuses";
import { isStaleBuildError } from "../staleBuild";
import { notifyFailure, useFeedback } from "./feedback";
import { PRIORITY_LABEL, keyOf, type Person } from "./items";

export interface ExportContext {
  prefix: string;
  labels: Label[];
  people: Person[];
  listName: (listId: string) => string;
}

const statusName = (it: Pick<Item, "status" | "done">) => STATUSES.find((s) => s.id === (it.status ?? (it.done ? "DONE" : null)))?.name ?? "";
const labelNames = (it: Item, ctx: ExportContext) => it.labelIds.map((id) => ctx.labels.find((l) => l.id === id)?.name).filter((x): x is string => !!x);
const assigneeNames = (it: Item, ctx: ExportContext) => it.assigneeIds.map((id) => ctx.people.find((p) => p.id === id)?.name).filter((x): x is string => !!x);

/** One item as Markdown: heading with key, a property line, the description, subitems as a task list, attachments, comments. */
export function itemToMarkdown(it: Item, ctx: ExportContext, extra: { subitems?: Item[]; attachments?: Array<{ name: string; url?: string }>; comments?: Array<{ author: string; body: string; date: string }> } = {}): string {
  const key = keyOf(it, ctx.prefix);
  const out: string[] = [`# ${key ? `${key} ` : ""}${it.title}`, ""];
  const props = [`List: ${ctx.listName(it.listId)}`, statusName(it) && `Status: ${statusName(it)}`, it.priority && `Priority: ${PRIORITY_LABEL[it.priority]}`, it.startDate && `Start: ${it.startDate}`, it.dueDate && `Due: ${it.dueDate}`, labelNames(it, ctx).length && `Labels: ${labelNames(it, ctx).join(", ")}`, assigneeNames(it, ctx).length && `Assignees: ${assigneeNames(it, ctx).join(", ")}`].filter(Boolean);
  out.push(props.join(" · "), "");
  if (it.description?.trim()) out.push(it.description.trim(), "");
  if (extra.subitems?.length) {
    out.push("## Subitems", "", ...extra.subitems.map((s) => `- [${s.done ? "x" : " "}] ${s.title}`), "");
  }
  if (extra.attachments?.length) out.push("## Attachments", "", ...extra.attachments.map((a) => (a.url ? `- [${a.name.replace(/[\\[\]]/g, "\\$&")}](<${a.url}>)` : `- ${a.name}`)), "");
  if (extra.comments?.length) {
    out.push("## Comments", "");
    for (const c of extra.comments) out.push(`**${c.author}** · ${c.date}`, "", c.body.trim(), "");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

/** What an Item is in a project document, from what the app has: its properties by name, its key (no file id), who made it and its other fields. */
const docProps = (it: Item, ctx: ExportContext): Partial<DocSubitem> => ({ key: keyOf(it, ctx.prefix) ?? null, done: it.done, status: statusForDone(it.done, it.status), priority: it.priority, start: it.startDate, due: it.dueDate, dueTime: it.dueDate ? (it.dueTime ?? null) : null, labels: labelNames(it, ctx), assignees: assigneeNames(it, ctx), description: it.description?.trim() || null, ...storedCredit(it.syncExtra?.fields ?? {}, it.creator?.ai) });
const toDocSubitem = (it: Item, ctx: ExportContext): DocSubitem => docSubitem(it.title, docProps(it, ctx));

/** The whole Project as the server reads it for a download, with each row's file id. */
export interface ProjectFile {
  doc: ProjectDoc;
  /** List and Item row id → file id */
  fileIds: Record<string, string>;
}
export async function fetchProjectFile(projectId: string): Promise<ProjectFile> {
  const res = await api.api.projects[":id"].document.$get({ param: { id: projectId } });
  if (!res.ok) throw await apiError(res);
  return (await res.json()) as ProjectFile;
}

/**
 * A selection of a Project (a view, an Item) as a project document: the Items given, in the order given, each with
 * its Subitems and all their details (Comments, attachments, fields, file ids) as the Project's own document has them,
 * so an Item reads the same whichever door it leaves by. It says it's a selection: it says nothing of what it leaves out.
 * An Item the document doesn't hold (just made, say) is written from what the app shows.
 */
export function selectionDoc(file: ProjectFile, lists: Array<{ listId?: string | null; name: string; items: Item[] }>, ctx: ExportContext, projectItems: readonly Item[] = [], requireDetails = false): ProjectDoc {
  const byFileId = new Map<string, DocItem | DocSubitem>();
  for (const it of docEntries(file.doc)) if (it.id) byFileId.set(it.id, it);
  const children = (parent: Item) => projectItems.filter((c) => c.parentItemId === parent.id).sort((a, b) => a.position - b.position);
  const pick = (it: Item): DocItem => {
    const known = byFileId.get(file.fileIds[it.id] ?? "");
    if (known) return "subitems" in known ? known : { ...known, subitems: [] };
    if (requireDetails) throw new Error(`The details for “${it.title}” aren't on this device yet. Try again after they are sent.`);
    return docItem(it.title, { ...docProps(it, ctx), subitems: children(it).map((c) => toDocSubitem(c, ctx)) });
  };
  return canonicalDoc({
    title: file.doc.title,
    uuid: file.doc.uuid,
    scope: "selection",
    lists: lists.map((l) => ({ id: (l.listId && file.fileIds[l.listId]) || null, name: l.name, items: l.items.map(pick) })),
  });
}

/** An Item outside any Project (the Inbox) as a selection: its List holding only it, with its Subitems, Comments and attachment links. */
export function itemToDoc(title: string, it: Item, ctx: ExportContext, extra: { subitems?: Item[]; attachments?: DocAttachment[]; comments?: DocComment[] } = {}): ProjectDoc {
  const item = docItem(it.title, { ...docProps(it, ctx), comments: extra.comments ?? [], attachments: extra.attachments ?? [], subitems: (extra.subitems ?? []).map((s) => toDocSubitem(s, ctx)) });
  return canonicalDoc({ title, uuid: null, scope: "selection", lists: [{ id: null, name: ctx.listName(it.listId) || UNNAMED_LIST, items: [item] }] });
}

/** The formats a project document is written in: Embridge Markdown (what Import reads) or the todoi project file as YAML or JSON. */
export type DocFormat = "md" | "yaml" | "json";
const DOC_MIME: Readonly<Record<DocFormat, string>> = { md: "text/markdown", yaml: "application/yaml", json: "application/json" };

/** A format's writer and reader. YAML's load when first used, so they stay out of the app's first load. `minor`: the newest version a JSON file may say (docToFile). */
async function docCodec(format: DocFormat, minor?: number): Promise<{ write: (doc: ProjectDoc) => string; read: (text: string) => DocParse }> {
  if (format === "md") return { write: (d) => toEmbridge(d), read: (t) => fromEmbridge(t) };
  if (format === "json") return { write: (d) => toJson(d, { minor }), read: fromJson };
  const { fromYaml, toYaml } = await import("../../shared/projectDoc/yaml");
  return { write: toYaml, read: fromYaml };
}

/** A project document as text. */
export const docToText = async (format: DocFormat, doc: ProjectDoc): Promise<string> => (await docCodec(format)).write(doc);

/** A download Import wouldn't take back (past its limits, or text the app refuses): trying again writes the same file. */
export class ExportRefused extends Error {
  override name = "ExportRefused";
}

/** Check the actual download against Review's limits, before handing it to the browser. */
export async function exportDocText(format: DocFormat, doc: ProjectDoc, minor?: number): Promise<string> {
  const codec = await docCodec(format, minor);
  const text = codec.write(doc);
  const sizeProblem = textSizeProblem(text);
  const trySmaller = (problem: string) => new ExportRefused(`${problem}. Export a smaller selection or use Settings › Storage & sync › Export everything.`);
  if (sizeProblem) throw trySmaller(sizeProblem);
  const parsed = tidyImportDoc(codec.read(text).doc);
  const [problem] = [...docProblems(parsed), ...importDocProblems(parsed)];
  if (problem) throw trySmaller(problem);
  return text;
}

const cell = (v: string | null | undefined) => {
  const s = v ?? "";
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per item. */
export function itemsToCsv(items: Item[], ctx: ExportContext): string {
  const rows = [["Title", "List", "Status", "Priority", "Due", "Labels", "Assignee", "Key"]];
  for (const it of items) rows.push([it.title, ctx.listName(it.listId), statusName(it), it.priority ? PRIORITY_LABEL[it.priority] : "", it.dueDate ?? "", labelNames(it, ctx).join("; "), assigneeNames(it, ctx).join("; "), keyOf(it, ctx.prefix) ?? ""]);
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}

/** Build a re-importable project file and hand it to the browser. */
export const downloadDoc = (slug: string, format: DocFormat, doc: ProjectDoc, minor?: number) => exportDocText(format, doc, minor).then((text) => downloadText(`${slug}.${format}`, text, DOC_MIME[format]));

/**
 * Whether the same download can work another time: not for a file Import wouldn't take back (it comes out the same), a
 * request the server refused (4xx: signed out, no access, the Project gone; as for uploads) or a tab on an old build.
 */
const retriable = (error: unknown) => !(error instanceof ExportRefused || (error instanceof ApiError && error.status >= 400 && error.status < 500) || isStaleBuildError(error));

/**
 * Run a project-file download: `done` once the browser has the file, else a failure toast ("Couldn't export as JSON:
 * <reason>"). When another try can work (the Project's document didn't load, an Item's details hadn't synced yet), it
 * offers Retry, which runs the whole download again and reads the document anew. Otherwise it is any failed request's
 * toast (notifyFailure): the reason, and Log in when the session ended.
 */
export function runDownload(format: string, download: () => Promise<void>, done: () => void): void {
  const attempt = () =>
    void download().then(done, (error: unknown) => {
      const prefix = `Couldn't export as ${format.toUpperCase()}: `;
      if (!retriable(error)) return notifyFailure(error, prefix);
      const retry = () => {
        useFeedback.getState().dismiss();
        attempt();
      };
      useFeedback.getState().notify({ message: prefix + errorMessage(error), icon: "circle-alert", undo: retry, actionLabel: "Retry", standalone: true });
    });
  attempt();
}

/** Hand the browser a file (text built here, or a Blob the server sent). */
export function downloadText(name: string, text: string | Blob, mime = "text/plain") {
  const blob = typeof text === "string" ? new Blob(mime === "text/csv" ? ["\uFEFF", text] : [text], { type: `${mime};charset=utf-8` }) : text;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The account export the server builds — everything as a restorable .zip, or the calendar as a one-time .ics — handed to the browser; throws the API's reason. */
export async function downloadAccountExport(format: "archive" | "ics") {
  const res = await (format === "ics" ? api.api.me.export.calendar.$get() : api.api.me.export.$get());
  if (!res.ok) throw await apiError(res);
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `todoi-export.${format}`;
  downloadText(name, await res.blob());
}

export const fileSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "export";
