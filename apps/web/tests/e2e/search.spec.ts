import { expect, test as base, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import type { GroupWithProjects, ProjectDetail } from "../../src/client/data/api";
import { seedProjectId, signIn, keyOf, slugOf } from "./helpers";

// Search and the Ctrl+K palette open results by id: a filtered-out item, a subitem, an Inbox item and an
// item in another Project, by keyboard and by pointer.
type Fixture = { tag: string; projectId: string; otherId: string; parent: string; sub: string; inbox: string; elsewhere: string };
const test = base.extend<{ fixture: Fixture }>({
  fixture: async ({ page }, use) => {
    await signIn(page);
    const projectId = await seedProjectId(page);
    const groups = (await (await page.request.get("/api/groups")).json()) as GroupWithProjects[];
    const otherId = groups.flatMap((g) => g.projects).find((p) => p.id !== projectId)!.id;
    const listOf = async (id: string) => ((await (await page.request.get(`/api/projects/${id}`)).json()) as ProjectDetail).lists.find((l) => !l.hidden && l.statusRole !== "DONE")!.id;
    const tag = nanoid(6).replace(/[^a-z0-9]/gi, "x");
    const f = { tag, projectId, otherId, parent: nanoid(), sub: nanoid(), inbox: nanoid(), elsewhere: nanoid() };
    const create = async (data: Record<string, unknown>) => expect((await page.request.post("/api/items", { data })).status()).toBe(201);
    const listId = await listOf(projectId);
    await create({ id: f.parent, title: `Zephyr parent ${tag}`, listId });
    await create({ id: f.sub, title: `Zephyr subitem ${tag}`, listId, parentItemId: f.parent });
    await create({ id: f.inbox, title: `Zephyr inbox ${tag}` });
    await create({ id: f.elsewhere, title: `Zephyr elsewhere ${tag}`, listId: await listOf(otherId) });
    try {
      await use(f);
    } finally {
      for (const id of [f.sub, f.parent, f.inbox, f.elsewhere]) expect([204, 404]).toContain((await page.request.delete(`/api/archive/items/${id}`)).status());
    }
  },
});

// The search field is at the top of the sidebar
const field = (page: Page) => page.locator(".td-sidebar-top").getByRole("combobox", { name: "Search" });
const results = (page: Page) => page.getByRole("listbox", { name: "Search results" });
const overlayOpen = (page: Page, title: string) => expect(page.getByRole("dialog", { name: title })).toBeVisible();

test("the sidebar search opens hidden, nested, Inbox and other-project items", async ({ page, fixture: f }) => {
  // A priority filter hides every fixture item in the board.
  await page.goto(`/p/${f.projectId}?v=board&f=priority:Urgent`);
  await expect(page.getByText(`Zephyr parent ${f.tag}`)).toHaveCount(0);

  await field(page).fill(`zephyr parent ${f.tag}`);
  await expect(results(page).getByRole("option", { name: new RegExp(`Zephyr parent ${f.tag}`) })).toBeVisible();
  await page.screenshot({ path: `.tmp/shots/search-dropdown.png` });
  await results(page).getByRole("option", { name: new RegExp(`Zephyr parent ${f.tag}`) }).click();
  await overlayOpen(page, `Zephyr parent ${f.tag}`);
  // The view keeps its filter; the overlay opens on top of it.
  await expect(page).toHaveURL(/f=priority%3AUrgent|f=priority:Urgent/);
  await page.keyboard.press("Escape");

  // A subitem, by keyboard: type, ↓ to it, Enter.
  await field(page).click();
  await field(page).fill(`subitem ${f.tag}`);
  const sub = results(page).getByRole("option", { name: new RegExp(`Zephyr subitem ${f.tag}`) });
  await expect(sub).toContainText(`Subitem of Zephyr parent ${f.tag}`);
  await page.keyboard.press("Enter");
  await overlayOpen(page, `Zephyr subitem ${f.tag}`);
  await page.keyboard.press("Escape");

  // Another project: a fresh view of that project.
  await field(page).fill(`elsewhere ${f.tag}`);
  await results(page).getByRole("option", { name: new RegExp(`Zephyr elsewhere ${f.tag}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/${await slugOf(page, f.otherId)}\\?item=${await keyOf(page, f.elsewhere)}$`));
  await overlayOpen(page, `Zephyr elsewhere ${f.tag}`);
  await page.keyboard.press("Escape");

  // The Inbox: the Item opens there.
  await field(page).fill(`inbox ${f.tag}`);
  await results(page).getByRole("option", { name: new RegExp(`Zephyr inbox ${f.tag}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox\\?item=${f.inbox}$`));
  await overlayOpen(page, `Zephyr inbox ${f.tag}`);
});

test("an unmatched query says what was searched", async ({ page, fixture: f }) => {
  await page.goto(`/p/${f.projectId}`);
  await field(page).fill(`no such thing ${f.tag}`);
  // Nothing to choose from: the field collapses and the status line says what was searched.
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".td-sidebar-top").getByRole("status")).toContainText(`No Projects or Items match “no such thing ${f.tag}”`);
});

// Search lives at the top of the sidebar: with the sidebar hidden, its key shows the sidebar and puts the caret there.
// The sidebar is only borrowed: leaving the search (Escape twice, opening a result) hides it again, while moving on to
// another sidebar control keeps it.
test("with the sidebar hidden, / borrows it for the search and gives it back", async ({ page, fixture: f }) => {
  await page.goto(`/p/${f.projectId}`);
  await expect(page.getByRole("main")).toBeVisible();
  const aside = page.locator("aside.td-sidebar");
  const borrow = async () => {
    await page.keyboard.press("/");
    await expect(aside).toHaveAttribute("data-hidden", "false");
    await expect(field(page)).toBeFocused();
  };
  const parent = results(page).getByRole("option", { name: new RegExp(`Zephyr parent ${f.tag}`) });
  await page.getByRole("button", { name: "Hide sidebar", exact: true }).click();
  await expect(aside).toHaveAttribute("data-hidden", "true");
  // Hidden, there is no search field to reach
  await expect(field(page)).toHaveCount(0);

  // Escape: the first closes the suggestions and keeps the caret in the field, the second leaves and hides the sidebar
  await borrow();
  await page.keyboard.type(`parent ${f.tag}`);
  await expect(parent).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
  await expect(aside).toHaveAttribute("data-hidden", "false");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(aside).toHaveAttribute("data-hidden", "true");
  await expect(field(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest(".td-sidebar"))).toBe(false);

  // Opening a result gives the sidebar back too
  await borrow();
  await page.keyboard.type(`parent ${f.tag}`);
  await parent.click();
  await overlayOpen(page, `Zephyr parent ${f.tag}`);
  await expect(aside).toHaveAttribute("data-hidden", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: `Zephyr parent ${f.tag}` })).toHaveCount(0);

  // Moving on to another sidebar control is using the sidebar: it stays, also once focus goes on to the page
  await borrow();
  // Each borrowed search starts empty: the last query and its results don't come back over the sidebar
  await expect(field(page)).toHaveValue("");
  await expect(parent).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
  await expect(aside).toHaveAttribute("data-hidden", "false");
  await aside.getByRole("button", { name: /^Inbox/ }).click();
  await expect(page).toHaveURL(/\/inbox/);
  await expect(aside).toHaveAttribute("data-hidden", "false");
  await page.getByRole("main").click({ position: { x: 5, y: 5 } });
  await expect(aside).toHaveAttribute("data-hidden", "false");
});

// A click on the page gives a borrowed sidebar back too, and the next / starts a new search: an empty field
test("with the sidebar hidden, each / starts an empty search, also after a click on the page gave the sidebar back", async ({ page, fixture: f }) => {
  await page.goto(`/p/${f.projectId}`);
  await expect(page.getByRole("main")).toBeVisible();
  const aside = page.locator("aside.td-sidebar");
  const parent = results(page).getByRole("option", { name: new RegExp(`Zephyr parent ${f.tag}`) });
  await page.getByRole("button", { name: "Hide sidebar", exact: true }).click();
  await expect(aside).toHaveAttribute("data-hidden", "true");

  await page.keyboard.press("/");
  await expect(aside).toHaveAttribute("data-hidden", "false");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(`parent ${f.tag}`);
  await expect(parent).toBeVisible();
  // A click on the page: focus leaves the sidebar, which hides again
  await page.getByRole("main").click({ position: { x: 5, y: 5 } });
  await expect(aside).toHaveAttribute("data-hidden", "true");
  await expect(field(page)).toHaveCount(0);

  await page.keyboard.press("/");
  await expect(aside).toHaveAttribute("data-hidden", "false");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
  await expect(parent).toHaveCount(0);
});

test("the Ctrl+K palette searches every project and opens by id", async ({ page, fixture: f }) => {
  await page.goto(`/p/${f.projectId}?f=priority:Urgent`);
  await expect(page.getByRole("main")).toBeVisible();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Jump to Item" });
  await expect(palette).toBeVisible();
  await palette.getByRole("combobox").fill(f.tag);
  for (const t of ["parent", "subitem", "inbox", "elsewhere"]) await expect(palette.getByRole("option", { name: new RegExp(`^Zephyr ${t} ${f.tag}`) })).toBeVisible();
  await page.screenshot({ path: `.tmp/shots/search-palette.png` });
  // Keyboard: walk to "elsewhere" and open it.
  const names = await palette.getByRole("option").allTextContents();
  const target = names.findIndex((n) => n.includes(`Zephyr elsewhere ${f.tag}`));
  for (let i = 0; i < target; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/${await slugOf(page, f.otherId)}\\?item=${await keyOf(page, f.elsewhere)}$`));
  await overlayOpen(page, `Zephyr elsewhere ${f.tag}`);
  await page.keyboard.press("Escape");

  // Pointer: the hidden item back in the first project.
  await page.goto(`/p/${f.projectId}?f=priority:Urgent`);
  await expect(page.getByRole("main")).toBeVisible();
  await page.keyboard.press("Control+k");
  await palette.getByRole("combobox").fill(`parent ${f.tag}`);
  await palette.getByRole("option", { name: new RegExp(`^Zephyr parent ${f.tag}`) }).click();
  await overlayOpen(page, `Zephyr parent ${f.tag}`);
});

test("search shows the Device copy's hits at once and adds the server's behind them", async ({ page, fixture: f }) => {
  // The server answers 3 s late, and with one Item this device doesn't hold, ranked first.
  let answered = false;
  await page.route("**/api/search?*", async (route) => {
    const reply = await route.fetch();
    const hits = (await reply.json()) as Array<Record<string, unknown>>;
    await new Promise((r) => setTimeout(r, 3000));
    const extra = { ...hits[0]!, id: `server-only-${f.tag}`, title: `Zephyr server only ${f.tag}`, keyNumber: null, parentItemId: null, parentTitle: null };
    answered = true;
    await route.fulfill({ response: reply, json: [extra, ...hits] });
  });
  await page.goto(`/p/${f.projectId}?v=list`);
  await expect(page.getByText(`Zephyr parent ${f.tag}`)).toBeVisible();
  await field(page).fill(`zephyr parent ${f.tag}`);
  await expect(results(page).getByRole("option", { name: new RegExp(`Zephyr parent ${f.tag}`) })).toBeVisible({ timeout: 1000 });
  expect(answered).toBe(false);
  // No "Searching…" line under rows already shown
  await expect(page.locator(".td-search-dropdown-note")).toHaveCount(0);

  await field(page).fill(f.tag);
  const options = results(page).getByRole("option");
  await expect(options.filter({ hasText: `Zephyr subitem ${f.tag}` })).toBeVisible({ timeout: 1000 });
  const before = await options.allTextContents();
  await expect(options.filter({ hasText: `Zephyr server only ${f.tag}` })).toBeVisible({ timeout: 6000 });
  const after = await options.allTextContents();
  // The rows already shown keep their place and order; the server's extras come after them in their section
  const projectRows = (rows: string[]) => rows.filter((t) => !t.includes("Zephyr inbox"));
  expect(projectRows(after).slice(0, projectRows(before).length)).toEqual(projectRows(before));
  expect(projectRows(before).some((t) => t.includes("server only"))).toBe(false);
});
