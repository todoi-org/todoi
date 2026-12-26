// The connection pill reports only noticeable work: an edit that lands in a blink must not flash it; a slow
// one still shows it. Either way the page header's controls stay put: the pill takes its room from the spacer.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { APPEARANCE_STORAGE_KEY, APPEARANCE_STORAGE_VERSION } from "../../src/client/design/core/themes";
import { fontsLoaded, freshProject, signIn, type FreshProject } from "./helpers";

let own: FreshProject;
test.beforeEach(async ({ page }) => {
  await signIn(page);
  own = await freshProject(page, "Navbar stability");
});
test.afterEach(async () => own.cleanup());

/**
 * Every frame: where each control of the page header sits (the title row's parts but the spacer and the status slot,
 * the Project's own buttons on that row one by one, and the views row's parts) and the pill's text, recorded on change
 */
async function watchBar(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { bar: { layouts: string[]; pills: string[] } };
    const layout = () => [...document.querySelectorAll(".td-pagehead-row > :not(.td-nav-spacer, .td-nav-status), .td-pagehead-actions .td-subnav-project > *, .td-pagehead .td-subnav > *")].map((el) => { const r = el.getBoundingClientRect(); return `${Math.round(r.left)}+${Math.round(r.width)}`; }).join(" ");
    const pill = () => document.querySelector(".td-pagehead .td-connection")?.textContent ?? "";
    w.bar = { layouts: [layout()], pills: [pill()] };
    const tick = () => {
      const l = layout(), p = pill();
      if (l !== w.bar.layouts.at(-1)) w.bar.layouts.push(l);
      if (p !== w.bar.pills.at(-1)) w.bar.pills.push(p);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return () => page.evaluate(() => (window as unknown as { bar: { layouts: string[]; pills: string[] } }).bar);
}

async function addItem(page: Page, title: string) {
  await page.goto(`/p/${own.projectId}?v=list`);
  await page.getByRole("button", { name: "Add Item", exact: true }).first().click();
  const input = page.getByRole("textbox", { name: /^New Item in / });
  await input.fill(title);
  const bar = await watchBar(page);
  await input.press("Enter");
  return bar;
}

test("adding an item in List view neither flashes the pill nor moves the page header", async ({ page }) => {
  const bar = await addItem(page, "Lands in a blink");
  await expect.poll(async () => (await page.request.get(`/api/items?projectId=${own.projectId}`)).json()).toContainEqual(expect.objectContaining({ title: "Lands in a blink" }));
  // Past the pill's delay and its "Saved" moment
  await page.waitForTimeout(2500);
  const watched = await bar();
  expect(watched).toEqual({ layouts: [expect.any(String)], pills: [""] });
  // The title, the Project's buttons (Members, Share) and the views row's two groups were measured
  expect(watched.layouts[0]!.split(" ").length).toBeGreaterThanOrEqual(6);
});

test("a slow save shows the pill without moving the page header", async ({ page }) => {
  await page.route("**/api/items", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const bar = await addItem(page, "Slow to land");
  const pill = page.locator(".td-pagehead .td-connection");
  await expect(pill).toContainText("Saving");
  await expect(pill).toContainText("Saved");
  await expect(pill).toHaveCount(0);
  const { layouts, pills } = await bar();
  expect(pills).toEqual(["", "Saving 1…", "Saved", ""]);
  expect(layouts).toHaveLength(1);
  expect(layouts[0]!.split(" ").length).toBeGreaterThanOrEqual(6);
});

/** Rounded dark before the app boots, the sidebar docked on `dock` (the Appearance store's own key; pinned by signIn) */
async function rounded(page: Page, dock: "left" | "right" = "right") {
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    [APPEARANCE_STORAGE_KEY, JSON.stringify({ state: { theme: "rounded", mode: "dark", themePrefs: { rounded: { sidebarLeft: dock === "left" } } }, version: APPEARANCE_STORAGE_VERSION })],
  );
}
const leftTop = (box: { x: number; y: number } | null) => [Math.round((box?.x ?? NaN) * 10) / 10, Math.round((box?.y ?? NaN) * 10) / 10];

// Rounded: the account button and the sidebar toggle stand in the page header where they stand at the top of the
// sidebar, so hiding or showing the sidebar moves neither (DESIGN.md › Responsive), docked on either side.
for (const dock of ["right", "left"] as const) {
  test(`Rounded, docked ${dock}: hiding and showing the sidebar moves neither the toggle nor the account button`, async ({ page }) => {
    await rounded(page, dock);
    await page.goto(`/p/${own.projectId}?v=list`);
    const aside = page.locator("aside.td-sidebar");
    await expect(page.locator(".td-app")).toHaveAttribute("data-sidebar-side", dock);
    await expect(aside).toHaveAttribute("data-hidden", "false");
    const inSidebar = { toggle: aside.locator(".td-sidebar-top .td-nav-sbtoggle"), account: aside.locator(".td-sidebar-top .td-nav-avatarbtn") };
    const inHeader = { toggle: page.locator(".td-pagehead .td-nav-sbtoggle"), account: page.locator(".td-pagehead .td-nav-avatarbtn") };
    await fontsLoaded(page);
    // Where the pair stands once the sidebar has settled
    let shown: Record<"toggle" | "account", number[]> = { toggle: [], account: [] };
    await expect.poll(async () => {
      const now = { toggle: leftTop(await inSidebar.toggle.boundingBox()), account: leftTop(await inSidebar.account.boundingBox()) };
      const same = JSON.stringify(now) === JSON.stringify(shown);
      shown = now;
      return same;
    }).toBe(true);
    const near = async (where: typeof inHeader) => {
      const at = { toggle: leftTop(await where.toggle.boundingBox()), account: leftTop(await where.account.boundingBox()) };
      return (["toggle", "account"] as const).every((k) => at[k].every((v, i) => Math.abs(v - shown[k][i]!) <= 1)) || JSON.stringify({ at, shown });
    };
    await inSidebar.toggle.click();
    await expect(aside).toHaveAttribute("data-hidden", "true");
    await expect.poll(() => near(inHeader)).toBe(true);
    await inHeader.toggle.click();
    await expect(aside).toHaveAttribute("data-hidden", "false");
    await expect(inHeader.toggle).toHaveCount(0);
    await expect.poll(() => near(inSidebar)).toBe(true);
  });
}

// A Rounded phone: the page's title starts on the content's gutter, where the first view tab's glyph and the first List
// row (its check) start.
test.describe("Rounded phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("the title, the first view tab and the List rows share one left edge", async ({ page }) => {
    await rounded(page);
    await own.item("First row");
    await page.goto(`/p/${own.projectId}?v=list`);
    await expect(page.locator("html")).toHaveAttribute("data-device", "phone");
    await expect(page.locator(".td-list-row").first()).toBeVisible();
    await fontsLoaded(page);
    const left = async (el: Locator) => Math.round(((await el.boundingBox())?.x ?? NaN) * 10) / 10;
    const tab = page.getByRole("toolbar", { name: "Project views and actions" }).getByRole("button", { name: "List", exact: true });
    const edges = async () => ({ title: await left(page.locator(".td-pagehead .td-nav-title-text")), tab: await left(tab.locator("svg")), row: await left(page.locator(".td-list-row .td-list-row-check").first()) });
    await expect.poll(async () => { const e = await edges(); return Math.max(Math.abs(e.title - e.tab), Math.abs(e.title - e.row)) <= 0.5 || JSON.stringify(e); }).toBe(true);
  });
});

// Rounded on a desktop: the Board's first List and the Calendar (its header and its grid) start where the page
// header's hairline starts, on the header's 20px gutter.
test.describe("Rounded desktop", () => {
  test("the first Board List and the Calendar grid start on the header hairline's edge", async ({ page }) => {
    await rounded(page);
    await own.item("First card");
    const left = async (el: Locator) => Math.round(((await el.boundingBox())?.x ?? NaN) * 10) / 10;
    const hairline = page.locator(".td-pagehead .td-subnav");
    const header = page.locator(".td-pagehead");
    const onGutter = async (el: Locator) => {
      const e = { header: await left(header), hairline: await left(hairline), el: await left(el) };
      return (Math.abs(e.hairline - e.header - 20) <= 0.5 && Math.abs(e.el - e.hairline) <= 0.5) || JSON.stringify(e);
    };
    await page.goto(`/p/${own.projectId}?v=board`);
    const column = page.locator(".td-board .td-list-column").first();
    await expect(column).toBeVisible();
    await fontsLoaded(page);
    await expect.poll(() => onGutter(column)).toBe(true);
    await page.goto(`/p/${own.projectId}?v=calendar`);
    const grid = page.locator(".td-calendar-view-grid");
    await expect(grid).toBeVisible();
    await fontsLoaded(page);
    await expect.poll(() => onGutter(grid)).toBe(true);
    await expect.poll(() => onGutter(page.locator(".td-calendar-header-title"))).toBe(true);
  });
});
