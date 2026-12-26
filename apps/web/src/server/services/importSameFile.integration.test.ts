// One file, imported more than once. A file carries its Project's identity (`uuid`) and an id for every
// List and Item. Two people who import the same file share what it says, not a Project: each import makes a Project of
// its own with rows of its own, the file's ids kept beside them (items.externalId, per Project), and a download gives
// the file back under the new Project's identity. Nothing one of them does reaches the other's copy.
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { readDoc } from "../../shared/projectDoc/codecs";
import type { ProjectDoc } from "../../shared/projectDoc/model";
import { db } from "../db";
import { items, lists, members, projects } from "../db/schema";

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const PROJECT_FILE = JSON.stringify({
  format: "todoi.project",
  version: 1,
  minor: 0,
  scope: "project",
  title: "Website",
  uuid: UUID,
  lists: [
    {
      id: "w7q2e1b",
      name: "Doing",
      items: [
        { id: "a1b2c3d", key: "WEB-12", title: "Ship the hero", done: false, status: "doing", labels: ["design"], description: "As the file says", comments: [{ author: "sam", at: "2026-09-20T14:30:00Z", text: "Looks good" }], subitems: [{ id: "s9x8y7z", title: "Crop", done: false }] },
      ],
    },
    { id: "k3m4n5p", name: "Done", items: [{ id: "d4e5f6g", key: "WEB-3", title: "Book the venue", done: true }] },
  ],
});
const EMBRIDGE_FILE = `# Doing\n- [ ] Ship the hero\nid: a1b2c3d, key: WEB-12\n  - [ ] Crop\n  id: s9x8y7z\n\n# Done\n- [x] Book the venue\nid: d4e5f6g, key: WEB-3\n\n<!--\ntitle: Website\nuuid: ${UUID}\nformat: Embridge v0.3.0\n-->\n`;
const FILE_IDS = ["a1b2c3d", "d4e5f6g", "s9x8y7z"];

interface Made { project: { id: string }; lists: Array<{ id: string; externalId: string | null }>; items: number }
let ann: Person, ben: Person;
const groupOf = new Map<string, string>();
beforeAll(async () => {
  ann = await signUp("Ann Archer", `ann-${nanoid(6).toLowerCase()}@example.test`);
  ben = await signUp("Ben Baker", `ben-${nanoid(6).toLowerCase()}@example.test`);
  for (const who of [ann, ben]) {
    const id = nanoid();
    expect((await call("/api/groups", { cookie: who.cookie, json: { id, name: "Imports", keyPrefix: "IMP" } })).status).toBe(201);
    groupOf.set(who.id, id);
  }
});

const post = (who: Person, doc: ProjectDoc, over: Record<string, unknown> = {}) => call("/api/projects/import", { cookie: who.cookie, json: { id: nanoid(), groupId: groupOf.get(who.id), name: "Website", doc, ...over } });
async function importAs(who: Person, doc: ProjectDoc): Promise<Made> {
  const res = await post(who, doc);
  expect(res.status).toBe(201);
  return (await res.json()) as Made;
}
const rowsOf = (projectId: string) => db.select().from(items).where(eq(items.projectId, projectId));
const download = async (who: Person, projectId: string) => ((await (await call(`/api/projects/${projectId}/document`, { cookie: who.cookie })).json()) as { doc: ProjectDoc }).doc;
const titles = (doc: ProjectDoc) => doc.lists.flatMap((l) => l.items.flatMap((i) => [i.title, ...i.subitems.map((s) => s.title)]));
const fileIds = (doc: ProjectDoc) => doc.lists.flatMap((l) => l.items.flatMap((i) => [i.id, ...i.subitems.map((s) => s.id)])).sort();

describe.each([
  ["a todoi Project file", () => readDoc("json", PROJECT_FILE).doc],
  ["an Embridge file", () => readDoc("embridge", EMBRIDGE_FILE).doc],
])("two accounts import %s with the same Project uuid and the same ids", (_kind, read) => {
  it("each gets a Project of its own that the other can't see, change or break", async () => {
    const doc = read();
    expect(doc.uuid).toBe(UUID);
    const a = await importAs(ann, doc), b = await importAs(ben, doc);

    // Two Projects, neither under the file's uuid, each with its importer as the only member.
    expect(new Set([a.project.id, b.project.id, UUID]).size).toBe(3);
    for (const [made, who] of [[a, ann], [b, ben]] as const)
      expect(await db.select({ userId: members.userId, role: members.role }).from(members).where(eq(members.projectId, made.project.id))).toEqual([{ userId: who.id, role: "owner" }]);

    // The file's ids arrive in both, on rows of their own.
    const mine = await rowsOf(a.project.id), theirs = await rowsOf(b.project.id);
    expect(mine.map((r) => r.externalId).sort()).toEqual(FILE_IDS);
    expect(theirs.map((r) => r.externalId).sort()).toEqual(FILE_IDS);
    expect(mine.filter((r) => theirs.some((t) => t.id === r.id))).toEqual([]);
    expect(a.lists.filter((l) => b.lists.some((o) => o.id === l.id))).toEqual([]);
    // Each group numbers its own keys; the file's WEB-12 names nothing here.
    expect(mine.map((r) => r.keyNumber).sort()).toEqual(theirs.map((r) => r.keyNumber).sort());

    // Ben can't read or change anything of Ann's: not the Project, its file, its Items, or one by the id the file gave it.
    const hero = mine.find((r) => r.externalId === "a1b2c3d")!, heroOfBen = theirs.find((r) => r.externalId === "a1b2c3d")!;
    for (const path of [`/api/projects/${a.project.id}`, `/api/projects/${a.project.id}/document`, `/api/items?projectId=${a.project.id}`, `/api/items/${hero.id}`, "/api/items/a1b2c3d", `/api/projects/${UUID}`])
      expect([path, (await call(path, { cookie: ben.cookie })).status]).toEqual([path, expect.toSatisfy((s: number) => s === 403 || s === 404)]);
    expect((await call(`/api/items/${hero.id}`, { method: "PATCH", cookie: ben.cookie, json: { title: "Taken over" } })).status).toBeGreaterThanOrEqual(403);
    expect((await call(`/api/items/${hero.id}`, { method: "DELETE", cookie: ben.cookie })).status).toBeGreaterThanOrEqual(403);
    expect((await call(`/api/projects/${a.project.id}`, { method: "DELETE", cookie: ben.cookie })).status).toBeGreaterThanOrEqual(403);

    // What Ben does to his copy stays in his copy.
    expect((await call(`/api/items/${heroOfBen.id}`, { method: "PATCH", cookie: ben.cookie, json: { title: "Ship Ben's hero" } })).status).toBe(200);
    expect((await call(`/api/items/${theirs.find((r) => r.externalId === "d4e5f6g")!.id}`, { method: "DELETE", cookie: ben.cookie })).status).toBeLessThan(300);
    const annsFile = await download(ann, a.project.id), bensFile = await download(ben, b.project.id);
    expect(titles(annsFile)).toEqual(["Ship the hero", "Crop", "Book the venue"]);
    expect(titles(bensFile)).toEqual(["Ship Ben's hero", "Crop"]);
    // A download is the Project's own file: its own identity, the file's ids for its rows.
    expect([annsFile.uuid, bensFile.uuid]).toEqual([a.project.id, b.project.id]);
    expect(fileIds(annsFile)).toEqual(FILE_IDS);

    // Deleting Ben's Project leaves Ann's whole.
    expect((await call(`/api/projects/${b.project.id}`, { method: "DELETE", cookie: ben.cookie })).status).toBeLessThan(300);
    expect(titles(await download(ann, a.project.id))).toEqual(["Ship the hero", "Crop", "Book the venue"]);
  });
});

describe("the same file again", () => {
  it("imported twice by one account makes two Projects, each with keys of its own", async () => {
    const doc = readDoc("json", PROJECT_FILE).doc;
    const first = await importAs(ann, doc), second = await importAs(ann, doc);
    expect(first.project.id).not.toBe(second.project.id);
    const one = await rowsOf(first.project.id), two = await rowsOf(second.project.id);
    expect(one.map((r) => r.externalId).sort()).toEqual(FILE_IDS);
    expect(two.map((r) => r.externalId).sort()).toEqual(FILE_IDS);
    // Both are in one group, which numbers every Item once: no key names two Items.
    const keys = [...one, ...two].map((r) => r.keyNumber);
    expect(new Set(keys).size).toBe(6);
    // A key opens the Item of the Project it is asked in.
    const heroTwo = two.find((r) => r.externalId === "a1b2c3d")!;
    expect((await call(`/api/items/${heroTwo.id}`, { method: "PATCH", cookie: ann.cookie, json: { title: "Second copy" } })).status).toBe(200);
    expect(titles(await download(ann, first.project.id))[0]).toBe("Ship the hero");
    expect(titles(await download(ann, second.project.id))[0]).toBe("Second copy");
  });

  it("imported from a Project's own download is a new Project, not the one it came from", async () => {
    const source = await importAs(ann, readDoc("json", PROJECT_FILE).doc);
    const file = await download(ann, source.project.id);
    expect(file.uuid).toBe(source.project.id);
    // Ben was sent Ann's download: its uuid is the id of her Project.
    const copy = await importAs(ben, file);
    expect(copy.project.id).not.toBe(source.project.id);
    expect((await call(`/api/projects/${source.project.id}`, { cookie: ben.cookie })).status).toBeGreaterThanOrEqual(403);
    expect(await db.select({ userId: members.userId }).from(members).where(eq(members.projectId, source.project.id))).toEqual([{ userId: ann.id }]);
  });

  it("can't be given the id of a Project that exists: the import is refused and that Project is untouched", async () => {
    const doc = readDoc("json", PROJECT_FILE).doc;
    const a = await importAs(ann, doc);
    const before = await rowsOf(a.project.id);
    // A client that reused the file's uuid as the new Project's id, or another account's Project id.
    const res = await post(ben, doc, { id: a.project.id });
    expect(res.status).toBe(409);
    expect((await db.select().from(projects).where(eq(projects.id, a.project.id))).map((p) => p.groupId)).toEqual([groupOf.get(ann.id)]);
    expect(await db.select({ userId: members.userId }).from(members).where(eq(members.projectId, a.project.id))).toEqual([{ userId: ann.id }]);
    expect((await rowsOf(a.project.id)).map((r) => [r.id, r.title, r.version])).toEqual(before.map((r) => [r.id, r.title, r.version]));
    expect((await db.select().from(lists).where(eq(lists.projectId, a.project.id))).length).toBe(2);
    // Ann's own retry with the same id (a request sent twice) is refused the same way, with nothing doubled.
    expect((await post(ann, doc, { id: a.project.id })).status).toBe(409);
    expect((await rowsOf(a.project.id)).length).toBe(3);
  });
});
