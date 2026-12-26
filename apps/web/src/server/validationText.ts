// Validation refusals as sentences a person (or a model) can act on. Zod's own messages ("Invalid input: expected string,
// received undefined", a regex) are rewritten from the issue: which field, what it takes, what to do. A schema's own
// message ("Use a real date written as YYYY-MM-DD") is kept as it is. Used by `validate` (errors.ts) for every route.
import type { z } from "zod";

type Issue = z.core.$ZodIssue;

/** Zod's built-in English messages start like this; a schema's own message never does. */
const LIBRARY = /^(Invalid input|Invalid option|Invalid string|Invalid (?:element|key|union)|Too (?:small|big)|Unrecognized key)/;

const TYPES: Record<string, string> = { string: "text", number: "a number", int: "a whole number", boolean: "true or false", array: "a list", object: "an object", bigint: "a number", date: "a date" };

const quote = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));
/** "A, B or C" */
export const choices = (values: readonly unknown[], last = "or") => {
  const shown = values.map(quote);
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} ${last} ${shown.at(-1)}`;
};

const at = (input: unknown, path: readonly PropertyKey[]) => path.reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<PropertyKey, unknown>)[k] : undefined), input);

/** One issue as a sentence. `input` is what was sent, so a missing field reads as missing rather than as the wrong type. */
export function sentenceOf(issue: Issue, input: unknown): string {
  if (!LIBRARY.test(issue.message)) return issue.message;
  const field = issue.path.length ? issue.path.map(String).join(".") : "The request";
  const n = (v: unknown) => Number(v).toLocaleString("en-US");
  switch (issue.code) {
    case "invalid_type": {
      if (at(input, issue.path) === undefined) return `${field} is required`;
      return `${field} must be ${TYPES[issue.expected] ?? issue.expected}`;
    }
    case "invalid_value":
      return issue.values.length === 1 ? `${field} must be ${quote(issue.values[0])}` : `${field} must be one of ${choices(issue.values)}`;
    case "invalid_format": {
      if (issue.format === "regex" && (String((issue as { pattern?: unknown }).pattern ?? "").includes("[A-Za-z0-9_-]{21}") || /(^|\.)(id|[a-z]+Id)$/.test(field))) return `${field} must be a Todoi id (21 letters, digits, _ or -)`;
      if (issue.format === "email") return `${field} must be an email address`;
      if (issue.format === "url") return `${field} must be a web address`;
      if (issue.format === "date" || issue.format === "datetime") return `${field} must be a date written as YYYY-MM-DD`;
      return `${field} isn't in the expected format`;
    }
    case "too_small": {
      const min = n(issue.minimum);
      if (issue.origin === "string") return Number(issue.minimum) <= 1 ? `${field} can't be empty` : `${field} must be at least ${min} characters`;
      if (issue.origin === "array" || issue.origin === "set") return Number(issue.minimum) <= 1 ? `${field} needs at least one entry` : `${field} needs at least ${min} entries`;
      return `${field} must be ${issue.inclusive ? "at least" : "more than"} ${min}`;
    }
    case "too_big": {
      const max = n(issue.maximum);
      if (issue.origin === "string") return `${field} can be at most ${max} characters`;
      if (issue.origin === "array" || issue.origin === "set") return `${field} can have at most ${max} entries`;
      return `${field} must be ${issue.inclusive ? "at most" : "less than"} ${max}`;
    }
    case "unrecognized_keys":
      return `${choices(issue.keys)} ${issue.keys.length === 1 ? "isn't a field" : "aren't fields"} here`;
    case "invalid_union":
      return `${field} isn't one of the shapes this takes`;
    default:
      return issue.message;
  }
}

/** The top-level fields an object schema takes, through refinements and pipes; null when it isn't an object. */
export function objectKeys(schema: unknown): string[] | null {
  let s = schema as { def?: { type?: string; shape?: Record<string, unknown>; in?: unknown; innerType?: unknown }; shape?: Record<string, unknown> } | undefined;
  for (let depth = 0; s && depth < 5; depth++) {
    const def = s.def;
    if (def?.type === "object") return Object.keys(s.shape ?? def.shape ?? {});
    s = (def?.in ?? def?.innerType) as typeof s;
  }
  return null;
}

/** Edits between two short names: a letter added, dropped, changed, or two side by side swapped */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_row, i) => Array.from({ length: b.length + 1 }, (_cell, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  return d[a.length]![b.length]!;
}

/** The field someone most likely meant by a name a request doesn't take (a typo or another casing), or null */
export function nearestField(name: string, known: string[]): string | null {
  const lower = name.toLowerCase();
  const max = name.length > 5 ? 2 : 1;
  let best: string | null = null, bestDistance = max + 1;
  for (const k of known) {
    const d = k.toLowerCase() === lower ? 0 : distance(lower, k.toLowerCase(), max);
    if (d < bestDistance) [best, bestDistance] = [k, d];
  }
  return best;
}

/** The refusal for fields a request doesn't take: the likely field when there's one, else the ones it takes */
export function unknownFieldsMessage(unknown: string[], known: string[]): string {
  const refused = `${choices(unknown, "and")} ${unknown.length === 1 ? "isn't a field" : "aren't fields"} of this request.`;
  const meant = unknown.length === 1 ? nearestField(unknown[0]!, known) : null;
  if (meant) return `${refused} Did you mean ${meant}?`;
  return known.filter((k) => k !== "id").length ? `${refused} It takes ${choices(known)}.` : refused;
}
