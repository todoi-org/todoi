import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";
import { Pool } from "pg";

import type { GroupWithProjects, Item } from "../../src/client/data/api";
import { VIRTUAL_FROM } from "../../src/client/design/list/VirtualRows";
import { signIn } from "./helpers";
import { itemCheckbox } from "./sync-helpers";

// A list longer than VIRTUAL_FROM draws only the rows near the screen (design/list/VirtualRows.tsx),
// and still scrolls to its end, moves by keyboard past what is drawn, and saves a tick far down. A short list draws
// every row. Rows go straight into the database: hundreds through the API would take most of the test's time.
test("a long list draws only the rows near the screen and still works as a list", async ({ page }) => {
  test.slow();
  await signIn(page);
  const groups = await (await page.request.get("/api/groups")).json() as GroupWithProjects[];
  const me = await (await page.request.get("/api/me")).json() as { id: string };
  const long = nanoid(), short = nanoid(), tag = nanoid(5), count = VIRTUAL_FROM * 2;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    for (const [id, n] of [[long, count], [short, 30]] as const) {
      expect((await page.request.post("/api/projects", { data: { id, groupId: groups[0]!.id, name: `Long list ${n} ${tag}`, lists: [["Todo", null]] } })).status()).toBe(201);
      const detail = await (await page.request.get(`/api/projects/${id}`)).json() as { lists: Array<{ id: string }> };
      await pool.query("insert into items (id, project_id, list_id, title, position, created_by) select substr(md5(random()::text), 1, 21), $1, $2, $3 || ' row ' || (g - 1), g, $4 from generate_series(1, $5) g", [id, detail.lists[0]!.id, `L${n}-${tag}`, me.id, n]);
    }
    await page.goto(`/p/${short}?v=list`);
    await expect(page.getByText(`L30-${tag} row 0`, { exact: true })).toBeVisible();
    await expect(page.locator(".td-list-row[data-drag-id]")).toHaveCount(30);

    await page.goto(`/p/${long}?v=list`);
    await expect(page.getByText(`L${count}-${tag} row 0`, { exact: true })).toBeVisible();
    expect(await page.locator(".td-list-row[data-drag-id]").count()).toBeLessThan(count / 4);
    // Arrow keys step past the last drawn row: the rows around the focused one are always drawn.
    await page.locator(".td-list-row[data-drag-id]").first().focus();
    for (let i = 0; i < 60; i++) await page.keyboard.press("ArrowDown");
    await expect(page.locator(".td-list-row[data-drag-id]:focus")).toContainText(`L${count}-${tag} row 60`);
    // The end is reachable, and a row there saves like any other.
    await page.locator(".td-list-view").evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(page.getByText(`L${count}-${tag} row ${count - 1}`, { exact: true })).toBeVisible();
    const target = (await (await page.request.get(`/api/items?projectId=${long}`)).json() as Item[]).find((i) => i.title === `L${count}-${tag} row ${count - 2}`)!;
    await itemCheckbox(page, target.id).click();
    await expect.poll(async () => (await (await page.request.get(`/api/items?projectId=${long}`)).json() as Item[]).find((i) => i.id === target.id)?.done).toBe(true);
  } finally {
    for (const id of [long, short]) await page.request.delete(`/api/archive/projects/${id}`);
    await pool.end();
  }
});

// Ctrl/⌘F in a long list opens todoi's own find, which reaches rows that aren't drawn (the browser's find can't);
// in a short list it is left to the browser.
test("todoi's find reaches rows of a long list that aren't drawn", async ({ page }) => {
  test.slow();
  await signIn(page);
  const groups = await (await page.request.get("/api/groups")).json() as GroupWithProjects[];
  const me = await (await page.request.get("/api/me")).json() as { id: string };
  const long = nanoid(), short = nanoid(), tag = nanoid(5), count = VIRTUAL_FROM * 2;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    for (const [id, n] of [[long, count], [short, 30]] as const) {
      expect((await page.request.post("/api/projects", { data: { id, groupId: groups[0]!.id, name: `Find ${n} ${tag}`, lists: [["Todo", null]] } })).status()).toBe(201);
      const detail = await (await page.request.get(`/api/projects/${id}`)).json() as { lists: Array<{ id: string }> };
      await pool.query("insert into items (id, project_id, list_id, title, position, created_by) select substr(md5(random()::text), 1, 21), $1, $2, $3 || ' row ' || (g - 1), g, $4 from generate_series(1, $5) g", [id, detail.lists[0]!.id, `F${n}-${tag}`, me.id, n]);
    }
    const find = page.getByRole("search", { name: "Find in this Project" });
    await page.goto(`/p/${short}?v=list`);
    await expect(page.getByText(`F30-${tag} row 0`, { exact: true })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+f");
    await expect(find).toHaveCount(0);

    await page.goto(`/p/${long}?v=list`);
    await expect(page.getByText(`F${count}-${tag} row 0`, { exact: true })).toBeVisible();
    const far = `F${count}-${tag} row ${count - 5}`;
    await expect(page.getByText(far, { exact: true })).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+f");
    await find.getByRole("textbox", { name: "Find in this Project" }).fill(`row ${count - 5}`);
    await expect(find).toContainText("1 of 1");
    const row = page.locator(".td-list-row-group").filter({ has: page.getByText(far, { exact: true }) });
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("data-find", "current");
    // Several matches: Enter steps to the next one.
    // "row 1" matches rows 1, 10–19, 100–199…: several, whatever the List size.
    const many = Array.from({ length: count }, (_, i) => `row ${i}`).filter((title) => title.includes("row 1")).length;
    await find.getByRole("textbox", { name: "Find in this Project" }).fill("row 1");
    await expect(find).toContainText(`1 of ${many}`);
    await find.getByRole("textbox", { name: "Find in this Project" }).press("Enter");
    await expect(find).toContainText(`2 of ${many}`);
    await find.getByRole("textbox", { name: "Find in this Project" }).press("Escape");
    await expect(find).toHaveCount(0);
  } finally {
    for (const id of [long, short]) await page.request.delete(`/api/archive/projects/${id}`);
    await pool.end();
  }
});

// The board's columns draw the same way: a long column draws only the cards near its own scroll position.
test("a long board column draws only the cards near its viewport and still works", async ({ page }) => {
  test.slow();
  await signIn(page);
  const groups = await (await page.request.get("/api/groups")).json() as GroupWithProjects[];
  const me = await (await page.request.get("/api/me")).json() as { id: string };
  const id = nanoid(), tag = nanoid(5), count = VIRTUAL_FROM * 2;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    expect((await page.request.post("/api/projects", { data: { id, groupId: groups[0]!.id, name: `Board ${tag}`, lists: [["Todo", null]] } })).status()).toBe(201);
    const detail = await (await page.request.get(`/api/projects/${id}`)).json() as { lists: Array<{ id: string }> };
    await pool.query("insert into items (id, project_id, list_id, title, position, created_by) select substr(md5(random()::text), 1, 21), $1, $2, $3 || ' card ' || (g - 1), g, $4 from generate_series(1, $5) g", [id, detail.lists[0]!.id, `C-${tag}`, me.id, count]);
    await page.goto(`/p/${id}?v=board`);
    await expect(page.getByText(`C-${tag} card 0`, { exact: true })).toBeVisible();
    expect(await page.locator(".td-card[data-drag-id]").count()).toBeLessThan(count / 4);
    await page.locator(".td-card[data-drag-id]").first().focus();
    for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowDown");
    await expect(page.locator(".td-card[data-drag-id]:focus")).toContainText(`C-${tag} card 40`);
    await page.locator(".td-list-column-cards").first().evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(page.getByText(`C-${tag} card ${count - 1}`, { exact: true })).toBeVisible();
  } finally {
    await page.request.delete(`/api/archive/projects/${id}`);
    await pool.end();
  }
});
