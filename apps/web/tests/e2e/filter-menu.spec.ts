// Filter menu with many labels: Labels lists the most-matched first and shows three, so Assignee and
// Due date stay in view; "Show n more" reveals the rest (keyboard too), search reaches every label, and a picked label
// stays in the short list. Every row lives in the test's own Project, removed afterwards. Spec: DESIGN.md › Filtering.
import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";

import { checkA11y, freshProject, signIn } from "./helpers";

test("Filter menu: three labels, Show more, search and keyboard reach the rest, a picked one stays", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Filter labels");
  try {
    // In the project's order, with how many Items carry each
    const labels: Array<[string, number]> = [["alpha", 4], ["bravo", 0], ["charlie", 3], ["delta", 1], ["echo", 2], ["foxtrot", 0]];
    const ids = new Map<string, string>();
    for (const [name] of labels) {
      const id = nanoid();
      ids.set(name, id);
      expect((await page.request.post("/api/labels", { data: { id, projectId: f.projectId, name, color: "teal" } })).status()).toBe(201);
    }
    for (let i = 0; i < 4; i++) await f.item(`Labelled ${i}`, { labelIds: labels.filter(([, n]) => n > i).map(([name]) => ids.get(name)) });

    await page.goto(`/p/${f.projectId}?v=list`);
    await expect(page.locator(".td-list-row[data-drag-id]", { hasText: "Labelled 0" })).toBeVisible();
    const filterButton = page.getByRole("toolbar", { name: "Project views and actions" }).getByRole("button", { name: /^Filter/ });
    await filterButton.click();
    const menu = page.getByRole("group", { name: "Filter options" });
    const section = menu.getByRole("group", { name: "Labels" });
    const names = () => section.getByRole("checkbox").evaluateAll((rows) => rows.map((r) => r.getAttribute("aria-label")));
    await expect.poll(names).toEqual(["alpha", "charlie", "echo"]);
    await expect(section.getByRole("button", { name: "Show 3 more" })).toBeVisible();
    // The other filter types are in view, not scrolled away under the labels
    await expect(menu.getByRole("checkbox", { name: "Overdue" })).toBeInViewport();
    await checkA11y(page, "filter menu");

    // Search reaches a hidden label; Escape brings the short list back
    await page.keyboard.type("foxt");
    await expect.poll(names).toEqual(["foxtrot"]);
    await page.keyboard.press("Escape");
    await expect.poll(names).toEqual(["alpha", "charlie", "echo"]);

    // Keyboard: Tab past the three rows to Show 3 more, Enter reveals the rest and focuses the first one it added
    for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
    await expect(section.getByRole("button", { name: "Show 3 more" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(names).toEqual(["alpha", "charlie", "echo", "delta", "bravo", "foxtrot"]);
    await expect(section.getByRole("checkbox", { name: "delta" })).toBeFocused();
    await expect(section.getByRole("button", { name: "Show fewer" })).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press(" ");
    await expect(page).toHaveURL(/[?&]f=label(%3A|:)delta/);
    await expect(page.locator(".td-list-row[data-drag-id]", { hasText: "Labelled 0" })).toBeVisible();
    await expect(page.locator(".td-list-row[data-drag-id]", { hasText: "Labelled 1" })).toBeHidden();

    // Opened again, the menu is short again and keeps the picked label
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await filterButton.click();
    await expect.poll(names).toEqual(["alpha", "charlie", "echo", "delta"]);
    await expect(section.getByRole("checkbox", { name: "delta" })).toHaveAttribute("aria-checked", "true");
    await expect(section.getByRole("button", { name: "Show 2 more" })).toBeVisible();
  } finally {
    await f.cleanup();
  }
});
