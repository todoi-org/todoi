import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { canonicalCredit, creditClashes, creditOf, respelled, settleCredits, storedCredit, whoOf } from "./credit";
import { readDoc } from "./codecs";
import { fromEmbridge, toEmbridge } from "./embridge";
import { docToFile, fileToDoc } from "./file";
import { fromJson, toJson } from "./json";
import { canonicalDoc, same } from "./normalize";
import { docEntries, docItem, type DocItem, type ProjectDoc } from "./model";
import { fromYaml, toYaml } from "./yaml";

const fixture = (name: string) => readFileSync(new URL(`../../../tests/fixtures/credits/${name}`, import.meta.url), "utf8");
const json = (name: string) => fromJson(fixture(`${name}.json`)).doc;
const items = (doc: ProjectDoc) => docEntries(canonicalDoc(doc)).map(({ id, fields, creator }) => ({ id, fields, creator }));
const opus = { provider: "Claude", model: "Opus", version: "5.6" };
const F = "Robin with Claude Opus 5.6";
const one = (over: Partial<DocItem>): DocItem => docItem("Draft the release notes", { id: "a1", ...over });
const doc = (...its: DocItem[]): ProjectDoc => ({ title: "P", uuid: null, lists: [{ id: "l1", name: "To-do", items: its }] });

describe("the seven examples", () => {
  it.each(["examples", "edge-cases"])("%s: a download is the file, byte for byte, in both formats", (name) => {
    const read = canonicalDoc(json(name));
    expect(toJson(read)).toBe(fixture(`${name}.json`));
    expect(toEmbridge(read)).toBe(fixture(`${name}.md`));
    expect(fromJson(fixture(`${name}.json`)).warnings).toEqual([]);
    expect(fromEmbridge(fixture(`${name}.md`)).warnings).toEqual([]);
  });

  it.each(["examples", "edge-cases"])("%s: YAML says the same, a version's text included", (name) => {
    const read = canonicalDoc(json(name));
    expect(items(fromYaml(toYaml(read)).doc)).toEqual(items(read));
  });

  it("recovers the people and the agent from Markdown alone, and never guesses the AI's parts", () => {
    const whole = items(json("examples"));
    for (const [i, read] of items(fromEmbridge(fixture("examples.md")).doc).entries()) {
      expect(read.fields).toEqual(whole[i]!.fields);
      expect(read.creator?.ai).toBeUndefined();
      expect(read.creator?.agent).toEqual(read.fields["author-agent"] ? whole[i]!.creator?.agent : undefined);
    }
  });

  it("keeps the order of a chain in the fields, and out of `creator` until the format has a place for it", () => {
    const chain = json("examples").lists[0]!.items[5]!;
    expect(whoOf(creditOf(chain).credit, () => undefined)).toEqual({ name: "Robin", agent: "Scout", model: "Claude Opus 5.6", for: [{ agent: "Hermes" }, { name: "martin" }] });
    const known = canonicalDoc(doc(one({ fields: chain.fields, creator: { ai: opus } })));
    expect(JSON.parse(toJson(known)).lists[0].items[0]).not.toHaveProperty("creator");
  });
});

describe("three ways to write one credit", () => {
  const [a, b, c] = items(json("forms"));
  it("keeps a phrase as it is", () => expect([a!.fields, a!.creator]).toEqual([{ author: F }, undefined]));
  it("reads fields and details as the same facts, and writes them the same", () => {
    expect({ ...b, id: "" }).toEqual({ ...c, id: "" });
    expect(c).toMatchObject({ fields: { author: F, "author-agent": "Scout" }, creator: { person: "Robin", agent: { name: "Scout" }, ai: opus } });
  });
  it.each([
    ["the agent's short form", { fields: { author: F, "author-agent": "Scout" }, creator: { person: "Robin", agent: "Scout", ai: opus } }],
    ["details with a plain author line", { fields: { author: "Robin" }, creator: { agent: "Scout", ai: opus } }],
    ["details alone", { fields: {}, creator: { person: "Robin", agent: { name: "Scout" }, ai: opus } }],
    ["a line that names the agent", { fields: { author: "Robin with Scout" }, creator: { person: "Robin", agent: { name: "Scout" }, ai: opus } }],
    ["fields beside details that say the same", { fields: { author: F, "author-agent": "Scout", "author-provider": "Claude", "author-model": "Opus", "author-version": "5.6" }, creator: { ai: opus } }],
  ])("fills the gaps from whichever says it: %s", (_name, said) => expect(items(doc(one(said)))[0]).toMatchObject({ fields: { author: F, "author-agent": "Scout" }, creator: c!.creator! }));

  it("keeps someone's own fields that only look like a credit", () => {
    const own: Record<string, string>[] = [{ author: "Robin", "author-version": "2" }, { "author-model": "A4" }, { sprint: "12" }];
    for (const fields of own) expect(canonicalCredit(one({ fields }))).toEqual(one({ fields }));
  });
  it("leaves absent what isn't there", () => {
    const [coffee] = json("examples").lists[0]!.items;
    expect(canonicalCredit(coffee!)).toBe(coffee);
    expect(fileToDoc({ format: "todoi.project", version: 1, minor: 1, title: "P", lists: [{ name: "L", items: [{ title: "A", creator: null }, { title: "B", creator: {} }, { title: "C", creator: { person: " ", ai: { version: "" } } }] }] }).doc.lists[0]!.items.map((i) => i.creator)).toEqual([undefined, undefined, undefined]);
  });
  it("keeps an agent the details name apart from an AI, also when no AI is known", () => {
    const agent = { name: "Scout" }, apart = { fields: { author: "Robin", "author-agent": "Scout" }, creator: { person: "Robin", agent } };
    // "Robin with Scout" alone could mean an AI called Scout; beside details that call it an agent, it can't.
    for (const fields of [{ author: "Robin" }, { author: "Robin with Scout" }, {}] as Record<string, string>[]) {
      expect(canonicalCredit(one({ fields, creator: { person: "Robin", agent } }))).toMatchObject(apart);
      expect(canonicalCredit(one({ fields, creator: { person: "Robin", agent: "Scout" } }))).toMatchObject(apart);
    }
    expect(canonicalCredit(one({ fields: { author: "Robin with Scout" } }))).toEqual(one({ fields: { author: "Robin with Scout" } }));
    // Markdown says it too, and it comes back.
    expect(items(fromEmbridge(toEmbridge(canonicalDoc(doc(one(apart))))).doc)).toEqual([{ id: "a1", ...apart }]);
  });
  it("takes the word before an agent's name in the details as the word it is", () => {
    for (const fields of [{ author: "agent Scout" }, {}] as Array<Record<string, string>>)
      for (const agent of ["agent Scout", { name: "Agent Scout" }]) expect(creditOf(one({ fields, creator: { agent, ai: opus } }))).toMatchObject({ clash: null, credit: { author: "agent Scout using Claude Opus 5.6" } });
  });
  it("reads a line by what the details say, where the words alone name someone else", () => {
    const written = (over: Partial<DocItem>) => canonicalCredit(one(over));
    const who = (over: Partial<DocItem>) => whoOf(creditOf(one(over)).credit, () => undefined);
    // A person called Claude, or Agent Smith, whether or not a line says so too.
    for (const person of ["Claude", "Agent Smith"]) for (const fields of [{}, { author: person }] as Record<string, string>[]) {
      expect(written({ fields, creator: { person } })).toMatchObject({ fields: { author: `@${person}` } });
      expect(who({ fields, creator: { person } })).toEqual({ name: person });
    }
    // Beside an AI too: without the details, a line that starts with the word is an agent's.
    const smith = { fields: { author: "Agent Smith with Claude Opus 5.6" }, creator: { person: "Agent Smith", ai: opus } };
    expect(creditOf(one(smith))).toMatchObject({ clash: null, credit: { author: "@Agent Smith with Claude Opus 5.6", agent: null, ai: opus } });
    expect(who(smith)).toMatchObject({ name: "Agent Smith", agent: "Claude Opus 5.6" });
    expect(written(written(smith))).toEqual(written(smith));
    // One agent, however the line puts it; it comes back the same, in Markdown too.
    const chrome = { fields: { author: "agent", "author-agent": "Claude for Chrome using Claude Opus 5.6" }, creator: { agent: { name: "Claude for Chrome" }, ai: opus } };
    for (const fields of [{}, { author: "agent Claude for Chrome using Claude Opus 5.6" }] as Record<string, string>[]) {
      const it1 = written({ fields, creator: { agent: "Claude for Chrome", ai: opus } });
      expect(it1).toMatchObject(chrome);
      expect(canonicalCredit(it1)).toEqual(it1);
    }
    expect(who(chrome)).toEqual({ agent: "Claude for Chrome", model: F.slice("Robin with ".length), ai: opus });
    expect(items(fromEmbridge(toEmbridge(doc(one(chrome)))).doc)[0]!.fields).toEqual(chrome.fields);
    // "for robin" is who answers when the details say so, and never written twice.
    const solo = { fields: { author: "agent Scout using Claude Opus 5.6 for robin" }, creator: { agent: { name: "Scout", for: "@robin" }, ai: opus } };
    expect(creditOf(one(solo))).toMatchObject({ credit: { author: "agent Scout using Claude Opus 5.6 for @robin", agent: null, ai: opus }, clash: null });
    // Written with the @, so whoever reads it next finds them without the details, or the Project's members.
    expect(written(solo).creator?.agent).toEqual({ name: "Scout", for: "@robin" });
    expect(whoOf(creditOf(one(solo)).credit, () => undefined)).toMatchObject({ agent: "Scout", model: "Claude Opus 5.6", for: [{ name: "robin" }] });
    expect(written(written(solo))).toEqual(written(solo));
    expect(creditOf(one({ ...solo, creator: { agent: { name: "Scout", for: "@martin" }, ai: opus } })).clash).toMatchObject({ author: "agent Scout using Claude Opus 5.6 for @martin" });
  });
  it("leaves a version alone to its owner, also once the line names an AI", () => {
    const own = { author: F, "author-version": "2" };
    expect(creditOf(one({ fields: own }))).toEqual({ credit: { author: F, agent: null, ai: null }, clash: null, rest: { "author-version": "2" } });
    const both = one({ fields: own, creator: { ai: opus } });
    expect(creditOf(both)).toMatchObject({ credit: { author: F, ai: opus }, clash: null, rest: { "author-version": "2" } });
    expect(storedCredit(own, opus)).toEqual({ fields: own, creator: { person: "Robin", ai: opus } });
    // 1.0 has one place for both: the author line still names the AI, so the field stays its owner's.
    const older = JSON.parse(toJson(doc(both), { minor: 0 })) as { lists: Array<{ items: Array<{ fields: Record<string, string> }> }> };
    expect(older.lists[0]!.items[0]!.fields).toEqual(own);
    const sam = one({ fields: { author: "Sam", "author-version": "2" }, creator: { person: "Robin", ai: opus } });
    for (const pick of ["line", "details"] as const) expect(creditClashes(settleCredits(doc(sam), { 0: pick })), pick).toEqual([]);
  });
  it("names no AI from a version alone", () => expect(items(doc(one({ fields: { author: "Robin" }, creator: { ai: { version: "5.6" } } })))[0]!.fields).toEqual({ author: "Robin" }));
  it("doesn't take a person for an AI because a version stands beside them", () => {
    expect(whoOf(creditOf(one({ creator: { person: "Claude", ai: { version: "5.6" } } })).credit, () => undefined)).toMatchObject({ name: "Claude" });
    expect(whoOf(creditOf(one({ fields: { author: "agent Scout" }, creator: { ai: { version: "5.6" } } })).credit, () => undefined)).toMatchObject({ agent: "Scout" });
  });
  it("reads a name todoi doesn't know as the AI its parts say it is", () => {
    const { credit } = creditOf(one({ fields: { author: "DeepSeek V4" }, creator: { ai: { provider: "DeepSeek", version: "V4" } } }));
    expect(whoOf(credit, () => undefined)).toEqual({ agent: "DeepSeek V4", ai: { provider: "DeepSeek", version: "V4" } });
  });
  it("comes back the same however often it is read and written", () => {
    for (const name of ["examples", "edge-cases", "forms"]) for (const entry of docEntries(json(name))) {
      const once = canonicalCredit(entry);
      expect(canonicalCredit(once)).toEqual(once);
      expect(storedCredit(once.fields, once.creator?.ai)).toEqual({ fields: once.fields, ...(once.creator ? { creator: once.creator } : {}) });
    }
  });
});

describe("a credit that contradicts itself", () => {
  const clash = json("conflict");
  it("is said by every reader, with both versions, and settled by none", () => {
    const said = "“Draft the release notes”: the author line says “Robin with Claude Opus 5.6, agent Scout”, but the creator details say “Robin with Claude Opus 5.5, agent Scout”";
    expect(readDoc("json", fixture("conflict.json")).warnings).toEqual([said]);
    expect(creditClashes(clash)).toEqual([said]);
    expect(canonicalDoc(clash).lists[0]!.items[0]).toMatchObject({ fields: clash.lists[0]!.items[0]!.fields, creator: clash.lists[0]!.items[0]!.creator });
  });
  it.each([
    ["another person", { fields: { author: F }, creator: { person: "Martin" } }],
    ["another agent", { fields: { author: F, "author-agent": "Scout" }, creator: { agent: { name: "Hermes" } } }],
    ["another person answering", { fields: { author: F, "author-agent": "Scout for @martin" }, creator: { agent: { name: "Scout", for: "@robin" } } }],
    ["fields against details", { fields: { author: F, "author-provider": "Claude", "author-version": "5.6" }, creator: { ai: { provider: "Claude", version: "5.5" } } }],
    ["fields against the line", { fields: { author: F, "author-provider": "GPT", "author-model": "Luna" } }],
  ])("%s", (_name, said) => expect(creditOf(one(said)).clash).not.toBeNull());
  it.each([
    ["a handle for a name", { fields: { author: "@robin with Claude Opus 5.6" }, creator: { person: "Robin", ai: opus } }],
    ["a full name for a first one", { fields: { author: F }, creator: { person: "Robin Ito", ai: opus } }],
    ["another case", { fields: { author: F, "author-agent": "scout" }, creator: { agent: "Scout", ai: opus } }],
  ])("but not for %s", (_name, said) => expect(creditOf(one(said)).clash).toBeNull());
  it("is another model's name too, which never becomes an agent nobody named", () => {
    for (const label of ["Sonnet 5.6", "Sonnet", "Mistral Large", "Scout"]) {
      const read = creditOf(one({ fields: { author: `Robin with ${label}` }, creator: { person: "Robin", ai: opus } }));
      expect([read.credit.author, read.clash?.author, read.clash?.agent]).toEqual([`Robin with ${label}`, F, null]);
    }
    // A product known to be an agent, and one the details name, are agents.
    expect(creditOf(one({ fields: { author: "Robin with Cursor" }, creator: { ai: opus } }))).toMatchObject({ clash: null, credit: { author: F, agent: "Cursor" } });
    expect(creditOf(one({ fields: { author: "Robin with Scout" }, creator: { agent: "Scout", ai: opus } }))).toMatchObject({ clash: null, credit: { author: F, agent: "Scout" } });
  });
  it("is settled for good by either version, whatever it was about", () => {
    const said: Array<Partial<DocItem>> = [
      ...["conflict"].flatMap((name) => json(name).lists[0]!.items),
      ...docEntries(fromJson(readFileSync(new URL("../../../tests/fixtures/project-file/1.1/valid/two-credits.json", import.meta.url), "utf8")).doc),
      { fields: { author: F }, creator: { person: "Martin", ai: opus } },
      { fields: { author: F, "author-agent": "Scout for @martin" }, creator: { agent: { name: "Hermes", for: "@robin" }, ai: opus } },
      { fields: { author: F, "author-provider": "Claude", "author-version": "5.6" }, creator: { ai: { provider: "Claude", version: "5.5" } } },
      { fields: { author: F, "author-provider": "GPT", "author-model": "Luna" } },
      // The details' own "for martin" helps to read this line; kept without them, it has to say so by itself.
      { fields: { author: "agent Scout using Claude for martin" }, creator: { agent: { name: "Hermes", for: "martin" }, ai: opus } },
    ];
    let clashes = 0;
    for (const over of said) for (const pick of ["line", "details"] as const) {
      const file = doc(one(over));
      if (!creditOf(file.lists[0]!.items[0]!).clash) continue;
      clashes++;
      const settled = settleCredits(file, { 0: pick });
      expect(creditClashes(settled)).toEqual([]);
      expect(canonicalDoc(settled)).toEqual(canonicalDoc(canonicalDoc(settled)));
    }
    expect(clashes).toBeGreaterThan(12);
    const scout = settleCredits(doc(one(said.at(-1)!)), { 0: "line" }).lists[0]!.items[0]!;
    expect(scout).toMatchObject({ fields: { author: "agent Scout using Claude for @martin" }, creator: { agent: { name: "Scout", for: "@martin" }, ai: opus } });
  });
  it("keeps the AI's name when the details only give another version of it", () => {
    const kept = (over: Partial<DocItem>) => docEntries(settleCredits(doc(one(over)), { 0: "details" })).map(({ fields, creator }) => ({ fields, creator }))[0]!;
    expect(kept({ fields: { author: F }, creator: { ai: { version: "5.5" } } })).toEqual({ fields: { author: "Robin with Claude Opus" }, creator: { person: "Robin", ai: { version: "5.5" } } });
    expect(kept({ fields: { author: "Robin with claude-3-5-sonnet-20241022" }, creator: { ai: { version: "5.5" } } }).fields).toEqual({ author: "Robin with claude-sonnet" });
    expect(kept({ fields: { author: "Robin with GPT-4o" }, creator: { ai: { version: "5.5" } } }).fields).toEqual({ author: "Robin with GPT" });
    expect(kept({ fields: { author: "Robin with GPT-5.6" }, creator: { ai: { version: "5.5" } } }).fields).toEqual({ author: "Robin with GPT" });
    // The two disagree about the person alone: the AI is the line's, whole.
    expect(kept({ fields: { author: F }, creator: { person: "Sam", ai: { version: "5.6" } } })).toEqual({ fields: { author: "Sam with Claude Opus 5.6" }, creator: { person: "Sam", ai: { version: "5.6" } } });
  });
  it("is none between two spellings of one name that look the same", () => {
    expect(creditOf(one({ fields: { author: "Zoe\u0308" }, creator: { person: "Zo\u00eb" } })).clash).toBeNull();
  });
  it("counts the AI's fields beside a creator without an author line too, which gets one when it's written", () => {
    const old = { "author-provider": "Claude", "author-model": "Opus", "author-version": "5.5" };
    const again = (d: ProjectDoc) => canonicalDoc(fromJson(toJson(d)).doc);
    const alone = canonicalDoc(doc(one({ fields: old, creator: { person: "Robin" } })));
    expect(items(alone)[0]).toMatchObject({ fields: { author: "Robin with Claude Opus 5.5" }, creator: { person: "Robin", ai: { ...opus, version: "5.5" } } });
    expect(items(again(alone))).toEqual(items(alone));
    for (const over of [{}, { agent: "Scout" }]) {
      const both = doc(one({ fields: { ...old, ...("agent" in over ? { "author-agent": "Caf\u00e9 Bot" } : {}) }, creator: { person: "Robin", ai: opus, ...over } }));
      expect(creditClashes(both)).toHaveLength(1);
      for (const pick of ["line", "details"] as const) {
        const settled = canonicalDoc(settleCredits(both, { 0: pick }));
        expect(creditClashes(settled), pick).toEqual([]);
        expect(items(again(settled)), pick).toEqual(items(settled));
      }
    }
    // The fields' own version of it is whole too: what only `creator` says, nobody disputes.
    const asked = (over: Partial<DocItem>) => creditOf(one({ creator: { person: "Robin", agent: { name: "Scout", for: "@martin" }, ai: opus }, ...over })).credit;
    expect(asked({ fields: old })).toEqual({ author: "Robin with Claude Opus 5.5", agent: "Scout for @martin", ai: { ...opus, version: "5.5" } });
    expect(asked({ fields: { "author-agent": "Caf\u00e9 Bot for @sam" } })).toEqual({ author: F, agent: "Caf\u00e9 Bot for @sam", ai: opus });
    // Beside nobody they stay someone's own fields.
    expect(items(doc(one({ fields: old })))[0]).toMatchObject({ fields: old, creator: undefined });
  });
  it("warns about an agent beside nobody, and keeps the text", () => {
    const { doc: read, warnings } = fromEmbridge("# To-do\n- [ ] Draft\nauthor-agent: Scout\n");
    expect(warnings).toEqual([expect.stringContaining("author-agent names “Scout”, but no author line names a person beside it")]);
    expect(read.lists[0]!.items[0]!.fields).toEqual({ "author-agent": "Scout" });
    expect(whoOf(creditOf(read.lists[0]!.items[0]!).credit, () => undefined)).toBeNull();
  });
});

describe("the project file's version", () => {
  const minorOf = (d: ProjectDoc) => (JSON.parse(toJson(d)) as { minor: number }).minor;
  it("is 1.1 only when an Item has details, so a file without them stays one every reader takes", () => {
    expect(minorOf(canonicalDoc(json("examples")))).toBe(1);
    expect(minorOf(doc(one({ fields: { author: F } })))).toBe(0);
    expect(minorOf(doc())).toBe(0);
  });
  it("can be held at 1.0, with the details in fields that read back the same", () => {
    const whole = canonicalDoc(json("examples"));
    const old = docToFile(whole, { minor: 0 });
    expect(old).toMatchObject({ version: 1, minor: 0 });
    expect(JSON.stringify(old)).not.toContain('"creator"');
    expect(items(fileToDoc(old).doc)).toEqual(items(whole));
  });
  it("keeps the AI's parts at 1.0 beside a chain of agents too, which 1.1 has no place for", () => {
    const chain = one({ fields: { author: F, "author-agent": "Scout for agent Hermes for @martin" }, creator: { person: "Robin", agent: { name: "Scout", for: "agent Hermes for @martin" }, ai: opus } });
    const older = toJson(doc(chain), { minor: 0 });
    expect(JSON.parse(older).lists[0].items[0].fields).toMatchObject({ "author-provider": "Claude", "author-model": "Opus", "author-version": "5.6" });
    expect(items(fromJson(older).doc)).toEqual(items(doc(chain)));
  });
  it("takes parts that make a name of at most 80 characters, so no label is ever cut", () => {
    const long = { provider: "p".repeat(50), model: "m".repeat(50) };
    expect(() => fromJson(JSON.stringify(docToFile(doc(one({ creator: { person: "Robin", ai: long } })))))).toThrow(/take more than 80 characters together/);
    // Someone's own long fields stay theirs.
    const own = { author: "Robin with a robot", "author-provider": long.provider, "author-model": long.model };
    expect(canonicalCredit(one({ fields: own })).fields).toEqual(own);
  });
  it("says what is wrong inside `creator`, with the place", () => {
    const file = (creator: unknown) => ({ format: "todoi.project", version: 1, minor: 1, title: "P", lists: [{ name: "L", items: [{ title: "A", creator }] }] });
    const problem = (creator: unknown) => {
      try {
        fileToDoc(file(creator));
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    };
    expect(problem({ ai: { version: 5.1 } })).toContain("creator.ai.version “A”: must be text, in quotes");
    expect(problem({ agent: 5 })).toContain("must be the agent's name, or an object with it");
    expect(problem({ agent: { for: "@robin" } })).toContain("creator.agent “A”: “name” is missing");
    expect(problem({ persona: "Robin" })).toContain("Did you mean “person”?");
    expect(problem({ person: "x".repeat(81) })).toContain("creator.person");
    expect(problem({ person: "Robin", agent: "Scout" })).toBeNull();
  });
  it("reads a version YAML left unquoted as the text it is", () => {
    const text = 'format: todoi.project\nversion: 1\nminor: 1\ntitle: P\nlists:\n  - name: L\n    items:\n      - title: A\n        creator:\n          ai:\n            provider: Claude\n            version: 5.10\n      - title: B\n        creator:\n          ai:\n            provider: GPT\n            version: 6\n';
    expect(fromYaml(text).doc.lists[0]!.items.map((i) => i.creator?.ai?.version)).toEqual(["5.10", "6"]);
  });
});

it("two credits are the same whatever order their keys came in", () => expect(same(items(json("examples")), items(json("examples")))).toBe(true));

describe("a creator typed in Todoi 0.2", () => {
  const edit = { by: "u1", at: "2026-12-26T09:00:00.000Z" };
  it("whose line now reads as someone else is written so that it can't", () => {
    expect(respelled({ author: "Agent Claude for Chrome", sprint: "12" }, { agent: "Claude for Chrome", edit }, null)).toEqual({ author: "agent", "author-agent": "Claude for Chrome", sprint: "12" });
    expect(respelled({ author: "Agent Smith with Claude" }, { name: "Agent Smith", agent: "Claude", edit }, "Agent Smith")).toEqual({ author: "@Agent Smith with Claude" });
    expect(respelled({ author: "Claude" }, { userId: "u3", edit }, "Claude")).toEqual({ author: "@Claude" });
  });
  it("stays as written when it reads the same, when a file wrote it, and when no better line exists", () => {
    for (const [author, creator, person] of [
      ["Agent Hermes", { agent: "Hermes", edit }, null],
      ["Claude", { agent: "Claude", edit }, null],
      ["Agent", { agent: "", edit }, null],
      ["Robin with Agent", { userId: "u1", agent: "", edit }, "Robin"],
      // The member has another name now; the line keeps the one it was given.
      ["Robin", { userId: "u1", edit }, "Robin Ito"],
      ["agent Hermes for robin", { agent: "Hermes for robin" }, null],
      ["Ann with Bob with Claude", { name: "Ann with Bob", agent: "Claude", edit }, "Ann with Bob"],
      // Someone who left: nobody knows how a file names them.
      ["Claude", { userId: "u3", edit }, null],
    ] as const) expect(respelled({ author }, creator, person), author).toEqual({ author });
  });
});
