import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { call, confirmEmail, signUp, type Person } from "../../../tests/integration/accounts";
import { INVITE_LINK_MAX_JOINS } from "../../shared/inviteLimits";
import { db } from "../db";
import { activity, groups, invites, members, projects } from "../db/schema";

interface Link { code: string; role: string; url: string; reusable: boolean; uses: number; email: string | null; emailed: boolean; expiresAt: string }
const DAY = 86400000;

async function projectWithOwner() {
  const owner = await signUp("Owner");
  await confirmEmail(owner);
  const groupId = nanoid(), projectId = nanoid();
  await db.insert(groups).values({ id: groupId, name: "Friends", keyPrefix: "IL", ownerId: owner.id });
  await db.insert(projects).values({ id: projectId, groupId, name: "Da Nang 2026" });
  await db.insert(members).values({ projectId, userId: owner.id, role: "owner" });
  return { owner, projectId };
}
const makeLink = (projectId: string, who: Person, json: Record<string, unknown> = {}) => call(`/api/projects/${projectId}/invites`, { cookie: who.cookie, json: { reusable: true, ...json } });
const accept = (code: string, who: Person) => call(`/api/invites/${code}/accept`, { cookie: who.cookie, json: {} });
const state = async (code: string, who?: Person) => ((await (await call(`/api/invites/${code}`, { cookie: who?.cookie })).json()) as { state: string; status: string }).state;
const roleOf = async (projectId: string, who: Person) => (await db.select({ role: members.role }).from(members).where(and(eq(members.projectId, projectId), eq(members.userId, who.id))))[0]?.role ?? null;
const usesOf = async (code: string) => (await db.select({ uses: invites.uses }).from(invites).where(eq(invites.code, code)))[0]!.uses;

describe("a Project's invite link (reusable invite)", () => {
  it("lets several people join with one link, and stays open", async () => {
    const { owner, projectId } = await projectWithOwner();
    const res = await makeLink(projectId, owner, { role: "viewer" });
    expect(res.status).toBe(201);
    const link = (await res.json()) as Link;
    expect(link).toMatchObject({ reusable: true, uses: 0, email: null, role: "viewer", emailed: false });
    expect(new Date(link.expiresAt).getTime() - Date.now()).toBeGreaterThan(13 * DAY);

    const ann = await signUp("Ann"), ben = await signUp("Ben");
    expect((await accept(link.code, ann)).status).toBe(200);
    // Open for the next person, signed in or not, after someone used it
    expect(await state(link.code, ben)).toBe("open");
    expect(await state(link.code)).toBe("open");
    expect(await ((await accept(link.code, ben)).json())).toEqual({ projectId });
    expect([await roleOf(projectId, ann), await roleOf(projectId, ben)]).toEqual(["viewer", "viewer"]);
    expect(await usesOf(link.code)).toBe(2);
    expect(await state(link.code, ann)).toBe("member");

    // It is listed with the pending invites, with how many joined
    const listed = (await (await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie })).json()) as Link[];
    expect(listed).toMatchObject([{ code: link.code, reusable: true, uses: 2 }]);
    const log = await db.select({ text: activity.text, actorId: activity.actorId }).from(activity).where(eq(activity.projectId, projectId));
    expect(log.map((a) => a.text).sort()).toEqual(["joined as viewer with the invite link", "joined as viewer with the invite link", "made an invite link for viewers"]);
  });

  it("takes someone who is a member already to the Project without counting or changing them", async () => {
    const { owner, projectId } = await projectWithOwner();
    const link = (await (await makeLink(projectId, owner)).json()) as Link;
    const ann = await signUp("Ann");
    await accept(link.code, ann);
    expect((await accept(link.code, ann)).status).toBe(200);
    expect((await accept(link.code, owner)).status).toBe(200);
    expect(await usesOf(link.code)).toBe(1);
    expect(await roleOf(projectId, owner)).toBe("owner");
    expect((await db.select().from(activity).where(and(eq(activity.projectId, projectId), eq(activity.text, "joined as editor with the invite link")))).length).toBe(1);
  });

  it("never gives Admin or Owner, and isn't for one address", async () => {
    const { owner, projectId } = await projectWithOwner();
    expect((await makeLink(projectId, owner, { role: "admin" })).status).toBe(400);
    expect((await makeLink(projectId, owner, { role: "owner" })).status).toBe(400);
    expect((await makeLink(projectId, owner, { email: "one@example.test" })).status).toBe(400);
    // A row that says otherwise (written past the API) still adds nobody
    const code = nanoid(12);
    await db.insert(invites).values({ id: nanoid(), code, projectId, role: "admin", invitedBy: owner.id, expiresAt: new Date(Date.now() + DAY), reusable: true });
    const ann = await signUp("Ann");
    expect((await accept(code, ann)).status).toBe(410);
    expect(await roleOf(projectId, ann)).toBeNull();
    // Its role changes between Editor and Viewer only
    const link = (await (await makeLink(projectId, owner)).json()) as Link;
    expect((await call(`/api/invites/${link.code}`, { method: "PATCH", cookie: owner.cookie, json: { role: "admin" } })).status).toBe(400);
    expect((await call(`/api/invites/${link.code}`, { method: "PATCH", cookie: owner.cookie, json: { role: "viewer" } })).status).toBe(200);
    expect((await accept(link.code, ann)).status).toBe(200);
    expect(await roleOf(projectId, ann)).toBe("viewer");
  });

  it("is made, changed and revoked by admins and the owner only", async () => {
    const { owner, projectId } = await projectWithOwner();
    const editor = await signUp("Editor"), admin = await signUp("Admin"), stranger = await signUp("Stranger");
    for (const p of [editor, admin]) await confirmEmail(p);
    await db.insert(members).values([{ projectId, userId: editor.id, role: "editor" }, { projectId, userId: admin.id, role: "admin" }]);
    expect((await makeLink(projectId, editor)).status).toBe(403);
    expect((await makeLink(projectId, stranger)).status).toBeGreaterThanOrEqual(403);
    const res = await makeLink(projectId, admin);
    expect(res.status).toBe(201);
    const link = (await res.json()) as Link;
    expect((await call(`/api/invites/${link.code}`, { method: "PATCH", cookie: editor.cookie, json: { role: "viewer" } })).status).toBe(403);
    expect((await call(`/api/invites/${link.code}`, { method: "DELETE", cookie: editor.cookie })).status).toBe(403);
    expect((await call(`/api/invites/${link.code}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
  });

  it("stops at its cap, when revoked, when reset and when it expires", async () => {
    const { owner, projectId } = await projectWithOwner();
    const link = (await (await makeLink(projectId, owner)).json()) as Link;
    const ann = await signUp("Ann"), ben = await signUp("Ben");

    // One short of the cap: the next person joins, the one after doesn't
    await db.update(invites).set({ uses: INVITE_LINK_MAX_JOINS - 1 }).where(eq(invites.code, link.code));
    expect((await accept(link.code, ann)).status).toBe(200);
    expect(await state(link.code, ben)).toBe("full");
    const refused = await accept(link.code, ben);
    expect(refused.status).toBe(410);
    expect(((await refused.json()) as { error: string }).error).toContain(`${INVITE_LINK_MAX_JOINS} people`);
    expect(await roleOf(projectId, ben)).toBeNull();
    // Who joined keeps seeing their Project
    expect(await state(link.code, ann)).toBe("member");

    // Reset link: a new one, and the one before stops
    const next = (await (await makeLink(projectId, owner)).json()) as Link;
    expect(next.code).not.toBe(link.code);
    expect(await state(link.code, ben)).toBe("revoked");
    expect(await state(next.code, ben)).toBe("open");
    const listed = (await (await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie })).json()) as Link[];
    expect(listed.map((l) => l.code)).toEqual([next.code]);

    // Expired
    await db.update(invites).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(invites.code, next.code));
    expect(await state(next.code, ben)).toBe("expired");
    expect((await accept(next.code, ben)).status).toBe(410);
    expect((await call(`/api/invites/${next.code}`, { method: "PATCH", cookie: owner.cookie, json: { role: "viewer" } })).status).toBe(410);

    // Revoked
    const last = (await (await makeLink(projectId, owner, { days: 90 })).json()) as Link;
    expect((await makeLink(projectId, owner, { days: 91 })).status).toBe(400);
    expect((await call(`/api/invites/${last.code}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
    expect(await state(last.code, ben)).toBe("revoked");
    expect((await accept(last.code, ben)).status).toBe(410);
    expect(await roleOf(projectId, ben)).toBeNull();
  });

  it("leaves single-use invites as they were: one person, then closed, and a link reset doesn't touch them", async () => {
    const { owner, projectId } = await projectWithOwner();
    const single = (await (await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { role: "admin", sendEmail: false } })).json()) as Link;
    expect(single).toMatchObject({ reusable: false, uses: 0 });
    await makeLink(projectId, owner);
    await makeLink(projectId, owner);
    const ann = await signUp("Ann"), ben = await signUp("Ben");
    expect(await state(single.code, ann)).toBe("open");
    expect((await accept(single.code, ann)).status).toBe(200);
    expect(await roleOf(projectId, ann)).toBe("admin");
    expect(await state(single.code, ben)).toBe("used");
    expect((await accept(single.code, ben)).status).toBe(410);
  });
});
