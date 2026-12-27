import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseCsv, parseMarkdown, parseProjectFile, parseTrello, planCounts } from "./importData";
import { selectionDoc } from "./exportData";
import { settleCredits } from "../../shared/projectDoc/credit";
import { toEmbridge } from "../../shared/projectDoc/embridge";
import { importDocSchema } from "../../shared/import";
import { orList } from "../../shared/projectDoc/comingSoon";
import { MAX_PROJECT_FILE_BYTES } from "../../shared/projectDoc/strict";
import type { Item, Label } from "../data/api";

describe("import parsers", () => {
  it("reads a Todoi file in the formats switched on: with JSON alone, any text is read as JSON", () => {
    const yaml = 'format: todoi.project\nversion: 1\nlists:\n  - name: "L"\n    items:\n      - title: "A"\n';
    expect(parseProjectFile(yaml, "plan.yaml").lists.map((l) => l.name)).toEqual(["L"]);
    const refused = parseProjectFile(yaml, "plan.yaml", ["json"]);
    expect(refused.lists).toEqual([]);
    expect(refused.warnings).toEqual(["This isn't JSON. Todoi reads its project file as JSON"]);
    expect(parseProjectFile("{ nope", null, ["json"]).warnings).toEqual([expect.stringMatching(/^Not valid JSON: /)]);
    expect(parseProjectFile('{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A"}]}]}', null, ["json"]).lists[0]!.items.map((i) => i.title)).toEqual(["A"]);
    expect([[], ["a"], ["a", "b"], ["a", "b", "c"]].map((w) => orList(w))).toEqual(["", "a", "a or b", "a, b or c"]);
    expect(orList(["Markdown", "JSON"], "and")).toBe("Markdown and JSON");
  });

  it("reads the Markdown Export writes (round trip)", () => {
    const item = (over: Partial<Item>): Item => ({ id: "x", projectId: "p", listId: "l1", parentItemId: null, keyNumber: 12, title: "Ship it", description: null, status: "DOING", priorStatus: null, done: false, priority: "HIGH", startDate: null, dueDate: "2026-10-03", dueTime: null, repeatRule: null, repeatCount: 0, cover: null, notification: null, unread: false, position: 0, createdBy: null, archivedAt: null, deletedAt: null, createdAt: "", updatedAt: "", labelIds: ["lb"], assigneeIds: [], attachmentCount: 0, ...over }) as Item;
    const parent = item({});
    const done = item({ id: "done", title: "Done one", keyNumber: 13, done: true, priority: null, dueDate: null, labelIds: [] });
    const second = item({ id: "second", title: "Check the due date", keyNumber: 14, parentItemId: parent.id, position: 2, startDate: "2026-10-01", dueDate: "2026-10-02" });
    const first = item({ id: "first", title: "Prepare the draft", keyNumber: 15, parentItemId: parent.id, position: 1, done: true });
    const ctx = { prefix: "MP", labels: [{ id: "lb", name: "design" } as Label], people: [], listName: () => "Doing" };
    const md = toEmbridge(selectionDoc({ doc: { title: "Website", uuid: null, lists: [] }, fileIds: {} }, [{ name: "Doing", items: [parent, done] }], ctx, [parent, done, second, first]));
    expect(md).toMatch(/  - \[ \] Check the due date\n  [^\n]*on: 2026-10-01, due: 2026-10-02/);
    const plan = parseMarkdown(md);
    expect(plan.name).toBe("Website");
    expect(plan.lists[0]!.name).toBe("Doing");
    expect(plan.lists[0]!.statusRole).toBe("DOING");
    expect(plan.labels).toEqual([{ name: "design", color: undefined }]);
    expect(plan.warnings).toEqual([]);
    // Create sends the document itself, whole and valid.
    const doc = importDocSchema.parse(plan.doc);
    expect(doc.lists[0]!.items[0]).toMatchObject({ title: "Ship it", priority: "HIGH", status: "DOING", due: "2026-10-03", labels: ["design"], done: false });
    expect(doc.lists[0]!.items[0]!.subitems).toMatchObject([
      { title: "Prepare the draft", done: true },
      { title: "Check the due date", done: false, start: "2026-10-01", due: "2026-10-02" },
    ]);
    expect(doc.lists[0]!.items[1]).toMatchObject({ title: "Done one", done: true });
  });
  it("reads Embridge: metadata, comments, attachments, deeper nesting flattened, and keeps what Todoi doesn't show", () => {
    const md = [
      "# Backlog",
      "- [ ] Research caching",
      '"Compare Redis and Memcached", prio: med, tags: "research, tech", assignee: @alice, on: 2026-10-01, due: 2026-10-05, id: a1b2c3d, ref: R-9',
      "> @alice [2026-09-20]: Started",
      ">> Thanks",
      "  - [x] Read the docs",
      "    - [ ] Chapter 3",
      "  - ![Chart](assets/chart.png)",
      "",
      "<!--",
      "title: Platform",
      "format: Embridge v0.3.0",
      "-->",
    ].join("\n");
    const plan = parseMarkdown(md, "ignored.md");
    expect(plan.name).toBe("Platform");
    expect(plan.lists[0]).toMatchObject({ name: "Backlog", statusRole: "BACKLOG" });
    expect(planCounts(plan)).toEqual({ lists: 1, items: 1, subitems: 2, labels: 2, comments: 2 });
    const it0 = plan.doc!.lists[0]!.items[0]!;
    expect(it0).toMatchObject({ id: "a1b2c3d", title: "Research caching", priority: "MEDIUM", labels: ["research", "tech"], assignees: ["alice"], start: "2026-10-01", due: "2026-10-05", description: "Compare Redis and Memcached", fields: { ref: "R-9" } });
    expect(it0.attachments).toEqual([{ label: "Chart", url: "assets/chart.png", image: true }]);
    expect(it0.comments).toEqual([{ text: "Started", author: "alice", at: "2026-09-20", depth: 1 }, { text: "Thanks", author: null, at: null, depth: 2 }]);
    expect(it0.subitems.map((s) => [s.title, s.done])).toEqual([["Read the docs", true], ["Chapter 3", false]]);
    expect(plan.warnings).toEqual([
      "“Chapter 3” was a Subitem of a Subitem, so it's now a Subitem of “Research caching”. Todoi has two levels: Items and Subitems",
      "Fields Todoi doesn't show yet are kept with their Items for export: ref",
      "1 attachment link comes along as a link. The files themselves aren't copied",
    ]);
  });
  it("keeps every attachment as the file has it, and counts only links as attachment links", () => {
    const plan = parseProjectFile('{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","attachments":[{"name":"Run","url":"javascript:alert(1)"},{"name":"Spec","url":"https://example.com/spec"}],"subitems":[{"title":"B","attachments":[{"url":"files/b.png","image":true}]}]}]}]}', "a.json");
    expect(plan.doc!.lists[0]!.items[0]!.attachments).toEqual([{ label: "Run", url: "javascript:alert(1)", image: false }, { label: "Spec", url: "https://example.com/spec", image: false }]);
    expect(plan.doc!.lists[0]!.items[0]!.subitems[0]!.attachments).toEqual([{ label: "", url: "files/b.png", image: true }]);
    expect(plan.warnings.at(-1)).toBe("2 attachment links come along as links. The files themselves aren't copied");
    expect(plan.warnings.some((w) => w.includes("javascript:alert(1)") && w.includes("never opened"))).toBe(true);
  });
  it("refuses in Review a file past what one import takes", () => {
    const lists = Array.from({ length: 51 }, (_, i) => ({ name: `L${i}` }));
    const many = parseProjectFile(JSON.stringify({ format: "todoi.project", version: 1, lists }), "big.json");
    expect(many).toMatchObject({ name: "big", lists: [], warnings: ["The file has 51 Lists; an import takes at most 50"] });
    expect(many.doc).toBeUndefined();
    const comments = Array.from({ length: 201 }, () => ({ text: "x" }));
    expect(parseProjectFile(JSON.stringify({ format: "todoi.project", version: 1, lists: [{ name: "L", items: [{ title: "A", subitems: [{ title: "Chatty", comments }] }] }] }), "c.json").warnings).toEqual(["“Chatty” has 201 Comments; an import takes at most 200 on an Item"]);
  });
  it("names an untitled file after the file", () => {
    expect(parseMarkdown("- [ ] One\n", "groceries.md")).toMatchObject({ name: "groceries", warnings: [] });
    expect(parseMarkdown("- [ ] One\n").warnings).toEqual(["The file has no title, so name the Project above"]);
  });
  it("measures uploaded and pasted project files in UTF-8 bytes", () => {
    const text = JSON.stringify({ format: "todoi.project", version: 1, title: "é", lists: [] });
    const exact = text.padEnd(MAX_PROJECT_FILE_BYTES - 1);
    expect(parseProjectFile(exact, "empty.json").doc?.title).toBe("é");
    const over = parseProjectFile(`${exact} `, "empty.json");
    expect(over.doc).toBeUndefined();
    expect(over.warnings).toEqual([expect.stringContaining("5,242,881 bytes")]);
  });
  it("still reads the dialect earlier exports wrote, as a plan", () => {
    const plan = parseMarkdown("# Website\n\n## Doing\n\n- [ ] MP-12 Ship it — High · due 2026-10-03 · #design\n");
    expect(plan.doc).toBeUndefined();
    expect(plan.name).toBe("Website");
    expect(plan.lists[0]!.items[0]).toMatchObject({ title: "Ship it", priority: "HIGH", due: "2026-10-03", labels: ["design"] });
  });
  it("keeps indented task lines as subitems and paragraphs as descriptions (earlier dialect)", () => {
    const plan = parseMarkdown("# P\n\n## To-do\n\n- [ ] Parent\nSome notes\n  - [x] child one\n  - [ ] child two\n");
    expect(plan.lists[0]!.items[0]!.subitems).toEqual([{ title: "child one", done: true }, { title: "child two", done: false }]);
    expect(plan.lists[0]!.items[0]!.description).toBe("Some notes");
  });
  it("reads a Todoi project file as YAML or JSON, and explains a refusal", () => {
    const yaml = 'format: todoi.project\nversion: 1\ntitle: "Site"\nlists:\n  - name: "Doing"\n    items:\n      - title: "Hero"\n        status: doing\n        priority: high\n        fields: { ref: "A-7" }\n        subitems:\n          - title: "Crop"\n            done: true\n';
    const plan = parseProjectFile(yaml, "site.yaml");
    expect(plan).toMatchObject({ name: "Site", lists: [{ name: "Doing", statusRole: "DOING", items: [{ title: "Hero", subitems: [{ title: "Crop", done: true }] }] }] });
    expect(plan.doc!.lists[0]!.items[0]).toMatchObject({ title: "Hero", status: "DOING", priority: "HIGH", fields: { ref: "A-7" }, subitems: [{ title: "Crop", done: true }] });
    expect(plan.warnings).toEqual(["Fields Todoi doesn't show yet are kept with their Items for export: ref"]);
    const refused = parseProjectFile('{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","subitems":[{"title":"B","subitems":[]}]}]}]}', "deep.json");
    expect(refused.lists).toEqual([]);
    expect(refused.name).toBe("deep");
    expect(refused.warnings[0]).toBe("lists[0].items[0].subitems[0] “B”: a subitem can't have its own subitems. Make them subitems of “A” or items in the list");
  });
  it("maps a Trello board", () => {
    const board = { name: "Redesign", lists: [{ id: "L1", name: "Doing", pos: 2 }, { id: "L0", name: "To Do", pos: 1 }, { id: "L9", name: "Old", closed: true }], cards: [{ id: "c1", name: "Hero", desc: "d", idList: "L1", due: "2026-09-12T10:00:00.000Z", labels: [{ name: "Design", color: "purple" }], idChecklists: ["ck1"], idMembers: ["m1", "m2"] }, { id: "c2", name: "Gone", idList: "L9" }], checklists: [{ id: "ck1", idCard: "c1", checkItems: [{ name: "crop", state: "complete" }, { name: "export", state: "incomplete" }] }], members: [{ id: "m1", fullName: "Lena" }] };
    const plan = parseTrello(JSON.stringify(board));
    expect(plan.lists.map((l) => l.name)).toEqual(["To Do", "Doing"]);
    expect(plan.lists[1]!.items[0]).toMatchObject({ title: "Hero", due: "2026-09-12", labels: ["Design"], assignee: "Lena", subitems: [{ title: "crop", done: true }, { title: "export", done: false }] });
    expect(plan.labels).toEqual([{ name: "Design", color: "purple" }]);
    expect(plan.warnings.some((w) => w.includes("several members"))).toBe(true);
  });
  it("reads CSV with quoted cells and ignores unknown columns", () => {
    const plan = parseCsv('Title,List,Due,Labels,Priority,Done,Extra\n"Ship, now",Doing,2026-10-03,"design; shop",High,yes,zzz\nSecond,,,,,no,\n', "Sheet");
    expect(planCounts(plan)).toEqual({ lists: 2, items: 2, subitems: 0, labels: 2, comments: 0 });
    expect(plan.lists[0]!.items[0]).toMatchObject({ title: "Ship, now", due: "2026-10-03", labels: ["design", "shop"], priority: "HIGH", done: true });
    expect(plan.lists[1]!.name).toBe("Imported");
    expect(plan.warnings[0]).toContain("extra");
  });
  it("reads the CSV 0.1.0 exports: start dates, and Subitems under their Item with all they had", () => {
    const head = "Title,List,Status,Priority,Start,Due,Labels,Assignee,Description,Done,Key,Id,Parent\r\n";
    const plan = parseCsv(`\uFEFF${head}Trip,Plans,Doing,High,2026-12-24,2026-12-29,travel,Sam; Todoi,"Pack, then go",false,PRO-1,i1,\r\nTickets,Plans,Done,Low,2026-12-20,2026-12-21,money; travel,Sam,Both ways,true,PRO-2,i2,i1\r\nOther,Plans,None,,,,,,,false,PRO-3,i3,\r\n`);
    expect(plan.lists).toHaveLength(1);
    expect(plan.lists[0]!.items).toMatchObject([
      { title: "Trip", start: "2026-12-24", due: "2026-12-29", status: "DOING", subitems: [{ title: "Tickets", description: "Both ways", start: "2026-12-20", due: "2026-12-21", labels: ["money", "travel"], assignee: "Sam", priority: "LOW", status: "DONE", done: true }] },
      { title: "Other", start: null, subitems: [] },
    ]);
    expect(planCounts(plan)).toMatchObject({ items: 2, subitems: 1, labels: 2 });
    expect(plan.warnings).toEqual(["Ignored column: key"]);
  });
  it("keeps every row, whatever its Parent says", () => {
    const rows = (csv: string) => parseCsv(csv).lists.flatMap((l) => l.items.map((i) => [i.title, i.subitems.map((s) => s.title)]));
    // A Subitem before its Item; a third level; a Parent that isn't in the file; rows in a circle, and one that is its own
    expect(rows("Title,Id,Parent\nSub,b,a\nTop,a,\nDeep,c,b\nLost,d,zz\nX,x,y\nY,y,x\nSelf,s,s\n")).toEqual([["Top", ["Sub", "Deep"]], ["Lost", []], ["X", []], ["Y", []], ["Self", []]]);
    expect(parseCsv("Title,Id,Parent\nTop,a,\nSub,b,a\nDeep,c,b\n").warnings).toEqual([expect.stringMatching(/^“Deep” was a Subitem of a Subitem/)]);
    // Without an Id column there is nothing for Parent to point at
    expect(parseCsv("Title,Parent\nA,\nB,A\n")).toMatchObject({ warnings: ["Ignored column: parent"], lists: [{ items: [{ title: "A" }, { title: "B" }] }] });
  });
  it("leaves out a start date after the due date, which the server would refuse", () => {
    const plan = parseCsv("Title,Start,Due\nA,2026-10-05,2026-10-01\n");
    expect(plan.lists[0]!.items[0]).toMatchObject({ start: null, due: "2026-10-01" });
    expect(plan.warnings).toEqual(["“A” started after it was due, so its start date is left out"]);
  });
  it("reads Todoi's own CSV back: List places the Item, Status is its Status, done included", () => {
    const plan = parseCsv("Title,List,Status,Priority,Due,Labels,Assignee,Key\nShipped,Doing,Done,High,2026-10-03,design,Robin Ito; Sam,MP-12\nStarted,Doing,Doing,,,,,MP-13\nLater,Doing,Backlog,,,,,MP-14\nPlain,Doing,,,,,,MP-15\n");
    expect(plan.lists.map((l) => l.name)).toEqual(["Doing"]);
    expect(plan.lists[0]!.items.map((x) => [x.title, x.status, x.done])).toEqual([["Shipped", "DONE", true], ["Started", "DOING", false], ["Later", "BACKLOG", false], ["Plain", null, false]]);
    expect(plan.lists[0]!.items[0]!.assignee).toBe("Robin Ito");
    expect(plan.warnings).toEqual(["Ignored column: key"]);
    // Status before List works the same; a comma inside a name stays.
    const swapped = parseCsv('Title,Status,List,Assignee\nA,Done,Doing,"Doe, Jane"\n');
    expect(swapped.lists.map((l) => [l.name, l.items[0]!.status, l.items[0]!.done, l.items[0]!.assignee])).toEqual([["Doing", "DONE", true, "Doe, Jane"]]);
    // Without a List column, Status is still the List.
    expect(parseCsv("Title,Status\nA,Doing\n").lists.map((l) => [l.name, l.items[0]!.status])).toEqual([["Doing", null]]);
    // A Canceled Status is closed too: the Item is done.
    expect(parseCsv("Title,List,Status\nA,Doing,Canceled\n").lists[0]!.items.map((x) => [x.status, x.done])).toEqual([["CANCELED", true]]);
  });
});

describe("who made an Item, in Review", () => {
  const fixture = (name: string) => readFileSync(new URL(`../../../tests/fixtures/credits/${name}`, import.meta.url), "utf8");
  it("doesn't list a credit's fields among what Todoi doesn't show, however a file writes it", () => {
    for (const plan of [parseProjectFile(fixture("examples.json")), parseMarkdown(fixture("examples.md")), parseProjectFile(fixture("forms.json"))]) {
      expect(plan.warnings).toEqual([]);
      expect(plan.credits).toBeUndefined();
    }
  });
  it("lists each Item whose author line and details disagree, with both versions, as a question and not a warning", () => {
    const plan = parseProjectFile(fixture("conflict.json"));
    expect(plan.warnings).toEqual([]);
    expect(plan.credits).toEqual([
      {
        at: 0,
        title: "Draft the release notes",
        line: { author: "Robin with Claude Opus 5.6", agent: "Scout", ai: null },
        details: { author: "Robin with Claude Opus 5.5", agent: "Scout", ai: { provider: "Claude", model: "Opus", version: "5.5" } },
      },
    ]);
    // Create can't send the file until each is answered; either answer makes one credit of it.
    expect(importDocSchema.safeParse(plan.doc).success).toBe(false);
    for (const [pick, version] of [["line", "5.6"], ["details", "5.5"]] as const) {
      const [made] = importDocSchema.parse(settleCredits(plan.doc!, { 0: pick })).lists[0]!.items;
      expect(made!.fields.author).toBe(`Robin with Claude Opus ${version}`);
    }
  });
});

describe("plain * and + bullets on Embridge import", () => {
  const md = "# Packing\n- [ ] Passport\n* Charger\n- [ ] Adapter\n  + Plug type C\nSome prose\n";
  it("leaves them out by default, with a warning, and counts them for Review's offer", () => {
    const plan = parseMarkdown(md, "trip.md");
    expect(plan.doc!.lists[0]!.items.map((i) => i.title)).toEqual(["Passport", "Adapter"]);
    expect(plan.warnings.filter((w) => /left out/.test(w))).toHaveLength(3);
    expect(plan.plainBullets).toBe(2);
  });
  it("reads them as Items, indented ones as Subitems, when asked; prose stays out", () => {
    const plan = parseMarkdown(md, "trip.md", { bullets: true });
    const items = plan.doc!.lists[0]!.items;
    expect(items.map((i) => i.title)).toEqual(["Passport", "Charger", "Adapter"]);
    expect(items[2]!.subitems.map((s) => s.title)).toEqual(["Plug type C"]);
    expect(plan.warnings.filter((w) => /left out/.test(w))).toEqual([expect.stringContaining("Some prose")]);
    expect(plan.plainBullets).toBeUndefined();
  });
  it("offers nothing when no bullet was left out", () => {
    expect(parseMarkdown("# To-do\n- [ ] One\n", "x.md").plainBullets).toBeUndefined();
  });
});
