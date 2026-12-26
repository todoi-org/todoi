// The page header names the page, once: the content under it doesn't repeat it. Settings and Account are titled with
// the open section's name, with a line under it only for what the title doesn't already say (a longer title, the
// section's hint); Projects, Project groups, the Inbox, Import and the Operator console show no heading of their own but
// keep an h1 for assistive tech. And a screen that loads on demand (Settings) arrives inside the frame: the window never
// goes blank while its code loads.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { signIn, SCOPES, useScope } from "./helpers";

test.beforeEach(async ({ page }) => signIn(page));

const header = (page: Page) => page.locator("header.td-pagehead");
const content = (page: Page) => page.locator(".td-settings-main");
/** Visible elements whose own text is exactly `text` */
const visibleText = (scope: Locator, text: string) =>
  scope.evaluate(
    (root, t) =>
      [...root.querySelectorAll<HTMLElement>("*")].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim() === t)).length,
    text,
  );
/** The same, a heading kept for assistive tech only (1px) aside */
const drawnText = (scope: Locator, text: string) =>
  scope.evaluate(
    (root, t) =>
      [...root.querySelectorAll<HTMLElement>("*")].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim() === t);
      }).length,
    text,
  );

for (const scope of ["rounded-light", "minimal-dark"] as const satisfies ReadonlyArray<(typeof SCOPES)[number]>) {
  test(`${scope}: Settings and Account name the page in the header and the section in the content`, async ({ page }) => {
    await useScope(page, scope);
    // [path, page name, section name, the line under the title or null for none]
    const cases: Array<[string, string, string, string | null]> = [
      ["/settings", "Settings", "General", null],
      ["/settings?s=appearance", "Settings", "Appearance", "Saved to your account — nothing here changes what your team sees."],
      ["/settings?s=storage", "Settings", "Storage & sync", null],
      ["/account?s=profile", "Account", "Profile", null],
      ["/account?s=signin", "Account", "Sign-in methods", "Sign-in and security"],
      ["/account?s=projects", "Account", "Projects", "Projects and storage"],
    ];
    for (const [path, pageName, section, crumb] of cases) {
      await page.goto(path);
      const title = content(page).getByRole("heading", { level: 1 });
      await expect(title, path).toHaveAccessibleName(section);
      await expect(title, path).toBeVisible();
      // The page's name: in the page header, not again in the content (the page nav's group heads aside)
      await expect(header(page).locator(".td-pagehead-row .td-nav-title"), path).toContainText(pageName);
      expect(await visibleText(content(page), pageName), `${path}: "${pageName}" in the content`).toBe(0);
      expect(await visibleText(content(page), section), `${path}: "${section}" in the content`).toBe(1);
      // Under the title only what it doesn't say (the crumb line is hidden in Minimal: its text is checked, not its look)
      const line = content(page).locator(".td-settings-crumb");
      if (crumb === null) await expect(line, path).toHaveCount(0);
      else {
        await expect(line, path).toHaveText(crumb);
        await expect(line, path).not.toContainText(new RegExp(`^${section.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( ·|$)`));
      }
    }
  });

  test(`${scope}: the Inbox shows its name once, keeps an h1, and its controls sit on one line over the rows`, async ({ page }) => {
    await useScope(page, scope);
    await page.goto("/inbox");
    const inbox = page.locator(".td-inbox");
    await expect(page.getByRole("list", { name: "Inbox Items" })).toBeVisible();
    await expect(header(page).locator(".td-pagehead-row .td-nav-title")).toContainText("Inbox");
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveAccessibleName("Inbox");
    await expect(h1).toHaveClass(/td-sr-only/);
    expect(await drawnText(inbox, "Inbox"), '"Inbox" drawn in the content').toBe(0);
    // "Mark all read" (or "All read") and the + in one line at the row's end, the first Item right under them
    const read = inbox.getByText(/^(Mark all|All) read$/);
    const add = inbox.getByRole("button", { name: "Add Item at the top of Inbox" });
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.locator("html")).toHaveAttribute("data-device", width === 390 ? "phone" : "desktop");
      const [head, words, plus, row] = await Promise.all([header(page), read, add, inbox.locator(".td-list-row").first()].map(async (l) => (await l.boundingBox())!));
      expect(Math.abs(words!.y + words!.height / 2 - (plus!.y + plus!.height / 2)), `${width}px: the words and the + on one line`).toBeLessThanOrEqual(1);
      expect(plus!.x, `${width}px: the + ends the row`).toBeGreaterThan(words!.x + words!.width);
      expect(row!.y, `${width}px: the first Item under the controls`).toBeGreaterThanOrEqual(plus!.y + plus!.height);
      expect(row!.y - (head!.y + head!.height), `${width}px: room between the header and the first Item`).toBeLessThan(60);
    }
  });

  test(`${scope}: Projects, Project groups, Import and the Operator console show their name once and keep an h1`, async ({ page }) => {
    await useScope(page, scope);
    // [path, page name, what the content starts with: its table, or the line about the page (hidden in Minimal) and its cards]
    const cases: Array<[string, string, string]> = [
      ["/projects", "Projects", ".td-table-card"],
      ["/groups", "Project groups", ".td-table-card"],
      ["/import", "Import", ".td-settings-crumb:visible, .td-settings-group"],
      ["/admin", "Operator console", ".td-settings-crumb:visible, .td-settings-group"],
    ];
    for (const [path, name, top] of cases) {
      await page.goto(path);
      const first = page.locator(top).first();
      await expect(first).toBeVisible();
      await expect(header(page).locator(".td-pagehead-row .td-nav-title"), path).toContainText(name);
      // One h1 on the page, with the page's name, for assistive tech only
      const h1 = page.getByRole("heading", { level: 1 });
      await expect(h1, path).toHaveCount(1);
      await expect(h1, path).toHaveAccessibleName(name);
      await expect(h1, path).toHaveClass(/td-sr-only/);
      expect(await drawnText(page.locator("main"), name), `${path}: "${name}" drawn in the content`).toBe(0);
      // The content starts under the page header, no empty heading's room above it
      const head = (await header(page).boundingBox())!;
      const box = (await first.boundingBox())!;
      expect(box.y - (head.y + head.height), `${path}: room between the header and the content`).toBeLessThan(40);
    }
  });
}

test("the frame stays on screen while the Settings code loads", async ({ page }) => {
  // Hold the Settings chunk back (the idle warm-up too, so it is still on its way when the menu is used)
  await page.route("**/SettingsScreen*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await page.goto("/inbox");
  await expect(header(page)).toBeVisible();
  await expect(page.locator(".td-app")).toBeVisible();
  // Every animation frame from here: whether the frame and the page header are drawn
  await page.evaluate(() => {
    const w = window as unknown as { frames: Array<[boolean, boolean]>; framesOn: boolean };
    const drawn = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none";
    };
    w.frames = [];
    w.framesOn = true;
    const tick = () => {
      w.frames.push([drawn(".td-app"), drawn(".td-pagehead")]);
      if (w.framesOn) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.locator(".td-nav-avatarbtn").first().click();
  await page.getByRole("menu", { name: "Account" }).getByRole("menuitem", { name: /^Settings/ }).click();
  await expect(content(page).getByRole("heading", { level: 1 })).toBeVisible({ timeout: 10_000 });
  const frames = await page.evaluate(() => {
    const w = window as unknown as { frames: Array<[boolean, boolean]>; framesOn: boolean };
    w.framesOn = false;
    return w.frames;
  });
  // The wait was long enough to be seen (about 800 ms of frames), and none of them lost the frame or the header
  expect(frames.length).toBeGreaterThan(20);
  expect(frames.filter(([app, head]) => !app || !head).length, `${frames.length} frames`).toBe(0);
  await expect(header(page).locator(".td-pagehead-row .td-nav-title")).toContainText("Settings");
});

test.describe("on a touch screen", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  for (const scope of ["rounded-light", "minimal-dark"] as const) {
    test(`${scope}: the Inbox's + is a 44px target on the line of "Mark all read", clear of the rows`, async ({ page }) => {
      await useScope(page, scope);
      await page.goto("/inbox");
      const inbox = page.locator(".td-inbox");
      const add = inbox.getByRole("button", { name: "Add Item at the top of Inbox" });
      await expect(add).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-touch", "true");
      const [words, plus, glyph, row] = await Promise.all([inbox.getByText(/^(Mark all|All) read$/), add, add.locator("svg"), inbox.locator(".td-list-row").first()].map(async (l) => (await l.boundingBox())!));
      expect([plus!.width, plus!.height]).toEqual([44, 44]);
      expect(Math.abs(words!.y + words!.height / 2 - (glyph!.y + glyph!.height / 2)), "the words and the glyph on one line").toBeLessThanOrEqual(1);
      expect(plus!.y + plus!.height, "the target ends above the first Item").toBeLessThanOrEqual(row!.y);
      // The page doesn't scroll sideways for the part of the target past the rows' edge
      expect(await inbox.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    });
  }
});
