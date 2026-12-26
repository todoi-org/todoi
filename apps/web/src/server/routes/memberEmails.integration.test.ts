// Members' email addresses are for the Project's members. A Shared or
// Public Project is read by others too: they get the members' names, never their addresses, neither in the
// Project nor in its activity, where an invite would otherwise name the address it went to.
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, confirmEmail, signUp, type Person } from "../../../tests/integration/accounts";
import { db } from "../db";
import { members } from "../db/schema";

type ProjectRead = { members: Array<{ userId: string; name: string; email?: string }> };
type ActivityRead = Array<{ type: string; text: string }>;

let owner: Person, colleague: Person, stranger: Person;
const invited = `${nanoid(8).toLowerCase()}@example.test`;
const ids: Record<"public" | "shared", string> = { public: "", shared: "" };

beforeAll(async () => {
  [owner, colleague, stranger] = await Promise.all([signUp("Owner"), signUp("Colleague"), signUp("Stranger")]);
  await confirmEmail(owner);
  const groupId = nanoid();
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id: groupId, name: "Open", keyPrefix: "OP" } })).status).toBe(201);
  for (const visibility of ["public", "shared"] as const) {
    const res = await call("/api/projects", { cookie: owner.cookie, json: { id: nanoid(), groupId, name: visibility, visibility, lists: [["To-do", "TODO"]] } });
    expect(res.status).toBe(201);
    ids[visibility] = ((await res.json()) as { project: { id: string } }).project.id;
    await db.insert(members).values({ projectId: ids[visibility], userId: colleague.id, role: "editor" });
    expect((await call(`/api/projects/${ids[visibility]}/invites`, { cookie: owner.cookie, json: { email: invited, role: "viewer" } })).status).toBe(201);
  }
});

const project = async (id: string, cookie?: string) => {
  const res = await call(`/api/projects/${id}`, { cookie });
  expect(res.status).toBe(200);
  return (await res.json()) as ProjectRead;
};
const activity = async (id: string, cookie?: string) => {
  const res = await call(`/api/activity?projectId=${id}`, { cookie });
  expect(res.status).toBe(200);
  return (await res.json()) as ActivityRead;
};

describe("a Project's members", () => {
  it("come in name order, whoever joined first", async () => {
    expect((await project(ids.public, owner.cookie)).members.map((m) => m.name)).toEqual(["Colleague", "Owner"]);
  });
});

describe("members' email addresses", () => {
  it("are shown to the Project's members", async () => {
    for (const person of [owner, colleague]) {
      const read = await project(ids.public, person.cookie);
      expect(read.members.map((m) => m.email).sort()).toEqual([owner.email, colleague.email].sort());
      expect((await activity(ids.public, person.cookie)).map((a) => a.text)).toContain(`invited ${invited} as viewer`);
    }
  });

  it("are left out for someone who reads a Public or Shared Project without being a member", async () => {
    for (const id of [ids.public, ids.shared]) {
      const read = await project(id, stranger.cookie);
      expect(read.members.map((m) => m.name).sort()).toEqual(["Colleague", "Owner"]);
      expect(read.members.every((m) => m.email === undefined)).toBe(true);
      const log = await activity(id, stranger.cookie);
      expect(log.map((a) => a.text)).toContain("invited someone as viewer");
      expect(JSON.stringify([read, log])).not.toMatch(/@example\.test/);
    }
  });

  it("are left out for a visitor without a session reading a Public Project", async () => {
    const read = await project(ids.public);
    expect(read.members).toHaveLength(2);
    expect(JSON.stringify([read, await activity(ids.public)])).not.toMatch(/@example\.test/);
  });
});
