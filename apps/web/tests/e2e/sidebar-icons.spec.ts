// Sidebar icons in Minimal: on by default, every row leads with its glyph in the row's own ink, never
// the project's colour, and the names share one edge; turned off, the rows lead with the name.
import { expect, test, type Page } from "@playwright/test";

import { seedProjectId, signIn, useScope } from "./helpers";

const SHOTS = process.env.SHOTS_DIR;

async function openSeeded(page: Page) {
  await signIn(page);
  await page.goto(`/p/${await seedProjectId(page)}`);
  await expect(page.locator(".td-sidebar .td-sidebar-row").first()).toBeVisible();
}

async function toggleSidebarIcons(page: Page) {
  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("checkbox", { name: "Sidebar icons" }).click();
  if (SHOTS) await page.locator(".td-appearance-menu").screenshot({ path: `${SHOTS}/appearance-menu-${await page.locator("html").getAttribute("data-mode")}.png` });
  await page.keyboard.press("Escape");
}

for (const mode of ["light", "dark"] as const) {
  test(`Minimal ${mode}: Sidebar icons, on by default, puts a glyph in ink before every row`, async ({ page }) => {
    await useScope(page, `minimal-${mode}`);
    await page.setViewportSize({ width: 1336, height: 754 });
    await openSeeded(page);
    const sidebar = page.locator(".td-sidebar");
    const rows = sidebar.locator(".td-sidebar-row");
    await expect(rows.first().locator(".td-sidebar-iconwrap svg")).toBeVisible();
    const report = await rows.evaluateAll((els) =>
      els.map((row) => {
        const svg = row.querySelector(".td-sidebar-iconwrap svg");
        const label = row.querySelector(".td-sidebar-label")!;
        return { glyph: !!svg, stroke: svg ? getComputedStyle(svg).stroke : null, ink: getComputedStyle(row).color, labelLeft: Math.round(label.getBoundingClientRect().left) };
      }),
    );
    expect(report.every((r) => r.glyph)).toBe(true);
    // No project colour: every glyph strokes in its row's ink
    for (const r of report) expect(r.stroke).toBe(r.ink);
    // One edge for every name, and the group headers stand to its left
    expect(new Set(report.map((r) => r.labelLeft)).size).toBe(1);
    const headLeft = await sidebar.locator(".td-sidebar-headbtn").first().evaluate((el) => Math.round(el.getBoundingClientRect().left));
    expect(headLeft).toBeLessThan(report[0]!.labelLeft);
    // The glyph is 14px like the row's chevron and ⋯, and the name starts 26px after its left edge
    const boxes = await rows.evaluateAll((els) => els.map((row) => ({ glyph: row.querySelector(".td-sidebar-iconwrap svg")!.getBoundingClientRect().toJSON() as DOMRect, label: row.querySelector(".td-sidebar-label")!.getBoundingClientRect().toJSON() as DOMRect })));
    for (const b of boxes) {
      expect([Math.round(b.glyph.width), Math.round(b.glyph.height)]).toEqual([14, 14]);
      expect(Math.round(b.label.left - b.glyph.left)).toBe(26);
    }
    // A wrapped name keeps its glyph centred on the first 20px line
    const wrapped = boxes.filter((b) => b.label.height > 30).map((b) => Math.round(b.glyph.top - b.label.top));
    expect(wrapped.length).toBeGreaterThan(0);
    for (const offset of wrapped) expect(offset).toBe(3);
    // The keyboard ring stands clear of the glyph
    await rows.first().focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    expect(await rows.first().evaluate((el) => (el.matches(":focus-visible") ? getComputedStyle(el).outlineOffset : "not focus-visible"))).toBe("4px");
    if (SHOTS) {
      await sidebar.screenshot({ path: `${SHOTS}/sidebar-minimal-${mode}-on.png` });
      await page.screenshot({ path: `${SHOTS}/page-minimal-${mode}-on.png` });
    }

    // The glyph shows, so it can be changed
    const row = sidebar.locator(".td-sidebar-rowwrap", { has: page.locator('.td-sidebar-row[aria-current="true"]') });
    await row.hover();
    await row.getByRole("button", { name: /^Settings for / }).click();
    await expect(page.getByRole("menuitem", { name: "Change icon" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Turned off, the rows lead with the name, and the choice is remembered for Minimal (useScope re-seeds the look on
    // every load, so read what the store saved)
    await toggleSidebarIcons(page);
    await expect(sidebar.locator(".td-sidebar-iconwrap")).toHaveCount(0);
    if (SHOTS) await sidebar.screenshot({ path: `${SHOTS}/sidebar-minimal-${mode}-off.png` });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("td-appearance")!).state.themePrefs)).toEqual({ minimal: { sidebarIcons: false } });
  });
}

test("Rounded always shows its coloured glyphs and offers no Sidebar icons choice", async ({ page }) => {
  await useScope(page, "rounded-dark");
  await openSeeded(page);
  await expect(page.locator(".td-sidebar .td-sidebar-row").first().locator(".td-sidebar-iconwrap svg")).toBeVisible();
  await page.getByRole("button", { name: "Appearance" }).click();
  await expect(page.getByRole("checkbox", { name: "Sidebar on left side" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Sidebar icons" })).toHaveCount(0);
});
