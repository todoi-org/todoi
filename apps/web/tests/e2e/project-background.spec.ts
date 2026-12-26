// A Project's background. Project settings › Appearance › Background offers None and the
// eleven icon colors; a pick shows at once in the theme's own soft floor, lasts across a reload and every view, and None
// gives back the person's own Background. Where it shows depends on the theme: Rounded's page is a white surface, so
// there the sidebar wears it while the Project is open; Minimal's page (header and views) wears it, the sidebar doesn't.
import { expect, test, type Page } from "@playwright/test";

import { freshProject, signIn, useScope } from "./helpers";

/** The color a token resolves to here, as computed style writes it */
const tokenColor = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement("div");
    probe.style.background = `var(${name})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  }, token);
const floor = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);

for (const scope of ["rounded-light", "minimal-dark"] as const) {
  test(`a Project's background shows and lasts (${scope})`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const project = await freshProject(page, "Background", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
    const saved = () => page.request.get(`/api/projects/${project.projectId}`).then((r) => r.json()).then((p: { background: string | null }) => p.background);
    const rounded = scope.startsWith("rounded");
    // The element that wears the Project's background, and the one that keeps the person's own
    const wearer = page.locator(rounded ? "aside.td-sidebar" : ".td-app-page");
    const other = rounded ? ".td-app-page" : "aside.td-sidebar";
    try {
      await project.item("Paint the hangar floor");
      await page.goto(`/${project.slug}?v=board`);
      await expect(page.locator(".td-board")).toBeVisible();
      await expect(page.locator("[data-project-bg]")).toHaveCount(0);
      const canvas = await tokenColor(page, "--chrome-canvas");
      const page0 = await floor(page, ".td-app-page");
      const sidebar0 = await floor(page, "aside.td-sidebar");
      // The views stand on the page's own floor: Rounded's white surface, Minimal's canvas
      expect(await floor(page, ".td-board")).toBe(page0);
      if (rounded) expect(sidebar0).toBe(canvas);
      else expect(page0).toBe(canvas);

      await page.getByRole("button", { name: `Settings for ${project.name}` }).click();
      await page.getByRole("menuitem", { name: "Project settings" }).click();
      const settings = page.getByRole("dialog", { name: new RegExp(project.name) });
      await settings.getByRole("button", { name: "Change background color" }).click();
      const row = page.getByRole("group", { name: "Background color" });
      await expect(row.getByRole("button")).toHaveCount(12);
      await expect(row.getByRole("button", { name: "None" })).toHaveAttribute("aria-pressed", "true");
      await row.getByRole("button", { name: "Teal" }).click();
      await expect(row).toBeHidden();
      // At once, behind the dialog
      await expect(wearer).toHaveAttribute("data-project-bg", "teal");
      await expect(page.locator(`${other}[data-project-bg]`)).toHaveCount(0);
      await expect.poll(saved).toBe("teal");
      await page.keyboard.press("Escape");
      await expect(settings).toBeHidden();

      const teal = await tokenColor(page, "--project-bg-teal");
      expect(teal).not.toBe(canvas);
      const shows = async () => {
        if (rounded) {
          await expect.poll(() => floor(page, "aside.td-sidebar")).toBe(teal);
          expect(await floor(page, ".td-app-page")).toBe(page0);
        } else {
          await expect.poll(() => floor(page, ".td-app-page")).toBe(teal);
          expect(await floor(page, "aside.td-sidebar")).toBe(sidebar0);
        }
      };
      await shows();
      expect(await floor(page, ".td-board")).toBe(rounded ? page0 : teal);

      // Every view, and after a reload
      await page.goto(`/${project.slug}?v=list`);
      await expect(page.locator(".td-list-view")).toBeVisible();
      await shows();
      if (!rounded) await expect.poll(() => floor(page, ".td-list-view")).toBe(teal);
      await page.goto(`/${project.slug}?v=calendar`);
      await expect(page.locator(".td-calendar-view")).toBeVisible();
      await shows();
      if (!rounded) await expect.poll(() => floor(page, ".td-calendar-view")).toBe(teal);
      await page.reload();
      await expect(page.locator(".td-calendar-view")).toBeVisible();
      await shows();

      // Only while the Project is open: other pages keep the person's own Background
      await page.goto("/inbox");
      await expect(page.locator("[data-project-bg]")).toHaveCount(0);
      expect(await floor(page, "aside.td-sidebar")).toBe(sidebar0);
      await page.goto(`/${project.slug}?v=calendar`);
      await shows();

      // None: the person's own Background again
      await page.getByRole("button", { name: `Settings for ${project.name}` }).click();
      await page.getByRole("menuitem", { name: "Project settings" }).click();
      await settings.getByRole("button", { name: "Change background color" }).click();
      await row.getByRole("button", { name: "None" }).click();
      await expect(page.locator("[data-project-bg]")).toHaveCount(0);
      await expect.poll(saved).toBeNull();
      await page.keyboard.press("Escape");
      await expect.poll(() => floor(page, "aside.td-sidebar")).toBe(sidebar0);
      expect(await floor(page, ".td-app-page")).toBe(page0);
      expect(await floor(page, ".td-calendar-view")).toBe(page0);
    } finally {
      await project.cleanup();
    }
  });
}
