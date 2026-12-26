import { describe, expect, it } from "vitest";

import { ProjectFileError } from "./file";
import { fromJson, toJson } from "./json";
import { docItem } from "./model";
import { conflictMarker, decodeUtf8, MAX_DEPTH, NotUtf8Error, scanJson } from "./strict";
import { fromYaml, toYaml } from "./yaml";

const bytes = (...xs: number[]) => new Uint8Array(xs);
const head = '{"format":"todoi.project","version":1,';

describe("decodeUtf8", () => {
  it("reads UTF-8 and drops a leading byte order mark", () => {
    expect(decodeUtf8(new TextEncoder().encode("café ☕ 𝄞"))).toBe("café ☕ 𝄞");
    expect(decodeUtf8(bytes(0xef, 0xbb, 0xbf, 0x41))).toBe("A");
    expect(decodeUtf8(new ArrayBuffer(0))).toBe("");
  });
  it.each([
    ["a Latin-1 é", bytes(0x61, 0x0a, 0x62, 0x0a, 0xe9), 3],
    ["a lone continuation byte", bytes(0x80), 1],
    ["an overlong slash", bytes(0x0a, 0xc0, 0xaf), 2],
    ["an encoded surrogate", bytes(0xed, 0xa0, 0x80), 1],
    ["a code point above U+10FFFF", bytes(0xf4, 0x90, 0x80, 0x80), 1],
    ["a sequence cut short at the end", bytes(0x41, 0x0a, 0xe2, 0x82), 2],
  ])("refuses %s and names its line", (_name, input, line) => {
    expect(() => decodeUtf8(input)).toThrow(NotUtf8Error);
    expect(() => decodeUtf8(input)).toThrow(`Line ${line} isn't UTF-8 text. Save the file as UTF-8 and try again`);
  });
});

describe("conflictMarker", () => {
  it("finds what a merge left, on its line", () => {
    expect(conflictMarker('{\n  "a": 1,\n<<<<<<< HEAD\n  "b": 2\n=======\n  "b": 3\n>>>>>>> main\n}')).toBe("Line 3 has an unresolved Git conflict (<<<<<<<). Keep the lines you want, remove the conflict markers and try again");
    expect(conflictMarker("a\r\n=======\r\nb")).toMatch(/^Line 2 .*\(=======\)/);
    expect(conflictMarker(">>>>>>>")).toMatch(/^Line 1 /);
  });
  it("leaves text that only looks like one alone", () => {
    expect(conflictMarker('{"t": "<<<<<<< not at the start"}')).toBeNull();
    expect(conflictMarker("========\n<<<<<<<<\n  =======")).toBeNull();
    // JSON and YAML write U+2028 and U+2029 inside strings as they are: they aren't line breaks here.
    expect(conflictMarker('{"t": "Heading\u2028=======\u2029more"}')).toBeNull();
  });
  it("counts lines that end in CR alone", () => {
    expect(conflictMarker("a\rb\r=======\rc")).toMatch(/^Line 3 /);
  });
  it("lets todoi read back what it wrote, whatever the text holds", () => {
    const doc = { title: "", uuid: null, lists: [{ id: null, name: "L", items: [docItem("A", { description: "Heading\u2028=======\u2028more" })] }] };
    expect(fromJson(toJson(doc)).doc.lists[0]!.items[0]!.description).toBe("Heading\u2028=======\u2028more");
    expect(fromYaml(toYaml(doc)).doc.lists[0]!.items[0]!.description).toBe("Heading\u2028=======\u2028more");
  });
});

describe("scanJson", () => {
  it("finds a name twice in one object, compared after unescaping, with its line and place", () => {
    const text = '{\n "lists": [\n  {"name": "L", "items": [\n   {"title": "A",\n    "due": "2026-12-10",\n    "\\u0064ue": "2026-12-12"}\n  ]}\n ]\n}';
    expect(scanJson(text)).toEqual({ repeated: [{ line: 6, path: ["lists", 0, "items", 0], name: "due" }], tooDeep: null });
  });
  it("doesn't confuse the same name in different objects, or a value with a name", () => {
    expect(scanJson('{"a": {"a": "a"}, "b": ["a", {"a": 1}, {"a": 2}], "c": "a"}').repeated).toEqual([]);
    expect(scanJson('{"a": "x\\"y", "b": "\\\\", "a": 1}').repeated).toEqual([{ line: 1, path: [], name: "a" }]);
  });
  it("finds nesting past the limit", () => {
    expect(scanJson(`${"[".repeat(MAX_DEPTH)}${"]".repeat(MAX_DEPTH)}`).tooDeep).toBeNull();
    expect(scanJson(`[\n${"[".repeat(MAX_DEPTH)}${"]".repeat(MAX_DEPTH)}]`).tooDeep).toEqual({ line: 2 });
  });
});

describe("the JSON reader's checks", () => {
  it.each([
    [`${head}"lists":[{"name":"L","items":[{"title":"Ship the hero",\n"due":"2026-12-10",\n"due":"2026-12-12"}]}]}`, "Line 3: “due” appears twice in “Ship the hero”. Keep one"],
    [`${head}\n"lists":[],\n"lists":[{"name":"X"}]}`, "Line 3: “lists” appears twice in the file. Keep one"],
    [`${head}"lists":[{"name":"Doing","id":"a",\n"id":"b"}]}`, "Line 2: “id” appears twice in the List “Doing”. Keep one"],
    [`${head}"lists":[{"name":"L","items":[{"title":"A","comments":[{"text":"x",\n"text":"y"}]}]}]}`, "Line 2: “text” appears twice in a Comment on “A”. Keep one"],
    [`${head}"lists":[{"name":"L","items":[{"title":"A","fields":{"ref":"1",\n"ref":"2"}}]}]}`, "Line 2: “ref” appears twice in the fields of “A”. Keep one"],
    [`${head}\n"lists":[\n<<<<<<< HEAD\n{"name":"A"}\n=======\n{"name":"B"}\n>>>>>>> theirs\n]}`, "Line 3 has an unresolved Git conflict (<<<<<<<). Keep the lines you want, remove the conflict markers and try again"],
    [`${head}"lists":[],"title":${"[".repeat(40)}${"]".repeat(40)}}`, `Line 1: the file nests more than ${MAX_DEPTH} levels deep. A project file never needs that many`],
  ])("refuses %#", (text, message) => {
    expect(() => fromJson(text)).toThrow(ProjectFileError);
    expect(() => fromJson(text)).toThrow(message);
  });
  it("reads 200,000 nested arrays without crashing", () => {
    expect(() => fromJson(`${"[".repeat(200_000)}${"]".repeat(200_000)}`)).toThrow(/levels deep/);
  });
});

describe("the YAML reader's checks", () => {
  it.each([
    ["format: todoi.project\nversion: 1\nlists: []\nlists: []\n", "Line 4: “lists” appears twice in one place. Keep one"],
    ["format: todoi.project\nversion: 1\nlists:\n  - name: L\n    items:\n      - title: A\n        due: \"2026-12-10\"\n        \"due\": \"2026-12-12\"\n", "Line 8: “due” appears twice in one place. Keep one"],
    ["format: todoi.project\nversion: 1\n<<<<<<< HEAD\nlists: []\n=======\nlists: [{name: A}]\n>>>>>>> main\n", "Line 3 has an unresolved Git conflict (<<<<<<<)"],
    [`format: todoi.project\nversion: 1\nlists: []\ntitle: ${"[".repeat(40)}${"]".repeat(40)}\n`, `nests more than ${MAX_DEPTH} levels deep`],
    ["format: todoi.project\nversion: 1\nlists:\n  - name: L\n    items:\n      - {title: T, due: x, due: y}\n", "Line 6: “due” appears twice in one place. Keep one"],
    ["format: todoi.project\nversion: 1\nlists:\n  - name: L\n    items:\n      - title: T\n        fields: {a: 1, a: 2}\n", "Line 7: “a” appears twice in one place. Keep one"],
    ['format: todoi.project\nversion: 1\nlists: []\n"\\u006Cists": []\n', "Line 4: “lists” appears twice in one place. Keep one"],
  ])("refuses %#", (text, message) => {
    expect(() => fromYaml(text)).toThrow(message);
  });
  it("refuses a file nested deeper than the parser's stack, once", () => {
    // Flow collections exhaust the same parser stack without a quadratic block-indentation fixture.
    const deep = `${"[".repeat(20_000)}x${"]".repeat(20_000)}`;
    try {
      fromYaml(deep);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ProjectFileError);
      expect((e as ProjectFileError).problems).toEqual([`The file nests more than ${MAX_DEPTH} levels deep. A project file never needs that many`]);
    }
  });
  it("counts nesting as JSON does: containers, not the value at the end", () => {
    const maps = (n: number) => `${Array.from({ length: n }, (_, i) => `${"  ".repeat(i)}a:`).join("\n")} 1\n`;
    const read = (n: number) => () => fromYaml(`format: todoi.project\nversion: 1\nlists: []\nx:\n${maps(n).replace(/^/gm, "  ")}`);
    // The file itself is one container: 31 more inside it is 32.
    expect(read(31)).toThrow("isn't a project file property");
    expect(read(32)).toThrow(`nests more than ${MAX_DEPTH} levels deep`);
  });
});
