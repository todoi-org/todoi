// A tablet (768–1023px) lays a Project's page out as a desktop does: its own buttons sit on the page header's title row
// in the order Members, Share, and the views row under it holds the views and
// the four view tools (Views, Filter, Sort, Appearance), with no ⋯ to fold them into. Their menus hang from those
// buttons, inside the window, and a long name ends before the first button.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { freshProject, signIn, useScope, type FreshProject } from "./helpers";

test.use({ viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true });

let own: FreshProject;
test.beforeEach(async ({ page }) => {
  await signIn(page);
  own = await freshProject(page, "Tablet title row");
});
test.afterEach(async () => own.cleanup());

const titleRow = (page: Page) => page.locator("header.td-pagehead .td-pagehead-row");
const projectGroup = (page: Page) => titleRow(page).getByRole("group", { name: "Project", exact: true });
const viewsRow = (page: Page) => page.getByRole("toolbar", { name: "Project views and actions" });
/** The shown buttons' accessible names (their aria-label, else their words), left to right */
const shownNames = (buttons: Locator) =>
  buttons.evaluateAll((els) =>
    els
      .filter((el) => el.getClientRects().length > 0)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? ""),
  );

/** Wholly inside the window */
async function expectInWindow(page: Page, el: Locator, what: string) {
  const box = (await el.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect([box.x >= 0, box.y >= 0, box.x + box.width <= width + 0.5, box.y + box.height <= height + 0.5], `${what} at ${box.x},${box.y} ${box.width}×${box.height} in ${width}×${height}`).toEqual([true, true, true, true]);
}
/** A dropdown hangs from its button: its top under the button, and the button's middle over its width */
async function expectHangsFrom(menu: Locator, button: Locator, what: string) {
  const m = (await menu.boundingBox())!;
  const b = (await button.boundingBox())!;
  expect(m.y, `${what}'s top ${m.y} under its button's bottom ${b.y + b.height}`).toBeGreaterThanOrEqual(b.y + b.height - 1);
  expect(m.y - (b.y + b.height), `${what} hangs close to its button`).toBeLessThan(24);
  const middle = b.x + b.width / 2;
  expect([m.x <= middle, m.x + m.width >= middle], `${what} ${m.x}–${m.x + m.width} spans its button's middle ${middle}`).toEqual([true, true]);
}

/** The views row's shown controls lie side by side on one line, none overlapping, none past the window */
async function expectOneLine(page: Page) {
  const shown = await viewsRow(page).locator(".td-subnav-seg, .td-subnav-action").evaluateAll((els) =>
    els
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "", left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right, middle: Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2) }))
      .sort((a, b) => a.left - b.left),
  );
  expect(new Set(shown.map((s) => s.middle)).size, shown.map((s) => `${s.name}@${s.middle}`).join(", ")).toBe(1);
  expect(shown.slice(1).filter((s, i) => s.left < shown[i]!.right - 0.5).map((s) => s.name)).toEqual([]);
  const width = page.viewportSize()!.width;
  expect(shown.filter((s) => s.left < 0 || s.right > width).map((s) => `${s.name} ${s.left}–${s.right}`)).toEqual([]);
}

test("at 820px the Project's buttons are on the title row and the views row holds the view tools, never ⋯", async ({ page }) => {
  await page.goto(`/p/${own.projectId}?v=list`);
  await expect(page.locator("html")).toHaveAttribute("data-device", "tablet");
  const group = projectGroup(page);
  await expect(group).toBeVisible();
  await expect.poll(() => shownNames(group.getByRole("button"))).toEqual(["Members", "Share"]);
  // On the title row's line: each button centred on it
  const row = (await titleRow(page).boundingBox())!;
  for (const button of await group.getByRole("button").all()) {
    const box = (await button.boundingBox())!;
    expect(Math.abs(box.y + box.height / 2 - (row.y + row.height / 2)), await button.getAttribute("aria-label") ?? await button.textContent() ?? "").toBeLessThanOrEqual(1);
  }

  // The views row: the views, then Views, Filter, Sort and Appearance; none of the Project's buttons, no ⋯ More
  const bar = viewsRow(page);
  await expect(bar).toHaveAttribute("data-split", "true");
  await expect.poll(() => shownNames(bar.locator(":scope > .td-subnav-actions .td-subnav-action"))).toEqual(["Show saved views", "Filter", "Sort", "Appearance"]);
  await expect(bar.getByRole("button", { name: /^More/ })).toHaveCount(0);
  for (const name of ["Members", "Share"]) await expect(bar.getByRole("button", { name, exact: true })).toHaveCount(0);
  for (const name of ["List", "Board", "Calendar"]) await expect(bar.getByRole("button", { name, exact: true })).toBeVisible();
  await expectOneLine(page);
});

test("at 820px Members and Share open from their title-row buttons and stay inside the window", async ({ page }) => {
  await page.goto(`/p/${own.projectId}?v=board`);
  const group = projectGroup(page);

  const members = group.getByRole("button", { name: "Members", exact: true });
  await members.tap();
  const membersMenu = page.getByRole("dialog", { name: "Project members and sharing" });
  await expect(membersMenu).toBeVisible();
  await membersMenu.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  await expectInWindow(page, membersMenu, "Members");
  await expectHangsFrom(membersMenu, members, "Members");
  await page.keyboard.press("Escape");
  await expect(membersMenu).toBeHidden();

  const share = group.getByRole("button", { name: "Share", exact: true });
  await share.tap();
  const shareMenu = page.getByRole("menu", { name: "Share Project" });
  await expect(shareMenu).toBeVisible();
  await shareMenu.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  await expectInWindow(page, shareMenu, "Share");
  await expectHangsFrom(shareMenu, share, "Share");
  await page.keyboard.press("Escape");
  await expect(shareMenu).toBeHidden();
});

test.describe("768px", () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test("a long Project name ends before the title row's first button, on one line", async ({ page }) => {
    const name = "Helicopter sales and after-market maintenance contracts for Belgium, the Netherlands, Luxembourg and Benelux";
    const renamed = await page.request.patch(`/api/projects/${own.projectId}`, { data: { name } });
    expect(renamed.ok(), await renamed.text()).toBeTruthy();
    await page.goto(`/p/${own.projectId}?v=list`);
    await expect(page.locator("html")).toHaveAttribute("data-device", "tablet");
    const title = page.locator("header.td-pagehead .td-nav-title-text");
    await expect(title).toHaveText(name);
    await expect.poll(() => shownNames(projectGroup(page).getByRole("button"))).toEqual(["Members", "Share"]);
    // Truncated with an ellipsis, not wrapped
    expect(await title.evaluate((el) => [el.scrollWidth > el.clientWidth, getComputedStyle(el).textOverflow])).toEqual([true, "ellipsis"]);
    // Every other control on the row starts after the title ends, and sits on the row's line
    const titleBox = (await page.getByRole("button", { name: /^Rename Project/ }).boundingBox())!;
    const row = (await titleRow(page).boundingBox())!;
    const others = await titleRow(page).locator("button").evaluateAll((els) =>
      els.filter((el) => el.getClientRects().length > 0 && !el.closest(".td-nav-title")).map((el) => {
        const r = el.getBoundingClientRect();
        return { name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "", left: r.left, right: r.right, middle: r.top + r.height / 2 };
      }),
    );
    expect(others.length).toBeGreaterThanOrEqual(4);
    for (const o of others) {
      expect(o.left, `${o.name} starts after the title's end ${titleBox.x + titleBox.width}`).toBeGreaterThanOrEqual(titleBox.x + titleBox.width - 0.5);
      expect(o.right, `${o.name} inside the window`).toBeLessThanOrEqual(768);
      expect(Math.abs(o.middle - (row.y + row.height / 2)), o.name).toBeLessThanOrEqual(1);
    }
    // The views row still never folds at the tablet's narrowest
    await expect(viewsRow(page).getByRole("button", { name: /^More/ })).toHaveCount(0);
    await expectOneLine(page);
  });
});

// Minimal draws these buttons as bare 16px glyphs: on the title row a finger still gets 32px around each
test("minimal: the title row's Project buttons keep a 32px touch target", async ({ page }) => {
  await useScope(page, "minimal-light");
  await page.goto(`/p/${own.projectId}?v=list`);
  const buttons = projectGroup(page).locator("button:visible");
  await expect(buttons).toHaveCount(2);
  for (const box of await buttons.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
    expect(box.width).toBeGreaterThanOrEqual(32);
    expect(box.height).toBeGreaterThanOrEqual(32);
  }
});
