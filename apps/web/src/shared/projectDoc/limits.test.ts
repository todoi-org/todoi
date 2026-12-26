import { describe, expect, it } from "vitest";

import { readDoc } from "./codecs";
import { ProjectFileError } from "./file";
import { fromJson } from "./json";
import { docItem, docProblems, textProblem, type ProjectDoc } from "./model";
import { fromYaml } from "./yaml";

const file = (item: Record<string, unknown>, list: Record<string, unknown> = {}, top: Record<string, unknown> = {}) => JSON.stringify({ format: "todoi.project", version: 1, ...top, lists: [{ name: "Doing", ...list, items: [{ title: "Ship", ...item }] }] });

describe("textProblem", () => {
  it.each([
    ["A\u0000B", /NUL/],
    ["A\uD800B", /unpaired surrogate/],
    ["A\uDC00", /unpaired surrogate/],
    ["￾", /U\+FFFE/],
    ["﷐", /U\+FDD0/],
    ["🿿", /U\+1FFFF/],
    ["􏿾", /U\+10FFFE/],
  ])("refuses %j", (s, reason) => {
    expect(textProblem(s)).toMatch(reason);
  });
  it.each([["café ☕ 𝄞 \t\n\u0001"], ["�"], ["😀"], ["﷏ﷰ"]])("lets %j through", (s) => {
    expect(textProblem(s)).toBeNull();
  });
});

describe("the project file's limits", () => {
  it.each([
    [file({ title: "x".repeat(5001) }), "lists[0].items[0].title “xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…”: the title is 5,001 characters long; the most is 5,000"],
    [file({ title: "   " }), "lists[0].items[0].title: the title is empty"],
    [file({ title: "A\u0000B" }), "lists[0].items[0].title “A\\u0000B”: contains a NUL character (\\u0000)"],
    [file({ description: "x".repeat(100_001) }), "the description is 100,001 characters long; the most is 100,000"],
    [file({ labels: Array.from({ length: 51 }, (_, i) => `l${i}`) }), "lists[0].items[0].labels “Ship”: has 51 Labels; the most is 50"],
    [file({ labels: ["x".repeat(61)] }), "the Label “xxxxxxxxxxxxxxxxxxxx…” is 61 characters long; the most is 60"],
    [file({ labels: [" "] }), "a Label has no name"],
    [file({ comments: [{ text: "x".repeat(20_001) }] }), "lists[0].items[0].comments[0] “Ship”: the Comment is 20,001 characters long; the most is 20,000"],
    [file({ comments: [{ text: "  " }] }), "a Comment has no text"],
    [file({ id: "a b" }), "lists[0].items[0].id “Ship”: the id “a b” has a space in it; an id has no spaces or commas"],
    [file({ id: "x".repeat(65) }), "is 65 characters long; the most is 64"],
    [file({ id: "a,b" }), "the id “a,b” has a comma in it; an id has no spaces or commas"],
    [file({ id: "a\tb" }), "has a tab in it; an id has no spaces or commas"],
    [file({ title: "😀".repeat(5001) }), "the title is 5,001 characters long; the most is 5,000"],
    [file({ attachments: [{ name: "Hero", url: "https://todoi.org/hero.png", caption: "x".repeat(501) }] }), "the attachment's caption is 501 characters long; the most is 500"],
    [file({ fields: { Constructor: "y" } }), "“Constructor” can't be the name of a custom field"],
    [file({ assignees: ["A\u0000B"] }), "lists[0].items[0].assignees “Ship”: the assignee “A\\u0000B” contains a NUL character"],
    [file({}, { name: "" }), "lists[0].name: “name” is empty"],
    [file({ fields: { constructor: "y" } }), "lists[0].items[0].fields “Ship”: “constructor” can't be the name of a custom field"],
    [file({ fields: { prototype: "y" } }), "“prototype” can't be the name of a custom field"],
    [file({ fields: { "a\u0000": "y" } }), "lists[0].items[0].fields “Ship”: contains a NUL character"],
    [file({ subitems: [{ title: "x".repeat(5001) }] }), "lists[0].items[0].subitems[0].title “xxxx"],
    [file({}, { name: "x".repeat(121) }), "lists[0].name: the name is 121 characters long; the most is 120"],
    [file({}, { name: " " }), "lists[0].name: the List has no name"],
    [file({}, { id: "list one" }), "lists[0].id: the id “list one” has a space in it; an id has no spaces or commas"],
    [file({}, {}, { title: "x".repeat(121) }), "title: it is 121 characters long; the most is 120"],
  ])("refuses %#", (text, message) => {
    expect(() => fromJson(text)).toThrow(ProjectFileError);
    expect(() => fromJson(text)).toThrow(message);
  });
  it("refuses a custom field named __proto__, which the shape check alone would drop", () => {
    expect(() => fromJson('{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","subitems":[{"title":"S","fields":{"__proto__":"x"}}]}]}]}')).toThrow("lists[0].items[0].subitems[0].fields “S”: “__proto__” can't be the name of a custom field");
    expect(() => fromYaml('format: todoi.project\nversion: 1\nlists:\n  - name: L\n    items:\n      - title: A\n        fields:\n          __proto__: "x"\n')).toThrow("“__proto__” can't be the name of a custom field");
  });
  it("refuses an unpaired surrogate written as an escape, and a noncharacter", () => {
    expect(() => fromJson(file({ title: "A\uD800B" }))).toThrow("contains half of a character (an unpaired surrogate)");
    expect(() => fromJson('{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A\\ud800B"}]}]}')).toThrow("unpaired surrogate");
    expect(() => fromJson(file({ description: "￿" }))).toThrow("Unicode noncharacter (U+FFFF)");
  });
  it("trims titles, names and Labels as the app does, and takes exactly the limits", () => {
    const { doc } = fromJson(file({ title: "  Ship  ", labels: [" design "], assignees: [" @sam "], comments: [{ text: "x".repeat(20_000) }], description: "x".repeat(100_000), id: "x".repeat(64) }, { name: " Doing " }, { title: ` ${"P".repeat(120)} ` }));
    expect([doc.title.length, doc.lists[0]!.name, doc.lists[0]!.items[0]!.title, doc.lists[0]!.items[0]!.labels, doc.lists[0]!.items[0]!.assignees]).toEqual([120, "Doing", "Ship", ["design"], ["sam"]]);
    // Characters as the app counts them: an emoji is one, as zod's max counts it.
    expect(fromJson(file({ title: "😀".repeat(5000) })).doc.lists[0]!.items[0]!.title).toHaveLength(10_000);
    expect(fromJson(file({ title: "x".repeat(5000), labels: Array.from({ length: 50 }, (_, i) => String(i).padStart(60, "y")) })).doc.lists[0]!.items[0]!.title).toHaveLength(5000);
  });
  it("lists several problems, each once, and at most eight", () => {
    const many = JSON.stringify({ format: "todoi.project", version: 1, lists: [{ name: "L", items: Array.from({ length: 12 }, () => ({ title: "x".repeat(5001) })) }] });
    try {
      fromJson(many);
      expect.unreachable();
    } catch (e) {
      expect((e as ProjectFileError).problems).toHaveLength(9);
      expect((e as ProjectFileError).problems.at(-1)).toBe("…and 4 more problems");
    }
  });
});

describe("the same limits for Embridge", () => {
  it("refuses what the app would refuse, naming the Item and its List", () => {
    expect(() => readDoc("embridge", `# Doing\n- [ ] ${"x".repeat(5001)}\n`)).toThrow(/^“x{40}…” in “Doing”: the title is 5,001 characters long; the most is 5,000$/);
    expect(() => readDoc("embridge", "# Doing\n- [ ] Ship\nconstructor: y\n")).toThrow("“Ship” in “Doing”: “constructor” can't be the name of a custom field");
    expect(() => readDoc("embridge", "# Doing\n- [ ] A\u0000B\n")).toThrow("contains a NUL character");
    expect(() => readDoc("embridge", `# ${"L".repeat(121)}\n- [ ] A\n`)).toThrow(/^The List “L+”: the name is 121 characters long; the most is 120$/);
    expect(readDoc("embridge", "# Doing\n- [ ] Ship\n").doc.lists[0]!.items[0]!.title).toBe("Ship");
  });
  it("is the same check for a document built any way", () => {
    const doc: ProjectDoc = { title: "", uuid: null, lists: [{ id: null, name: "L", items: [docItem("ok"), docItem("bad", { labels: Array.from({ length: 51 }, (_, i) => String(i)) })] }] };
    expect(docProblems(doc)).toEqual(["“bad” in “L”: has 51 Labels; the most is 50"]);
    expect(docProblems(doc, "path")).toEqual(["lists[0].items[1].labels “bad”: has 51 Labels; the most is 50"]);
  });
});
