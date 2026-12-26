import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { canonicalFields, escapeTitle, isAttachmentTitle, listTitleText, parseEmbridge, quotableText, quotedReadsBack, repairDuplicateIds, titleNeedsEscape, typographicQuotes, unescapeTitle, walkItems, type EmbridgeDocument, type EmbridgeItem } from "./index";
import { writeEmbridge, type WritableItem } from "./write";

// The spec's conformance suite, vendored from github.com/embridge-foundation/embridge/tests (v0.3.0).
const SUITE = join(import.meta.dirname, "../../../tests/fixtures/embridge");
const fixtures = readdirSync(join(SUITE, "fixtures")).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, ""));
const read = (name: string) => readFileSync(join(SUITE, "fixtures", `${name}.md`), "utf8");

describe("Embridge conformance suite", () => {
  it("has the fixtures", () => expect(fixtures.length).toBeGreaterThan(50));
  it.each(fixtures)("%s parses to the expected tree", (name) => {
    const expected = JSON.parse(readFileSync(join(SUITE, "expected", `${name}.json`), "utf8")) as EmbridgeDocument;
    const actual = parseEmbridge(read(name));
    expect({ ...actual, diagnostics: [] }).toEqual({ ...expected, diagnostics: [] });
    // Wording may differ (the README says so); the lines and severities may not.
    expect(actual.diagnostics.map((d) => [d.line, d.severity])).toEqual(expected.diagnostics.map((d) => [d.line, d.severity]));
  });
});

/**
 * What a parse means, minus what the writer canonicalizes on purpose (alias names, empty fields, added checkboxes, list
 * ids moved to the registry, an attachment's checkbox dropped, a title escaped so it stays a title).
 */
function meaning(doc: EmbridgeDocument) {
  const item = (node: EmbridgeItem, depth: number): unknown => {
    const fields = canonicalFields(node.fields);
    const description = node.description ?? fields.description ?? null;
    delete fields.description;
    const own = node.attachment ? { attachment: node.attachment } : { title: unescapeTitle(node.title.trim(), depth), completed: !!node.completed };
    return { ...own, fields, description: description || null, comments: node.comments, subitems: node.subitems.map((s) => item(s, depth + 1)) };
  };
  return { title: doc.documentMetadata?.title ?? null, lists: doc.lists.filter((l) => l.title !== null || l.items.length).map((l) => ({ title: l.title, id: l.id ?? null, items: l.items.map((i) => item(i, 0)) })) };
}
const rewrite = (doc: EmbridgeDocument) => writeEmbridge({ title: doc.documentMetadata?.title, sync: doc.documentMetadata?.sync, uuid: doc.documentMetadata?.uuid, fields: doc.documentMetadata?.fields, lists: doc.lists });

describe("writeEmbridge", () => {
  it.each(fixtures)("%s: canonical output is clean, lossless and idempotent", (name) => {
    const parsed = parseEmbridge(read(name));
    // Round-trip-safe output must not repeat an item id, so writers repair duplicates first.
    repairDuplicateIds(parsed);
    const once = rewrite(parsed);
    const reparsed = parseEmbridge(once);
    expect(reparsed.diagnostics).toEqual([]);
    expect(meaning(reparsed)).toEqual(meaning(parsed));
    expect(rewrite(reparsed)).toBe(once);
  });

  it("writes the canonical form", () => {
    const md = writeEmbridge({
      title: "Website",
      uuid: "0188b200-0000-7000-8000-000000000000",
      lists: [
        {
          title: "To-do",
          id: "w7q2e1b",
          items: [
            {
              title: "Fix pagination",
              completed: false,
              fields: { ID: "a1b2c3d", Priority: "high", due: "2026-10-03", tags: "backend, api" },
              description: 'Page 2 shows "duplicates".\nCheck the offset.',
              comments: [{ replyDepth: 1, author: "alice", timestamp: "2026-09-20", text: "Found it" }, { replyDepth: 2, author: null, timestamp: null, text: "Great" }],
              subitems: [
                { title: "Write the test", completed: true },
                { title: "[Spec](docs/spec.pdf)", completed: null, attachment: { kind: "link", label: "Spec", destination: "docs/spec.pdf" } },
                { title: "", completed: null, attachment: { kind: "image", label: "Rotor [front]", destination: "todo/files/rotor (1).jpg" }, fields: { Caption: "helicopter parts", cover: "true", ref: "A" }, description: "Taken on the pad" },
                { title: "[Spec](docs/spec.pdf)", completed: false },
              ],
            },
            { title: "Ordered", completed: null, marker: { type: "ordered", number: 10 }, subitems: [{ title: "child", completed: false }] },
          ],
        },
      ],
    });
    expect(md).toBe(
      [
        "# To-do",
        "- [ ] Fix pagination",
        '"Page 2 shows "duplicates".',
        'Check the offset.", prio: high, tags: "backend, api", due: 2026-10-03, id: a1b2c3d',
        "> @alice [2026-09-20]: Found it",
        ">> Great",
        "  - [x] Write the test",
        "  - [Spec](docs/spec.pdf)",
        '  - ![Rotor \\[front\\]](<todo/files/rotor (1).jpg>), "Taken on the pad", caption: "helicopter parts", cover: true, ref: A',
        "  - [ ] \\[Spec](docs/spec.pdf)",
        "10. [ ] Ordered",
        "    - [ ] child",
        "",
        "<!--",
        "title: Website",
        "uuid: 0188b200-0000-7000-8000-000000000000",
        'lists: "To-do" w7q2e1b',
        "format: Embridge v0.3.0, github.com/embridge-foundation/embridge",
        "-->",
        "",
      ].join("\n"),
    );
  });

  it("keeps values that look like syntax intact", () => {
    const tricky = ["a, b", ' "quoted" ', "", "x: y", "--> end", "line\nbreak"];
    const md = writeEmbridge({ lists: [{ title: "L", items: tricky.map((v, i) => ({ title: `[ ] item ${i}`, completed: false, fields: { note: v }, description: v || null })) }] });
    const doc = parseEmbridge(md);
    expect(doc.diagnostics).toEqual([]);
    // Descriptions keep every character; field values are trimmed and folded onto one line.
    expect(doc.lists[0]!.items.map((node) => [node.title, node.fields.note ?? "", node.description ?? ""])).toEqual(tricky.map((v, i) => [`[ ] item ${i}`, v.trim().replace(/\n/, " "), v]));
  });
});

describe("identity and conventions", () => {
  it("repairs duplicate item ids, keeping the first", () => {
    const doc = parseEmbridge(read("edge-duplicate-ids"));
    let n = 0;
    const messages = repairDuplicateIds(doc, () => `fresh${n++}`);
    const ids = [...walkItems(doc.lists)].map(({ item }) => canonicalFields(item.fields).id).filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("abc123d");
    expect(messages.length).toBeGreaterThan(0);
  });
  it("detects attachment titles per the spec's table", () => {
    const yes = ["[Plan [A]](docs/a(b).pdf)", "[Plan](my file.pdf)", "[Plan](<docs/a((b)).pdf>)", "![Screenshot](assets/login.png)", "[Spec \\] draft](docs/spec.pdf)", "[Plan](x) fix: typo"];
    const no = ["[Plan](docs/a((b)).pdf)", "docs/a.pdf", "[Plan][ref]", "[Plan]()", "See [Plan](x)", "[Plan](x) for review", "[Plan](x) due: next Friday"];
    expect(yes.map(isAttachmentTitle)).toEqual(yes.map(() => true));
    expect(no.map(isAttachmentTitle)).toEqual(no.map(() => false));
  });
  it("escapes a title only where the reader would take it for something else, and undoes only its own escape", () => {
    // A plain link stays an Item's title; below an Item it would be the Item's attachment.
    expect(titleNeedsEscape("[Docs](https://example.com/docs)", 0)).toBe(false);
    expect(titleNeedsEscape("[Docs](https://example.com/docs)", 1)).toBe(true);
    // Fields after the link, a tooltip that reads as fields, a tail the reader warns about: escaped at any depth.
    for (const t of ["[PR 12](https://github.com/x/y/pull/12) fix: login", '[Plan](x "status: draft")', "[Plan](x) due: next Friday"]) {
      expect(titleNeedsEscape(t, 0)).toBe(true);
      const back = parseEmbridge(`- [ ] ${escapeTitle(t)}`);
      expect(back.diagnostics).toEqual([]);
      expect(back.lists[0]!.items[0]!.attachment).toBeNull();
      expect(unescapeTitle(back.lists[0]!.items[0]!.title, 0)).toBe(t);
    }
    expect(titleNeedsEscape("Read [the docs](x)", 1)).toBe(false);
    // Someone's own escape that the writer wouldn't have made stays as written.
    expect(unescapeTitle("\\[Docs](https://example.com/docs)", 0)).toBe("\\[Docs](https://example.com/docs)");
    expect(unescapeTitle("\\[Docs](https://example.com/docs)", 1)).toBe("[Docs](https://example.com/docs)");
  });
  it("folds aliases and lets the last value win", () => {
    expect(canonicalFields({ Priority: "low", prio: "high", duedate: "2026-01-02", Ref: "A", id: " " })).toEqual({ prio: "high", due: "2026-01-02", ref: "A" });
  });
});

describe("quotes pair up (v0.3.0)", () => {
  it("writes a quote once, in pairs, and reads it back", () => {
    for (const v of ['The "front" view', 'He said "no", then left', 'set "status", then: "done"', '"Hi" she said', 'The lady said "He said to me: "Hi""', "line one\nthe \"final draft\"\nline three"]) expect([v, quotedReadsBack(v)]).toEqual([v, true]);
  });
  it("swaps the quotes of a value the rule can't hold for typographic ones", () => {
    expect(quotedReadsBack('24" monitor')).toBe(false);
    expect(quotableText('24" monitor')).toBe("24″ monitor");
    expect(quotableText('He typed ", then: " and left')).toBe("He typed “, then: “ and left");
    expect(quotableText('Cut to 5", then: sand')).toBe("Cut to 5″, then: sand");
    expect(typographicQuotes('say "hi"')).toBe("say “hi”");
    for (const v of ['24" monitor', 'He typed ", then: " and left', 'a "b', 'x"']) expect(quotedReadsBack(quotableText(v))).toBe(true);
  });
  it("writes every such value so the reader takes it back without a warning", () => {
    const values = ['24" monitor', 'He typed ", then: " and left', 'Cut to 5", then: sand', 'The "front" view', 'a, "b"'];
    const md = writeEmbridge({ lists: [{ title: 'Boards 24" wide', id: "l1", items: values.map((v, i) => ({ title: `Item ${i}`, completed: false, description: v, fields: { note: v, tags: `${v}, other` } })) }, { title: 'boontjes en "potaaten"', id: "l2", items: [] }] });
    const doc = parseEmbridge(md);
    expect(doc.diagnostics).toEqual([]);
    expect(doc.lists.map((l) => [l.title, l.id])).toEqual([["Boards 24″ wide", "l1"], ['boontjes en "potaaten"', "l2"]]);
    expect(doc.lists[0]!.items.map((item) => item.description)).toEqual(values.map(quotableText));
    expect(doc.lists[0]!.items.map((item) => item.fields.note)).toEqual(values.map(quotableText));
    expect(md).toContain('lists: "Boards 24″ wide" l1, "boontjes en "potaaten"" l2');
  });
  it("writes a value with swapped quotes as it reads back, so writing it again changes nothing", () => {
    const values = ['2"', 'x"', '24" monitor', 'He typed ", then: " and left'];
    const md = writeEmbridge({ lists: [{ title: "L", items: [{ title: "Pump", completed: false, fields: Object.fromEntries(values.map((v, i) => [`f${i}`, v])), subitems: values.map((v) => ({ title: "", completed: null, attachment: { kind: "image" as const, label: "Rotor", destination: "rotor.jpg" }, fields: { caption: v, size: v } })) }] }] });
    expect(md).toContain('f0: 2″, f1: x”, f2: 24″ monitor, f3: "He typed “, then: “ and left"\n');
    expect(md).toContain('![Rotor](rotor.jpg) caption: 2″, size: 2″\n');
    expect(md).toContain('![Rotor](rotor.jpg) caption: "24″ monitor", size: "24″ monitor"\n');
    const doc = parseEmbridge(md);
    expect(doc.diagnostics).toEqual([]);
    expect(rewrite(doc)).toBe(md);
  });
  it("keeps list titles with quotes in pairs, and swaps one that would run into the next entry", () => {
    expect(listTitleText('boontjes en "potaaten"')).toBe('boontjes en "potaaten"');
    expect(listTitleText('24" screens')).toBe("24″ screens");
    expect(listTitleText('a" x, "b')).toBe("a” x, “b");
  });
});

describe("attachment lines (v0.3.0)", () => {
  const attachmentDoc = (subitems: WritableItem[]) => writeEmbridge({ lists: [{ title: "L", items: [{ title: "Inspect the pump", completed: false, subitems }] }] });
  it("writes fields after the link, in the spec's order, and reads them back", () => {
    const md = attachmentDoc([{ title: "", completed: null, attachment: { kind: "image", label: "Rotor", destination: "todo/files/rotor.jpg" }, fields: { ref: "A", id: "att1", Type: "image/jpeg", cover: "true", caption: "The \"front\" view" } }]);
    expect(md).toContain('  - ![Rotor](todo/files/rotor.jpg) caption: "The "front" view", cover: true, type: image/jpeg, ref: A, id: att1\n');
    const node = parseEmbridge(md).lists[0]!.items[0]!.subitems[0]!;
    expect(node.attachment).toEqual({ kind: "image", label: "Rotor", destination: "todo/files/rotor.jpg", linkTitle: null });
    expect(node.fields).toEqual({ caption: 'The "front" view', cover: "true", type: "image/jpeg", ref: "A", id: "att1" });
  });
  it("puts a one-line description after a comma and a longer one below, and keeps a tooltip", () => {
    const md = attachmentDoc([
      { title: "", completed: null, attachment: { kind: "link", label: "Manual", destination: "docs/pump manual.pdf", linkTitle: "Service guide" }, description: "Chapter 4" },
      { title: "", completed: null, attachment: { kind: "link", label: "Notes", destination: "notes.md" }, description: "First line\nsecond line", fields: { cover: "true" } },
      { title: "", completed: null, attachment: { kind: "link", label: "Plan", destination: "x", linkTitle: "note: first" } },
      { title: "", completed: null, attachment: { kind: "link", label: "Mirror", destination: "https://example.com/a b" }, fields: { path: "//mirror", empty: "x y" } },
    ]);
    const doc = parseEmbridge(md);
    expect(doc.diagnostics).toEqual([]);
    const subs = doc.lists[0]!.items[0]!.subitems;
    expect(subs.map((s) => [s.attachment, s.description, s.fields])).toEqual([
      [{ kind: "link", label: "Manual", destination: "docs/pump manual.pdf", linkTitle: "Service guide" }, "Chapter 4", {}],
      [{ kind: "link", label: "Notes", destination: "notes.md", linkTitle: null }, "First line\nsecond line", { cover: "true" }],
      // A tooltip that would read as fields can't be a tooltip.
      [{ kind: "link", label: "Plan", destination: "x", linkTitle: null }, null, {}],
      [{ kind: "link", label: "Mirror", destination: "https://example.com/a b", linkTitle: null }, null, { path: "//mirror", empty: "x y" }],
    ]);
    expect(md).toContain('  - [Manual](<docs/pump manual.pdf> "Service guide"), "Chapter 4"\n');
    expect(md).toContain('  - [Notes](notes.md) cover: true\n  "First line\nsecond line"\n');
  });
});
