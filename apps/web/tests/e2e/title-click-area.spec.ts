// The open Item's title edits from a click or tap near it, not only on its words. It was
// as wide as its text, so the blank space after a short title did nothing.
import { expect, test, type Page } from "@playwright/test";

import { freshProject, signIn, useScope, type Scope } from "./helpers";

/** Opens an Item and returns the rectangle of its title's words */
const openTitle = async (page: Page, path: string, raw: string) => {
  await page.goto(path);
  const heading = page.getByRole("dialog").getByRole("heading", { level: 2 });
  await expect(heading).toHaveText(raw);
  const words = await heading.evaluate((h) => {
    const range = document.createRange();
    range.selectNodeContents(h);
    const r = range.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  });
  return { ...words, middle: (words.top + words.bottom) / 2 };
};
const titleField = (page: Page) => page.getByRole("dialog").getByRole("textbox", { name: "Item title" });
const caret = (page: Page) => titleField(page).evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]);

for (const scope of ["rounded-dark", "minimal-light"] as Scope[])
  test(`a click beside, above or below the Item's title edits it (${scope})`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const raw = "Test more with the group";
    const project = await freshProject(page, "Title area");
    try {
      const path = `/p/${project.projectId}?item=${await project.item(raw)}`;
      const field = titleField(page);

      // Past the last letter, up to the end of the title's column: the caret goes to the end
      for (const dx of [12, 200]) {
        const words = await openTitle(page, path, raw);
        await page.mouse.click(words.right + dx, words.middle);
        await expect(field).toBeFocused();
        expect(await caret(page)).toEqual([raw.length, raw.length]);
      }

      // Editing, a click beside the field keeps it open with what was typed
      await page.keyboard.type("!");
      const box = (await field.boundingBox())!;
      await page.mouse.click(box.x + 60, box.y - 3);
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(`${raw}!`);

      // Just above and just below the line: on the letter under the pointer, not at the end
      for (const side of ["top", "bottom"] as const) {
        const words = await openTitle(page, path, raw);
        await page.mouse.click(words.left + 40, side === "top" ? words.top - 5 : words.bottom + 5);
        await expect(field).toBeFocused();
        const [start, end] = await caret(page);
        expect(start).toBe(end);
        expect(start).toBeGreaterThan(0);
        expect(start).toBeLessThan(12);
      }
    } finally {
      await project.cleanup();
    }
  });

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("a tap anywhere in the title row's free space edits the title", async ({ page }) => {
    await useScope(page, "minimal-light");
    await signIn(page);
    // Short enough for one line beside the key and buttons
    const raw = "Test more";
    const project = await freshProject(page, "Title tap");
    try {
      const path = `/p/${project.projectId}?item=${await project.item(raw)}`;
      for (const dy of [0, -20, 20]) {
        const words = await openTitle(page, path, raw);
        await page.touchscreen.tap(words.right + 8, words.middle + dy);
        await expect(titleField(page)).toBeFocused();
        expect(await caret(page)).toEqual([raw.length, raw.length]);
      }
    } finally {
      await project.cleanup();
    }
  });
});
