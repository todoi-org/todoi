// On a touch screen a Board card shows its quick actions (dates, priority, Status…) without hover, so a tap opens a
// picker without the Item window. A pointer keeps them behind the ⋯ menu.
import { expect, test, type Page } from "@playwright/test";

import { freshProject, signIn, useScope, type Scope } from "./helpers";

const SHOTS = process.env.EV_SHOTS;

async function boardCard(page: Page, label: string) {
  await signIn(page);
  const f = await freshProject(page, label, { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
  await f.item("Book the hangar slot", { listId: f.lists[0]!.id });
  await page.goto(`/${f.slug}?v=board`);
  const card = page.locator(".td-card", { hasText: "Book the hangar slot" });
  await expect(card).toBeVisible();
  return { f, card };
}

test.describe("touch", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  for (const scope of ["rounded-light", "minimal-dark"] as Scope[]) {
    test(`a card's quick actions show and open their picker with a tap (${scope})`, async ({ page }) => {
      await useScope(page, scope);
      const { f, card } = await boardCard(page, `Touch ${scope}`);
      try {
        await expect(card.locator(".td-card-details")).toHaveAttribute("data-expanded", "true");
        const priority = card.getByRole("button", { name: "Priority" });
        await expect(priority).toBeVisible();
        expect((await priority.boundingBox())!.height).toBeGreaterThanOrEqual(32);
        await expect(card.getByRole("button", { name: "Item options" })).toBeVisible();
        if (SHOTS) await card.screenshot({ path: `${SHOTS}/touch-card-${scope}.png` });
        await priority.tap();
        await page.getByRole("option", { name: "High" }).tap();
        await expect.poll(async () => ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ priority: string | null }>)[0]?.priority).toBe("HIGH");
      } finally {
        await f.cleanup();
      }
    });
  }
});

test("with a pointer the quick actions stay behind the ⋯ menu", async ({ page }) => {
  const { f, card } = await boardCard(page, "Pointer card");
  try {
    // The details row stays folded (its icons clipped) until ⋯ opens it
    await expect(card.locator(".td-card-details")).not.toHaveAttribute("data-expanded", "true");
  } finally {
    await f.cleanup();
  }
});
