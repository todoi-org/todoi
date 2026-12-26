import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { call, confirmEmail, signUp, type Person } from "../../../tests/integration/accounts";
import { db } from "../db";
import { groups, members, projects } from "../db/schema";

interface Landing {
  state: string;
  status: string;
  viewer: { email: string; role: string | null; sentIt: boolean } | null;
}

const land = async (code: string, who?: Person) => (await (await call(`/api/invites/${code}`, { cookie: who?.cookie })).json()) as Landing;

async function projectWithInvite(role: "admin" | "editor" = "admin") {
  const owner = await signUp("Owner");
  await confirmEmail(owner);
  const groupId = nanoid(), projectId = nanoid();
  await db.insert(groups).values({ id: groupId, name: "Team", keyPrefix: "IP", ownerId: owner.id });
  await db.insert(projects).values({ id: projectId, groupId, name: "Invite page" });
  await db.insert(members).values({ projectId, userId: owner.id, role: "owner" });
  const invitee = `${nanoid(8).toLowerCase()}@example.test`;
  const { code } = (await (await call(`/api/projects/${projectId}/invites`, { cookie: owner.cookie, json: { email: invitee, role } })).json()) as { code: string };
  return { owner, projectId, invitee, code };
}

// 2026-12-17: the inviter opened the emailed link in a browser signed in as themselves and read "You're already a
// member · You have Admin access" (the invite's role), as if the invitee had joined.
describe("what an invite link says to whoever opens it", () => {
  it("tells the inviter the invite waits for its address, with their own role", async () => {
    const { owner, code } = await projectWithInvite();
    expect(await land(code, owner)).toMatchObject({ state: "elsewhere", status: "open", viewer: { email: owner.email, role: "owner", sentIt: true } });
  });

  it("tells another member and a non-member that the invite is someone else's", async () => {
    const { projectId, code } = await projectWithInvite();
    const teammate = await signUp("Teammate");
    await db.insert(members).values({ projectId, userId: teammate.id, role: "editor" });
    expect(await land(code, teammate)).toMatchObject({ state: "elsewhere", viewer: { role: "editor", sentIt: false } });
    const stranger = await signUp("Stranger");
    expect(await land(code, stranger)).toMatchObject({ state: "elsewhere", viewer: { role: null, sentIt: false } });
    // Signed out, the page still offers the invite
    expect(await land(code)).toMatchObject({ state: "open", viewer: null });
  });

  it("gives the invitee their own role once they're in, and says a used link is used", async () => {
    const { owner, invitee, code } = await projectWithInvite("editor");
    const person = await signUp("Invitee", invitee);
    await confirmEmail(person);
    expect((await land(code, person)).state).toBe("open");
    expect((await call(`/api/invites/${code}/accept`, { cookie: person.cookie, json: {} })).status).toBe(200);
    expect(await land(code, person)).toMatchObject({ state: "member", viewer: { role: "editor" } });
    expect(await land(code, owner)).toMatchObject({ state: "elsewhere", status: "accepted", viewer: { sentIt: true } });
    // Someone signed out opening the spent link isn't told "You're in"
    expect(await land(code)).toMatchObject({ state: "used", status: "accepted" });
  });
});
