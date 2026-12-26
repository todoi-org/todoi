// A List's icon picker has a row of icon colors instead of the "Automatic" row: an Automatic
// swatch, then the theme's eleven, each drawn in the mode's own shade. The pick shows at once, keeps the picker open (an
// icon can follow), lasts, and shows on the Board column too. The name's own icon and the Automatic swatch go back to
// the automatic glyph. A Project's ⋯ › Change icon has the same row in Rounded; a light color picked
// in dark mode turns to its deep shade on the light sidebar, and back. Minimal draws no project colors and keeps its
// Automatic row.
import { expect, test, type Page } from "@playwright/test";

import { freshProject, signIn, useScope } from "./helpers";

/** The shade each mode of Rounded draws for Teal (tokens/themes/rounded.css) */
const TEAL = { "rounded-light": "rgb(13, 148, 136)", "rounded-dark": "rgb(45, 212, 191)" } as const;
const BLUE_DOING = { "rounded-light": "rgb(38, 77, 227)", "rounded-dark": "rgb(61, 132, 255)" } as const;

const stroke = (page: Page, name: string) => page.getByRole("button", { name: `Change icon for ${name}` }).locator("svg").evaluate((el) => getComputedStyle(el).stroke);

for (const scope of ["rounded-light", "rounded-dark"] as const) {
  test(`a List's icon takes a color from the picker (${scope})`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const project = await freshProject(page, "Icon colors", { lists: [["Doing", "DOING"]] });
    const savedList = () => page.request.get(`/api/projects/${project.projectId}`).then((r) => r.json()).then((p) => p.lists[0]);
    const [teal, blue] = [TEAL[scope], BLUE_DOING[scope]];
    try {
      await project.item("Paint the hangar doors");
      await page.goto(`/${project.slug}?v=list`);
      await expect.poll(() => stroke(page, "Doing")).toBe(blue);

      await page.getByRole("button", { name: "Change icon for Doing" }).click();
      const picker = page.getByRole("dialog", { name: "Icon for Doing" });
      await expect(picker.getByRole("button", { name: /^Automatic$/ })).toHaveCount(0);
      const colors = picker.getByRole("group", { name: "Icon color" }).getByRole("button");
      await expect(colors).toHaveCount(12);
      await expect(picker.getByRole("button", { name: "Automatic color" })).toHaveAttribute("aria-pressed", "true");

      // A color shows at once on the header, and the picker stays open for an icon
      await picker.getByRole("button", { name: "Teal" }).click();
      await expect(picker).toBeVisible();
      await expect(picker.getByRole("button", { name: "Teal" })).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => stroke(page, "Doing")).toBe(teal);
      await picker.getByRole("button", { name: "Done", exact: true }).click();
      await expect(picker).toBeHidden();
      await expect.poll(savedList).toMatchObject({ icon: "circle-check", color: "teal" });

      // It lasts, and the Board column shows it too
      await page.goto(`/${project.slug}?v=board`);
      await expect.poll(() => stroke(page, "Doing")).toBe(teal);

      // From the ⋯ menu: the name's own icon and the Automatic swatch go back to the automatic glyph
      await page.getByRole("button", { name: "List actions for Doing" }).click();
      await page.getByRole("menuitem", { name: "Icon" }).click();
      await page.getByRole("button", { name: "Automatic color" }).click();
      await page.getByRole("button", { name: "Doing", exact: true }).click();
      await expect.poll(savedList).toMatchObject({ icon: null, color: null });
      await expect.poll(() => stroke(page, "Doing")).toBe(blue);
    } finally {
      await project.cleanup();
    }
  });
}

/** The sidebar glyph's stroke for a project, and the light-chrome and dark shades Rounded gives Lime and Violet */
const sidebarStroke = (page: Page, name: string) => page.locator("button.td-sidebar-row", { hasText: name }).locator(".td-sidebar-iconwrap svg").evaluate((el) => getComputedStyle(el).stroke);
const LIME = { dark: "rgb(163, 230, 53)", lightChrome: "rgb(46, 78, 4)" };
const VIOLET = { dark: "rgb(167, 139, 250)", lightChrome: "rgb(92, 3, 191)" };
const setLook = (page: Page, look: { theme: string; mode: string }) => page.evaluate((l) => (window as unknown as { __todoi: { appearance: { store: { getState(): { set(p: object): void } } } } }).__todoi.appearance.store.getState().set(l), look);

test("a Project's icon takes a color from ⋯ › Change icon, in the shade each mode needs", async ({ page }) => {
  await useScope(page, "rounded-dark");
  await signIn(page);
  const project = await freshProject(page, "Project icon");
  const saved = () => page.request.get(`/api/projects/${project.projectId}`).then((r) => r.json()).then((p) => ({ icon: p.icon, color: p.color }));
  try {
    // A new Project is Blue; start from Automatic
    expect((await page.request.patch(`/api/projects/${project.projectId}`, { data: { color: null } })).ok()).toBe(true);
    await page.goto(`/${project.slug}`);
    await page.getByRole("complementary", { name: "Sidebar" }).getByText(project.name).hover();
    await page.getByRole("button", { name: `Settings for ${project.name}` }).click();
    await page.getByRole("menuitem", { name: "Change icon" }).click();
    // The Project's own glyphs before "…", Kanban (the automatic one) first; the color row replaces the Automatic row, as on a List
    const tiles = page.getByRole("group", { name: "Project icon" }).getByRole("group", { name: "Basic icons" }).getByRole("button");
    await expect(tiles.first()).toHaveAccessibleName("Kanban");
    await expect(tiles).toHaveCount(12);
    await expect(page.getByRole("button", { name: "Backlog" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Automatic$/ })).toHaveCount(0);
    const colors = page.getByRole("group", { name: "Icon color" }).getByRole("button");
    await expect(colors).toHaveCount(12);
    // The Automatic swatch wears the ink an uncolored glyph has on its row (here the current one)
    await expect(page.getByRole("button", { name: "Automatic color" })).toHaveAttribute("aria-pressed", "true");
    const swatchColor = await page.getByRole("button", { name: "Automatic color" }).evaluate((el) => getComputedStyle(el).color);
    await expect.poll(() => sidebarStroke(page, project.name)).toBe(swatchColor);
    // Lime, a light green in dark mode: shows at once, keeps the picker open, lasts
    await page.getByRole("button", { name: "Lime" }).click();
    await expect(page.getByRole("button", { name: "Lime" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => sidebarStroke(page, project.name)).toBe(LIME.dark);
    await expect.poll(saved).toMatchObject({ color: "lime" });
    await page.getByRole("button", { name: "Rocket" }).click();
    await expect.poll(saved).toMatchObject({ icon: "rocket", color: "lime" });

    // Light mode: the same pick turns to its deep shade on the light sidebar, and back again in dark mode
    await setLook(page, { theme: "rounded", mode: "light" });
    await expect.poll(() => sidebarStroke(page, project.name)).toBe(LIME.lightChrome);
    await setLook(page, { theme: "rounded", mode: "dark" });
    await expect.poll(() => sidebarStroke(page, project.name)).toBe(LIME.dark);

    // A dark color picked in light mode lightens in dark mode
    await setLook(page, { theme: "rounded", mode: "light" });
    await page.getByRole("complementary", { name: "Sidebar" }).getByText(project.name).hover();
    await page.getByRole("button", { name: `Settings for ${project.name}` }).click();
    await page.getByRole("menuitem", { name: "Change icon" }).click();
    await page.getByRole("button", { name: "Violet" }).click();
    await expect.poll(() => sidebarStroke(page, project.name)).toBe(VIOLET.lightChrome);
    await page.keyboard.press("Escape");
    await setLook(page, { theme: "rounded", mode: "dark" });
    await expect.poll(() => sidebarStroke(page, project.name)).toBe(VIOLET.dark);
    await expect.poll(saved).toMatchObject({ color: "violet" });
  } finally {
    await project.cleanup();
  }
});

test("a Project's icon menu keeps its Automatic row in Minimal, which draws no project colors", async ({ page }) => {
  await useScope(page, "minimal-light");
  await signIn(page);
  const project = await freshProject(page, "Project icon");
  try {
    await page.goto(`/${project.slug}`);
    await page.getByRole("complementary", { name: "Sidebar" }).getByText(project.name).hover();
    await page.getByRole("button", { name: `Settings for ${project.name}` }).click();
    await page.getByRole("menuitem", { name: "Change icon" }).click();
    await expect(page.getByRole("button", { name: /^Automatic/ })).toBeVisible();
    await expect(page.getByRole("group", { name: "Icon color" })).toHaveCount(0);
  } finally {
    await project.cleanup();
  }
});
