// The Projects page's per-project switches sit in a table people scan, so a flip says what changed and its Undo
// puts the setting back. Checked Items move to Done follows Status follows List until set.
import { expect, test } from "@playwright/test";

import { freshProject, signIn, useScope } from "./helpers";

test("a Projects-page switch flip raises a toast whose Undo puts the setting back", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Switch undo");
  try {
    await page.goto("/projects");
    const follows = page.getByRole("switch", { name: `Status follows List for ${f.name}` });
    const moves = page.getByRole("switch", { name: `Checked Items move to Done for ${f.name}` });
    await expect(follows).toHaveAttribute("aria-checked", "true");
    await follows.click();
    await expect(follows).toHaveAttribute("aria-checked", "false");
    await expect(moves).toHaveAttribute("aria-checked", "false");
    const toast = page.locator(".td-toast");
    await expect(toast).toContainText(`Turned off Status follows List for “${f.name}”`);
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect(follows).toHaveAttribute("aria-checked", "true");
    await expect(moves).toHaveAttribute("aria-checked", "true");
  } finally {
    await f.cleanup();
  }
});

// A table wider than the page widens its card, and the page scrolls sideways to its last column (Projects, Project groups)
test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  for (const scope of ["rounded-light", "minimal-light"] as const) {
    test(`${scope}: a table page's card holds every column and scrolls to the last`, async ({ page }) => {
      await signIn(page);
      await useScope(page, scope);
      for (const path of ["/projects", "/groups"]) {
        await page.goto(path);
        await expect(page.locator(".td-table-row").first()).toBeVisible();
        const at = await page.locator(".td-table-page").evaluate((el) => {
          el.scrollLeft = el.scrollWidth;
          const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
          const [card, table, add] = [box(".td-table-card"), box(".td-table"), box(".td-table-add")];
          const pad = parseFloat(getComputedStyle(el.querySelector(".td-table-card")!).paddingRight);
          return { scrolled: el.scrollLeft, sides: [table.left - card.left - pad, card.right - table.right - pad], add: add.width - table.width, end: el.getBoundingClientRect().right - card.right - parseFloat(getComputedStyle(el).paddingRight), page: document.documentElement.scrollWidth - innerWidth };
        });
        expect(at.scrolled, `${path}: the table is wider than a phone`).toBeGreaterThan(0);
        for (const [name, px] of [["left side", at.sides[0]!], ["right side", at.sides[1]!], ["add row", at.add], ["room after the card", at.end]] as const) expect(Math.abs(px), `${path}: ${name}`).toBeLessThanOrEqual(1);
        expect(at.page, `${path}: the window itself doesn't scroll sideways`).toBeLessThanOrEqual(0);
      }
    });
  }
});
