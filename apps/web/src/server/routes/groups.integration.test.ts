// Deleting a Project group: a group that still has projects goes only when asked to take them along,
// they go to the Trash with it, Undo brings both back, and restoring one of its projects brings the group back too.
// And the picture of each Project's lead (its owner) in the groups reply, which the Projects page draws.
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { db } from "../db";
import { groups, members, projects, users } from "../db/schema";

let owner: Person, other: Person;
beforeAll(async () => {
  [owner, other] = await Promise.all([signUp("Group owner"), signUp("Other owner")]);
});

async function group(name: string) {
  const id = nanoid();
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id, name, keyPrefix: "GD" } })).status).toBe(201);
  return id;
}
async function project(groupId: string, name: string) {
  const res = await call("/api/projects", { cookie: owner.cookie, json: { id: nanoid(), groupId, name } });
  expect(res.status).toBe(201);
  return ((await res.json()) as { project: { id: string } }).project.id;
}
const sidebar = async () => (await (await call("/api/groups", { cookie: owner.cookie })).json()) as Array<{ id: string; projects: Array<{ id: string }> }>;
const deletedAt = async (id: string) => (await db.select({ at: projects.deletedAt }).from(projects).where(eq(projects.id, id)))[0]!.at;

describe("deleting a Project group", () => {
  it("is refused while it has projects, unless they go along", async () => {
    const g = await group("Busy");
    const p = await project(g, "Still here");
    expect((await call(`/api/groups/${g}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(409);
    expect((await sidebar()).some((x) => x.id === g)).toBe(true);

    const res = await call(`/api/groups/${g}?withProjects=true`, { method: "DELETE", cookie: owner.cookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ projectIds: [p] });
    expect((await sidebar()).some((x) => x.id === g)).toBe(false);
    expect(await deletedAt(p)).not.toBeNull();
  });

  it("deletes an empty group without asking, and only its owner may", async () => {
    const g = await group("Empty");
    expect((await call(`/api/groups/${g}`, { method: "DELETE", cookie: other.cookie })).status).toBe(403);
    const res = await call(`/api/groups/${g}`, { method: "DELETE", cookie: owner.cookie });
    expect(await res.json()).toEqual({ projectIds: [] });
  });

  it("comes back with its projects on Undo", async () => {
    const g = await group("Undone");
    const [a, b] = [await project(g, "A"), await project(g, "B")];
    const { projectIds } = (await (await call(`/api/groups/${g}?withProjects=true`, { method: "DELETE", cookie: owner.cookie })).json()) as { projectIds: string[] };
    expect(projectIds.sort()).toEqual([a, b].sort());
    expect((await call(`/api/groups/${g}/restore`, { cookie: owner.cookie, json: { projectIds } })).status).toBe(204);
    expect((await sidebar()).find((x) => x.id === g)?.projects.map((p) => p.id).sort()).toEqual([a, b].sort());
  });

  it("comes back when one of its projects is restored from the Trash", async () => {
    const g = await group("Restored");
    const p = await project(g, "From the Trash");
    await call(`/api/groups/${g}?withProjects=true`, { method: "DELETE", cookie: owner.cookie });
    expect((await call(`/api/projects/${p}/restore`, { cookie: owner.cookie, json: {} })).status).toBe(200);
    expect((await sidebar()).find((x) => x.id === g)?.projects.map((x) => x.id)).toEqual([p]);
  });

  it("stops at a Project that belongs to someone else", async () => {
    const g = await group("Shared");
    const mine = await project(g, "Mine");
    const theirs = await project(g, "Theirs");
    await db.update(members).set({ role: "admin" }).where(and(eq(members.projectId, theirs), eq(members.userId, owner.id)));
    await db.insert(members).values({ projectId: theirs, userId: other.id, role: "owner" });
    const res = await call(`/api/groups/${g}?withProjects=true`, { method: "DELETE", cookie: owner.cookie });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toContain("“Theirs” belongs to someone else");
    // Nothing went: the group and both projects stay
    expect(await deletedAt(mine)).toBeNull();
    expect((await db.select({ at: groups.deletedAt }).from(groups).where(eq(groups.id, g)))[0]!.at).toBeNull();
  });
});

describe("a Project's lead", () => {
  type Listed = { id: string; lead: string | null; leadAvatarColor?: string | null; leadImage?: string | null };
  const listed = async (id: string, init: Parameters<typeof call>[1], path = "/api/groups") => {
    const res = await call(path, init);
    expect(res.status).toBe(200);
    return ((await res.json()) as Array<{ projects: Listed[] }>).flatMap((g) => g.projects).find((p) => p.id === id);
  };

  it("comes with the color and picture the members list shows, for its members only", async () => {
    const p = await project(await group("Led"), "Led by the owner");
    const image = `/api/avatars/avatar-${nanoid()}`;
    await db.insert(members).values({ projectId: p, userId: other.id, role: "viewer" });
    // Nothing picked yet: null, so the app falls back to the color of the name
    expect(await listed(p, { cookie: other.cookie })).toMatchObject({ lead: owner.name, leadAvatarColor: null, leadImage: null });
    expect((await call("/api/me", { method: "PATCH", cookie: owner.cookie, json: { avatarColor: "teal" } })).status).toBe(200);
    await db.update(users).set({ image }).where(eq(users.id, owner.id));

    for (const reader of [owner, other]) {
      expect(await listed(p, { cookie: reader.cookie })).toMatchObject({ lead: owner.name, leadAvatarColor: "teal", leadImage: image });
      const { members: people } = (await (await call(`/api/projects/${p}`, { cookie: reader.cookie })).json()) as { members: Array<{ userId: string; avatarColor: string | null; image: string | null }> };
      expect(people.find((m) => m.userId === owner.id)).toMatchObject({ avatarColor: "teal", image });
    }
    const stranger = await signUp("Stranger");
    expect(await listed(p, { cookie: stranger.cookie })).toBeUndefined();
  });

  it("is a name only in API v1", async () => {
    const p = await project(await group("Tokens"), "Read by a script");
    const minted = await call("/api/me/tokens", { cookie: owner.cookie, json: { name: "Lead", access: "read" } });
    expect(minted.status).toBe(201);
    const { secret } = (await minted.json()) as { secret: string };
    const read = await listed(p, { headers: { authorization: `Bearer ${secret}` } }, "/api/v1/groups");
    expect(read).toMatchObject({ lead: owner.name });
    expect(Object.keys(read!).filter((k) => k.startsWith("lead"))).toEqual(["lead"]);
  });
});
