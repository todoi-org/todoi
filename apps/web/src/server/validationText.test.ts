import { describe, expect, it } from "vitest";
import { z } from "zod";

import { nearestField, objectKeys, sentenceOf, unknownFieldsMessage } from "./validationText";

const issueOf = (schema: z.ZodType, input: unknown) => {
  const r = schema.safeParse(input);
  if (r.success) throw new Error("expected a refusal");
  return sentenceOf(r.error.issues[0]!, input);
};

describe("validation sentences", () => {
  it("name the field and what it takes, without library wording", () => {
    const item = z.object({ title: z.string().min(1), priority: z.enum(["URGENT", "HIGH", "MEDIUM", "LOW"]).optional() });
    expect(issueOf(item, {})).toMatch(/^title /);
    expect(issueOf(item, { title: "x", priority: "high" })).toBe("priority must be one of URGENT, HIGH, MEDIUM or LOW");
    for (const text of [issueOf(item, {}), issueOf(item, { title: "x", priority: 3 })]) expect(text).not.toMatch(/Invalid|expected .* received|\/\^/);
  });

  it("find an object's fields through optional and refined schemas", () => {
    expect(objectKeys(z.object({ a: z.string(), b: z.number() }).optional())).toEqual(["a", "b"]);
    expect(objectKeys(z.object({ a: z.string() }).refine(() => true))).toEqual(["a"]);
    expect(objectKeys(z.string())).toBeNull();
  });
});

describe("a field a request doesn't take", () => {
  const known = ["title", "description", "status", "dueDate", "list", "project", "labels"];

  it("suggests the field probably meant: a typo, swapped letters, another casing or spelling", () => {
    expect(["titel", "lsit", "DueDate", "due_date", "label", "statsu"].map((n) => nearestField(n, known))).toEqual(["title", "list", "dueDate", "dueDate", "labels", "status"]);
    expect(["colour", "x", "assignee"].map((n) => nearestField(n, known))).toEqual([null, null, null]);
  });

  it("names the likely field, or else lists the ones it takes", () => {
    expect(unknownFieldsMessage(["titel"], known)).toBe("titel isn't a field of this request. Did you mean title?");
    expect(unknownFieldsMessage(["colour"], known)).toBe("colour isn't a field of this request. It takes title, description, status, dueDate, list, project or labels.");
    expect(unknownFieldsMessage(["a", "b"], ["id"])).toBe("a and b aren't fields of this request.");
  });
});
