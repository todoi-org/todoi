// Import of a todoi or Embridge file as its document (POST /api/projects/import with `doc`): so what the file holds arrives, and what todoi doesn't show yet is kept with the
// Item and written back by the next download.
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { fromJson, toJson } from "../../shared/projectDoc/json";
import type { ProjectDoc } from "../../shared/projectDoc/model";
import { db } from "../db";
import { activity, comments, itemAssignees, items, lists } from "../db/schema";

let me: Person;
let groupId: string;
beforeAll(async () => {
  me = await signUp("Robin Ito", `robin-${nanoid(6).toLowerCase()}@example.test`);
  groupId = nanoid();
  expect((await call("/api/groups", { cookie: me.cookie, json: { id: groupId, name: "Imports", keyPrefix: "IMP" } })).status).toBe(201);
});

const FILE = {
  format: "todoi.project",
  version: 1,
  minor: 0,
  scope: "project",
  title: "Website",
  uuid: "somewhere-else",
  lists: [
    {
      id: "w7q2e1b",
      name: "Doing",
      items: [
        {
          id: "a1b2c3d",
          key: "WEB-12",
          title: "Ship the hero",
          done: false,
          status: "doing",
          priority: "urgent",
          due: "2026-10-03",
          dueTime: "14:30",
          labels: ["design"],
          assignees: ["robin", "sam"],
          description: "Line one\nLine two",
          comments: [
            { author: "sam", at: "2026-09-20T14:30:00Z", text: "Looks good" },
            { text: "Agreed", depth: 2 },
          ],
          attachments: [{ name: "Hero photo", url: "files/hero.jpg", image: true }, { name: "Spec", url: "https://example.com/spec" }],
          fields: { ref: "A-7" },
          subitems: [{ id: "s9x8y7z", title: "Crop", done: false, status: "todo", priority: "high", labels: ["photo"], assignees: ["Robin"], attachments: [{ url: "files/crop.png", image: true }], fields: { size: "2x" } }],
        },
      ],
    },
    { id: "k3m4n5p", name: "Done", items: [{ id: "d4e5f6g", title: "Book the venue", done: true }] },
  ],
};

async function importDoc(doc: unknown, over: Record<string, unknown> = {}) {
  return call("/api/projects/import", { cookie: me.cookie, json: { id: nanoid(), groupId, name: "Imported site", doc, ...over } });
}
const read = (text: string) => fromJson(text).doc;

describe("importing a file as its document", () => {
  it("brings every part of the file, keeps what todoi doesn't show, and a download gives the file back", async () => {
    const doc = read(JSON.stringify(FILE));
    const res = await importDoc(doc);
    expect(res.status).toBe(201);
    const made = (await res.json()) as { project: { id: string; name: string }; lists: Array<{ id: string; externalId: string | null }>; items: number };
    expect(made).toMatchObject({ project: { name: "Imported site" }, items: 3 });
    expect(made.lists.map((l) => l.externalId)).toEqual(["w7q2e1b", "k3m4n5p"]);

    const rows = await db.select().from(items).where(eq(items.projectId, made.project.id));
    const hero = rows.find((r) => r.externalId === "a1b2c3d")!, crop = rows.find((r) => r.externalId === "s9x8y7z")!;
    expect(hero).toMatchObject({ title: "Ship the hero", status: "DOING", priority: "URGENT", dueDate: "2026-10-03", dueTime: "14:30", syncExtra: { fields: { ref: "A-7" }, assignees: ["sam"], attachments: [{ label: "Hero photo", url: "files/hero.jpg", image: true }, { label: "Spec", url: "https://example.com/spec", image: false }] } });
    expect(crop).toMatchObject({ parentItemId: hero.id, status: "TODO", priority: "HIGH", syncExtra: { fields: { size: "2x" }, attachments: [{ label: "", url: "files/crop.png", image: true }] } });
    // "robin" and "Robin" name the importer: they are assigned, as a member.
    expect((await db.select().from(itemAssignees).where(eq(itemAssignees.userId, me.id))).map((a) => a.itemId).sort()).toEqual([hero.id, crop.id].sort());
    const notes = await db.select().from(comments).where(eq(comments.itemId, hero.id));
    expect(notes.map((c) => [c.fileOrigin?.text, c.replyToId === null])).toEqual([["Looks good", true], ["Agreed", false]]);
    const log = await db.select({ text: activity.text }).from(activity).where(eq(activity.projectId, made.project.id));
    expect(log.map((l) => l.text)).toEqual(["imported 3 items into 2 lists"]);

    // The download is the file again: todoi's own key and identity, the importer under their name, the rest as written.
    const back = (await (await call(`/api/projects/${made.project.id}/document`, { cookie: me.cookie })).json()) as { doc: ProjectDoc };
    const again = read(toJson(back.doc));
    const heroBack = again.lists[0]!.items[0]!;
    expect(heroBack.key).toMatch(/^IMP-\d+$/);
    expect(again.uuid).toBe(made.project.id);
    const withoutKeys = (d: ProjectDoc) => d.lists.map((l) => ({ ...l, items: l.items.map((x) => ({ ...x, key: null, assignees: [...x.assignees].sort(), subitems: x.subitems.map((s) => ({ ...s, key: null })) })) }));
    const expected = withoutKeys(doc).map((l) => ({ ...l, items: l.items.map((x) => (x.id === "a1b2c3d" ? { ...x, assignees: [me.name, "sam"].sort(), subitems: x.subitems.map((s) => ({ ...s, assignees: [me.name] })) } : x)) }));
    expect(withoutKeys(again)).toEqual(expected);
  });

  it("takes an Embridge file's document the same way", async () => {
    const md = "# To-do\n- [ ] Write the post\nid: p0s7abc, assignee: @ghost, ref: R-1\n  - [Draft](docs/draft.md)\n\n<!--\ntitle: Blog\nformat: Embridge v0.3.0\n-->\n";
    const { readDoc } = await import("../../shared/projectDoc/codecs");
    const res = await importDoc(readDoc("embridge", md).doc);
    expect(res.status).toBe(201);
    const { project } = (await res.json()) as { project: { id: string } };
    const [post] = await db.select().from(items).where(and(eq(items.projectId, project.id), eq(items.externalId, "p0s7abc")));
    expect(post!.syncExtra).toEqual({ fields: { ref: "R-1" }, assignees: ["ghost"], attachments: [{ label: "Draft", url: "docs/draft.md", image: false }] });
  });

  it("gives a done Item its List's Status to go back to, as an open one would have", async () => {
    const doc = read(JSON.stringify({ format: "todoi.project", version: 1, lists: [{ name: "To-do", items: [{ title: "Booked", done: true }] }, { name: "Done", items: [{ title: "Filed", done: true }] }] }));
    const { project } = (await (await importDoc(doc)).json()) as { project: { id: string } };
    const rows = await db.select().from(items).where(eq(items.projectId, project.id));
    expect(rows.map((r) => [r.title, r.status, r.done, r.priorStatus]).sort()).toEqual([["Booked", "DONE", true, "TODO"], ["Filed", "DONE", true, null]]);
  });

  it("trims what a document sent as it is holds, as the readers do", async () => {
    const doc = read(JSON.stringify({ format: "todoi.project", version: 1, lists: [{ name: "L", items: [{ title: "A" }] }] }));
    doc.lists[0]!.name = "  Backlog ";
    Object.assign(doc.lists[0]!.items[0]!, { title: "  padded  ", labels: [" bug ", "bug", "Bug"], assignees: ["", " ", "@", " @sam ", "sam"] });
    const res = await importDoc(doc);
    expect(res.status).toBe(201);
    const { project } = (await res.json()) as { project: { id: string } };
    const [row] = await db.select().from(items).where(eq(items.projectId, project.id));
    expect(row).toMatchObject({ title: "padded", syncExtra: { assignees: ["sam"] } });
    expect((await db.select().from(lists).where(eq(lists.projectId, project.id))).map((l) => l.name)).toEqual(["Backlog"]);
    const back = (await (await call(`/api/projects/${project.id}/document`, { cookie: me.cookie })).json()) as { doc: ProjectDoc };
    expect(back.doc.lists[0]!.items[0]!.labels).toEqual(["bug"]);
    // The bounds are checked on what is kept: 120 characters once trimmed, 51 times the same name once.
    const name = "n".repeat(120);
    const bounded = read(JSON.stringify({ format: "todoi.project", version: 1, lists: [{ name: "L", items: [{ title: "A" }, { title: "B" }] }] }));
    bounded.lists[0]!.items[0]!.assignees = [` ${name} `, `@${name}`];
    bounded.lists[0]!.items[1]!.assignees = Array.from({ length: 51 }, () => "sam");
    expect((await importDoc(bounded)).status).toBe(201);
  });

  it("refuses kept data past one import's bounds, a start after the due date, and a request over 64 MB", async () => {
    const one = (item: Record<string, unknown>) => {
      const doc = read(JSON.stringify({ format: "todoi.project", version: 1, lists: [{ name: "L", items: [{ title: "Big" }] }] }));
      Object.assign(doc.lists[0]!.items[0]!, item);
      return doc;
    };
    const refused = async (doc: ProjectDoc) => {
      const res = await importDoc(doc);
      expect(res.status).toBe(400);
      return ((await res.json()) as { error: string }).error;
    };
    expect(await refused(one({ assignees: Array.from({ length: 51 }, (_, i) => `p${i}`) }))).toContain("“Big” has 51 assignees; an import takes at most 50 on an Item");
    expect(await refused(one({ attachments: Array.from({ length: 101 }, (_, i) => ({ label: "", url: `files/${i}.png`, image: true })) }))).toContain("“Big” has 101 attachments; an import takes at most 100 on an Item");
    expect(await refused(one({ fields: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`f${i}`, "x"])) }))).toContain("“Big” has 101 custom fields; an import takes at most 100 on an Item");
    expect(await refused(one({ fields: { ref: "x".repeat(20_001) } }))).toContain("“Big”: the custom field “ref” is 20,001 characters long; an import takes at most 20,000");
    expect(await refused(one({ assignees: ["n".repeat(121)] }))).toMatch(/“Big”: the assignee “n+…” is 121 characters long; an import takes at most 120/);
    expect(await refused(one({ comments: [{ author: "a", at: "t".repeat(41), text: "Hi", depth: 1 }] }))).toContain("“Big”: a Comment's time is 41 characters long; an import takes at most 40");
    expect(await refused(one({ start: "2026-05-02", due: "2026-05-01" }))).toContain("“Big”: the start date must be on or before the due date");
    const huge = await call("/api/projects/import", { cookie: me.cookie, json: { id: nanoid(), groupId, name: "Huge", doc: one({ description: "d".repeat(65 * 1024 * 1024) }) } });
    expect(huge.status).toBe(413);
    expect(((await huge.json()) as { error: string }).error).toBe("The import is larger than 64 MB");
  });

  it("refuses a document the app wouldn't accept, or past one import's limits, with what Review says", async () => {
    const blank = read(JSON.stringify({ format: "todoi.project", version: 1, lists: [{ name: "L", items: [{ title: "A" }] }] }));
    blank.lists[0]!.items[0]!.title = "   ";
    const empty = await importDoc(blank);
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { error: string }).error).toMatch(/the title is empty/);
    const big = await importDoc({ title: "Big", uuid: null, lists: Array.from({ length: 51 }, (_, i) => ({ id: null, name: `L${i}`, items: [] })) });
    expect(big.status).toBe(400);
    expect(((await big.json()) as { error: string }).error).toBe("The file has 51 Lists; an import takes at most 50");
    const both = await importDoc(read(JSON.stringify(FILE)), { plan: { name: "x", lists: [], labels: [] } });
    expect(both.status).toBe(400);
    expect((await call("/api/projects/import", { cookie: me.cookie, json: { id: nanoid(), groupId, name: "Nothing" } })).status).toBe(400);
    expect(await db.select().from(lists).where(eq(lists.name, "L50"))).toEqual([]);
  });
});
