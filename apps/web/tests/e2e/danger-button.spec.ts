// A red button (Button variant "danger") stays red under the pointer and while pressed, a step darker each time, and its
// words stay readable (4.5:1). The plain button's hover and press fills used to win over it: white words on pale grey, on
// the button that deletes something.
import { expect, test, type Locator } from "@playwright/test";

import { freshProject, SCOPES, signIn, useScope } from "./helpers";

/** What the button settles on: its fill, its words' colour and their contrast */
const look = (button: Locator) =>
  button.evaluate(async (el) => {
    // The fill eases in, so it has to end on red, not only start there
    await Promise.allSettled(el.getAnimations().map((a) => a.finished));
    const style = getComputedStyle(el);
    const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgb = (color: string) => {
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = color;
      paint.fillRect(0, 0, 1, 1);
      return [...paint.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (color: number[]) => {
      const [r, g, b] = color.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const fill = rgb(style.backgroundColor), words = rgb(style.color);
    const [hi, lo] = [luminance(words), luminance(fill)].sort((a, b) => b - a);
    return { fill, words, light: luminance(fill), contrast: (hi! + 0.05) / (lo! + 0.05), filter: style.filter };
  });

for (const scope of SCOPES) {
  test(`${scope}: a delete button keeps its red and its readable words on hover and press`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const f = await freshProject(page, "Red button");
    try {
      await f.item("Goes with its List", { listId: f.lists[0]!.id });
      await page.goto(`/${f.slug}?v=board`);
      await page.getByRole("button", { name: `List actions for ${f.lists[0]!.name}` }).click();
      await page.getByRole("menuitem", { name: "Delete List" }).click();
      const button = page.getByRole("alertdialog").getByRole("button", { name: "Delete List" });
      await expect(button).toHaveClass(/td-btn-danger/);
      const rest = await look(button);
      await button.hover();
      const hover = await look(button);
      await page.mouse.down();
      const press = await look(button);
      // Let go off the button: nothing is deleted
      await page.mouse.move(2, 2);
      await page.mouse.up();

      for (const [state, now] of Object.entries({ rest, hover, press })) {
        const [r, g, b, a] = now.fill;
        expect(a, `${state}: a solid fill`).toBe(255);
        expect(r!, `${state}: a red fill, ${now.fill}`).toBeGreaterThan(3 * Math.max(g!, b!));
        expect(now.words, `${state}: the words keep their colour`).toEqual(rest.words);
        // A filter would dim the words too, which the colours read here don't show
        expect(now.filter, state).toBe("none");
        expect(now.contrast, `${state}: words on ${now.fill}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(hover.light, "darker on hover").toBeLessThan(rest.light);
      expect(press.light, "darker still when pressed").toBeLessThan(hover.light);
    } finally {
      await f.cleanup();
    }
  });
}
