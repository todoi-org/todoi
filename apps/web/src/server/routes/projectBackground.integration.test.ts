// A Project's background: one of the icon colors or none, read by everyone who opens the
// Project and changed by whoever may change its name and icon (its owner and admins). A copy takes it with the other
// settings; the project's file (its downloads) doesn't carry it, like the icon.

import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { db } from "../db";
import { members, projects } from "../db/schema";

let owner: Person, admin: Person, editor: Person, viewer: Person, stranger: Person, groupId: string;
beforeAll(async () => {
  [owner, admin, editor, viewer, stranger] = await Promise.all([signUp("Background owner"), signUp("Background admin"), signUp("Background editor"), signUp("Background viewer"), signUp("Background stranger")]);
  groupId = nanoid();
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id: groupId, name: "Backgrounds", keyPrefix: "BG" } })).status).toBe(201);
});

async function project(name = "Hangar") {
  const id = nanoid();
  expect((await call("/api/projects", { cookie: owner.cookie, json: { id, groupId, name } })).status).toBe(201);
  await db.insert(members).values([
    { projectId: id, userId: admin.id, role: "admin" },
    { projectId: id, userId: editor.id, role: "editor" },
    { projectId: id, userId: viewer.id, role: "viewer" },
  ]);
  return id;
}
const stored = async (id: string) => (await db.select({ background: projects.background }).from(projects).where(eq(projects.id, id)))[0]?.background;
const patch = (id: string, who: Person, json: Record<string, unknown>) => call(`/api/projects/${id}`, { method: "PATCH", cookie: who.cookie, json });
const read = async (id: string, who: Person) => {
  const res = await call(`/api/projects/${id}`, { cookie: who.cookie });
  expect(res.status).toBe(200);
  return ((await res.json()) as { background: string | null }).background;
};

describe("a Project's background", () => {
  it("starts as none, takes an icon color, answers with it, and goes back to none", async () => {
    const id = await project();
    expect(await stored(id)).toBeNull();
    expect(await read(id, owner)).toBeNull();
    const res = await patch(id, owner, { background: "teal" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id, background: "teal" });
    expect(await stored(id)).toBe("teal");
    expect((await patch(id, owner, { background: null })).status).toBe(200);
    expect(await stored(id)).toBeNull();
  });

  it("refuses anything but an icon color, and an old label color too", async () => {
    const id = await project();
    expect((await patch(id, owner, { background: "violet" })).status).toBe(200);
    for (const background of ["chartreuse", "yellow", "#ff0000", "", 3]) expect((await patch(id, owner, { background })).status, String(background)).toBe(400);
    expect(await stored(id)).toBe("violet");
  });

  it("is shown to everyone who opens the Project: each member reads it", async () => {
    const id = await project();
    expect((await patch(id, owner, { background: "pink" })).status).toBe(200);
    for (const who of [owner, admin, editor, viewer]) expect(await read(id, who)).toBe("pink");
  });

  it("is the owner's or an admin's to change, as the name and icon are: Editors, Viewers and others get nothing changed", async () => {
    const id = await project();
    expect((await patch(id, admin, { background: "green" })).status).toBe(200);
    expect(await stored(id)).toBe("green");
    for (const who of [editor, viewer]) {
      expect((await patch(id, who, { background: "red" })).status).toBe(403);
      expect((await patch(id, who, { background: null })).status).toBe(403);
    }
    expect([403, 404]).toContain((await patch(id, stranger, { background: "red" })).status);
    expect(await stored(id)).toBe("green");
  });

  it("goes with a copy of the Project, as its other settings do", async () => {
    const from = await project("Original");
    expect((await patch(from, owner, { background: "amber" })).status).toBe(200);
    const copy = nanoid();
    expect((await call("/api/projects", { cookie: owner.cookie, json: { id: copy, groupId, name: "Copy", copyFrom: from } })).status).toBe(201);
    expect(await stored(copy)).toBe("amber");
  });

  it("stays out of the project's file", async () => {
    const id = await project();
    expect((await patch(id, owner, { background: "sky" })).status).toBe(200);
    const res = await call(`/api/projects/${id}/document`, { cookie: owner.cookie });
    expect(res.status).toBe(200);
    expect(await res.text()).not.toMatch(/background|sky/i);
  });

});
