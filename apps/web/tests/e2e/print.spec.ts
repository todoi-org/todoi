import { expect, test } from "@playwright/test";

import { freshProject, signIn } from "./helpers";

test("print releases a long List and prints the open Item on its own", async ({ page }) => {
  await signIn(page);
  const project = await freshProject(page, "Print layout");
  try {
    await project.item("Printable Item", { description: Array.from({ length: 60 }, (_, i) => "Paragraph " + i).join("\n\n") });
    await page.goto("/p/" + project.projectId + "?v=list");
    await expect(page.getByText("Printable Item", { exact: true })).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".td-list-view")).toHaveCSS("overflow-y", "visible");
    await page.emulateMedia({ media: "screen" });
    await page.getByText("Printable Item", { exact: true }).click();
    const modal = page.locator(".td-modal");
    await expect(modal.getByText("Paragraph 59", { exact: true })).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".td-modal-viewport")).toHaveCSS("position", "static");
    await expect(page.locator(".td-modal-backdrop")).toBeHidden();
    await expect(page.locator("#root")).toBeHidden();
    await expect(modal).toBeVisible();
    expect((await modal.boundingBox())!.height).toBeGreaterThan(800);
  } finally {
    await project.cleanup();
  }
});
