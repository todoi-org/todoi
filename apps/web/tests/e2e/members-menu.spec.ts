import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";

import type { ProjectDetail } from "../../src/client/data/api";
import { checkA11y, freshProject, projectBar, seedProjectId, signIn } from "./helpers";
import { apiOffline, itemCheckbox } from "./sync-helpers";

// The Members dropdown (DESIGN.md › Subnavbar): the roster with role pickers, Invite members, Visibility
// and the Project link, on a fresh project where Sam is an editor. Changes land without closing it.
type Fixture = { projectId: string; slug: string; name: string; item: (title: string) => Promise<string>; sam: { id: string; name: string } };
const test = base.extend<{ fixture: Fixture }>({
  fixture: async ({ page }, use) => {
    await signIn(page);
    const seed = (await (await page.request.get(`/api/projects/${await seedProjectId(page)}`)).json()) as ProjectDetail;
    const sam = seed.members.find((m) => m.role !== "owner")!;
    const f = await freshProject(page, "Members");
    try {
      expect((await page.request.put(`/api/projects/${f.projectId}/members/${sam.userId}`, { data: { role: "editor" } })).ok()).toBeTruthy();
      await use({ projectId: f.projectId, slug: f.slug, name: f.name, item: f.item, sam: { id: sam.userId, name: sam.name } });
    } finally {
      await f.cleanup();
    }
  },
});

const detail = async (page: import("@playwright/test").Page, id: string) => (await (await page.request.get(`/api/projects/${id}`)).json()) as ProjectDetail;

test("the Members dropdown changes a role and the visibility in place, and Invite opens the settings", async ({ page, fixture: f }) => {
  await page.goto(`/p/${f.projectId}?v=list`);
  await projectBar(page).locator('button[data-tip="Members"]').click();
  const menu = page.getByRole("dialog", { name: "Project members and sharing" });
  const roster = menu.getByRole("list", { name: "Members" });
  await expect(roster.getByRole("listitem")).toHaveCount(2);
  await expect(roster.getByRole("listitem").filter({ hasText: "(you)" })).toContainText("Owner");
  await checkA11y(page, "members menu");

  // A role picker inside the dropdown: picking keeps the dropdown open.
  await menu.getByRole("combobox", { name: `Role for ${f.sam.name}` }).click();
  await page.getByRole("option", { name: "Viewer" }).click();
  await expect(menu).toBeVisible();
  await expect.poll(async () => (await detail(page, f.projectId)).members.find((m) => m.userId === f.sam.id)?.role).toBe("viewer");

  await menu.getByRole("radio", { name: /Public/ }).click();
  await expect(menu.getByRole("radio", { name: /Public/ })).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => (await detail(page, f.projectId)).visibility).toBe("public");
  await expect(menu.getByRole("textbox", { name: "Project link" })).toHaveValue(new RegExp(`/${f.slug}$`));
  await page.screenshot({ path: ".tmp/test-results/members-menu.png" });

  await menu.getByRole("button", { name: "Invite members…" }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByRole("region", { name: "Members" }).getByRole("textbox", { name: "Invite by email" })).toBeVisible();
});

// A role change or an invite link just before no longer makes the visibility's change a conflict ("Someone else changed this
// content"): the page's reads are held, so it knows the Project only as it was. The menu says what the server has.
test("the visibility changes right after a role or an invite link, before the page has read the Project again", async ({ page, fixture: f }) => {
  await page.goto(`/p/${f.projectId}?v=list`);
  const members = projectBar(page).locator('button[data-tip="Members"]');
  await members.click();
  const menu = page.getByRole("dialog", { name: "Project members and sharing" });
  await expect(menu.getByRole("list", { name: "Members" }).getByRole("listitem")).toHaveCount(2);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/(groups|sync\/changes.*|projects\/[^/]+)$/, async (route) => {
    if (route.request().method() === "GET") await held;
    await route.continue().catch(() => undefined);
  });
  const change = (method: string) => page.waitForResponse((r) => r.request().method() === method && r.url().includes(`/api/projects/${f.projectId}`));
  try {
    const role = change("PUT");
    await menu.getByRole("combobox", { name: `Role for ${f.sam.name}` }).click();
    await page.getByRole("option", { name: "Viewer" }).click();
    expect((await role).status()).toBe(200);
    const open = change("PATCH");
    await menu.getByRole("radio", { name: /Public/ }).click();
    expect((await open).status()).toBe(200);
    expect((await detail(page, f.projectId)).visibility).toBe("public");

    const link = change("POST");
    await menu.getByRole("button", { name: /^Copy invite link/ }).click();
    expect((await link).status()).toBe(201);
    await members.click();
    const hide = change("PATCH");
    await menu.getByRole("radio", { name: /Private/ }).click();
    expect((await hide).status()).toBe(200);
    expect((await detail(page, f.projectId)).visibility).toBe("private");
    await expect(menu.getByRole("radio", { name: /Private/ })).toHaveAttribute("aria-checked", "true");
  } finally {
    release();
  }
});

// A refused change must never leave a Project that is still public reading Private, in the menu or in Project settings.
test("a refused visibility goes back to the server's and says why, in the Members dropdown and in Project settings", async ({ page, fixture: f }) => {
  expect((await page.request.patch(`/api/projects/${f.projectId}`, { data: { visibility: "public" } })).ok()).toBeTruthy();
  await page.route(`**/api/projects/${f.projectId}`, async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Someone else changed this content. Your saved change has been kept." }) });
  });
  await page.goto(`/p/${f.projectId}?v=list`);
  await projectBar(page).locator('button[data-tip="Members"]').click();
  const menu = page.getByRole("dialog", { name: "Project members and sharing" });
  await menu.getByRole("radio", { name: /Private/ }).click();
  await expect(page.locator(".td-toast")).toContainText("Someone else changed this content.");
  await expect(menu.getByRole("radio", { name: /Public/ })).toHaveAttribute("aria-checked", "true");
  await page.screenshot({ path: ".tmp/test-results/members-menu-refused.png" });
  // The refused change waits for review, and the screen keeps to the server's after a reload too
  await page.reload();
  await expect(page.getByRole("button", { name: /^1 needs review/ })).toBeVisible();
  await projectBar(page).locator('button[data-tip="Members"]').click();
  await expect(menu.getByRole("radio", { name: /Public/ })).toHaveAttribute("aria-checked", "true");
  await menu.getByRole("button", { name: "Member settings & roles" }).click();
  const visibility = page.getByRole("region", { name: "Access" }).getByRole("combobox", { name: "Visibility" });
  await expect(visibility).toContainText("Public");
  await visibility.click();
  await page.getByRole("option", { name: "Private" }).click();
  await expect(page.locator(".td-toast")).toContainText("review it before applying your change");
  await expect(visibility).toContainText("Public");
});

/** Offline, an Item is checked off and the Project set to Private; someone else renames the Item, so its change is refused on reconnecting. */
async function hideBehindConflict(page: Page, context: BrowserContext, f: Fixture) {
  const id = await f.item("Call the printer");
  expect((await page.request.patch(`/api/projects/${f.projectId}`, { data: { visibility: "public" } })).ok()).toBeTruthy();
  // Every toast the page shows, however briefly
  await context.addInitScript(() => {
    const said: Array<string | null> = [];
    let last: Element | null = null;
    Object.assign(window, { said });
    new MutationObserver(() => {
      const message = document.querySelector(".td-toast-message");
      if (message && message !== last) said.push((last = message).textContent);
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`/p/${f.projectId}?v=list`);
  await expect(itemCheckbox(page, id)).toBeVisible();
  const reconnect = await apiOffline(context);
  await itemCheckbox(page, id).click();
  await projectBar(page).locator('button[data-tip="Members"]').click();
  const menu = page.getByRole("dialog", { name: "Project members and sharing" });
  await menu.getByRole("radio", { name: /Private/ }).click();
  await expect(menu.getByRole("radio", { name: /Private/ })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("banner").getByRole("button", { name: /2 edits/ })).toBeVisible();
  expect((await page.request.patch(`/api/items/${id}`, { data: { title: "Call the printer today" } })).ok()).toBeTruthy();
  return { menu, reconnect, waits: `An earlier change needs your review first (Settings › Storage & sync). Who can see “${f.name}” hasn't changed yet.` };
}
const said = (page: Page) => page.evaluate(() => (window as unknown as { said: string[] }).said);

// Waiting behind a refused change, the visibility never got an answer of its own: the menu went back without a word.
test("a visibility held back by an earlier refused change says so once, and goes after the review", async ({ page, context, fixture: f }) => {
  const { menu, reconnect, waits } = await hideBehindConflict(page, context, f);
  await reconnect();
  await expect(page.locator(".td-toast")).toContainText(waits);
  await expect(menu.getByRole("radio", { name: /Public/ })).toHaveAttribute("aria-checked", "true");
  expect(await said(page)).toEqual([waits]);
  expect((await detail(page, f.projectId)).visibility).toBe("public");
  await page.locator(".td-toast").getByRole("button", { name: "Dismiss" }).click();
  await page.keyboard.press("Escape");
  // The review says what waits and what it will do
  await page.getByRole("banner").getByRole("button", { name: /needs review/ }).click();
  await page.getByRole("menuitem", { name: "Review changes" }).click();
  await expect(page.getByText(`“${f.name}” becomes Private once you've reviewed the change above. Who can see it hasn't changed yet`)).toBeVisible();
  await page.getByRole("button", { name: "Use server version" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard change" }).click();
  await expect.poll(async () => (await detail(page, f.projectId)).visibility).toBe("private");
  await expect(page.getByText("Saved changes", { exact: true })).toHaveCount(0);
  await page.goBack();
  await projectBar(page).locator('button[data-tip="Members"]').click();
  await expect(menu.getByRole("radio", { name: /Private/ })).toHaveAttribute("aria-checked", "true");
});

test("with two tabs open, only the one the visibility was picked in says it is held back; closed since, the other does", async ({ page, context, fixture: f }) => {
  const { menu, reconnect, waits } = await hideBehindConflict(page, context, f);
  const other = await context.newPage();
  await other.goto(`/p/${f.projectId}?v=list`);
  await expect(other.getByRole("banner").getByRole("button", { name: /2 edits/ })).toBeVisible();
  await reconnect();
  await expect(page.locator(".td-toast")).toContainText(waits);
  await expect(menu.getByRole("radio", { name: /Public/ })).toHaveAttribute("aria-checked", "true");
  await expect(other.getByRole("banner").getByRole("button", { name: /needs review/ })).toBeVisible();
  expect([await said(page), await said(other)]).toEqual([[waits], []]);
  // Retried from the other tab with the first one gone: refused again, it is said there
  await page.close();
  await other.getByRole("banner").getByRole("button", { name: /needs review/ }).click();
  await other.getByRole("menuitem", { name: "Review changes" }).click();
  await other.route("**/api/items/*", (route) => route.request().method() === "PATCH" ? route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Someone else changed this content." }) }) : route.continue());
  await other.getByRole("button", { name: "Apply my change" }).click();
  await other.getByRole("alertdialog").getByRole("button", { name: "Apply my change" }).click();
  await expect(other.locator(".td-toast")).toContainText(waits);
  // The visibility discarded, then the other change: nothing is sent
  const review = other.getByRole("button", { name: "Review saved change", exact: true });
  const confirm = other.getByRole("alertdialog").getByRole("button", { name: "Discard change" });
  await review.last().click();
  await other.getByRole("button", { name: "Discard change", exact: true }).click();
  await confirm.click();
  await expect(review).toHaveCount(1);
  await review.click();
  await other.getByRole("button", { name: "Use server version" }).click();
  await confirm.click();
  await expect(other.getByText("Saved changes", { exact: true })).toHaveCount(0);
  expect((await detail(other, f.projectId)).visibility).toBe("public");
});

// Pending invites: a row under the roster while there are any, opening them beside the
// menu with Copy link and Revoke; revoking the last one takes the row away.
test("the Members dropdown lists pending invites and revokes one", async ({ page, fixture: f }) => {
  await page.goto(`/p/${f.projectId}?v=list`);
  const members = projectBar(page).locator('button[data-tip="Members"]');
  await members.click();
  const menu = page.getByRole("dialog", { name: "Project members and sharing" });
  await expect(menu.getByRole("button", { name: "Invite members…" })).toBeVisible();
  await expect(menu.getByRole("button", { name: /^Pending invites/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  const email = `pending-${f.projectId.slice(0, 6).toLowerCase()}@todoi.org`;
  expect((await page.request.post(`/api/projects/${f.projectId}/invites`, { data: { email, role: "viewer", sendEmail: false } })).status()).toBe(201);
  await page.reload();
  await members.click();
  const row = menu.getByRole("button", { name: /^Pending invites/ });
  await expect(row).toContainText("1");
  await row.press("Enter");
  const invites = page.getByRole("dialog", { name: "Pending invites" });
  await expect(invites.getByRole("listitem")).toHaveCount(1);
  await expect(invites.getByRole("listitem")).toContainText(email);
  await expect(invites.getByRole("listitem")).toContainText("Viewer · Expires");
  await checkA11y(page, "members menu pending invites");
  await invites.getByRole("button", { name: `Revoke the invite for ${email}` }).click();
  await expect(invites).toBeHidden();
  await expect(row).toBeHidden();
  await expect(menu.getByRole("button", { name: "Invite members…" })).toBeFocused();
  await expect.poll(async () => ((await (await page.request.get(`/api/projects/${f.projectId}/invites`)).json()) as unknown[]).length).toBe(0);
});
