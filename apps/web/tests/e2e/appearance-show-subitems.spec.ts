// Appearance › Show Subitems (List view only): unticked, a List row drops its Subitem
// rows and counts them instead, as a Board card does; ticked again, the rows come back. The menu lists the boxes that
// are on by default first, the ones off by default below them.
import { expect, test } from "@playwright/test";

import { freshProject, signIn } from "./helpers";

test("Show Subitems hides a List row's Subitems behind a count and brings them back", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Show subitems");
  try {
    const parent = await f.item("Plan the launch");
    const booked = await f.item("Book the venue", { parentItemId: parent });
    await f.item("Send the invites", { parentItemId: parent });
    expect((await page.request.patch(`/api/items/${booked}`, { data: { done: true } })).ok()).toBeTruthy();
    await page.goto(`/${f.slug}?v=list`);
    const group = page.locator(".td-list-row-group").filter({ has: page.locator(`.td-list-row[data-drag-id="${parent}"]`) });
    const subs = group.locator(".td-list-row-sub");
    await expect(subs).toHaveCount(2);

    const appearance = page.getByRole("toolbar", { name: "Project views and actions" }).getByRole("button", { name: "Appearance" });
    await appearance.click();
    const boxes = page.getByRole("dialog", { name: "Appearance" }).getByRole("checkbox");
    const names = (await boxes.allTextContents()).map((n) => n.trim());
    expect(names.slice(-2)).toEqual(["Colorize Board columns", "Sidebar on left side"]);
    const box = page.getByRole("checkbox", { name: "Show Subitems" });
    await box.uncheck();
    await page.keyboard.press("Escape");

    await expect(subs).toHaveCount(0);
    await expect(group.locator(`.td-list-row[data-drag-id="${parent}"]`).getByTitle("Subitems: 1 of 2 complete")).toHaveText("1 of 2");

    await page.reload();
    await expect(group.getByTitle("Subitems: 1 of 2 complete")).toBeVisible();
    await expect(subs).toHaveCount(0);

    await appearance.click();
    await box.check();
    await page.keyboard.press("Escape");
    await expect(subs).toHaveCount(2);
    await expect(group.getByTitle(/^Subitems:/)).toHaveCount(0);
  } finally {
    await f.cleanup();
  }
});
