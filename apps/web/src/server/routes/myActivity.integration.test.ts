// Account › My activity (GET /api/me/activity): the person's own latest entries, newest first, at most
// MY_ACTIVITY_LIMIT, only in Projects they are still a member of and that aren't in the Trash.
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { MY_ACTIVITY_LIMIT } from "../../shared/enums";
import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { db } from "../db";
import { activity, members, projects } from "../db/schema";

type Entry = { id: string; text: string; itemKey: string | null; project: { id: string; name: string; keyPrefix: string } };

let robin: Person, sam: Person;
const ids = { shared: "", solo: "", trashed: "", left: "" };

async function project(person: Person, groupId: string, name: string) {
  const res = await call("/api/projects", { cookie: person.cookie, json: { id: nanoid(), groupId, name, lists: [["To-do", "TODO"]] } });
  expect(res.status).toBe(201);
  return ((await res.json()) as { project: { id: string } }).project.id;
}
const mine = async (cookie: string) => {
  const res = await call("/api/me/activity", { cookie });
  expect(res.status).toBe(200);
  return (await res.json()) as Entry[];
};
// Entries one second apart, the last newest, so the order is the test's to check.
const log = (projectId: string, actorId: string, texts: string[], from = Date.now() - texts.length * 1000) =>
  db.insert(activity).values(texts.map((text, i) => ({ id: nanoid(), projectId, actorId, type: "item" as const, text, itemKey: String(i + 1), createdAt: new Date(from + i * 1000) })));

beforeAll(async () => {
  [robin, sam] = await Promise.all([signUp("Robin"), signUp("Sam")]);
  const groupId = nanoid();
  expect((await call("/api/groups", { cookie: robin.cookie, json: { id: groupId, name: "Mine", keyPrefix: "MY" } })).status).toBe(201);
  ids.shared = await project(robin, groupId, "Shared work");
  ids.solo = await project(robin, groupId, "Solo");
  ids.trashed = await project(robin, groupId, "Trashed");
  ids.left = await project(robin, groupId, "Left behind");
  await db.insert(members).values([{ projectId: ids.shared, userId: sam.id, role: "editor" }, { projectId: ids.left, userId: sam.id, role: "editor" }]);
  await log(ids.shared, sam.id, ["sam in shared"]);
  await log(ids.left, sam.id, ["sam before leaving"]);
  await log(ids.trashed, robin.id, ["robin in trashed"]);
  await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, ids.trashed));
  await log(ids.solo, robin.id, Array.from({ length: MY_ACTIVITY_LIMIT + 10 }, (_, i) => `robin solo ${i}`));
  await log(ids.shared, robin.id, ["robin in shared"], Date.now() + 5000);
  // Sam leaves one of the two Projects: what Sam did there is no longer theirs to read.
  await db.delete(members).where(and(eq(members.projectId, ids.left), eq(members.userId, sam.id)));
});

describe("My activity", () => {
  it("lists only the person's own entries, newest first, capped", async () => {
    const entries = await mine(robin.cookie);
    expect(entries).toHaveLength(MY_ACTIVITY_LIMIT);
    expect(entries[0]).toMatchObject({ text: "robin in shared", project: { id: ids.shared, name: "Shared work", keyPrefix: "MY" } });
    expect(entries[1]!.text).toBe(`robin solo ${MY_ACTIVITY_LIMIT + 9}`);
    expect(entries.some((e) => e.text.startsWith("sam"))).toBe(false);
  });

  it("leaves out Projects in the Trash and Projects the person has left", async () => {
    expect((await mine(robin.cookie)).some((e) => e.text === "robin in trashed")).toBe(false);
    expect((await mine(sam.cookie)).map((e) => e.text)).toEqual(["sam in shared"]);
  });

  it("needs a session", async () => {
    expect((await call("/api/me/activity")).status).toBe(401);
  });
});
