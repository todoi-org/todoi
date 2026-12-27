import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";

import { CODECS, codecForPath, FILE_FORMATS } from "./codecs";
import { fromEmbridge } from "./embridge";
import { PROJECT_FILE_MINOR, projectFileJsonSchema, ProjectFileError, setSchemaOrigin } from "./file";
import { fromJson, toJson } from "./json";
import { authorHandle, commentTime, docItem, docSubitem, isAttachmentLink, type ProjectDoc } from "./model";
import { fromYaml, toYaml } from "./yaml";

const rich: ProjectDoc = {
  title: "Website",
  uuid: "0188b200-0000-7000-8000-000000000000",
  lists: [
    {
      id: "w7q2e1b",
      name: "Doing",
      items: [
        docItem("Ship the hero", {
          id: "a1b2c3d",
          key: "WEB-12",
          status: "DOING",
          priority: "URGENT",
          start: "2026-10-01",
          due: "2026-10-03",
          labels: ["design", "no"],
          assignees: ["Sam Reed"],
          description: "Two lines\nwith \"quotes\" and: colons\n  - not a list",
          comments: [{ author: "sam", at: "2026-09-20 14:30", text: "Looks good", depth: 1 }, { author: null, at: null, text: "Agreed", depth: 2 }],
          attachments: [
            { label: "Hero", url: "assets/hero.png", image: true, cover: true, caption: 'The "front", lit', type: "image", id: "att1", description: "Shot on the pad\nmorning light", tooltip: "Hero shot", fields: { credit: "Sam" } },
            { label: "Spec", url: "https://todoi.org/spec", image: false },
          ],
          fields: { ref: "A-7", version: "1.10" },
          subitems: [docSubitem("Crop", { id: "k9x8y7z", done: true, status: "DONE" }), docSubitem("true", { id: "0012" })],
        }),
        docItem("1.10"),
      ],
    },
    { id: null, name: "Empty", items: [] },
  ],
};

describe("codecs", () => {
  it.each(FILE_FORMATS)("%s round-trips a document and writes the same bytes twice", (format) => {
    const codec = CODECS[format];
    const text = codec.serialize(rich);
    const back = codec.parse(text);
    expect(back.warnings).toEqual([]);
    expect(back.doc).toEqual(rich);
    expect(codec.serialize(back.doc)).toBe(text);
  });

  it("converts between formats without loss", () => {
    const fromMd = fromEmbridge(CODECS.embridge.serialize(rich)).doc;
    expect(fromYaml(toYaml(fromJson(toJson(fromMd)).doc)).doc).toEqual(fromMd);
  });

  it("picks a codec by extension", () => {
    expect(codecForPath("todo/Website.MD")?.format).toBe("embridge");
    expect(codecForPath("tasks.yml")?.format).toBe("yaml");
    expect(codecForPath("tasks.json")?.format).toBe("json");
    expect(codecForPath("tasks.txt")).toBeNull();
  });

  it.each(FILE_FORMATS)("%s round-trips a seeded set of 2,048 documents", (format) => {
    let seed = 0x746f646f;
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
    const pick = <T>(values: readonly T[]): T => values[(next() >>> 16) % values.length]!;
    const words = ["Café", "👩‍💻", "東京", "two words", "a,b", 'say "hi"', "a: b", "a\\b", "true"];
    const { serialize, parse } = CODECS[format];
    for (let i = 0; i < 2048; i++) {
      const task = { ...rich.lists[0]!.items[0]! };
      task.title = `Task ${pick(words)}`;
      task.description = pick([null, `Use ${pick(words)}\nthen ${pick(words)}`, i % 127 === 0 ? "é".repeat(12_000) : pick(words)]);
      task.labels = pick([[], ["alpha", "web"], ["design"]]);
      task.priority = pick([null, "LOW", "URGENT"]);
      task.dueTime = pick([null, "00:00", "23:59"]);
      task.subitems = pick([[], [docSubitem(`Subitem ${pick(words)}`)], task.subitems]);
      task.comments = pick([[], [{ author: "sam", at: "2026-09-20 14:30", text: pick(words), depth: 1 }], task.comments]);
      task.attachments = pick([[], task.attachments]);
      task.fields = pick([{}, task.fields, { stage: pick(words) }]);
      const doc = { ...rich, lists: pick([[], [rich.lists[1]!], [{ ...rich.lists[0]!, items: [task] }, rich.lists[1]!]]) };
      const text = serialize(doc);
      const back = parse(text);
      if (back.warnings.length || JSON.stringify(back.doc) !== JSON.stringify(doc)) {
        expect(back.warnings, `sample ${i}`).toEqual([]);
        expect(back.doc, `sample ${i}`).toEqual(doc);
      }
      if (serialize(back.doc) !== text) expect(serialize(back.doc), `sample ${i}`).toBe(text);
    }
    // ~0.2 s on a laptop; over 5 s (the default bound) on a small, loaded server
  }, 60_000);
});

describe("JSON", () => {
  it("writes a compact, ordered file", () => {
    expect(JSON.parse(toJson(rich)).lists[0].items[1]).toEqual({ title: "1.10", done: false });
    expect(Object.keys(JSON.parse(toJson(rich)))).toEqual(["format", "version", "minor", "title", "uuid", "lists"]);
    expect(JSON.parse(toJson(rich))).toMatchObject({ version: 1, minor: 0 });
    // What a file says about an attachment, in todoi's order.
    expect(JSON.parse(toJson(rich)).lists[0].items[0].attachments).toEqual([
      { id: "att1", name: "Hero", url: "assets/hero.png", image: true, cover: true, caption: 'The "front", lit', type: "image", description: "Shot on the pad\nmorning light", tooltip: "Hero shot", fields: { credit: "Sam" } },
      { name: "Spec", url: "https://todoi.org/spec" },
    ]);
    expect(Object.keys(JSON.parse(toJson(rich)).lists[0].items[0].attachments[0])).toEqual(["id", "name", "url", "image", "cover", "caption", "type", "description", "tooltip", "fields"]);
  });
  it("says what it holds: the whole Project or a selection, and nothing when the document doesn't say", () => {
    expect(JSON.parse(toJson({ ...rich, scope: "selection" })).scope).toBe("selection");
    expect(Object.keys(JSON.parse(toJson({ ...rich, scope: "project" })))).toEqual(["format", "version", "minor", "scope", "title", "uuid", "lists"]);
    expect(fromJson(toJson({ ...rich, scope: "selection" })).doc.scope).toBe("selection");
    expect(fromYaml(toYaml({ ...rich, scope: "project" })).doc.scope).toBe("project");
    expect("scope" in fromJson(toJson(rich)).doc).toBe(false);
    expect(() => fromJson('{"format":"todoi.project","version":1,"scope":"view","lists":[]}')).toThrow(/^scope: must be "project" or "selection"$/);
  });
  it("writes Comment authors Embridge can't hold as handles, and a name with nothing left as no author", () => {
    expect([authorHandle(" Ann  Lee "), authorHandle("a:b[c"), authorHandle(":::"), authorHandle("  ")]).toEqual(["Ann-Lee", "a-b-c", null, null]);
    const d: ProjectDoc = { title: "P", uuid: null, lists: [{ id: "l", name: "L", items: [docItem("A", { id: "a", comments: [{ author: "Ann Lee", at: "2026-09-20 14:30", text: "Hi", depth: 1 }] })] }] };
    expect(CODECS.embridge.serialize(d)).toContain("> @Ann-Lee [2026-09-20 14:30]: Hi");
    expect(JSON.parse(toJson(d)).lists[0].items[0].comments[0].author).toBe("Ann Lee");
  });
  it("writes the Item's key, and reads it back without it meaning anything more", () => {
    expect(JSON.parse(toJson(rich)).lists[0].items[0]).toMatchObject({ id: "a1b2c3d", key: "WEB-12", title: "Ship the hero" });
    expect(CODECS.embridge.serialize(rich)).toContain("id: a1b2c3d, key: WEB-12");
    for (const f of FILE_FORMATS) expect(CODECS[f].parse(CODECS[f].serialize(rich)).doc.lists[0]!.items[0]!.key, f).toBe("WEB-12");
  });
  it("refuses a key or a schema address the database can't hold, or too long to be one", () => {
    const keyed = (key: string) => JSON.stringify({ format: "todoi.project", version: 1, lists: [{ name: "L", items: [{ title: "A", key }] }] });
    expect(() => fromJson(keyed("A\u0000B"))).toThrow(/^lists\[0\]\.items\[0\]\.key “A”: contains a NUL character/);
    expect(() => fromJson(keyed("\ud800"))).toThrow(/\.key “A”: contains half of a character/);
    expect(() => fromJson(keyed("K".repeat(65)))).toThrow(/\.key “A”: the key is 65 characters long; the most is 64$/);
    expect(fromJson(keyed("K".repeat(64))).doc.lists[0]!.items[0]!.key).toHaveLength(64);
    const addressed = (address: string) => JSON.stringify({ $schema: address, format: "todoi.project", version: 1, lists: [] });
    expect(() => fromJson(addressed(`https://todoi.org/${"s".repeat(2000)}`))).toThrow(/^\$schema: it is 2,018 characters long; the most is 2,000$/);
    expect(() => fromJson(addressed("https://todoi.org/\u0000"))).toThrow(/^\$schema: contains a NUL character/);
  });
  it("names the schema at the todoi that wrote it, and none without one", () => {
    try {
      setSchemaOrigin("https://tasks.example.com/");
      expect(Object.keys(JSON.parse(toJson(rich)))[0]).toBe("$schema");
      expect(JSON.parse(toJson(rich)).$schema).toBe("https://tasks.example.com/schema/project-v1.json");
      expect(toYaml(rich).split("\n")[0]).toBe('$schema: "https://tasks.example.com/schema/project-v1.json"');
      setSchemaOrigin("https://example.com/todoi");
      expect(JSON.parse(toJson(rich)).$schema).toBe("https://example.com/todoi/schema/project-v1.json");
      setSchemaOrigin("http://localhost:5173");
      expect(JSON.parse(toJson(rich)).$schema).toBe("http://localhost:5173/schema/project-v1.json");
    } finally {
      setSchemaOrigin(null);
    }
    expect(JSON.parse(toJson(rich)).$schema).toBeUndefined();
  });
  it.each([
    ["{", /^Not valid JSON/],
    ['{"format":"todoi.project","version":2,"lists":[]}', /^This file was made by a newer Todoi \(2\.0\)\. This Todoi reads version 1 files, so it can't open it$/],
    ['{"format":"todoi.project","version":3,"minor":4,"lists":"anything"}', /newer Todoi \(3\.4\)/],
    ['{"format":"todoi.project","version":"1","lists":[]}', /^version: must be 1$/],
    ['{"format":"todoi.project","version":0,"lists":[]}', /^version: must be 1$/],
    ['{"format":"todoi.project","version":1.5,"lists":[]}', /^version: must be 1$/],
    ['{"format":"todoi.project","version":1,"minor":-1,"lists":[]}', /^minor: must be a whole number, 0 or more$/],
    ['{"format":"todoi.project","version":1,"minor":"1","lists":[]}', /^minor: must be a whole number, 0 or more$/],
    ['{"format":"todoi.project","version":1,"minor":0.5,"lists":[]}', /^minor: must be a whole number, 0 or more$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","dueDate":"2026-10-03"}]}]}', /^lists\[0\]\.items\[0\] “A”: “dueDate” isn't a project file property\. Did you mean “due”\?$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","Titel":"B"}]}]}', /: “Titel” isn't a project file property\. Remove it, or keep it in the file under fields$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"Title":"B"}]}]}', /^lists\[0\]\.items\[0\]: “Title” isn't a project file property\. Did you mean “title”\?$/],
    ['{"format":"todoi.project","version":1,"lists":[{"title":"L"}]}', /^lists\[0\] “L”: “title” isn't a project file property\. Did you mean “name”\?$/],
    ['{"format":"todoi.project","version":1,"minor":9007199254740992,"lists":[]}', /^minor: must be a whole number, 0 or more$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","lables":["x"]}]}]}', /Did you mean “labels”\?$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","stat":"doing"}]}]}', /Did you mean “start”\?$/],
    ['{"format":"todoi.project","version":1}', /^The file: “lists” is missing$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"done":true}]}]}', /^lists\[0\]\.items\[0\]: “title” is missing$/],
    ['{"format":"todoi.project","version":1,"titel":"P","lists":[]}', /^The file: “titel” isn't a project file property\. Did you mean “title”\?$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","tags":["x"],"estimate":"3"}]}]}', /^lists\[0\]\.items\[0\] “A”: “tags”, “estimate” aren't project file properties\. Did you mean “tags” → “labels”\? Otherwise remove them, or keep them in the file under fields$/],
    ['{"format":"todoi.project","version":1,"minor":0,"lists":[{"name":"L","items":[{"title":"A","estimate":"3"}]}]}', /“estimate” isn't a project file property\. Remove it, or keep it in the file under fields$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","colour":"red"}]}]}', /^lists\[0\]\.items\[0\] “A”: “colour” isn't a project file property\. Remove it, or keep it in the file under fields$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","subitems":[{"title":"B","subitems":[{"title":"C"}]}]}]}]}', /^lists\[0\]\.items\[0\]\.subitems\[0\] “B”: a subitem can't have its own subitems\. Make them subitems of “A” or items in the list$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","due":"2026-02-31"}]}]}', /^lists\[0\]\.items\[0\]\.due “A”: must be a real date, YYYY-MM-DD$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","labels":"x"}]}]}', /^lists\[0\]\.items\[0\]\.labels “A”: must be a list \(\[…\]\)$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","comments":[{"text":"x","depth":"2"}]}]}]}', /\.depth.*: must be a whole number$/],
    ['{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","fields":"x"}]}]}', /\.fields “A”: must be an object \(\{…\}\)$/],
  ])("refuses %s with a message that says where", (text, message) => {
    expect(() => fromJson(text)).toThrow(ProjectFileError);
    expect(() => fromJson(text)).toThrow(message);
  });
});

describe("a file from a newer todoi", () => {
  const newer = (extra: string, minor = 3) => `{"format":"todoi.project","version":1,"minor":${minor},"title":"P","estimateUnit":"h","lists":[{"name":"L","colour":"red","items":[{"title":"A","estimate":"3","due":"2026-10-03","comments":[{"text":"hi","mood":"ok"}]},{"title":"B","estimate":"5"${extra}}]}]}`;
  it("reads what this todoi knows, leaves out the rest and names it", () => {
    const { doc, warnings, file } = fromJson(newer(""));
    expect(file).toEqual({ version: 1, minor: 3, newer: true });
    expect(doc.lists[0]!.items.map((i) => [i.title, i.due])).toEqual([["A", "2026-10-03"], ["B", null]]);
    expect(warnings).toEqual([
      "This file was made by a newer Todoi (1.3). Left out: “estimateUnit” (the file)",
      "This file was made by a newer Todoi (1.3). Left out: “colour” (lists[0])",
      "This file was made by a newer Todoi (1.3). Left out: “estimate” (lists[0].items[0] “A” and 1 more)",
      "This file was made by a newer Todoi (1.3). Left out: “mood” (lists[0].items[0].comments[0] “A”)",
    ]);
  });
  it("still checks the values it knows, and still refuses a third level", () => {
    expect(() => fromJson(newer(',"due":"2026-02-31"'))).toThrow(/^lists\[0\]\.items\[1\]\.due “B”: must be a real date/);
    expect(() => fromJson(newer(',"subitems":[{"title":"C","subitems":[{"title":"D"}]}]'))).toThrow(/a subitem can't have its own subitems/);
  });
  it("names what it left out in the order the file has it", () => {
    const { warnings } = fromJson('{"format":"todoi.project","version":1,"minor":2,"lists":[{"name":"L","items":[{"title":"A","subitems":[{"title":"S","zs":"1"}],"zc":"1"}]}]}');
    expect(warnings.map((w) => w.replace(/^.*Left out: /, ""))).toEqual(["“zs” (lists[0].items[0].subitems[0] “S”)", "“zc” (lists[0].items[0] “A”)"]);
  });
  it("leaves out an unknown property however deep it nests, and a \"__proto__\" as any other", () => {
    const deep = `${"[".repeat(3000)}${"]".repeat(3000)}`;
    expect(() => fromJson(`{"format":"todoi.project","version":1,"minor":2,"zz":${deep},"lists":[]}`)).toThrow(/levels deep/);
    const { doc, warnings } = fromJson('{"format":"todoi.project","version":1,"minor":2,"__proto__":{"title":"X"},"lists":[{"name":"L","items":[{"title":"A","__proto__":{"done":true}}]}]}');
    expect([doc.title, doc.lists[0]!.items[0]!.done]).toEqual(["", false]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/Left out: “__proto__” \(the file and 1 more\)$/);
  });
  it("says a file is newer even when every name is familiar", () => {
    expect(fromJson('{"format":"todoi.project","version":1,"minor":2,"lists":[]}')).toMatchObject({ warnings: [], file: { version: 1, minor: 2, newer: true } });
    expect(fromJson('{"format":"todoi.project","version":1,"minor":0,"lists":[]}').file).toEqual({ version: 1, minor: 0, newer: false });
    expect(fromJson('{"format":"todoi.project","version":1,"lists":[]}').file).toEqual({ version: 1, minor: 0, newer: false });
    expect(fromYaml("format: todoi.project\nversion: 1\nminor: 2\nlists: []\n").file).toEqual({ version: 1, minor: 2, newer: true });
  });
});

describe("unknown properties", () => {
  const item = (extra: string) => `{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A",${extra}}]}]}`;
  const comment = (extra: string) => `{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","comments":[{"text":"t",${extra}}]}]}]}`;
  it.each([['"ad":"1"'], ['"d":"1"'], ['"ix":"1"'], ['"doing":"1"'], ['"colour":"red"']])("suggests nothing far-fetched for an Item's %s", (extra) => {
    expect(() => fromJson(item(extra))).toThrow(/Remove it, or keep it in the file under fields$/);
  });
  it.each([['"dt":"1"'], ['"lat":"1"'], ['"act":"1"']])("suggests nothing far-fetched for a Comment's %s", (extra) => {
    expect(() => fromJson(comment(extra))).toThrow(/Remove it, or keep it in the file under fields$/);
  });
});

describe("YAML", () => {
  it("quotes every string, so nothing changes type on the way back", () => {
    const yaml = toYaml(rich);
    expect(yaml).toContain('  - "no"');
    expect(yaml).toContain('title: "1.10"');
    expect(yaml).toContain("done: false");
    expect(yaml).toContain("description: |-\n");
  });
  it("reads plain scalars as text except where a boolean or number belongs", () => {
    const { doc } = fromYaml("format: todoi.project\nversion: 1\nlists:\n  - name: Norway\n    items:\n      - title: no\n        done: false\n        labels: [on, 1.10, true]\n      - title: 1.10\n        done: true\n");
    expect(doc.lists[0]!.items.map((i) => [i.title, i.done, i.labels])).toEqual([["no", false, ["on", "1.10", "true"]], ["1.10", true, []]]);
  });
  it("keeps a \"__proto__\" key an ordinary (unknown) property", () => {
    expect(() => fromYaml("format: todoi.project\nversion: 1\nlists:\n  - name: L\n    items:\n      - __proto__:\n          title: T\n")).toThrow(/“title” is missing/);
    expect(() => fromYaml("__proto__:\n  format: todoi.project\n  version: 1\nlists: []\n")).toThrow(/format: must be "todoi\.project"/);
  });
  it.each([
    ["format: todoi.project\nversion: 1\nlists:\n  - &l\n    name: A\n  - *l\n", /must not use anchors or aliases/],
    ["format: todoi.project\nversion: 1\nlists:\n  - name: !!binary aGk=\n", /must not use tags like !!binary/],
    ["format: todoi.project\nversion: 1\nlists: []\nlists: []\n", /^Line 4: “lists” appears twice in one place\. Keep one$/],
    ["format: todoi.project\nversion: 1\nlists:\n  - name: L\n    items:\n      - title: A\n        done: yes\n", /^lists\[0\]\.items\[0\]\.done “A”: must be true or false$/],
  ])("refuses unsafe or invalid YAML (%#)", (text, message) => {
    expect(() => fromYaml(text)).toThrow(message);
  });
});

describe("the published JSON Schema", () => {
  const published = join(import.meta.dirname, "../../../public/schema/project-v1.json");
  it("matches the file schema (UPDATE_SCHEMA=1 npm test rewrites it)", () => {
    const current = `${JSON.stringify(projectFileJsonSchema(), null, 2)}\n`;
    if (process.env.UPDATE_SCHEMA) writeFileSync(published, current);
    expect(readFileSync(published, "utf8")).toBe(current);
  });
  // Each released minor is pinned at its own address and absolute id (project-v1.0.json, then project-v1.1.json…), never edited
  // after it is released: INIT_PINNED_SCHEMA=1 npm test writes the current minor's once.
  it.each(Array.from({ length: PROJECT_FILE_MINOR + 1 }, (_, m) => m))("pins 1.%i at an absolute id, and accepts only minors up to it", (m) => {
    const pinned = join(import.meta.dirname, `../../../public/schema/project-v1.${m}.json`);
    const { $schema, ...rest } = projectFileJsonSchema();
    const id = `https://todoi.org/schema/project-v1.${m}.json`;
    const current = `${JSON.stringify({ $schema, $id: id, ...rest, properties: { ...rest.properties, minor: { ...(rest.properties.minor as object), maximum: m } } }, null, 2)}\n`;
    if (process.env.INIT_PINNED_SCHEMA && m === PROJECT_FILE_MINOR) writeFileSync(pinned, current, { flag: "wx" });
    const text = readFileSync(pinned, "utf8");
    if (m === PROJECT_FILE_MINOR) {
      // Published guidance may evolve without a format change. Compare validation rules with the frozen release; a title or
      // description may change only in letter case (the product name is written Todoi since 2026-12-21).
      const caseless = (node: unknown): unknown => {
        if (Array.isArray(node)) return node.map(caseless);
        if (!node || typeof node !== "object") return node;
        return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, k === "examples" ? v : (k === "title" || k === "description") && typeof v === "string" ? v.toLowerCase() : caseless(v)]));
      };
      const rules = (json: string) => {
        const schema = caseless(JSON.parse(json)) as ReturnType<typeof JSON.parse>;
        const { Attachment, Item, Subitem } = schema.$defs;
        delete Attachment.properties.url.description;
        for (const type of [Item, Subitem]) {
          delete type.properties.attachments.description;
          delete type.properties.attachments.examples;
        }
        return schema;
      };
      expect(rules(text)).toEqual(rules(current));
    }
    const snapshot = JSON.parse(text);
    expect(snapshot.$id).toBe(id);
    const validate = addFormats(new Ajv2020({ strict: false })).compile(snapshot);
    const minimal = { format: "todoi.project", version: 1, lists: [] };
    for (const minor of [undefined, null, ...Array.from({ length: m + 1 }, (_, i) => i)]) expect(validate({ ...minimal, minor })).toBe(true);
    expect(validate({ ...minimal, minor: m + 1 })).toBe(false);
  });
  it("accepts what todoi writes and refuses what todoi refuses", () => {
    const validate = addFormats(new Ajv2020({ strict: false })).compile(projectFileJsonSchema());
    expect(validate(JSON.parse(toJson(rich))), JSON.stringify(validate.errors)).toBe(true);
    const bad = (patch: (f: { lists: Array<{ items: Array<Record<string, unknown>> }> }) => void) => {
      const f = JSON.parse(toJson(rich));
      patch(f);
      return validate(f);
    };
    expect(bad((f) => (f.lists[0]!.items[0]!.colour = "red"))).toBe(false);
    expect(bad((f) => (f.lists[0]!.items[0]!.due = "2026-02-29"))).toBe(false);
    expect(bad((f) => ((f.lists[0]!.items[0]!.subitems as Array<Record<string, unknown>>)[0]!.subitems = []))).toBe(false);
    expect(bad((f) => (f.lists[0]!.items[0]!.status = ""))).toBe(false);
    expect(bad((f) => (f.lists[0]!.items[0]!.dueTime = "25:00"))).toBe(false);
    // Another Status word is the file's to keep (todoi keeps it under fields), so the schema lets it through.
    expect(bad((f) => (f.lists[0]!.items[0]!.status = "blocked"))).toBe(true);
    // The app's limits, said in the schema too.
    expect(bad((f) => (f.lists[0]!.items[0]!.title = "x".repeat(5001)))).toBe(false);
    expect(bad((f) => (f.lists[0]!.items[0]!.title = "😀".repeat(5000)))).toBe(true);
    expect(bad((f) => (f.lists[0]!.items[0]!.labels = Array.from({ length: 51 }, (_, i) => `l${i}`)))).toBe(false);
    expect(bad((f) => (f.lists[0]!.items[0]!.id = "a b"))).toBe(false);
    expect(bad((f) => ((f as unknown as { version: unknown }).version = "1"))).toBe(false);
    // Text the reader would trim to nothing.
    expect(bad((f) => (f.lists[0]!.items[0]!.title = "   "))).toBe(false);
    expect(bad((f) => (f.lists[0]!.items[0]!.labels = [" "]))).toBe(false);
    // null is the same as leaving a property out.
    expect(bad((f) => Object.assign(f.lists[0]!.items[0]!, { due: null, labels: null, fields: null, comments: null }))).toBe(true);
  });
  it("is readable: shared shapes under $defs, and every property says what it is, with an example", () => {
    const schema = projectFileJsonSchema();
    expect(Object.keys(schema.$defs).sort()).toEqual(["Agent", "Ai", "Attachment", "Comment", "Creator", "Item", "List", "Subitem"]);
    const props = [schema.properties, ...Object.values(schema.$defs).map((d) => (d as { properties: Record<string, unknown> }).properties)].flatMap((p) => Object.entries(p));
    for (const [name, p] of props) expect(p, name).toMatchObject({ description: expect.any(String), examples: expect.any(Array) });
    expect(schema.properties.version).toMatchObject({ type: "integer", const: 1 });
    // Properties in the order a file writes them; no fixed address of its own.
    expect(Object.keys(schema.properties).slice(0, 3)).toEqual(["$schema", "format", "version"]);
    expect(Object.keys((schema.$defs.Item as { properties: object }).properties).slice(0, 3)).toEqual(["id", "key", "title"]);
    expect(schema.$id).toBeUndefined();
  });
  it("forbids unknown properties and subitems under subitems", () => {
    const schema = projectFileJsonSchema() as { additionalProperties?: boolean; properties: Record<string, unknown> };
    expect(schema.additionalProperties).toBe(false);
    expect(JSON.stringify(schema)).toContain("a subitem has no subitems");
  });
});

describe("what todoi writes, it reads back", () => {
  it("keeps custom fields named like JavaScript's own, in Embridge too", () => {
    // Embridge reads names without case, so it writes them lowercase only (embridgeCanName); "toString" stays in todoi.
    const fields = { tostring: "a", valueof: "b", hasownproperty: "c", ok: "d" };
    const doc: ProjectDoc = { title: "", uuid: null, lists: [{ id: null, name: "L", items: [docItem("A", { fields })] }] };
    expect(CODECS.embridge.parse(CODECS.embridge.serialize(doc)).doc.lists[0]!.items[0]!.fields).toEqual(fields);
  });
  it("says a value of the wrong type is that, once", () => {
    expect(() => fromJson('{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","status":[]}]}]}')).toThrow(/^lists\[0\]\.items\[0\]\.status “A”: must be text$/);
  });
  it("gives a typo's hint in a file from a newer todoi too", () => {
    expect(() => fromJson('{"format":"todoi.project","version":1,"minor":9,"lists":[{"name":"L","items":[{"titel":"x"}]}]}')).toThrow("lists[0].items[0]: “titel” isn't a project file property. Did you mean “title”?");
  });
});

describe("1.0 additions", () => {
  const one = (item: Record<string, unknown>) => JSON.stringify({ format: "todoi.project", version: 1, lists: [{ name: "Doing", items: [{ title: "Ship", ...item }] }] });
  const first = (p: { doc: ProjectDoc }) => p.doc.lists[0]!.items[0]!;

  it("keeps a due time with its due date, in every format", () => {
    const doc: ProjectDoc = { title: "P", uuid: null, lists: [{ id: null, name: "Doing", items: [docItem("Ship", { due: "2026-10-03", dueTime: "14:30" })] }] };
    expect(JSON.parse(toJson(doc)).lists[0].items[0]).toMatchObject({ due: "2026-10-03", dueTime: "14:30" });
    expect(CODECS.embridge.serialize(doc)).toContain("due: 2026-10-03 14:30");
    for (const f of FILE_FORMATS) expect(first(CODECS[f].parse(CODECS[f].serialize(doc)))).toMatchObject({ due: "2026-10-03", dueTime: "14:30" });
    expect(first(fromEmbridge("# Doing\n- [ ] Ship\n  due: 2026-10-03T09:05\n"))).toMatchObject({ due: "2026-10-03", dueTime: "09:05" });
    expect(first(fromEmbridge("# Doing\n- [ ] Ship\n  due: 2026-10-3  9:05:00\n"))).toMatchObject({ due: "2026-10-03", dueTime: "09:05" });
    // A time todoi can't read never leaves only the day behind.
    for (const due of ["Oct 3 2026 14:30", "2026-10-03 2pm", "2026-10-03 14:30:15"]) expect(first(fromEmbridge(`# Doing\n- [ ] Ship\n  due: ${due}\n`)), due).toMatchObject({ due: null, fields: { due } });
  });
  it("leaves out a due time without a due date, and refuses one that isn't a time", () => {
    const p = fromJson(one({ dueTime: "14:30" }));
    expect(first(p).dueTime).toBeNull();
    expect(p.warnings).toEqual(["“Ship”: the due time (14:30) has no due date, so it's left out"]);
    expect(() => fromJson(one({ due: "2026-10-03", dueTime: "2:30pm" }))).toThrow("lists[0].items[0].dueTime “Ship”: must be a time from 00:00 to 23:59, HH:MM");
    expect(first(fromEmbridge("# Doing\n- [ ] Ship\n  due: 2026-10-03 25:00\n")).fields).toEqual({ due: "2026-10-03 25:00" });
  });
  it("reads a Comment time with T or a space, seconds and a zone, to the minute in UTC", () => {
    const cases: Array<[string, string | null]> = [
      ["2026-09-20", "2026-09-20"], ["2026-09-20 14:30", "2026-09-20 14:30"], ["2026-09-20 14:30:00", "2026-09-20 14:30"],
      ["2026-09-20 14:30:00Z", "2026-09-20 14:30"], ["2026-09-20 14:30Z", "2026-09-20 14:30"], ["2026-09-20 16:30:45+02:00", "2026-09-20 14:30"],
      ["2026-09-20T14:30:00Z", "2026-09-20 14:30"], ["2026-09-20t14:30z", "2026-09-20 14:30"], ["2026-12-31T23:59:60Z", "2026-12-31 23:59"],
      ["2026-09-20T14:30", null], ["9999-12-31T23:59:00-05:00", null], ["0000-01-01T00:30:00+01:00", null], ["2026-02-30 10:00", null], ["2026-09-20 24:00", null],
    ];
    for (const [v, want] of cases) expect(commentTime(v), v).toBe(want);
  });
  it("writes Comment times to the minute in UTC, and reads either spelling", () => {
    const doc: ProjectDoc = { title: "P", uuid: null, lists: [{ id: null, name: "Doing", items: [docItem("Ship", { comments: [{ author: "sam", at: "2026-09-20 14:30", text: "Hi", depth: 1 }, { author: null, at: "2026-09-21", text: "Day", depth: 1 }] })] }] };
    expect(JSON.parse(toJson(doc)).lists[0].items[0].comments.map((c: { at: string }) => c.at)).toEqual(["2026-09-20T14:30:00Z", "2026-09-21"]);
    expect(toYaml(doc)).toContain('at: "2026-09-20T14:30:00Z"');
    expect(CODECS.embridge.serialize(doc)).toContain("2026-09-20 14:30");
    for (const f of FILE_FORMATS) expect(first(CODECS[f].parse(CODECS[f].serialize(doc))).comments.map((c) => c.at)).toEqual(["2026-09-20 14:30", "2026-09-21"]);
    const read = fromJson(one({ comments: [{ text: "a", at: "2026-09-20 14:30" }, { text: "b", at: "2026-09-20T14:30Z" }, { text: "c", at: "2026-09-20T14:30:00.000Z" }, { text: "d", at: "2026-09-20T16:30:00+02:00" }, { text: "e", at: "last Tuesday" }] }));
    expect(first(read).comments.map((c) => c.at)).toEqual(["2026-09-20 14:30", "2026-09-20 14:30", "2026-09-20 14:30", "2026-09-20 14:30", "last Tuesday"]);
    expect(read.warnings).toEqual(["“Ship”: the Comment time “last Tuesday” isn't a date Todoi reads (2026-09-20 14:30), so it's kept as written"]);
    // Any RFC 3339 moment, to the minute it falls in; a time with no zone says nothing about when.
    const moments = fromJson(one({ comments: [{ text: "a", at: "2026-09-20T14:30:59.9Z" }, { text: "b", at: "2026-09-21T00:15:00-01:00" }, { text: "c", at: "2026-09-20T14:30" }, { text: "d", at: "" }] }));
    expect(first(moments).comments.map((c) => c.at)).toEqual(["2026-09-20 14:30", "2026-09-21 01:15", "2026-09-20T14:30", null]);
  });
  it("lowers a reply that skips a level, saying so", () => {
    const p = fromJson(one({ comments: [{ text: "orphan", depth: 2 }, { text: "top" }, { text: "deep", depth: 3 }] }));
    expect(first(p).comments.map((c) => [c.text, c.depth])).toEqual([["orphan", 1], ["top", 1], ["deep", 2]]);
    expect(p.warnings).toEqual(["“Ship”: the reply “orphan” has no Comment above it to answer, so it's a Comment of its own", "“Ship”: the reply “deep” skipped a level, so it answers the Comment just above it"]);
    const md = fromEmbridge("# Doing\n- [ ] Ship\n>>> deep\n");
    expect(first(md).comments.map((c) => c.depth)).toEqual([1]);
    expect(md.warnings).toEqual(["“Ship”: the reply “deep” has no Comment above it to answer, so it's a Comment of its own"]);
  });
  it("reads Status and priority words the same in every format", () => {
    for (const [status, priority, want] of [["in progress", "1", ["DOING", "HIGH"]], [" Done ", " high", ["DONE", "HIGH"]], ["completed", "critical", ["DONE", "URGENT"]], ["todo", "med", ["TODO", "MEDIUM"]], ["ongoing", "low", ["DOING", "LOW"]]] as const) {
      const json = first(fromJson(one({ status, priority })));
      const md = first(fromEmbridge(`# Doing\n- [ ] Ship\n  status: ${status.trim()}, prio: ${priority.trim()}\n`));
      expect([json.done ? "DONE" : json.status, json.priority], status).toEqual(want);
      expect([md.status, md.priority], status).toEqual([want[0] === "DONE" ? null : want[0], want[1]]);
    }
  });
  it("keeps a Status or priority word todoi doesn't know under fields", () => {
    const p = fromJson(one({ status: "Blocked", priority: "p1" }));
    expect(first(p)).toMatchObject({ status: null, priority: null, fields: { status: "Blocked", prio: "p1" } });
    expect(p.warnings).toEqual(["“Ship”: Todoi doesn't know the status “Blocked”, so it's kept under fields", "“Ship”: Todoi doesn't know the priority “p1”, so it's kept under fields"]);
    expect(first(fromJson(one({ status: "DOING", priority: "High" })))).toMatchObject({ status: "DOING", priority: "HIGH", fields: {} });
    // Round trips: the word stays in the file, where it was.
    expect(JSON.parse(toJson(p.doc)).lists[0].items[0].fields).toEqual({ prio: "p1", status: "Blocked" });
    expect(() => fromJson(one({ status: "Blocked", fields: { status: "Waiting" } }))).toThrow("lists[0].items[0] “Ship”: Todoi doesn't know the status “Blocked”, and fields already has status “Waiting”. Keep one of them");
  });
  it.each(["constructor", "__proto__"])("treats the priority word %s as text, not an inherited lookup", (priority) => {
    const parsed = fromJson(one({ priority }));
    expect(first(parsed)).toMatchObject({ priority: null, fields: { prio: priority } });
    expect(parsed.warnings).toEqual([expect.stringContaining(`priority “${priority}”`)]);
    expect(first(fromJson(toJson(parsed.doc))).fields).toEqual({ prio: priority });
  });
  it("follows done when the Status says otherwise, and says so", () => {
    const open = fromJson(one({ done: false, status: "done" }));
    expect(first(open)).toMatchObject({ done: false, status: null });
    expect(open.warnings).toEqual(["“Ship”: done is false but the status is “done”, so Todoi follows done: it's open"]);
    const done = fromJson(one({ done: true, status: "doing" }));
    expect(first(done)).toMatchObject({ done: true, status: "DONE" });
    expect(done.warnings).toEqual(["“Ship”: done is true but the status is “doing”, so Todoi follows done: it's done"]);
    expect(fromJson(one({ status: "done" })).warnings).toEqual([]);
    const md = fromEmbridge("# Doing\n- [x] Ship\n  status: doing\n");
    expect(first(md)).toMatchObject({ done: true, status: "DONE" });
    expect(md.warnings).toEqual(["“Ship”: the box is ticked but the status is “doing”, so Todoi follows the box: it's done"]);
    // What todoi writes never disagrees with itself.
    const written = toJson({ title: "", uuid: null, lists: [{ id: null, name: "L", items: [docItem("A", { done: true, status: "DOING" })] }] });
    expect(JSON.parse(written).lists[0].items[0].status).toBeUndefined();
  });
  it("preserves an exact attachment path and display label through JSON import and export", () => {
    const attachments = [{ name: "Map", url: "../My%20Files/map.v2.final.PNG", image: true, cover: true }, { name: "Instructions", url: "../My%20Files/README" }];
    expect(JSON.parse(toJson(fromJson(one({ attachments })).doc)).lists[0].items[0].attachments).toEqual(attachments);
  });

  it("treats only http(s) links and relative paths as attachment links, and keeps any other address as text", () => {
    for (const url of ["https://todoi.org/a", "HTTP://example.com", "files/hero.jpg", "../files/rotor%20one.jpg", "hero.jpg"]) expect(isAttachmentLink(url), url).toBe(true);
    for (const url of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd", "mailto:a@example.com", "/etc/passwd", "//evil.example/x", "\\\\server\\share", "#top", "?q=1", "https://", "C:\\files\\a.png", "vbscript:x"]) expect(isAttachmentLink(url), url).toBe(false);
    const p = fromJson(one({ attachments: [{ name: "Run me", url: "javascript:alert(1)" }, { url: "files/hero.jpg" }] }));
    // Kept, so the file round-trips, but said to be text.
    expect(first(p).attachments.map((a) => a.url)).toEqual(["javascript:alert(1)", "files/hero.jpg"]);
    expect(p.warnings).toEqual(["“Ship”: the attachment “Run me” points at “javascript:alert(1)”, which isn't a web link or a file path, so it's kept as text and never opened"]);
    expect(fromEmbridge("# Doing\n- [ ] Ship\n  - [Page](data:text/html,hi)\n").warnings).toEqual(["“Ship”: the attachment “Page” points at “data:text/html,hi”, which isn't a web link or a file path, so it's kept as text and never opened"]);
  });
  it("counts a Label written twice once, case and composition aside", () => {
    const p = fromJson(one({ labels: ["Design", "design", "café", "cafe\u0301"] }));
    expect(first(p).labels).toEqual(["Design", "café"]);
    expect(p.warnings).toEqual(["“Ship”: the Label “design” is there twice, so it counts once", "“Ship”: the Label “cafe\u0301” is there twice, so it counts once"]);
    expect(first(fromEmbridge("# Doing\n- [ ] Ship\n  tags: a, A\n")).labels).toEqual(["a"]);
  });
});
