// A view the person picked sticks while they move through Projects from the sidebar:
// until they pick one, each Project opens in its own default view; once they pick List, Board or Calendar (its button
// or G then L / B / C), a Project the sidebar opens (a click, ↑ / ↓ in the rail) opens in that view, for this tab.
import { expect, test as base } from "@playwright/test";

import { freshProject, signIn, type FreshProject } from "./helpers";

const test = base.extend<{ projects: [FreshProject, FreshProject] }>({
  projects: async ({ page }, use) => {
    await signIn(page);
    const a = await freshProject(page, "Sticky A");
    const b = await freshProject(page, "Sticky B");
    // B opens in Calendar by default, so a picked view is seen to win over a Project's own default
    expect((await page.request.patch(`/api/projects/${b.projectId}`, { data: { defaultView: "calendar" } })).ok()).toBeTruthy();
    try {
      await use([a, b]);
    } finally {
      await a.cleanup();
      await b.cleanup();
    }
  },
});

test("a picked view stays while the sidebar moves between Projects", async ({ page, projects: [a, b] }) => {
  const toolbar = page.getByRole("toolbar", { name: "Project views and actions" });
  const sidebarRow = (name: string) => page.locator(".td-sidebar").getByRole("button", { name, exact: true });
  const shows = async (slug: string, view: "List" | "Board" | "Calendar", v?: string) => {
    await expect(page).toHaveURL(new RegExp(`/${slug}${v ? `\\?v=${v}` : ""}$`));
    await expect(toolbar.getByRole("button", { name: view, exact: true })).toHaveAttribute("aria-pressed", "true");
  };

  // Nothing picked yet: each Project opens in its own default
  await page.goto(`/${a.slug}`);
  await shows(a.slug, "List");
  await sidebarRow(b.name).click();
  await shows(b.slug, "Calendar");

  // Board picked by its button: B, then A from the sidebar, open in Board
  await toolbar.getByRole("button", { name: "Board", exact: true }).click();
  await shows(b.slug, "Board", "board");
  await sidebarRow(a.name).click();
  await shows(a.slug, "Board", "board");

  // List picked by its keys: B, whose default is Calendar, opens in List from the sidebar
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("g");
  await page.keyboard.press("l");
  await shows(a.slug, "List", "list");
  await sidebarRow(b.name).click();
  await shows(b.slug, "List", "list");
});
