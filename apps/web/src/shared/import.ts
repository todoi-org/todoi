// The import plan: what the client's parsers (Trello, CSV, older Markdown) produce and the Review step shows,
// sent as one request so the server creates the project, lists, labels, items and subitems in a
// single transaction. A todoi file or an Embridge file is sent as its project document instead, and the server
// writes it as it is (services/projectDoc.ts), so ids, custom fields, every assignee, attachment links and a
// Subitem's own properties arrive. Spec: DESIGN.md › Storage & sync › Import.
import { z } from "zod";

import { LIMITS } from "./limits";

import { ITEM_PRIORITIES, LABEL_COLORS } from "./enums";
import { ITEM_STATUSES } from "./item-status";
import { dateRangeIssue, idSchema, isoDateSchema, titleSchema } from "./items";
import { creditClashes } from "./projectDoc/credit";
import { charCount, cut, docEntries, docProblems, MAX_ADDRESS_LENGTH, projectDocSchema, type DocSubitem, type ProjectDoc } from "./projectDoc/model";
import { name } from "./projects";

/** What one import takes at most, from a plan or a document alike. */
export const IMPORT_LIMITS = { lists: 50, itemsPerList: 5000, subitemsPerItem: 500, commentsPerItem: 200, labels: 5000, assigneesPerItem: 50, attachmentsPerItem: 100, fieldsPerItem: 100 } as const;
/**
 * The largest import request. A document spells out every Item (about 220 bytes for one with a title alone), so
 * this holds IMPORT_LIMITS' 50 Lists of 5,000 such Items: a 1.4 MB file of 80,000 short Items is about 18 MB sent.
 */
export const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
/** The longest a name (an assignee, a Comment's author, a custom field's name) and a Comment's time may be in an import, as in a plan. */
const IMPORT_NAME = 120, IMPORT_TIME = 40;

/** A comment from the file, written by the person importing; `author`/`at` say who wrote it there and when. */
export const planCommentSchema = z.object({
  text: z.string().trim().min(1).max(LIMITS.comment),
  author: z.string().max(120).nullable().optional(),
  at: z.string().max(40).nullable().optional(),
  /** 1 = a comment, 2+ = a reply to the nearest shallower comment above */
  depth: z.number().int().min(1).max(20).default(1),
});
const planEntrySchema = z.object({
  title: titleSchema,
  done: z.boolean().default(false),
  description: z.string().max(LIMITS.description).optional(),
  start: isoDateSchema.nullable().optional(),
  due: isoDateSchema.nullable().optional(),
  comments: z.array(planCommentSchema).max(IMPORT_LIMITS.commentsPerItem).optional(),
});
const checkPlanDates = ({ start, due }: z.infer<typeof planEntrySchema>, ctx: z.RefinementCtx) => {
  const issue = dateRangeIssue({ startDate: start, dueDate: due });
  if (issue) ctx.addIssue({ code: "custom", path: ["start"], message: issue.message });
};
const planLabels = z.array(z.string().trim().min(1).max(LIMITS.label)).max(LIMITS.labelsPerItem);
const planProperties = planEntrySchema.extend({
  assignee: z.string().max(120).nullable().optional(),
  priority: z.enum(ITEM_PRIORITIES).nullable().optional(),
  /** The Item's or Subitem's own Status; null or absent = its list's role */
  status: z.enum(ITEM_STATUSES).nullable().optional(),
});
export const planSubitemSchema = planProperties.extend({ labels: planLabels.optional() }).superRefine(checkPlanDates);
export const planItemSchema = planProperties
  .extend({
    labels: planLabels.default([]),
    subitems: z.array(planSubitemSchema).max(IMPORT_LIMITS.subitemsPerItem).default([]),
  })
  .superRefine(checkPlanDates);
export const planListSchema = z.object({
  name,
  statusRole: z.enum(ITEM_STATUSES).nullable().optional(),
  items: z.array(planItemSchema).max(IMPORT_LIMITS.itemsPerList),
});
export const importPlanSchema = z.object({
  name: z.string().max(120),
  description: z.string().max(5000).optional(),
  lists: z.array(planListSchema).max(IMPORT_LIMITS.lists),
  labels: z.array(z.object({ name: z.string().trim().min(1).max(LIMITS.label), color: z.enum(LABEL_COLORS).optional() })).max(IMPORT_LIMITS.labels),
  warnings: z.array(z.string()).default([]),
});
export type PlanComment = z.infer<typeof planCommentSchema>;
export type PlanSubitem = z.infer<typeof planSubitemSchema>;
export type PlanItem = z.infer<typeof planItemSchema>;
export type PlanList = z.infer<typeof planListSchema>;
export type ImportPlan = z.infer<typeof importPlanSchema>;

/** What a document holds past what one import takes (IMPORT_LIMITS), said as Review says it. */
export function importDocProblems(doc: ProjectDoc): string[] {
  const L = IMPORT_LIMITS, out: string[] = [];
  const n = (v: number) => v.toLocaleString("en");
  if (doc.lists.length > L.lists) out.push(`The file has ${n(doc.lists.length)} Lists; an import takes at most ${n(L.lists)}`);
  const labels = new Set<string>();
  for (const l of doc.lists) {
    if (l.items.length > L.itemsPerList) out.push(`The List “${cut(l.name, 40)}” has ${n(l.items.length)} Items; an import takes at most ${n(L.itemsPerList)} in a List`);
    for (const it of l.items) {
      if (it.subitems.length > L.subitemsPerItem) out.push(`“${cut(it.title, 40)}” has ${n(it.subitems.length)} Subitems; an import takes at most ${n(L.subitemsPerItem)} on an Item`);
      for (const x of [it, ...it.subitems]) {
        const title = `“${cut(x.title, 40)}”`;
        for (const label of x.labels) labels.add(label.normalize("NFC").toLowerCase());
        if (x.comments.length > L.commentsPerItem) out.push(`${title} has ${n(x.comments.length)} Comments; an import takes at most ${n(L.commentsPerItem)} on an Item`);
        // What todoi keeps with the Item for export is bounded as the rest is: by count, and by length (once an Item).
        if (x.assignees.length > L.assigneesPerItem) out.push(`${title} has ${n(x.assignees.length)} assignees; an import takes at most ${n(L.assigneesPerItem)} on an Item`);
        if (x.attachments.length > L.attachmentsPerItem) out.push(`${title} has ${n(x.attachments.length)} attachments; an import takes at most ${n(L.attachmentsPerItem)} on an Item`);
        const fields = Object.entries(x.fields);
        if (fields.length > L.fieldsPerItem) out.push(`${title} has ${n(fields.length)} custom fields; an import takes at most ${n(L.fieldsPerItem)} on an Item`);
        const long: Array<[string, string | null, number]> = [
          ...x.assignees.map((a): [string, string, number] => [`the assignee “${cut(a, 20)}”`, a, IMPORT_NAME]),
          ...x.attachments.flatMap((a): Array<[string, string, number]> => [[`the attachment name “${cut(a.label, 20)}”`, a.label, LIMITS.caption], [`the attachment address “${cut(a.url, 20)}”`, a.url, MAX_ADDRESS_LENGTH]]),
          ...fields.flatMap(([k, v]): Array<[string, string, number]> => [[`the custom field name “${cut(k, 20)}”`, k, IMPORT_NAME], [`the custom field “${cut(k, 20)}”`, v, LIMITS.comment]]),
          ...x.comments.flatMap((c): Array<[string, string | null, number]> => [["a Comment's author", c.author, IMPORT_NAME], ["a Comment's time", c.at, IMPORT_TIME]]),
        ];
        const over = long.find(([, v, max]) => v !== null && charCount(v) > max);
        if (over) out.push(`${title}: ${over[0]} is ${n(charCount(over[1]!))} characters long; an import takes at most ${n(over[2])}`);
        const range = dateRangeIssue({ startDate: x.start, dueDate: x.due });
        if (range) out.push(`${title}: ${range.message.charAt(0).toLowerCase()}${range.message.slice(1)}`);
      }
    }
  }
  if (labels.size > L.labels) out.push(`The file has ${n(labels.size)} Labels; an import takes at most ${n(L.labels)}`);
  return out;
}

/**
 * What every reader does with a file's text, done again for a document sent as it is, before it is checked: titles,
 * List names, Labels and assignees trimmed, an assignee's "@" dropped, a blank assignee left out, an assignee there
 * twice once, and a Label there twice (without case, composed or not) once.
 */
export function tidyImportDoc(doc: ProjectDoc): ProjectDoc {
  const tidy = <T extends DocSubitem>(it: T): T => {
    const seen = new Set<string>();
    const labels = it.labels
      .map((l) => l.trim())
      .filter((l) => {
        const k = l.normalize("NFC").toLowerCase();
        if (!l || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    const assignees = [...new Set(it.assignees.map((a) => a.trim().replace(/^@/, "").trim()).filter(Boolean))];
    return { ...it, title: it.title.trim(), labels, assignees };
  };
  return { ...doc, lists: doc.lists.map((l) => ({ ...l, name: l.name.trim(), items: l.items.map((it) => ({ ...tidy(it), subitems: it.subitems.map(tidy) })) })) };
}

/**
 * A document to import, tidied as a reader would: what the app itself would accept (docProblems), within one import's
 * limits. One Item's credit that says two things is settled in Review (credit.ts › settleCredits), so never here.
 */
export const importDocSchema = projectDocSchema.transform(tidyImportDoc).superRefine((doc, ctx) => {
  for (const message of [...docProblems(doc), ...importDocProblems(doc), ...creditClashes(doc)]) ctx.addIssue({ code: "custom", message });
});

export const importProjectSchema = z
  .object({
    id: idSchema,
    groupId: idSchema,
    name,
    /** What a Trello board, a CSV file or an older Markdown export makes */
    plan: importPlanSchema.optional(),
    /** A todoi file or an Embridge file, as its codec reads it */
    doc: importDocSchema.optional(),
  })
  .refine((v) => !v.plan !== !v.doc, { message: "Send the import as a plan or as a document" });
export type ImportProjectInput = z.infer<typeof importProjectSchema>;

/** Who imports, as an assignee in the file may name them */
export interface Importer {
  name: string;
  nickname?: string | null;
  email: string;
}

/**
 * An import makes a new Project whose only member is the person importing, so an assignee is kept only when it
 * names them: their full name, first name, handle or email (or its part before the @), in any case, an @ in front allowed.
 */
export function namesImporter(assignee: string | null | undefined, me: Importer): boolean {
  const norm = (s: string | null | undefined) => (s ?? "").trim().replace(/^@/, "").toLowerCase();
  const who = norm(assignee);
  if (!who) return false;
  const email = norm(me.email);
  return [norm(me.name), norm(me.name.split(/\s+/)[0]), norm(me.nickname), email, email.split("@")[0]].some((n) => !!n && n === who);
}

/** Items and Subitems whose assignee names someone other than the person importing: they arrive unassigned. */
export const othersAssigned = (plan: ImportPlan, me: Importer) => plan.lists.reduce((n, l) => n + l.items.flatMap((it) => [it, ...it.subitems]).filter((it) => it.assignee?.trim() && !namesImporter(it.assignee, me)).length, 0);

/** Items and Subitems of a document that name an assignee other than the person importing: the names are kept for export. */
export const othersAssignedInDoc = (doc: ProjectDoc, me: Importer) =>
  docEntries(doc).filter((x) => x.assignees.some((a) => a.trim() && !namesImporter(a, me))).length;

/** An imported comment's body: who wrote it in the file and when, above the text, so nothing is lost. */
export function importedCommentBody(c: Pick<PlanComment, "text" | "author" | "at">): string {
  const by = [c.author && `**${c.author}**`, c.at].filter(Boolean).join(" · ");
  return by ? `${by}\n\n${c.text}` : c.text;
}
