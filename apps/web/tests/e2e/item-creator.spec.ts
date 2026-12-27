// Changing who created an Item, from its "added" Activity row (DESIGN.md › Activity entries): a person, an agent or both,
// kept through a reload; and the row for Items the Log has no line for.
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";

import { checkA11y, expectScope, fontsLoaded, freshProject, keyOf, SCOPES, signIn, useScope, type FreshProject } from "./helpers";

const db = async (sql: string, values: unknown[]) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    return (await pool.query(sql, values)).rows;
  } finally {
    await pool.end();
  }
};
const open = async (page: Page, f: FreshProject, id: string, title: string) => {
  await page.goto(`/${f.slug}?item=${await keyOf(page, id)}&v=list`);
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return { dialog, row: dialog.locator(".td-activity-creation") };
};

test("the added row changes who created the Item, and a reload keeps it", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Creator");
  try {
    const id = await f.item("Outreach post");
    const { dialog, row } = await open(page, f, id, "Outreach post");
    await expect(row).toContainText("added this Item to To-do");
    const before = await row.locator("b").first().innerText();

    // From the keyboard: open, name an agent, close; the Item stays open and focus comes back.
    const change = row.getByRole("button", { name: "Change who created this Item" });
    await change.press("Enter");
    const panel = page.getByRole("dialog", { name: "Created by" });
    await expect(panel.getByRole("textbox")).toBeFocused();
    await page.keyboard.type("Claude Opus 5.6");
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("checkbox", { name: "Claude Opus 5.6" })).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(row).toContainText(`${before} with`);
    // The agent goes by its name alone, beside a person and without one (below): no word "Agent" before it.
    await expect(row.locator("b")).toHaveText([before, "Claude Opus 5.6"]);
    await expect(row).toContainText("edited");
    await expect(dialog).toBeVisible();
    await expect(change).toBeFocused();

    // The agent alone, by mouse.
    await change.click();
    await panel.getByRole("checkbox", { name: before }).click();
    await page.keyboard.press("Escape");
    await expect(row.locator("b")).toHaveText(["Claude Opus 5.6"]);
    await expect.poll(async () => (await db("select creator, sync_extra from items where id = $1", [id]))[0]).toMatchObject({ creator: { agent: "Claude Opus 5.6" }, sync_extra: { fields: { author: "agent Claude Opus 5.6" } } });

    await page.reload();
    await expect(row).toContainText("Claude Opus 5.6 added this Item to To-do");
    await expect(row).not.toContainText("Agent");
    await expect(row.getByText("edited")).toHaveAttribute("title", new RegExp(`${before} changed this on .+ Todoi recorded ${before}\\.`));

    // Back to what was recorded: no longer a correction. The Project's agent is offered though the Item no longer names it.
    await change.click();
    await panel.getByRole("checkbox", { name: before }).click();
    await panel.getByRole("checkbox", { name: "Claude Opus 5.6" }).click();
    await page.keyboard.press("Escape");
    await expect(row.locator("b")).toHaveText([before]);
    await expect(row).not.toContainText("edited");
    await expect.poll(async () => (await db("select creator, sync_extra from items where id = $1", [id]))[0]).toEqual({ creator: null, sync_extra: null });
  } finally {
    await f.cleanup();
  }
});

test("closing the creator picker keeps what a teammate changed while it was open", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Creator teammate");
  try {
    const id = await f.item("Outreach post");
    const { row } = await open(page, f, id, "Outreach post");
    const correct = async (name: string) => {
      expect((await page.request.patch(`/api/items/${id}`, { data: { creator: { name } } })).ok()).toBeTruthy();
      // The server doesn't nudge the device a change came from: say it as another tab does (app/freshness.ts).
      await page.evaluate(() => new BroadcastChannel("todoi-changes").postMessage("changed"));
      await expect(row).toContainText(name);
    };
    const creator = async () => (await db("select creator from items where id = $1", [id]))[0]!.creator as { name?: string; agent?: string };
    const panel = page.getByRole("dialog", { name: "Created by" });
    const codex = panel.getByRole("checkbox", { name: "Codex" });
    await row.getByRole("button", { name: "Change who created this Item" }).click();
    await codex.click();
    await correct("Sam from outside");
    await page.keyboard.press("Escape");
    // The person is the teammate's, the agent the one ticked here.
    await expect.poll(creator).toMatchObject({ name: "Sam from outside", agent: "Codex" });
    // Ticked and unticked again: nothing of ours to save.
    await row.getByRole("button", { name: "Change who created this Item" }).click();
    const claude = panel.getByRole("checkbox", { name: "Claude", exact: true });
    await claude.click();
    await codex.click();
    await correct("Kim from outside");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await page.waitForTimeout(500);
    const last = await creator();
    expect([last.name, last.agent]).toEqual(["Kim from outside", undefined]);
  } finally {
    await f.cleanup();
  }
});

for (const scope of SCOPES)
  test(`the creator picker fits a phone and a desktop, and is accessible · ${scope}`, async ({ page }) => {
    await signIn(page);
    await useScope(page, scope);
    const f = await freshProject(page, "Creator look");
    try {
      const id = await f.item("Outreach post");
      expect((await page.request.patch(`/api/items/${id}`, { data: { creator: { name: "Somebody with quite a long name from outside", agent: "Claude Opus 5.6" } } })).ok()).toBeTruthy();
      for (const [name, width, height] of [["desktop", 1280, 800], ["phone", 390, 844]] as const) {
        await page.setViewportSize({ width, height });
        const { row } = await open(page, f, id, "Outreach post");
        await expectScope(page, scope);
        await fontsLoaded(page);
        const change = row.getByRole("button", { name: "Change who created this Item" });
        await change.scrollIntoViewIfNeeded();
        await change.click();
        const panel = page.getByRole("dialog", { name: "Created by" });
        await expect(panel.getByRole("checkbox", { name: "Claude Opus 5.6" })).toBeChecked();
        await page.waitForTimeout(350);
        const box = (await panel.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        const list = panel.locator(".td-creator-picker-list");
        expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        await checkA11y(page, `creator picker ${name}`);
        await page.screenshot({ path: `.tmp/shots/creator-${scope}-${name}.png` });
        await page.keyboard.press("Escape");
      }
    } finally {
      await f.cleanup();
    }
  });
