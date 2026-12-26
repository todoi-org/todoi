import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { embridgeCanName, fromEmbridge, toEmbridge } from "./embridge";
import { docItem, docSubitem, projectDocSchema, type ProjectDoc } from "./model";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "../../../tests/fixtures/embridge/fixtures", `${name}.md`), "utf8");

describe("Embridge ⇄ project document", () => {
  it("reads the spec's demo file", () => {
    const { doc, warnings } = fromEmbridge(fixture("full-output-demo"));
    expect(projectDocSchema.parse(doc)).toEqual(doc);
    expect(doc.title).toBe("Project title");
    expect(doc.lists.map((l) => [l.name, l.id])).toEqual([["In progress", "z8c4r6d"], ["To-do", "w7q2e1b"], ["Backlog", "p3k9x2a"], ["Done", "t5y6u7e"]]);
    const research = doc.lists[2]!.items[0]!;
    expect(research).toMatchObject({ id: "a1b2c3d", title: "Research caching strategies", status: "NEW", priority: "HIGH", labels: ["research", "tech"], assignees: ["alice"], due: "2025-01-20", description: "lorem ipsum", fields: { created: "2025-01-15", updated: "2025-01-18" } });
    expect(research.comments[1]).toEqual({ author: "alice", at: "2025-01-17", text: "Good point, will evaluate both", depth: 1 });
    expect(research.subitems.map((s) => s.title)).toHaveLength(2);
    const bug = doc.lists[1]!.items[0]!;
    // v0.3.0: what an attachment's line, link tooltip and the line below say is the attachment's.
    expect(bug.attachments).toEqual([
      { label: "Bug screenshot", url: "assets/pagination-page2.png", image: false, cover: true, caption: "Page 2, before the fix" },
      { label: "Repro video", url: "media/pagination-bug.mp4", image: false, type: "video" },
      { label: "Offset calculation notes", url: "assets/pagination-offset.png", image: true, caption: "Expected offset after page one", tooltip: "Offset diagram" },
    ]);
    expect(bug.comments.map((c) => c.depth)).toEqual([1, 2, 2, 1]);
    expect(doc.lists[3]!.items[0]).toMatchObject({ done: true, status: "DONE" });
    expect(warnings).toEqual([]);
  });

  it("flattens deeper nesting into subitems and says so", () => {
    const { doc, warnings } = fromEmbridge("# L\n- [ ] Top\n  - [ ] Sub\n    - [x] Deep\n      - [ ] Deeper\n      - ![shot](s.png)\n  - [ ] Sub two\n");
    expect(doc.lists[0]!.items[0]!.subitems.map((s) => [s.title, s.done])).toEqual([["Sub", false], ["Deep", true], ["Deeper", false], ["Sub two", false]]);
    expect(doc.lists[0]!.items[0]!.subitems[1]!.attachments).toEqual([{ label: "shot", url: "s.png", image: true }]);
    expect(warnings).toEqual([
      "“Deep” was a Subitem of a Subitem, so it's now a Subitem of “Top”. Todoi has two levels: Items and Subitems",
      "“Deeper” was nested 3 levels under an Item, so it's now a Subitem of “Top”. Todoi has two levels: Items and Subitems",
    ]);
  });

  it("keeps what todoi can't use, verbatim, and warns", () => {
    const { doc, warnings } = fromEmbridge("- Call the client\nprio: someday, due: end of Q3, on: 2026-05-02, ref: A-7, status: blocked\nThey prefer mornings\n");
    const it0 = doc.lists[0]!.items[0]!;
    expect(doc.lists[0]!.name).toBe("List");
    expect(it0).toMatchObject({ done: false, start: "2026-05-02", due: null, priority: null, status: null, fields: { prio: "someday", due: "end of Q3", ref: "A-7", status: "blocked" } });
    expect(warnings).toHaveLength(4);
    expect(warnings[0]).toBe('Line 3, “They prefer mornings”: left out because it isn\'t a field, description or comment. To keep it, put it in quotes ("…") or start it with >');
    expect(warnings[1]).toBe("“Call the client”: Todoi doesn't know the priority “someday”, so it's kept as a field");
  });

  it("writes only the custom field names it reads back as themselves", () => {
    // A JSON or YAML file may name a field anything; an Embridge name is lowercase letters, digits and hyphens.
    const fields = { ref: "A-7", "story points": "3", customfield_1: "z", "a:b": "v", Sprint: "4", duedate: "x", key: "mine", "café": "y", "2nd": "n" };
    const doc: ProjectDoc = { title: "Fields", uuid: null, lists: [{ id: "l1", name: "To-do", items: [docItem("Ship", { id: "a1b2c3d", key: "WEB-1", fields, subitems: [docSubitem("Crop", { id: "s1", fields: { "story points": "1", size: "2x" } })] })] }] };
    const md = toEmbridge(doc);
    expect(md).toContain("- [ ] Ship\nid: a1b2c3d, key: WEB-1, ref: A-7\n");
    expect(md).toContain("  - [ ] Crop\n  id: s1, size: 2x\n");
    const back = fromEmbridge(md);
    expect(back.warnings).toEqual([]);
    expect(back.doc.lists[0]!.items[0]!.fields).toEqual({ ref: "A-7" });
    expect(["ref", "size", "x-1", "Ref", "prio", "desc", "x_1", ""].map(embridgeCanName)).toEqual([true, true, true, false, true, false, false, false]);
  });

  it("leaves out a field the reader would take as a property or change, and writes the rest in one order", () => {
    // No priority, dates, Labels or description of its own: fields named like them would become them on reading.
    const fields = { prio: "high", due: "2026-02-02", on: "2026-01-02", description: "d", tags: "a, b", assignee: "bob", status: "doing", id: "x1", blank: "", spaces: "   ", multi: "a\nb", pad: " x ", zeta: "1", estimate: "3", ref: "R" };
    const ship = docItem("Ship", { id: "a1b2c3d", fields });
    const md = toEmbridge({ title: "", uuid: null, lists: [{ id: null, name: "L", items: [ship] }] });
    expect(md).toContain("- [ ] Ship\nid: a1b2c3d, estimate: 3, ref: R, zeta: 1\n");
    // A value todoi can't use is the reader's field again, so it is written: an unknown Status, priority or date.
    const kept = docItem("Ship", { fields: { status: "blocked", prio: "blocker", due: "someday", on: "Oct 3 2026 2pm" } });
    const back = fromEmbridge(toEmbridge({ title: "", uuid: null, lists: [{ id: null, name: "L", items: [kept] }] })).doc.lists[0]!.items[0]!;
    expect(back.fields).toEqual(kept.fields);
    // The same fields stored in another order give the same line.
    const reordered = docItem("Ship", { id: "a1b2c3d", fields: Object.fromEntries(Object.entries(fields).reverse()) });
    expect(toEmbridge({ title: "", uuid: null, lists: [{ id: null, name: "L", items: [reordered] }] })).toBe(md);
  });

  it("repairs a repeated id before anything matches on it", () => {
    const { doc, warnings } = fromEmbridge("- [ ] A\nid: same1234\n- [ ] B\nid: same1234\n", { newId: () => "fresh12" });
    expect(doc.lists[0]!.items.map((i) => i.id)).toEqual(["same1234", "fresh12"]);
    expect(warnings.some((w) => w.includes("“B” shared the id"))).toBe(true);
  });

  it("writes deterministic Markdown that reads back to the same document", () => {
    const doc: ProjectDoc = {
      title: "Website",
      uuid: "0188b200-0000-7000-8000-000000000000",
      lists: [
        {
          id: "w7q2e1b",
          name: "Doing",
          items: [
            docItem("Ship the hero", {
              id: "a1b2c3d",
              status: "DOING",
              priority: "URGENT",
              start: "2026-10-01",
              due: "2026-10-03",
              labels: ["design", "web, mobile"],
              assignees: ["Sam Reed", "lena"],
              description: 'Two lines\nwith "quotes"',
              comments: [{ author: "sam", at: "2026-09-20 14:30", text: "Looks good\nShip it", depth: 1 }, { author: null, at: null, text: "Agreed", depth: 2 }],
              attachments: [
                { label: "Hero [v2]", url: "assets/hero (final).png", image: true, cover: true, caption: 'The "final" cut', fields: { credit: "Sam" } },
                { label: "Spec", url: "https://todoi.org/spec", image: false, type: "file", tooltip: "Read first", description: "Two\nlines", id: "att1" },
              ],
              fields: { ref: "A-7", prio: "ignored because todoi knows the priority" },
              subitems: [docSubitem("Crop", { id: "k9x8y7z", done: true, status: "DONE" }), docSubitem("[Spec](docs/spec.pdf)", { id: "s2" })],
            }),
            // A link as an Item's title stays an Item; one with fields after it is escaped so it stays a title.
            docItem("[Docs](https://todoi.org/docs)", { id: "d1", done: true, status: "DONE" }),
            docItem("[PR 12](https://github.com/x/y/pull/12) fix: login", { id: "d2" }),
          ],
        },
      ],
    };
    const md = toEmbridge(doc);
    expect(md).toMatchInlineSnapshot(`
      "# Doing
      - [ ] Ship the hero
      "Two lines
      with "quotes"", status: doing, prio: urgent, tags: "design, web, mobile", assignee: "@Sam Reed, @lena", on: 2026-10-01, due: 2026-10-03, id: a1b2c3d, ref: A-7
      > @sam [2026-09-20 14:30]: Looks good
      > Ship it
      >> Agreed
        - [x] Crop
        id: k9x8y7z
        - [ ] \\[Spec](docs/spec.pdf)
        id: s2
        - ![Hero \\[v2\\]](<assets/hero (final).png>) caption: "The "final" cut", cover: true, credit: Sam
        - [Spec](https://todoi.org/spec "Read first") type: file, id: att1
        "Two
      lines"
      - [x] [Docs](https://todoi.org/docs)
      id: d1
      - [ ] \\[PR 12](https://github.com/x/y/pull/12) fix: login
      id: d2

      <!--
      title: Website
      uuid: 0188b200-0000-7000-8000-000000000000
      lists: "Doing" w7q2e1b
      format: Embridge v0.3.0, github.com/embridge-foundation/embridge
      -->
      "
    `);
    const back = fromEmbridge(md);
    expect(back.warnings).toEqual([]);
    // Labels are comma-separated in Embridge, so a label holding a comma reads back as two.
    const expected = structuredClone(doc);
    expected.lists[0]!.items[0]!.labels = ["design", "web", "mobile"];
    expected.lists[0]!.items[0]!.fields = { ref: "A-7" };
    expect(back.doc).toEqual(expected);
    expect(toEmbridge(back.doc)).toBe(md);
  });
});

describe("Review and Canceled", () => {
  it("reads and writes them, a canceled Item with its box ticked", () => {
    const { doc, warnings } = fromEmbridge("# Board\n- [ ] Check\nstatus: in review\n- [x] Dropped\nstatus: won't fix\n- [x] Shipped\nstatus: completed\n");
    expect(warnings).toEqual([]);
    expect(doc.lists[0]!.items.map((i) => [i.title, i.done, i.status])).toEqual([["Check", false, "REVIEW"], ["Dropped", true, "CANCELED"], ["Shipped", true, "DONE"]]);
    const out = toEmbridge(doc);
    expect(out).toContain("- [ ] Check\nstatus: review");
    expect(out).toContain("- [x] Dropped\nstatus: canceled");
    expect(out).not.toContain("status: done");
    expect(fromEmbridge(out).doc.lists[0]!.items.map((i) => [i.done, i.status])).toEqual([[false, "REVIEW"], [true, "CANCELED"], [true, "DONE"]]);
  });

  it("follows the box when it disagrees with a canceled Status", () => {
    const { doc, warnings } = fromEmbridge("# Board\n- [ ] Open anyway\nstatus: canceled\n");
    expect(doc.lists[0]!.items[0]).toMatchObject({ done: false, status: null });
    expect(warnings).toEqual([expect.stringContaining("the box isn't ticked but the status is “canceled”")]);
  });
});

describe("the file's own document metadata", () => {
  const file = (meta: string) => `# Doing\n- [ ] Ship it\nid: a1b2c3d\n\n<!--\n${meta}\n-->\n`;

  it("keeps fields: and keys todoi doesn't know, the rest in the file's order, and writes them back before format:", () => {
    const md = file("title: Website\nuuid: 019a0000-0000-7000-8000-000000000000\nOwner: marketing\nfields: ref, estimate\nreviewed-by: @sam on 2026-12-01, again\nsyntax: mode: marker\nformat: Embridge v0.3.0");
    const { doc, warnings } = fromEmbridge(md);
    expect(warnings).toEqual([]);
    expect(doc.extras).toEqual([["fields", "ref, estimate"], ["Owner", "marketing"], ["reviewed-by", "@sam on 2026-12-01, again"]]);
    const out = toEmbridge(doc);
    expect(out).toContain("<!--\ntitle: Website\nuuid: 019a0000-0000-7000-8000-000000000000\nfields: ref, estimate\nOwner: marketing\nreviewed-by: @sam on 2026-12-01, again\nformat: Embridge v0.3.0, github.com/embridge-foundation/embridge\n-->\n");
    // Read again, nothing changes: the same document, the same bytes.
    expect(fromEmbridge(out).doc).toEqual(doc);
    expect(toEmbridge(fromEmbridge(out).doc)).toBe(out);
  });

  it("reads them from the block the parser reads, last value winning, and from no other comment", () => {
    const md = `<!-- note: a leading comment with no metadata key -->\n# Doing\n- [ ] Ship it\n  <!--\n  owner: not metadata, inside the list\n  -->\n\n<!--\ntitle: First\nowner: old\n-->\n<!--\ntitle: Second\nOWNER: new\nteam: web\nowner: newest\n-->\n<!-- Embridge v0.3.0 -->\n`;
    expect(fromEmbridge(md).doc.extras).toEqual([["team", "web"], ["owner", "newest"]]);
    expect(fromEmbridge("# Doing\n- [ ] Ship it\n").doc.extras).toBeUndefined();
    expect(fromEmbridge(file("title: Website\nformat: Embridge v0.3.0")).doc.extras).toBeUndefined();
  });

  it("never writes a line that would be one of todoi's own keys, or break the block", () => {
    const doc: ProjectDoc = { title: "Website", uuid: null, lists: [], extras: [["Format", "mine"], ["lists", "x"], ["bad key", "x"], ["note", "two\nlines"], ["empty", ""]] };
    const out = toEmbridge(doc);
    expect(out).toBe("<!--\ntitle: Website\nnote: two lines\nempty:\nformat: Embridge v0.3.0, github.com/embridge-foundation/embridge\n-->\n");
  });
});
