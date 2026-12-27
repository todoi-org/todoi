// The examples people copy from the guide: each one imports without a warning, as the credit it shows, and the JSON is
// what Todoi writes. Skipped where the pages are absent, as in the Docker image's sources (.dockerignore).
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { creditOf, whoOf } from "./credit";
import { fromEmbridge, toEmbridge } from "./embridge";
import { fromJson, toJson } from "./json";
import { docEntries, type DocParse } from "./model";
import { canonicalDoc } from "./normalize";

const page = (name: string) => new URL(`../../../../../docs/guide/${name}.md`, import.meta.url);
const blocks = (name: string, lang: string) => [...readFileSync(page(name), "utf8").matchAll(new RegExp(`^\`\`\`${lang}\\n(.*?)^\`\`\``, "gms"))].map((m) => m[1]!);
const file = (item: string) => fromJson(JSON.stringify({ format: "todoi.project", version: 1, minor: 1, title: "P", lists: [{ name: "L", items: [JSON.parse(item)] }] }));

/** The one Item in it, and who it credits, once the file was read without a warning. */
function read({ doc, warnings }: DocParse) {
  expect(warnings).toEqual([]);
  const stored = canonicalDoc(doc), [item, ...others] = docEntries(stored);
  expect(others).toEqual([]);
  const { credit, clash } = creditOf(item!);
  expect(clash).toBeNull();
  return { stored, item: item!, who: whoOf(credit, () => undefined) };
}
const who = { name: "Robin", agent: "Scout", model: "Claude Opus 5.6", for: [{ name: "martin" }] };
const ai = { provider: "Claude", model: "Opus", version: "5.6" };

describe.skipIf(!["project-file", "import-and-export"].every((name) => existsSync(page(name))))("the guide's examples", () => {
  it("the minimal project file is what Todoi writes", () => {
    const [minimal] = blocks("project-file", "json");
    expect(toJson(read(fromJson(minimal!)).stored)).toBe(minimal);
  });

  it("the JSON Item is what Todoi writes, with the whole credit", () => {
    const [, example, ...more] = blocks("project-file", "json");
    expect(more).toEqual([]);
    const { stored, who: made } = read(file(example!));
    expect(made).toEqual({ ...who, ai });
    const written = JSON.parse(toJson(stored));
    expect(written.minor).toBe(1);
    expect(`${JSON.stringify(written.lists[0].items[0], null, 2)}\n`).toBe(example);
  });

  it.each(["project-file", "import-and-export"])("the Markdown in %s says the same credit, as Todoi writes it", (name) => {
    const [example, ...more] = blocks(name, "markdown");
    expect(more).toEqual([]);
    const { stored, item, who: made } = read(fromEmbridge(`# L\n${example}`));
    expect(made).toEqual(who);
    expect(toEmbridge(stored)).toContain(example);
    expect(item.fields).toEqual(read(file(blocks("project-file", "json")[1]!)).item.fields);
  });
});
