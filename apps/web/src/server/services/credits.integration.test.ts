// Who made an Item, end to end over the API and the database (ADR 0013): the examples of tests/fixtures/credits
// imported, stored, corrected, moved, copied, backed up and downloaded again.
import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, cookiesFrom, signUp, type Person } from "../../../tests/integration/accounts";
import type { CreatorWho, ItemCreator, Responsible } from "../../shared/creator";
import { creditOf } from "../../shared/projectDoc/credit";
import { fromEmbridge, toEmbridge } from "../../shared/projectDoc/embridge";
import { fromJson, toJson } from "../../shared/projectDoc/json";
import { docEntries, docItem, type DocItem, type ProjectDoc } from "../../shared/projectDoc/model";
import { app } from "../app";
import { db } from "../db";
import { activity, itemAssignees, items, lists, members, projects } from "../db/schema";
import { transferGuestWorkspace } from "./guests";

const fixture = (name: string) => readFileSync(new URL(`../../../tests/fixtures/credits/${name}`, import.meta.url), "utf8");
const opus = { provider: "Claude", model: "Opus", version: "5.6" };
let robin: Person, martin: Person, sam: Person;
let groupId: string;
beforeAll(async () => {
  [robin, martin, sam] = await Promise.all([signUp("Robin"), signUp("Martin"), signUp("Sam")]);
  groupId = nanoid();
  expect((await call("/api/groups", { cookie: robin.cookie, json: { id: groupId, name: "Credits", keyPrefix: "CRD" } })).status).toBe(201);
});

const post = async (doc: ProjectDoc, id = nanoid()) => ({ res: await call("/api/projects/import", { cookie: robin.cookie, json: { id, groupId, name: "Imported", doc } }), id });
async function imported(doc: ProjectDoc) {
  const { res, id } = await post(doc);
  expect(res.status, await res.clone().text()).toBe(201);
  return id;
}
const download = async (id: string) => ((await (await call(`/api/projects/${id}/document`, { cookie: robin.cookie })).json()) as { doc: ProjectDoc }).doc;
const rowOf = async (projectId: string, title: string) => (await db.select().from(items).where(and(eq(items.projectId, projectId), eq(items.title, title))))[0]!;
const patch = (id: string, creator: unknown, who = robin) => call(`/api/items/${id}`, { method: "PATCH", cookie: who.cookie, json: { creator } });
/** The credit part of each Item, as the file has it. */
const written = (text: string) => (JSON.parse(text) as { lists: Array<{ items: Array<Record<string, unknown>> }> }).lists.flatMap((l) => l.items.map(({ title, fields, creator }) => ({ title, fields, creator })));
const bylines = (md: string) => fromEmbridge(md).doc.lists.flatMap((l) => l.items.map((x) => [x.title, x.fields.author, x.fields["author-agent"]]));

describe("the seven examples, imported from JSON", () => {
  let projectId: string;
  beforeAll(async () => void (projectId = await imported(fromJson(fixture("examples.json")).doc)));

  it("are stored as one credit each: members by id, others by name, the AI in its parts", async () => {
    const creator = async (title: string) => (await rowOf(projectId, title)).creator;
    expect(await creator("Buy coffee")).toBeNull();
    expect(await creator("Call the accountant")).toEqual({ userId: robin.id });
    expect(await creator("Review the landing page")).toEqual({ userId: robin.id, agent: "Claude Opus 5.6", ai: opus });
    expect(await creator("Draft the release notes")).toEqual({ userId: robin.id, agent: "Scout", model: "Claude Opus 5.6", ai: opus });
    // Martin answers for the agent, and isn't here: a name, no co-author. Scout is nobody's assignee.
    expect(await creator("Investigate the billing issue")).toEqual({ userId: robin.id, agent: "Scout", model: "Claude Opus 5.6", for: [{ name: "martin" }], ai: opus });
    expect(await creator("Review the infrastructure")).toEqual({ userId: robin.id, agent: "Scout", model: "Claude Opus 5.6", for: [{ agent: "Hermes" }, { name: "martin" }] });
    expect(await creator("Check the nightly backup")).toEqual({ agent: "Scout", model: "Claude Opus 5.6", for: [{ userId: robin.id }], ai: opus });
    const billing = await rowOf(projectId, "Investigate the billing issue");
    expect(await db.select().from(itemAssignees).where(eq(itemAssignees.itemId, billing.id))).toEqual([]);
    expect(billing.syncExtra).toEqual({ fields: { author: "Robin with Claude Opus 5.6", "author-agent": "Scout for @martin" } });
    expect(billing.createdBy).toBe(robin.id);
  });

  it("come out of both downloads as they came in, and a second import and download change nothing", async () => {
    const first = await download(projectId);
    expect(written(toJson(first))).toEqual(written(fixture("examples.json")));
    expect(bylines(toEmbridge(first))).toEqual(bylines(fixture("examples.md")));
    const again = await imported(fromJson(toJson(first)).doc);
    expect(written(toJson(await download(again)))).toEqual(written(fixture("examples.json")));
    // From the Markdown alone: the people and the agent, not the AI's parts, which it doesn't hold.
    const fromMarkdown = await imported(fromEmbridge(toEmbridge(first)).doc);
    expect((await rowOf(fromMarkdown, "Investigate the billing issue")).creator).toEqual({ userId: robin.id, agent: "Scout", model: "Claude Opus 5.6", for: [{ name: "martin" }] });
    expect(bylines(toEmbridge(await download(fromMarkdown)))).toEqual(bylines(fixture("examples.md")));
  });

  it("carry no account id, correction or source in a file", async () => {
    const id = (await rowOf(projectId, "Call the accountant")).id;
    await patch(id, { userId: robin.id, agent: "Claude" });
    const text = toJson(await download(projectId)) + toEmbridge(await download(projectId));
    for (const secret of [robin.id, id, '"edit"', '"source"', '"userId"', "@example"]) expect(text).not.toContain(secret);
    await patch(id, { userId: robin.id });
  });
});

describe("three forms of one credit", () => {
  it("are stored and written the same, whichever way they came", async () => {
    const id = await imported(fromJson(fixture("forms.json")).doc);
    const rows = await db.select().from(items).where(eq(items.projectId, id));
    const by = (externalId: string) => rows.find((r) => r.externalId === externalId)!;
    expect(by("forma01").creator).toEqual({ userId: robin.id, agent: "Claude Opus 5.6" });
    expect(by("formb01").creator).toEqual({ userId: robin.id, agent: "Scout", model: "Claude Opus 5.6", ai: opus });
    expect([by("formb01").creator, by("formb01").syncExtra]).toEqual([by("formc01").creator, by("formc01").syncExtra]);
    const [, b, c] = written(toJson(await download(id)));
    expect(b).toEqual(c);
    expect(c).toEqual(written(fixture("forms.json"))[2]);
  });

  it("are refused where they contradict each other, with both credits, and nothing is made", async () => {
    const { res, id } = await post(fromJson(fixture("conflict.json")).doc);
    expect(res.status).toBe(400);
    const said = await res.text();
    expect(said).toContain("Robin with Claude Opus 5.6, agent Scout");
    expect(said).toContain("Robin with Claude Opus 5.5, agent Scout");
    expect(await db.select().from(projects).where(eq(projects.id, id))).toEqual([]);
  });

  it("keep a Subitem's credit, someone's own fields, a name nobody has and a version's text", async () => {
    const id = await imported(fromJson(fixture("edge-cases.json")).doc);
    expect((await rowOf(id, "Write the announcement")).creator).toMatchObject({ agent: "Scout", ai: opus });
    expect((await rowOf(id, "Ask the printer for a quote")).creator).toEqual({ name: "Zoe Quill" });
    expect(await rowOf(id, "Renew the style guide")).toMatchObject({ creator: { userId: robin.id }, syncExtra: { fields: { "author-version": "2", sprint: "12" } } });
    expect((await rowOf(id, "Compare the new models")).creator).toEqual({ userId: robin.id, agent: "GPT-6 Luna", ai: { provider: "GPT", model: "Luna", version: "6" } });
    expect((await rowOf(id, "Test the long-context model")).creator?.ai?.version).toBe("5.10");
    expect(written(toJson(await download(id)))).toEqual(written(fixture("edge-cases.json")));
  });
});

describe("a correction", () => {
  let projectId: string;
  beforeAll(async () => {
    projectId = await imported(fromJson(fixture("examples.json")).doc);
    await db.insert(members).values([{ projectId, userId: martin.id, role: "editor" }, { projectId, userId: sam.id, role: "editor" }]);
  });

  it("of the person keeps Scout, the AI and everyone who answers, in order, and the record as it was", async () => {
    for (const title of ["Investigate the billing issue", "Review the infrastructure"]) {
      const was = await rowOf(projectId, title);
      const log = await db.select().from(activity).where(eq(activity.projectId, projectId));
      const { model: _model, for: chain, ai, ...shown } = was.creator!;
      expect((await patch(was.id, { ...shown, userId: sam.id })).status).toBe(200);
      const now = await rowOf(projectId, title);
      expect(now.creator).toEqual({ userId: sam.id, agent: "Scout", model: "Claude Opus 5.6", for: chain, ...(ai ? { ai } : {}), edit: { by: robin.id, at: expect.any(String) } });
      expect(now.syncExtra!.fields).toEqual({ ...was.syncExtra!.fields, author: "Sam with Claude Opus 5.6" });
      expect(now.createdBy).toBe(was.createdBy);
      expect(await db.select().from(activity).where(eq(activity.projectId, projectId))).toEqual(log);
    }
  });

  it("moves the agent between its own line and the person's, and back, without losing a fact", async () => {
    const { id } = await rowOf(projectId, "Check the nightly backup");
    await patch(id, { userId: martin.id, agent: "Scout" });
    expect(await rowOf(projectId, "Check the nightly backup")).toMatchObject({ creator: { userId: martin.id, agent: "Scout", model: "Claude Opus 5.6", for: [{ userId: robin.id }], ai: opus }, syncExtra: { fields: { author: "Martin with Claude Opus 5.6", "author-agent": "Scout for @robin" } } });
    await patch(id, { agent: "Scout" });
    expect((await rowOf(projectId, "Check the nightly backup")).syncExtra).toEqual({ fields: { author: "agent Scout using Claude Opus 5.6 for @robin" } });
  });

  it("to another agent, or to a person alone, drops what was said about the first", async () => {
    const { id } = await rowOf(projectId, "Draft the release notes");
    await patch(id, { userId: robin.id, agent: "Hermes" });
    expect(await rowOf(projectId, "Draft the release notes")).toMatchObject({ syncExtra: { fields: { author: "Robin with Hermes" } } });
    expect((await rowOf(projectId, "Draft the release notes")).creator).not.toHaveProperty("ai");
    await patch(id, { userId: robin.id });
    expect((await rowOf(projectId, "Draft the release notes")).syncExtra).toEqual({ fields: { author: "Robin" } });
    await patch(id, null);
    expect(await rowOf(projectId, "Draft the release notes")).toMatchObject({ creator: null, syncExtra: null, createdBy: robin.id });
  });

  it("of the person keeps an agent apart from the AI, also when no AI is known", async () => {
    const id = await imported({ title: "P", uuid: null, lists: [{ id: null, name: "L", items: [docItem("Sort the photos", { fields: { author: "Robin" }, creator: { person: "Robin", agent: { name: "Scout" } } })] }] });
    const was = await rowOf(id, "Sort the photos");
    expect(was).toMatchObject({ creator: { userId: robin.id, agent: "Scout" }, syncExtra: { fields: { author: "Robin", "author-agent": "Scout" } } });
    await patch(was.id, { name: "Zoe Quill", agent: "Scout" });
    expect((await rowOf(id, "Sort the photos")).syncExtra).toEqual({ fields: { author: "Zoe Quill", "author-agent": "Scout" } });
  });

  it("that adds a person keeps who answers, however the line put it, and a name that reads as an agent's", async () => {
    const id = await imported(fromEmbridge("# L\n- [ ] Nightly\nid: nightly, author: agent Scout using Claude Opus 5.6 for robin\n").doc);
    const was = await rowOf(id, "Nightly");
    expect(was.creator).toEqual({ agent: "Scout", model: "Claude Opus 5.6", for: [{ userId: robin.id }] });
    await patch(was.id, { name: "Zoe Quill", agent: "Scout" });
    expect((await rowOf(id, "Nightly")).syncExtra).toEqual({ fields: { author: "Zoe Quill with Claude Opus 5.6", "author-agent": "Scout for @robin" } });
    // What the file says now, another Project reads as the same credit.
    const again = await imported(fromEmbridge(toEmbridge(await download(id))).doc);
    expect((await rowOf(again, "Nightly")).creator).toEqual({ name: "Zoe Quill", agent: "Scout", model: "Claude Opus 5.6", for: [{ userId: robin.id }] });
    await patch(was.id, { name: "Agent Smith" });
    const smith = await imported(await download(id));
    expect((await rowOf(smith, "Nightly")).creator).toEqual({ name: "Agent Smith" });
  });

  it("may give the AI in parts, which must agree with its label", async () => {
    const { id } = await rowOf(projectId, "Buy coffee");
    expect((await patch(id, { userId: robin.id, agent: "Scout", model: "Claude Opus 5.6", ai: { ...opus, version: "5.5" } })).status).toBe(400);
    expect((await patch(id, { userId: robin.id, agent: "Scout", for: [{ userId: martin.id }] })).status).toBe(400);
    expect((await rowOf(projectId, "Buy coffee")).creator).toBeNull();
    expect((await patch(id, { userId: robin.id, agent: "Scout", ai: opus })).status).toBe(200);
    expect(await rowOf(projectId, "Buy coffee")).toMatchObject({ creator: { model: "Claude Opus 5.6", ai: opus }, syncExtra: { fields: { author: "Robin with Claude Opus 5.6", "author-agent": "Scout" } } });
  });
});

describe("an Item an earlier Todoi read", () => {
  it("opens as it is, is written with its agent, and keeps it when the person is corrected", async () => {
    const projectId = await imported(fromJson(fixture("examples.json")).doc);
    const { id } = await rowOf(projectId, "Draft the release notes");
    // It read `author` alone, and kept the other fields as text.
    const old = { creator: { userId: robin.id, agent: "Claude Opus 5.6" }, syncExtra: { fields: { author: "Robin with Claude Opus 5.6", "author-agent": "Scout", "author-provider": "Claude", "author-model": "Opus", "author-version": "5.6", sprint: "12" } } };
    await db.update(items).set(old).where(eq(items.id, id));
    const doc = await download(projectId);
    expect(await rowOf(projectId, "Draft the release notes")).toMatchObject(old);
    const release = docEntries(doc).find((x) => x.title === "Draft the release notes")!;
    expect(release).toMatchObject({ fields: { sprint: "12" }, creator: { person: "Robin", agent: { name: "Scout" }, ai: opus } });
    expect(creditOf(release).credit).toEqual({ author: "Robin with Claude Opus 5.6", agent: "Scout", ai: opus });
    await db.insert(members).values({ projectId, userId: martin.id, role: "editor" });
    // The window shows the AI as the agent there: changing the person alone must not lose Scout.
    expect((await patch(id, { userId: martin.id, agent: "Claude Opus 5.6" })).status).toBe(200);
    expect(await rowOf(projectId, "Draft the release notes")).toMatchObject({ creator: { userId: martin.id, agent: "Scout", model: "Claude Opus 5.6", ai: opus }, syncExtra: { fields: { author: "Martin with Claude Opus 5.6", "author-agent": "Scout", sprint: "12" } } });
    expect((await rowOf(projectId, "Draft the release notes")).syncExtra!.fields).not.toHaveProperty("author-provider");
  });
});

describe("what Todoi 0.2.0 and 0.2.1 stored and exported", () => {
  // Made by the released 0.2.1 (its writer is 0.2.0's too): rows as it stored them, and its own downloads of them. It
  // read `author` alone, and kept `author-agent` and the AI's fields as somebody's custom fields.
  type Row = { id: string; title: string; creator: ItemCreator | null; fields: Record<string, string> };
  const rows = (): Row[] => JSON.parse(fixture("stored-by-0.2.1.json").replaceAll("ROBIN", robin.id));
  const plain = (c: ItemCreator | null) => {
    const { edit: _edit, ...who } = c ?? {};
    return c && who;
  };
  const me = () => ({ userId: robin.id });
  /** What the fields say beyond what 0.2.1 read in them, by file id. */
  const more = (martinIs: Responsible): Record<string, CreatorWho> => ({
    f000002: { agent: "Hermes", model: "Claude Opus 5.6", for: [me()] },
    f000003: { ...me(), agent: "Scout" },
    f000004: { ...me(), agent: "Scout", model: "Claude Opus 5.6", for: [martinIs], ai: opus },
    f000005: { ...me(), agent: "Claude", ai: { model: "Opus" } },
    f000006: { ...me(), agent: "Claude Opus", ai: { provider: "Claude", model: "Opus" } },
    f000010: { ...me(), agent: "Opus with thinking" },
    f000011: { ...me(), agent: "Scout" },
    // Its text can't tell this name from "agent Hermes for robin", and reads as ADR 0013 says.
    f000012: { agent: "Claude", for: [{ name: "Chrome" }] },
  });
  const creators = async (projectId: string) => Object.fromEntries((await db.select().from(items).where(eq(items.projectId, projectId))).map((r) => [r.externalId!, plain(r.creator)]));
  async function upgraded() {
    const projectId = await imported(fromJson(fixture("from-0.2.1.json")).doc);
    for (const { id, creator, fields } of rows()) await db.update(items).set({ creator, syncExtra: { fields } }).where(and(eq(items.projectId, projectId), eq(items.externalId, id)));
    await db.insert(members).values([{ projectId, userId: martin.id, role: "editor" }, { projectId, userId: sam.id, role: "editor" }]);
    return projectId;
  }
  const stored = async (projectId: string, id: string) => (await db.select().from(items).where(and(eq(items.projectId, projectId), eq(items.externalId, id))))[0]!;

  it("is shown as it was, and a download says all of it", async () => {
    const projectId = await upgraded();
    const doc = await download(projectId);
    for (const { id, creator, fields } of rows()) {
      const row = await stored(projectId, id);
      expect([row.creator, row.syncExtra], row.title).toEqual([creator, { fields }]);
      const { fields: file, creator: details } = docEntries(doc).find((x) => x.id === id)!;
      // The AI's details have their own place in the file now. Everything else is there word for word, but for two names
      // that this version reads as something else, written so that it can't.
      const said: Record<string, Partial<DocItem>> = {
        f000003: { fields, creator: { person: "Robin", agent: { name: "Scout" } } },
        f000004: { fields: { author: "Robin with Claude Opus 5.6", "author-agent": "Scout for @martin", sprint: "12" }, creator: { person: "Robin", agent: { name: "Scout", for: "@martin" }, ai: opus } },
        f000005: { fields: { author: "Robin with Claude" }, creator: { person: "Robin", ai: { model: "Opus" } } },
        f000006: { fields: { author: "Robin with Claude Opus" }, creator: { person: "Robin", ai: { provider: "Claude", model: "Opus" } } },
        f000011: { fields, creator: { person: "Robin", agent: { name: "Scout" } } },
        t000010: { fields: { author: "agent", "author-agent": "Claude for Chrome" } },
        t000011: { fields: { author: "@Agent Smith with Claude" } },
      };
      expect({ fields: file, ...(details ? { creator: details } : {}) }, row.title).toEqual(said[id] ?? { fields });
    }
    // Another Project made from it credits everyone Todoi 0.2.1 did, and more where the file always said more.
    const again = await creators(await imported(fromJson(toJson(doc)).doc));
    expect(again).toEqual({ ...Object.fromEntries(rows().map((r) => [r.id, plain(r.creator)])), ...more({ name: "martin" }) });
  });

  it.each(["json", "md"])("imports from its own %s download with the same people and agents", async (format) => {
    const text = fixture(`from-0.2.1.${format}`);
    const read = format === "json" ? fromJson(text) : fromEmbridge(text);
    // The one thing to say: two Items name an agent or an AI's details beside nobody, and keep them as text.
    expect(read.warnings.filter((w) => !w.includes("Agent beside nobody"))).toEqual([]);
    const projectId = await imported(read.doc);
    const was = Object.fromEntries(rows().map((r) => [r.id, plain(r.creator)]));
    // Nor can it tell these two; typed in Todoi, a download from this version does (above).
    const unclear = { t000010: { agent: "Claude", for: [{ name: "Chrome" }] }, t000011: { agent: "Smith with Claude" } };
    expect(await creators(projectId)).toEqual({ ...was, ...more({ name: "martin" }), ...unclear });
    expect((await stored(projectId, "f000008")).syncExtra).toEqual({ fields: { "author-model": "Opus", sprint: "12" } });
    expect((await stored(projectId, "f000009")).syncExtra).toEqual({ fields: { author: "Robin", "author-version": "2" } });
  });

  it("keeps the agent, the AI and everyone who answers when only the person is corrected, also what 0.2.1 didn't show", async () => {
    const projectId = await upgraded();
    const known = more({ userId: martin.id });
    const expected: Record<string, CreatorWho> = Object.fromEntries(rows().map((r) => {
      const { userId: _userId, name: _name, ...rest } = known[r.id] ?? plain(r.creator) ?? {};
      return [r.id, { userId: sam.id, ...rest }];
    }));
    // The Item showed one name, "Claude for Chrome", so that is what stays.
    expected.f000012 = { userId: sam.id, agent: "Claude for Chrome" };
    // Whoever is picked for an Item that named only an agent, or only an AI, is the person beside it.
    expected.f000007 = { userId: sam.id, agent: "Scout" };
    expected.f000008 = { userId: sam.id, agent: "Opus", ai: { model: "Opus" } };
    for (const { id, creator } of rows()) {
      const { userId: _userId, name: _name, ...shown } = plain(creator) ?? {};
      const row = await stored(projectId, id);
      expect((await patch(row.id, { ...shown, userId: sam.id })).status, row.title).toBe(200);
    }
    expect(await creators(projectId)).toEqual(expected);
    const fieldsOf = async (id: string) => (await stored(projectId, id)).syncExtra?.fields;
    expect(await fieldsOf("f000002")).toEqual({ author: "Sam with Claude Opus 5.6", "author-agent": "Hermes for @robin" });
    expect(await fieldsOf("f000003")).toEqual({ author: "Sam", "author-agent": "Scout" });
    expect(await fieldsOf("f000004")).toEqual({ author: "Sam with Claude Opus 5.6", "author-agent": "Scout for @martin", sprint: "12" });
    expect(await fieldsOf("f000008")).toEqual({ author: "Sam with Opus", sprint: "12" });
    expect(await fieldsOf("f000009")).toEqual({ author: "Sam", "author-version": "2" });
    expect(await fieldsOf("t000010")).toEqual({ author: "Sam with Claude for Chrome" });
    // What was stored and what a file says stay one: another Project reads the same from the download.
    const names = (creator: CreatorWho | null) => JSON.parse(JSON.stringify(creator).replaceAll(`"userId":"${sam.id}"`, '"name":"Sam"').replaceAll(`"userId":"${martin.id}"`, '"name":"martin"'));
    const again = await creators(await imported(fromJson(toJson(await download(projectId))).doc));
    expect(again).toEqual(Object.fromEntries(Object.entries(expected).map(([id, who]) => [id, names(who)])));
  });

  it("drops the agent only when someone takes away the one they see, and nothing when there is no credit to take back", async () => {
    const projectId = await upgraded();
    const [alone, orphan] = [await stored(projectId, "f000003"), await stored(projectId, "f000007")];
    await patch(alone.id, { userId: sam.id });
    await patch(alone.id, { userId: sam.id });
    expect(await stored(projectId, "f000003")).toMatchObject({ creator: { userId: sam.id }, syncExtra: { fields: { author: "Sam" } } });
    expect((await stored(projectId, "f000003")).syncExtra!.fields).not.toHaveProperty("author-agent");
    expect((await patch(orphan.id, null)).status).toBe(200);
    expect(await stored(projectId, "f000007")).toMatchObject({ creator: null, syncExtra: { fields: { "author-agent": "Scout" } } });
    // Another agent named on purpose replaces it.
    await patch(orphan.id, { userId: sam.id, agent: "Hermes" });
    expect((await stored(projectId, "f000007")).syncExtra).toEqual({ fields: { author: "Sam with Hermes" } });
  });
});

describe("moves, copies, backups and accounts", () => {
  it("keep a moved Item's credit whole, and make a copy the copier's", async () => {
    const [from, to] = [await imported(fromJson(fixture("examples.json")).doc), await imported(fromJson(fixture("forms.json")).doc)];
    const was = await rowOf(from, "Investigate the billing issue");
    const [list] = await db.select({ id: lists.id }).from(lists).where(eq(lists.projectId, to));
    const copy = nanoid();
    expect((await call(`/api/items/${was.id}/duplicate`, { cookie: robin.cookie, json: { id: copy, listId: was.listId } })).status).toBe(201);
    expect((await db.select().from(items).where(eq(items.id, copy)))[0]).toMatchObject({ creator: null, syncExtra: null });
    expect((await call(`/api/items/${was.id}/move`, { cookie: robin.cookie, json: { listId: list!.id, position: 0 } })).status).toBe(200);
    const moved = await rowOf(to, "Investigate the billing issue");
    expect([moved.creator, moved.syncExtra]).toEqual([was.creator, was.syncExtra]);
    expect(written(toJson(await download(to))).find((x) => x.title === "Investigate the billing issue")).toEqual(written(fixture("examples.json"))[4]);
  });

  it("come back from a full backup with the AI, the agent and the chain, also what a file leaves out", async () => {
    const owner = await signUp("Robin");
    const group = nanoid(), projectId = nanoid();
    expect((await call("/api/groups", { cookie: owner.cookie, json: { id: group, name: "Backups", keyPrefix: "BKP" } })).status).toBe(201);
    expect((await call("/api/projects/import", { cookie: owner.cookie, json: { id: projectId, groupId: group, name: "Backed up", doc: fromJson(fixture("examples.json")).doc } })).status).toBe(201);
    await db.insert(members).values({ projectId, userId: martin.id, role: "editor" });
    // A chain whose AI todoi knows in parts (a file can't say them yet), ending at a member.
    const chain = await rowOf(projectId, "Review the infrastructure");
    await db.update(items).set({ creator: { userId: owner.id, agent: "Scout", model: "Claude Opus 5.6", for: [{ agent: "Hermes" }, { userId: martin.id }], ai: opus } }).where(eq(items.id, chain.id));
    const zip = await call("/api/me/export", { cookie: owner.cookie });
    expect(zip.status).toBe(200);
    const form = new FormData();
    form.set("file", new File([await zip.arrayBuffer()], "todoi-export.zip", { type: "application/zip" }));
    const other = await signUp("Someone else");
    for (const [person, robinIs, martinIs] of [[owner, { userId: owner.id }, { name: "Martin" }], [other, { name: "Robin" }, { name: "Martin" }]] as const) {
      const res = await app.request("/api/me/restore", { method: "POST", headers: { origin: process.env.APP_URL ?? "http://localhost:5173", cookie: person.cookie }, body: form });
      expect(res.status, await res.clone().text()).toBeLessThan(300);
      const mine = await db.select({ item: items }).from(items).innerJoin(members, eq(members.projectId, items.projectId)).where(and(eq(members.userId, person.id), eq(items.title, "Review the infrastructure")));
      const restored = mine.map((r) => r.item).find((r) => r.id !== chain.id)!;
      expect(restored.creator).toEqual({ ...robinIs, agent: "Scout", model: "Claude Opus 5.6", for: [{ agent: "Hermes" }, martinIs], ai: opus });
      expect(restored.syncExtra).toEqual(chain.syncExtra);
    }
  });

  it("name the account a guest became, also where they answer for an agent", async () => {
    const account = await signUp("Account");
    const guest = (await (await call("/api/me", { cookie: cookiesFrom(await call("/api/auth/sign-in/anonymous", { json: {} })) })).json()) as { id: string };
    const projectId = await imported(fromJson(fixture("examples.json")).doc);
    const chain = await rowOf(projectId, "Review the infrastructure");
    await db.update(items).set({ creator: { userId: robin.id, agent: "Scout", for: [{ agent: "Hermes", model: "GPT-6 Luna" }, { userId: guest.id }] } }).where(eq(items.id, chain.id));
    await transferGuestWorkspace(guest.id, account.id);
    expect((await rowOf(projectId, "Review the infrastructure")).creator).toEqual({ userId: robin.id, agent: "Scout", for: [{ agent: "Hermes", model: "GPT-6 Luna" }, { userId: account.id }] });
  });
});
