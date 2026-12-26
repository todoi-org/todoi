// Appearance › Show Item IDs and Show labels reach every view of a Project: the List
// rows and the Board cards hide their keys and label chips while the box is off, and show them again when it's ticked.
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { freshProject, signIn } from "./helpers";

async function tick(page: Page, name: "Show Item IDs" | "Show labels", on: boolean) {
  await page.getByRole("toolbar", { name: "Project views and actions" }).getByRole("button", { name: "Appearance" }).click();
  const box = page.getByRole("checkbox", { name });
  await (on ? box.check() : box.uncheck());
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
}

test("Show Item IDs and Show labels hide and show the keys and labels in the List and on the Board", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Show ids");
  try {
    const labelId = nanoid();
    expect((await page.request.post("/api/labels", { data: { id: labelId, projectId: f.projectId, name: "urgent", color: "teal" } })).status()).toBe(201);
    const id = await f.item("Book the venue", { labelIds: [labelId] });

    for (const [view, el] of [["list", `.td-list-row[data-drag-id="${id}"]`], ["board", `.td-card[data-drag-id="${id}"]`]] as const) {
      await page.goto(`/${f.slug}?v=${view}`);
      const item = page.locator(el).first();
      await expect(item).toContainText("Book the venue");
      const key = item.locator(view === "list" ? ".td-list-row-idkey" : ".td-card-id");
      const label = item.getByText("urgent", { exact: true });
      await expect(key).toBeVisible();
      await expect(label).toBeVisible();

      await tick(page, "Show Item IDs", false);
      await expect(key).toHaveCount(0);
      await expect(label).toBeVisible();
      await tick(page, "Show labels", false);
      await expect(label).toHaveCount(0);

      await tick(page, "Show Item IDs", true);
      await tick(page, "Show labels", true);
      await expect(key).toBeVisible();
      await expect(label).toBeVisible();
    }
  } finally {
    await f.cleanup();
  }
});
