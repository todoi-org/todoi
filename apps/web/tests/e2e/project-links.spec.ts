import { expect, test as base, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { freshProject, keyOf, PROJECT_PATH, PROJECT_URL, projectBar, signIn, type FreshProject } from "./helpers";
import { apiOffline } from "./sync-helpers";

// Links (docs/links.md): a project lives at /<slug>, its short public id; an open item is named by its key
// (?item=MP-102); a link by database id from before (/p/<id>, ?item=<id>) still opens and becomes the new one.
const test = base.extend<{ fixture: FreshProject }>({
  fixture: async ({ page }, use) => {
    await signIn(page);
    const f = await freshProject(page, "Links");
    try {
      await use(f);
    } finally {
      await f.cleanup();
    }
  },
});

test("a project opens at its slug, and the home page and an old id link lead there", async ({ page, fixture: f }) => {
  await page.goto("/");
  await expect(page).toHaveURL(PROJECT_URL);

  await page.goto(`/${f.slug}?v=board`);
  await expect(page.getByRole("button", { name: `Rename Project: ${f.name}` })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${f.slug}\\?v=board$`));

  // The link from before slugs keeps its query; Back does not return to it.
  await page.goto(`/p/${f.projectId}?v=board&f=priority:Urgent`);
  await expect(page).toHaveURL(new RegExp(`/${f.slug}\\?v=board&f=priority(%3A|:)Urgent$`));
  await expect(page.getByRole("button", { name: `Rename Project: ${f.name}` })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: `Rename Project: ${f.name}` })).toBeVisible();

  // The sidebar and the share menu use the slug.
  await page.goto("/inbox");
  await page.locator(".td-sidebar-row").filter({ hasText: f.name }).click();
  await expect(page).toHaveURL(new RegExp(`/${f.slug}$`));
  await projectBar(page).locator('button[data-tip="Members"]').click();
  await expect(page.getByRole("dialog", { name: "Project members and sharing" }).getByRole("textbox", { name: "Project link" })).toHaveValue(new RegExp(`^http://[^/]+/${f.slug}$`));
  await page.keyboard.press("Escape");
  // The Share menu's link is a field: a click copies the address and selects it, and the menu stays open.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await projectBar(page).getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("menu", { name: "Share Project" });
  const field = share.locator(".td-share-url");
  await expect(field).toHaveValue(new RegExp(`^http://[^/]+/${f.slug}$`));
  await field.click();
  await expect(share.getByRole("menuitem", { name: "Link copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await field.inputValue());
  expect(await field.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)).toBe((await field.inputValue()).length);
  await expect(share).toBeVisible();
});

test("an open item is named by its key, however the link named it", async ({ page, fixture: f }) => {
  const id = await f.item("Keyed item");
  const key = await keyOf(page, id);
  expect(key).toMatch(/^[A-Z0-9]{2,5}-\d+$/);

  // Opening it from the List writes the key.
  await page.goto(`/${f.slug}?v=list`);
  const row = page.locator("[data-drag-id]").filter({ hasText: "Keyed item" });
  await row.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Keyed item", exact: true });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${f.slug}\\?(.*&)?item=${key}(&|$)`));
  expect(page.url()).toContain("v=list");
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/item=/);

  // A key link opens the Item on a cold load; lower case and the id are rewritten to the key.
  for (const ref of [key, key.toLowerCase(), id]) {
    await page.goto(`/${f.slug}?item=${ref}`);
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/${f.slug}\\?item=${key}$`));
  }
  // The whole old link: project id and item id.
  await page.goto(`/p/${f.projectId}?item=${id}`);
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${f.slug}\\?item=${key}$`));
  // Rewriting the address left no extra step behind: one Back leaves the Project page.
  await page.goto("/inbox");
  await page.goto(`/${f.slug}?item=${id}`);
  await expect(page).toHaveURL(new RegExp(`item=${key}$`));
  await page.goBack();
  await expect(page).toHaveURL(/\/inbox$/);
});

test("a key that names an archived or unknown item says so", async ({ page, fixture: f }) => {
  const id = await f.item("Shelved");
  const key = await keyOf(page, id);
  expect((await page.request.patch(`/api/items/${id}`, { data: { archived: true } })).ok()).toBeTruthy();
  await page.goto(`/${f.slug}?item=${key}`);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("“Shelved” is archived");
  await dialog.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("dialog", { name: "Shelved", exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`item=${key}$`));

  await page.goto(`/${f.slug}?item=${key.split("-")[0]}-99999`);
  await expect(dialog).toContainText("This Item doesn't exist");
  await dialog.getByRole("button", { name: "Close" }).first().click();
  await expect(page).not.toHaveURL(/item=/);
});

test("a link to a Project that isn't there says so and leads home, and other unknown paths are not projects", async ({ page, fixture: f }) => {
  // Followed or typed (not where the app sent the tab by itself, gone-project.spec.ts): an answer, not a connection problem.
  for (const path of ["/aaaaaaaaa2", `/p/${nanoid()}`]) {
    await page.goto(path);
    await expect(page.getByText("This Project doesn't exist")).toBeVisible();
    await expect(page.getByText("It was deleted forever, or the link is incomplete.")).toBeVisible();
    await expect(page.getByText(/check the connection/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
  }
  await page.getByRole("button", { name: /^Go to / }).click();
  await expect(page).toHaveURL(PROJECT_URL);
  await expect(page.getByText("This Project doesn't exist")).toHaveCount(0);
  // Not a slug (no digit, or the wrong length): no project is looked up.
  const lookups: string[] = [];
  page.on("request", (r) => void (r.url().includes("/api/projects?slug=") && lookups.push(r.url())));
  await page.goto("/notaproject");
  await expect(page.getByText("This page doesn't exist")).toBeVisible();
  expect(lookups).toEqual([]);
  // A path no page answers: the app's own state with a way home, not bare text.
  await page.goto("/nope/nothing");
  await expect(page.getByText("This page doesn't exist")).toBeVisible();
  await expect(page.getByText("Not Found", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /^Go to / }).click();
  await expect(page).toHaveURL(PROJECT_URL);
  await page.goto("/notaproject");
  // The app's own pages are untouched by the root route.
  for (const path of ["/inbox", "/projects", "/settings", "/search", "/archive"]) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByText("This Project doesn't exist")).toHaveCount(0);
  }
  await page.goto(`/${f.slug}`);
  await expect(page.getByRole("button", { name: `Rename Project: ${f.name}` })).toBeVisible();
});

// Old keys (services/itemKeys.ts): a move into another Project group gives Items new keys; links already sent keep
// the old one, and the old number may be another Item's now.
async function newGroup(page: Page) {
  const id = nanoid();
  const keyPrefix = `Z${Array.from({ length: 3 }, () => "ABCDEFGHJKMNPQRSTUVWXY"[Math.floor(Math.random() * 22)]).join("")}`;
  expect((await page.request.post("/api/groups", { data: { id, name: `Links ${keyPrefix}`, keyPrefix } })).status()).toBe(201);
  return { id, keyPrefix, remove: async () => expect([200, 204, 404]).toContain((await page.request.delete(`/api/groups/${id}`)).status()) };
}

test("an old key opens its own Item after the Project moved to another group, not the Item with that number now", async ({ page }) => {
  await signIn(page);
  const [from, to] = [await newGroup(page), await newGroup(page)];
  const there = await freshProject(page, "Already there", { groupId: to.id });
  const moving = await freshProject(page, "Moving", { groupId: from.id });
  try {
    // The destination has issued 1 and 2, so the three moved Items get 3, 4 and 5: the old <from>-3 is "Third", <to>-3 is "First".
    await there.item("x");
    await there.item("y");
    const [first, , third] = [await moving.item("First"), await moving.item("Second"), await moving.item("Third")];
    const oldThird = await keyOf(page, third);
    expect(oldThird).toBe(`${from.keyPrefix}-3`);
    expect((await page.request.post(`/api/projects/${moving.projectId}/group`, { data: { groupId: to.id } })).ok()).toBeTruthy();
    const [newFirst, newThird] = [await keyOf(page, first), await keyOf(page, third)];
    expect(newFirst).toBe(`${to.keyPrefix}-3`);

    await page.goto(`/${moving.slug}?item=${oldThird}`);
    await expect(page.getByRole("dialog", { name: "Third", exact: true })).toBeVisible();
    // The address now names the Item by the key it has.
    await expect(page).toHaveURL(new RegExp(`/${moving.slug}\\?item=${newThird}$`));
    await page.goto(`/${moving.slug}?item=${newFirst}`);
    await expect(page.getByRole("dialog", { name: "First", exact: true })).toBeVisible();
  } finally {
    await moving.cleanup();
    await there.cleanup();
    await from.remove();
    await to.remove();
  }
});

test("an Item moved into another group's Project: its old link says where it is now and opens it there", async ({ page }) => {
  await signIn(page);
  const [from, to] = [await newGroup(page), await newGroup(page)];
  const left = await freshProject(page, "Left", { groupId: from.id });
  const arrived = await freshProject(page, "Arrived", { groupId: to.id });
  try {
    const traveller = await left.item("Traveller");
    const oldKey = await keyOf(page, traveller);
    expect((await page.request.post(`/api/items/${traveller}/move`, { data: { listId: arrived.lists[0]!.id } })).ok()).toBeTruthy();
    await page.goto(`/${left.slug}?item=${oldKey}`);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(`“Traveller” is in ${arrived.name}`);
    await dialog.getByRole("button", { name: "Open it there" }).click();
    await expect(page.getByRole("dialog", { name: "Traveller", exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/${arrived.slug}\\?`));
  } finally {
    await left.cleanup();
    await arrived.cleanup();
    await from.remove();
    await to.remove();
  }
});

test("the Archive and Search name a Project by its slug in their links, and still read an id", async ({ page, fixture: f }) => {
  const word = `Slugword${nanoid(6).replace(/[^A-Za-z]/g, "x")}`;
  await f.item(`${word} kept`);
  const shelved = await f.item(`${word} shelved`);
  expect((await page.request.patch(`/api/items/${shelved}`, { data: { archived: true } })).ok()).toBeTruthy();

  for (const ref of [f.slug, f.projectId]) {
    await page.goto(`/archive?project=${ref}`);
    const archive = page.getByRole("list", { name: "Archive", exact: true });
    await expect(archive.getByRole("listitem")).toHaveCount(1);
    await expect(archive.getByText(`${word} shelved`)).toBeVisible();
  }

  // Search: choosing the Project writes its slug; a link with the slug or the id filters the same way.
  await page.goto(`/search?q=${word}`);
  const results = page.getByRole("list", { name: "Search results" });
  await expect(results.getByRole("button", { name: new RegExp(`${word} kept`) })).toBeVisible();
  await page.getByRole("group", { name: "Search filters" }).getByRole("combobox", { name: "Project" }).click();
  await page.getByRole("option", { name: f.name }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]project=${f.slug}(&|$)`));
  for (const ref of [f.slug, f.projectId]) {
    await page.goto(`/search?q=${word}&project=${ref}`);
    await expect(results.getByRole("button", { name: new RegExp(`${word} kept`) })).toBeVisible();
    await expect(page.getByRole("group", { name: "Search filters" }).getByRole("combobox", { name: "Project" })).toContainText(f.name);
  }
});

test("a new Project opens at its slug, never at /p/<id>, also when it was made offline", async ({ page, context }) => {
  await signIn(page);
  const paths: string[] = [];
  page.on("framenavigated", (frame) => void (frame === page.mainFrame() && paths.push(new URL(frame.url()).pathname)));
  const name = `Made offline ${nanoid(6)}`;
  try {
    await page.goto("/projects");
    await page.getByRole("main").getByRole("button", { name: "New Project", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New Project" });
    await dialog.getByRole("textbox", { name: "Project name" }).fill(name);
    // Create waits for the server's answer, which carries the slug: offline it waits on this device.
    const back = await apiOffline(context);
    await dialog.getByRole("button", { name: "Create Project", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Creating…" })).toBeVisible();
    await expect(page).toHaveURL(/\/projects$/);
    await back();
    await expect(page).toHaveURL(new RegExp(`${PROJECT_PATH}$`));
    await expect(page.getByRole("button", { name: `Rename Project: ${name}` })).toBeVisible();
    expect(paths.filter((p) => p.startsWith("/p/"))).toEqual([]);
  } finally {
    const groups = (await (await page.request.get("/api/groups")).json()) as Array<{ projects: Array<{ id: string; name: string }> }>;
    for (const p of groups.flatMap((g) => g.projects).filter((x) => x.name === name)) await page.request.delete(`/api/archive/projects/${p.id}`);
  }
});

test("an Item that left the Project and came back opens from its old key, under the same prefix", async ({ page, fixture: f }) => {
  const id = await f.item("Comes back");
  const oldKey = await keyOf(page, id);
  const inbox = ((await (await page.request.get("/api/me")).json()) as { inboxListId: string }).inboxListId;
  expect((await page.request.post(`/api/items/${id}/move`, { data: { listId: inbox } })).ok()).toBeTruthy();
  expect((await page.request.post(`/api/items/${id}/move`, { data: { listId: f.lists[0]!.id } })).ok()).toBeTruthy();
  const newKey = await keyOf(page, id);
  expect(newKey).not.toBe(oldKey);
  expect(newKey.split("-")[0]).toBe(oldKey.split("-")[0]);
  await page.goto(`/${f.slug}?item=${oldKey}`);
  await expect(page.getByRole("dialog", { name: "Comes back", exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${f.slug}\\?item=${newKey}$`));
});
