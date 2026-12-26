// + Create in the page header while the sidebar is hidden or a sheet: on a phone, a tablet and a
// desktop, in both themes, docked on either side. It stands evenly beside the account button and the sidebar toggle,
// its whole menu opens in the window, a finger lands on it, and none of the row's buttons overlap or leave the window.
// Offline, a phone's row still names the page; the keyboard walks the row as it is seen; a viewer is offered no New List.
import { expect, test, type Page } from "@playwright/test";

import { APPEARANCE_STORAGE_KEY, APPEARANCE_STORAGE_VERSION } from "../../src/client/design/core/themes";
import { fontsLoaded, freshProject, signIn, trackAccounts, type FreshProject } from "./helpers";

const accounts = trackAccounts(test);

let own: FreshProject;
test.beforeEach(async ({ page }) => {
  await signIn(page);
  own = await freshProject(page, "Helicopter sales for the spring");
});
test.afterEach(async () => own.cleanup());

const header = (page: Page) => page.locator("header.td-pagehead");
const create = (page: Page) => header(page).getByRole("button", { name: "Create", exact: true });

async function openIn(page: Page, theme: "minimal" | "rounded", side: "left" | "right", path = `/p/${own.projectId}?v=list`) {
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    [APPEARANCE_STORAGE_KEY, JSON.stringify({ state: { theme, mode: theme === "minimal" ? "dark" : "light", themePrefs: { [theme]: { sidebarLeft: side === "left" } } }, version: APPEARANCE_STORAGE_VERSION })],
  );
  await page.goto(path);
  await expect(page.locator(".td-app")).toHaveAttribute("data-sidebar-side", side);
  const hide = page.locator("aside.td-sidebar").getByRole("button", { name: "Hide sidebar" });
  if ((page.viewportSize()?.width ?? 0) >= 1024) await hide.click();
  await expect(create(page)).toBeVisible();
  await fontsLoaded(page);
  // The sidebar slides shut: measure once nothing moves
  await expect.poll(() => page.locator(".td-app").evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition).length)).toBe(0);
}

/** The title row's shown buttons, left to right: their boxes and the middle of the glyph (or avatar) each one draws */
const row = (page: Page) =>
  header(page).locator(".td-pagehead-row").evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>("button")]
      .filter((b) => b.getClientRects().length > 0)
      .map((b) => {
        const box = b.getBoundingClientRect();
        const glyph = (b.querySelector("svg, .td-avatar") ?? b).getBoundingClientRect();
        // The plus sign's lines fill the middle 16 of its 24 units, the other glyphs about their whole box
        const inset = b.matches(".td-nav-plus") ? glyph.width / 6 : 0;
        const ink = { left: glyph.left + inset, right: glyph.right - inset, top: glyph.top, width: glyph.width - 2 * inset, height: glyph.height };
        return { name: (b.getAttribute("aria-label") ?? b.textContent ?? "").replace(/^Account.*/, "Account"), left: box.left, right: box.right, inkLeft: ink.left, inkRight: ink.right, x: ink.left + ink.width / 2, y: ink.top + ink.height / 2 };
      })
      .sort((a, b) => a.left - b.left),
  );

const DEVICES = [
  { name: "phone 360", viewport: { width: 360, height: 740 }, touch: true },
  { name: "phone 390", viewport: { width: 390, height: 844 }, touch: true },
  { name: "tablet 768", viewport: { width: 768, height: 1024 }, touch: true },
  { name: "tablet-wide window 885", viewport: { width: 885, height: 899 }, touch: false },
  { name: "desktop 1280", viewport: { width: 1280, height: 800 }, touch: false },
] as const;

for (const { name, viewport, touch } of DEVICES) {
  test.describe(name, () => {
    test.use({ viewport, isMobile: touch, hasTouch: touch });
    for (const theme of ["minimal", "rounded"] as const) {
      for (const side of ["right", "left"] as const) {
        test(`${theme}, sidebar ${side}: + is evenly placed and opens its menu`, async ({ page }) => {
          await openIn(page, theme, side);
          const outward = ["Create", "Account", "Show sidebar"];
          // The three, together at the row's sidebar end, on one line
          let shown = await row(page);
          await expect.poll(async () => {
            const before = JSON.stringify(shown);
            shown = await row(page);
            return JSON.stringify(shown) === before;
          }).toBe(true);
          const three = side === "right" ? shown.slice(-3) : shown.slice(0, 3);
          expect(three.map((b) => b.name)).toEqual(side === "right" ? outward : [...outward].reverse());
          for (const b of shown) expect(Math.abs(b.y - three[0]!.y), `${b.name} is on the row's line`).toBeLessThanOrEqual(1);
          // Even: the same distance from middle to middle either side of the account button
          expect(Math.abs(three[1]!.x - three[0]!.x - (three[2]!.x - three[1]!.x)), JSON.stringify(three.map((b) => [b.name, b.x]))).toBeLessThanOrEqual(2);
          // Nothing drawn overlaps, nothing leaves the window, and the page doesn't scroll sideways
          for (const [i, b] of shown.slice(1).entries()) expect(b.inkLeft - shown[i]!.inkRight, `${shown[i]!.name} → ${b.name}`).toBeGreaterThanOrEqual(6);
          expect(shown[0]!.inkLeft).toBeGreaterThanOrEqual(0);
          expect(shown.at(-1)!.inkRight).toBeLessThanOrEqual(viewport.width);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
          // Rounded: the hairline stands midway between its neighbours; a phone has none, and there, docked left, + keeps
          // off the name
          const sep = await header(page).locator(".td-pagehead-sep").boundingBox();
          const title = (await header(page).locator(".td-nav-title-text").boundingBox())!;
          const plus = side === "right" ? three[0]! : three[2]!;
          if (sep && theme === "rounded") {
            const [before, after] = side === "right" ? [sep.x - shown.at(-4)!.inkRight, plus.inkLeft - sep.x - 1] : [sep.x - plus.inkRight, title.x - sep.x - 1];
            expect(Math.abs(before - after), `hairline: ${before} before, ${after} after`).toBeLessThanOrEqual(1.5);
          } else if (!sep && side === "left") expect(title.x - plus.inkRight).toBeGreaterThanOrEqual(16);
          // The name keeps room to be read
          expect(title.width).toBeGreaterThanOrEqual(90);

          // Touch: at least 40px tall (44px, less what the views row under it takes) and 30px wide, and each of the three answers for its own middle
          if (touch) {
            const hits = await create(page).evaluate((el) => {
              const r = el.querySelector("svg")!.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
              return [[0, 0], [0, -19], [0, 19], [-14, 0], [14, 0]].map(([dx, dy]) => el.contains(document.elementFromPoint(x + dx!, y + dy!)));
            });
            expect(hits).toEqual([true, true, true, true, true]);
            for (const b of three) expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("button")?.getAttribute("aria-label") ?? "", [b.x, b.y])).toContain(b.name);
          }

          await (touch ? create(page).tap() : create(page).click());
          const menu = page.getByRole("menu", { name: "Create" });
          await expect(menu.getByRole("menuitem")).toHaveText(["New Item", "New List", "New Project", "New Project group"]);
          await expect.poll(() => menu.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
          const box = (await menu.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
          expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5);
          // New Item, into the open Project, with the sidebar still hidden
          await menu.getByRole("menuitem", { name: "New Item" }).click();
          const field = page.getByRole("dialog", { name: "New Item" }).getByRole("textbox", { name: "Item title" });
          await expect(field).toBeFocused();
          await field.fill("Added from the header");
          await field.press("Enter");
          await expect.poll(async () => ((await (await page.request.get(`/api/items?projectId=${own.projectId}`)).json()) as Array<{ title: string }>).map((it) => it.title)).toEqual(["Added from the header"]);
          await expect(page.getByRole("dialog", { name: "Sidebar" })).toHaveCount(0);
        });
      }
    }
    test("the Inbox has it too, without New List", async ({ page }) => {
      await openIn(page, "minimal", "right", "/inbox");
      await create(page).click();
      await expect(page.getByRole("menu", { name: "Create" }).getByRole("menuitem")).toHaveText(["New Item", "New Project", "New Project group"]);
    });
  });
}

// The sidebar docked left: the row starts with the toggle, the account button and +, and Tab and the arrows take them so
test("sidebar left: Tab and the arrow keys follow the row as it is seen", async ({ page }) => {
  await openIn(page, "rounded", "left");
  const names = ["Show sidebar", "Account", "Create"];
  const at = async (name: string) => await expect(header(page).locator("button:focus")).toHaveAttribute("aria-label", new RegExp(`^${name}`));
  await header(page).getByRole("button", { name: "Show sidebar" }).focus();
  for (const name of names.slice(1)) { await page.keyboard.press("Tab"); await at(name); }
  for (const name of ["Account", "Show sidebar"]) { await page.keyboard.press("ArrowLeft"); await at(name); }
  for (const name of names.slice(1)) { await page.keyboard.press("ArrowRight"); await at(name); }
  // An arrow only moves; Enter opens
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "Create" })).toBeVisible();
  await page.keyboard.press("Escape");
  await at("Create");
  // Shown again, the sidebar's own top row runs the same way
  await header(page).getByRole("button", { name: "Show sidebar" }).click();
  const top = page.locator("aside.td-sidebar .td-sidebar-toprow");
  await top.getByRole("button", { name: "Hide sidebar" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(top.locator(".td-nav-avatarbtn")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(top.getByRole("button", { name: "Create" })).toBeFocused();
});

test.describe("offline on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  for (const theme of ["minimal", "rounded"] as const) {
    test(`${theme}: a crossed-out cloud beside the row's buttons, and the page keeps its name`, async ({ page, context }) => {
      await openIn(page, theme, "right");
      await context.setOffline(true);
      const pill = header(page).locator(".td-connection");
      await expect(pill).toHaveAccessibleName(/^Offline/);
      await expect(pill.getByText("Offline")).toBeHidden();
      expect((await header(page).locator(".td-nav-title-text").boundingBox())!.width).toBeGreaterThanOrEqual(75);
      await pill.tap();
      await expect(page.getByRole("menu", { name: "Connection" })).toContainText("You're offline");
      await context.setOffline(false);
    });
  }
});

test("a viewer's + offers no New List", async ({ page, browser }) => {
  const context = await browser.newContext({ viewport: { width: 885, height: 899 } });
  try {
    const viewer = await context.newPage();
    const signedUp = await viewer.request.post("/api/auth/sign-up/email", { data: { name: "Vera Viewer", email: `viewer-${own.projectId}@example.test`, password: "header-create-viewer" } });
    expect(signedUp.ok()).toBeTruthy();
    const { user } = (await signedUp.json()) as { user: { id: string } };
    accounts.own(user.id);
    expect((await page.request.put(`/api/projects/${own.projectId}/members/${user.id}`, { data: { role: "viewer" } })).status()).toBe(200);
    await viewer.goto(`/${own.slug}`);
    await expect(header(viewer).locator(".td-nav-title")).toHaveText(own.name);
    await create(viewer).click();
    await expect(viewer.getByRole("menu", { name: "Create" }).getByRole("menuitem")).toHaveText(["New Item", "New Project", "New Project group"]);
  } finally {
    await context.close();
  }
});
