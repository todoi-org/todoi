import { expect, test as base } from "@playwright/test";

import type { Item } from "../../src/client/data/api";
import { freshProject, SCOPES, signIn, useScope, type FreshProject } from "./helpers";

// The phone Item sheet: Dates has a chip on the Details line even before the Item has a date, so a
// first date is one tap away instead of inside the folded field grid. Its picker opens directly, the grid stays folded.
const test = base.extend<{ fixture: FreshProject }>({
  fixture: async ({ page }, use) => {
    await signIn(page);
    const f = await freshProject(page, "Sheet dates");
    try {
      await use(f);
    } finally {
      await f.cleanup();
    }
  },
});
test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

const SHOTS = process.env.SHEET_DATES_SHOTS;

for (const scope of SCOPES) {
  test(`a new Item's sheet offers Dates on its Details line, and a tap sets the first date (${scope})`, async ({ page, fixture: f }) => {
    await useScope(page, scope);
    const id = await f.item("First Item with a date");
    await page.goto(`/p/${f.projectId}?item=${id}`);
    const sheet = page.getByRole("dialog", { name: "First Item with a date" });
    const line = sheet.locator(".td-details-line");
    const chip = line.getByRole("button", { name: "Dates", exact: true });
    await expect(chip).toBeVisible();
    await expect(line.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
    // On the line, left of the disclosure, and within the 375 px sheet
    const box = (await chip.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/sheet-dates-empty-${scope}.png` });

    await chip.tap();
    const picker = page.getByRole("dialog", { name: "Dates" });
    await expect(picker).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/sheet-dates-picker-${scope}.png` });
    await picker.getByRole("button", { name: "Tomorrow" }).tap();
    await expect
      .poll(async () => ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Item[]).find((x) => x.id === id)?.dueDate)
      .toBeTruthy();
    // The picker stays for a time; Escape closes it and leaves the sheet open
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await expect(sheet).toBeVisible();
    // The chip now carries the date, and the grid is still folded
    await expect(line.getByRole("button", { name: /^Due: / })).toBeVisible();
    await expect(line.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/sheet-dates-set-${scope}.png` });
  });
}
