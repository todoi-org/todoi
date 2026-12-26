import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { signUp } from "../../tests/integration/accounts";
import { INVITE_LINK_MAX_JOINS } from "../shared/inviteLimits";
import { db } from "./db";
import { groups, invites, items, lists, members, projects } from "./db/schema";
import { CLOSED_INVITE, firstLine, GENERIC, inviteCodeIn, linkPreviewImages, previewFor, previewPage, previewTags, PRIVATE_PROJECT, slugIn, withPreviewTags } from "./linkPreview";

const DAY = 86400000;

async function project(visibility: "private" | "shared" | "public", extra: Partial<typeof projects.$inferInsert> = {}) {
  const owner = await signUp("Robin Owner");
  const groupId = nanoid(), projectId = nanoid();
  await db.insert(groups).values({ id: groupId, name: "Team", keyPrefix: "LP", ownerId: owner.id });
  await db.insert(projects).values({ id: projectId, groupId, name: "Launch plan", icon: "rocket", color: "violet", visibility, ...extra });
  await db.insert(members).values({ projectId, userId: owner.id, role: "owner" });
  const listId = nanoid();
  await db.insert(lists).values({ id: listId, projectId, name: "To-do" });
  await db.insert(items).values([0, 1].map((n) => ({ id: nanoid(), projectId, listId, title: `Item ${n}`, createdBy: owner.id })));
  const [row] = await db.select({ slug: projects.slug }).from(projects).where(eq(projects.id, projectId));
  return { owner, projectId, groupId, slug: row!.slug };
}

async function invite(projectId: string, invitedBy: string, extra: Partial<typeof invites.$inferInsert> = {}) {
  const code = nanoid(12);
  await db.insert(invites).values({ id: nanoid(), code, projectId, email: "guest@example.test", role: "editor", invitedBy, expiresAt: new Date(Date.now() + 14 * DAY), ...extra });
  return code;
}

describe("link previews", () => {
  it("reads invite and Project links from paths and nothing else", () => {
    expect(inviteCodeIn("/i/AbC_d-123456")).toBe("AbC_d-123456");
    expect(inviteCodeIn("/i/x")).toBeNull();
    expect(slugIn("/snk7ae3pds")).toBe("snk7ae3pds");
    expect(slugIn("/settings")).toBeNull();
    expect(slugIn("/inbox")).toBeNull();
    expect(firstLine("\n## Plans for **spring**\nmore")).toBe("Plans for spring");
    expect(firstLine("  ")).toBeNull();
  });

  it("names an open invite's Project and inviter, with its counts", async () => {
    const { owner, projectId } = await project("private");
    const code = await invite(projectId, owner.id);
    const preview = await previewFor(`/i/${code}`);
    expect(preview).toMatchObject({ title: "Robin Owner invited you to Launch plan", description: "Join the Project in Team on Todoi · 2 items · 1 member", image: `i/${code}.png` });
    // The Project group is the part of the foot line that is cut when it runs long, never the counts
    expect(preview.card).toMatchObject({ kicker: ["Robin Owner", " invited you to"], title: "Launch plan", meta: ["Team", " · 2 items · 1 member"], icon: { name: "rocket", color: "violet" } });
  });

  it("leaves the Project group out when it repeats the Project's name or can't be drawn", async () => {
    const same = await project("private");
    await db.update(groups).set({ name: "launch Plan " }).where(eq(groups.id, same.groupId));
    const repeated = await previewFor(`/i/${await invite(same.projectId, same.owner.id)}`);
    expect(repeated.description).toBe("Join the Project on Todoi · 2 items · 1 member");
    expect(repeated.card.meta).toBe("2 items · 1 member");
    // Another script: the tags name it, the card (Inter) leaves it out; an emoji is only dropped from the card
    const other = await project("private");
    await db.update(groups).set({ name: "東京チーム" }).where(eq(groups.id, other.groupId));
    const undrawn = await previewFor(`/i/${await invite(other.projectId, other.owner.id)}`);
    expect(undrawn.description).toBe("Join the Project in 東京チーム on Todoi · 2 items · 1 member");
    expect(undrawn.card.meta).toBe("2 items · 1 member");
    await db.update(groups).set({ name: "Friends 🌴" }).where(eq(groups.id, other.groupId));
    expect((await previewFor(`/i/${await invite(other.projectId, other.owner.id)}`)).card.meta).toEqual(["Friends", " · 2 items · 1 member"]);
  });

  it("keeps an invite link's card after people joined with it, until it is full", async () => {
    const { owner, projectId } = await project("private");
    const link = await invite(projectId, owner.id, { email: null, reusable: true, uses: 3 });
    expect(await previewFor(`/i/${link}`)).toMatchObject({ title: "Robin Owner invited you to Launch plan", image: `i/${link}.png` });
    await db.update(invites).set({ uses: INVITE_LINK_MAX_JOINS }).where(eq(invites.code, link));
    expect(await previewFor(`/i/${link}`)).toBe(CLOSED_INVITE);
    await db.update(invites).set({ uses: 3, revokedAt: new Date() }).where(eq(invites.code, link));
    expect(await previewFor(`/i/${link}`)).toBe(CLOSED_INVITE);
  });

  it("says nothing about the Project behind a closed or unknown invite", async () => {
    const { owner, projectId, groupId } = await project("private");
    const expired = await invite(projectId, owner.id, { expiresAt: new Date(Date.now() - DAY) });
    const revoked = await invite(projectId, owner.id, { revokedAt: new Date() });
    const used = await invite(projectId, owner.id, { acceptedAt: new Date() });
    for (const code of [expired, revoked, used, "nosuchcode1"]) expect(await previewFor(`/i/${code}`)).toBe(CLOSED_INVITE);
    const open = await invite(projectId, owner.id);
    await db.update(groups).set({ deletedAt: new Date() }).where(eq(groups.id, groupId));
    expect(await previewFor(`/i/${open}`)).toBe(CLOSED_INVITE);
  });

  it("names a public Project, and only a public one that is live", async () => {
    const pub = await project("public", { description: "Spring campaign\nmore" });
    expect(await previewFor(`/${pub.slug}`)).toMatchObject({ title: "Launch plan", description: "Spring campaign · 2 items · 1 member", image: `p/${pub.slug}.png` });
    for (const visibility of ["private", "shared"] as const) expect(await previewFor(`/${(await project(visibility)).slug}`)).toBe(PRIVATE_PROJECT);
    expect(await previewFor("/zzzzzzzzz2")).toBe(PRIVATE_PROJECT);
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, pub.projectId));
    expect(await previewFor(`/${pub.slug}`)).toBe(PRIVATE_PROJECT);
    expect(await previewFor("/inbox")).toBe(GENERIC);
  });

  it("writes the tags into the document, escaped, with an absolute image link", () => {
    const html = withPreviewTags("<html><head><title>todoi</title></head><body></body></html>", previewTags({ ...GENERIC, title: `A "quoted" <name>` }, "https://staging.example.com/"));
    expect(html).toContain(`<meta property="og:title" content="A &quot;quoted&quot; &lt;name&gt;" />`);
    expect(html).toMatch(/<meta property="og:image" content="https:\/\/staging\.example\.com\/og\/todoi\.png\?v=[\w-]{10}" \/>/);
    expect(html.indexOf("og:title")).toBeLessThan(html.indexOf("</head>"));
  });

  it("looks a page up only for a fetcher without a session", async () => {
    const { owner, projectId } = await project("private");
    const code = await invite(projectId, owner.id);
    const page = previewPage("<html><head></head></html>", "https://todoi.test", "td.session");
    const server = new Hono().get("*", async (c) => c.html(await page(c)));
    const anonymous = await (await server.request(`/i/${code}`)).text();
    expect(anonymous).toContain("Robin Owner invited you to Launch plan");
    const signedIn = await (await server.request(`/i/${code}`, { headers: { cookie: "td.session=abc" } })).text();
    expect(signedIn).toContain(`content="Todoi"`);
    expect(signedIn).not.toContain("Launch plan");
  });

  it("serves cards as PNG and refuses other paths", async () => {
    const { owner, projectId } = await project("private");
    const code = await invite(projectId, owner.id);
    for (const path of ["/og/todoi.png", `/og/i/${code}.png`, "/og/p/zzzzzzzzz2.png"]) {
      const res = await linkPreviewImages.request(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      expect([...new Uint8Array(await res.arrayBuffer()).slice(1, 4)].map((b) => String.fromCharCode(b)).join("")).toBe("PNG");
    }
    expect((await linkPreviewImages.request("/og/../secret.png")).status).toBe(404);
    expect((await linkPreviewImages.request("/og/x/y.png")).status).toBe(404);
  }, 30_000);
});
