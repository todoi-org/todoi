// The List view's column is centered in the page beside the sidebar, in both themes, while
// the page header keeps its left edge; a List row's priority is a flag in its level's own color, in Minimal too.
import { expect, test, type Page } from "@playwright/test";

import { freshProject, signIn, useScope, type FreshProject } from "./helpers";

test.use({ viewport: { width: 1600, height: 900 } });

let own: FreshProject;
test.beforeEach(async ({ page }) => {
  await signIn(page);
  own = await freshProject(page, "Content column");
});
test.afterEach(async () => own.cleanup());

/** Open a page and wait for a value read off it to be the expected one. */
const expectOn = async (page: Page, path: string, read: () => Promise<string>, expected: string, what = path) => {
  await page.goto(path);
  await expect.poll(read, { message: what }).toBe(expected);
};

const PRIORITIES = ["URGENT", "HIGH", "MEDIUM", "LOW"] as const;

async function openList(page: Page, theme: "rounded" | "minimal") {
  await useScope(page, `${theme}-light`);
  for (const priority of PRIORITIES) await own.item(`${priority} row`, { priority });
  await page.goto(`/p/${own.projectId}?v=list`);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator(".td-list-row")).toHaveCount(PRIORITIES.length);
}

for (const theme of ["rounded", "minimal"] as const) {
  test(`${theme}: the List column is centered in the page and the title stays at its left`, async ({ page }) => {
    await openList(page, theme);
    const gaps = () => page.evaluate(() => {
      const view = document.querySelector<HTMLElement>(".td-list-view")!;
      const box = view.getBoundingClientRect();
      const column = document.querySelector(".td-list-view-inner")!.getBoundingClientRect();
      return { left: column.left - box.left, right: box.left + view.clientWidth - column.right, title: document.querySelector(".td-pagehead .td-nav-title-text")!.getBoundingClientRect().left - box.left };
    });
    await expect.poll(async () => { const g = await gaps(); return (Math.abs(g.left - g.right) <= 1 && g.left > 60 && g.title < 40) || JSON.stringify(g); }).toBe(true);
  });

  test(`${theme}: each priority is a flag of its own color on a List row`, async ({ page }) => {
    await openList(page, theme);
    const colors = new Set<string>();
    for (const level of ["Urgent", "High", "Medium", "Low"]) {
      const flag = page.locator(".td-list-row").getByRole("img", { name: `${level} priority` });
      await expect(flag.locator("svg")).toBeVisible();
      await expect(flag).toHaveText("");
      colors.add(await flag.locator("svg").evaluate((svg) => getComputedStyle(svg).stroke));
    }
    expect(colors.size).toBe(4);
  });
}

// A card on Rounded's white page is its outline: one hairline everywhere, not the card shadow. A row's hover fill stays
// inside it (Archive and Trash draw it as a border, since their row fills would cover an inset shadow).
test("rounded: the cards on the page share one hairline", async ({ page }) => {
  await useScope(page, "rounded-light");
  const trashed = await own.item("Card edge row", { dueDate: "2026-12-01" });
  expect((await page.request.patch(`/api/items/${trashed}`, { data: { deleted: true } })).ok()).toBeTruthy();
  /** The colour of the 1px line a card is drawn by, or its whole shadow when that is something else */
  const line = (selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      const style = getComputedStyle(el);
      if (style.borderTopWidth === "1px" && style.boxShadow === "none") return style.borderTopColor;
      return style.boxShadow.replace(/ 0px 0px 0px 1px inset$/, "");
    });
  await page.goto("/projects");
  await expect.poll(() => line(".td-table-card")).toMatch(/^rgba\([^)]+\)$/);
  const hairline = await line(".td-table-card");
  for (const [path, cards] of [
    ["/settings", [".td-settings-group"]],
    ["/search?q=Card", [".td-search-head", ".td-search-body"]],
    ["/archive", [":is(.td-archive-list, .td-archive-empty)"]],
    ["/archive?tab=trash", [".td-archive-list"]],
    [`/${own.slug}?v=calendar&cal=day`, [".td-calendar-day-list-block"]],
    [`/${own.slug}?v=calendar&cal=year`, [".td-calendar-mini"]],
  ] as const) {
    for (const card of cards) await expectOn(page, path, () => line(card), hairline, `${path} ${card}`);
  }
});

// One column on every page: Archive kept the page's gutter inside its 900px, so it was narrower than the rest, and
// Search had a smaller gutter of its own on a phone. An odd width also catches a column that starts on a half pixel.
for (const theme of ["rounded", "minimal"] as const) {
  test(`${theme}: List, Projects, Search, Archive and Trash share their column's edges`, async ({ page }) => {
    await useScope(page, `${theme}-light`);
    const pages = [
      [`/${own.slug}?v=list`, ".td-list-view-inner"],
      ["/projects", ".td-table-inner"],
      ["/search?q=Content", ".td-search-inner"],
      ["/archive", ".td-archive-bar"],
      ["/archive?tab=trash", ".td-archive-bar"],
    ] as const;
    for (const width of [1601, 390]) {
      await page.setViewportSize({ width, height: 900 });
      let column: string | undefined;
      for (const [path, selector] of pages) {
        const edges = () =>
          page.locator(selector).evaluate((el) => {
            const box = el.getBoundingClientRect();
            return `${box.left}–${box.right}`;
          });
        // A table wider than a phone widens its card, and the page scrolls to its last column: only its start is shared
        const start = (value: string) => value.split("–")[0]!;
        if (column && path === "/projects" && width === 390) await expectOn(page, path, async () => start(await edges()), start(column), `${path} at ${width}px`);
        else if (column) await expectOn(page, path, edges, column, `${path} at ${width}px`);
        else {
          await page.goto(path);
          await expect.poll(edges).not.toBe("0–0");
          column = await edges();
        }
      }
    }
  });
}
