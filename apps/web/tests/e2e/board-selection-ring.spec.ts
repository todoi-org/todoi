// A Board card brought into view (a new or moved card, arrival.ts; the browser's focus) stops at its column's 2px padding,
// not at the scroll edge, so the selected ring around it stays whole at the top and the bottom.
import { expect, test } from "@playwright/test";

import { freshProject, signIn, useScope } from "./helpers";

test("a card scrolled into view keeps room for its selected ring at both ends of its column", async ({ page }) => {
  // Rounded draws the ring outside the card (Minimal fills the card instead)
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await freshProject(page, "Ring");
  try {
    for (let i = 0; i < 18; i++) await f.item(`Card number ${i} with a title`);
    await page.goto(`/${f.slug}?v=board`);
    const column = page.locator(".td-list-column-cards").first();
    await expect(column.locator(".td-card")).toHaveCount(18);
    // The room between the card and the column's scroll edge once the first card, then the last, is brought into view
    const room = (end: "first" | "last") => column.evaluate((el, which) => {
      el.scrollTop = which === "first" ? 60 : 0;
      const cards = el.querySelectorAll(".td-card");
      const card = which === "first" ? cards[0]! : cards[cards.length - 1]!;
      card.scrollIntoView({ block: "nearest" });
      const c = card.getBoundingClientRect(), box = el.getBoundingClientRect();
      return Math.round(which === "first" ? c.top - box.top : box.bottom - c.bottom);
    }, end);
    expect(await room("first")).toBeGreaterThanOrEqual(2);
    expect(await room("last")).toBeGreaterThanOrEqual(2);
  } finally {
    await f.cleanup();
  }
});

test("filtering drops only the selected Items it hides", async ({ page }) => {
  await signIn(page);
  const project = await freshProject(page, "Bulk selection");
  try {
    const keep = await project.item("Keep selected", { priority: "HIGH" });
    const exclude = await project.item("Excluded selection", { priority: "LOW" });
    await page.goto("/" + project.slug + "?v=board");
    const card = (id: string) => page.locator('.td-card[data-drag-id="' + id + '"]');
    await card(keep).focus();
    await page.keyboard.press("s");
    await card(exclude).focus();
    await page.keyboard.press("s");
    const bulk = page.locator(".td-bulk");
    await expect(bulk).toContainText("2 selected");
    await page.keyboard.press("g");
    await page.keyboard.press("l");
    await expect(bulk).toContainText("2 selected");
    await page.getByRole("toolbar", { name: "Project views and actions" }).getByRole("button", { name: /^Filter/ }).click();
    await page.getByRole("group", { name: "Filter options" }).getByRole("checkbox", { name: "High", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(bulk).toContainText("1 selected");
    await page.keyboard.press("x");
    await expect(page.getByText("Excluded selection", { exact: true })).toBeVisible();
    await expect(bulk).toContainText("1 selected");
  } finally {
    await project.cleanup();
  }
});
