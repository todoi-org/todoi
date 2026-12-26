import { expect, test, type Page } from "@playwright/test";

import { seedProjectId, signIn, useScope } from "./helpers";

// Below the desktop class the sidebar is a sheet: modal (WAI-ARIA modal dialog pattern) and full height on phones and
// tablets alike. Focus stays inside, Escape, the scrim or its × close it, focus returns to the toggle, and the page
// behind is inert. Its first row is the sidebar's top (Create, the account button, × in the toggle's place), then search.
const sheet = (page: Page) => page.getByRole("dialog", { name: "Sidebar" });

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("a downward swipe on the grab bar dismisses a Menu and a Select", async ({ page }) => {
    await signIn(page);
    await page.goto("/settings");
    const cdp = await page.context().newCDPSession(page);
    const swipe = async () => {
      const handle = page.locator('.td-popover[data-sheet="true"] > .td-sheet-handle');
      await expect(handle).toBeVisible();
      await handle.evaluate((el) => Promise.all((el.parentElement?.getAnimations() ?? []).map((animation) => animation.finished)));
      const bounds = (await handle.boundingBox())!;
      const x = Math.round(bounds.x + bounds.width / 2);
      const y = Math.round(bounds.y + bounds.height / 2);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 100 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect(handle).toBeHidden();
    };
    await page.getByRole("button", { name: "Create", exact: true }).tap();
    await swipe();
    await page.getByRole("combobox", { name: "Date format", exact: true }).tap();
    await swipe();
  });

  test("the sidebar is a modal sheet for keyboard users", async ({ page }) => {
    await signIn(page);
    await page.goto("/projects");
    const toggle = page.getByRole("button", { name: "Show sidebar" });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toBeVisible();
    // The page behind takes no pointer input (Base UI covers it while the sheet is modal).
    const hit = await page.evaluate(() => document.elementFromPoint(20, 400)?.closest("main") != null);
    expect(hit).toBe(false);

    // Tabbing (both ways) never leaves the sheet.
    for (const key of [...Array(25).fill("Tab"), ...Array(10).fill("Shift+Tab")]) {
      await page.keyboard.press(key);
      // Base UI's focus guards bounce focus back in a moment later; settle before checking.
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-label="Sidebar"]')), { message: `focus after ${key}`, timeout: 1000 }).toBe(true);
    }

    // ↑↓ step between the Project and link rows here too, but only move focus: a pick would close the
    // sheet
    const rows = sheet(page).locator("button.td-sidebar-row");
    const url = page.url();
    await rows.nth(1).focus();
    await page.keyboard.press("ArrowDown");
    await expect(rows.nth(2)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(rows.nth(1)).toBeFocused();
    await expect(sheet(page)).toBeVisible();
    expect(page.url()).toBe(url);

    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test("touch: the scrim closes without reaching the page, rows navigate, project menus open", async ({ page }) => {
    await signIn(page);
    await page.goto("/projects");
    const url = page.url();
    await page.getByRole("button", { name: "Show sidebar" }).tap();
    await expect(sheet(page)).toBeVisible();

    // The page behind does not scroll or take the tap.
    const before = await page.evaluate(() => document.scrollingElement!.scrollTop);
    await page.mouse.wheel(0, 600);
    expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(before);
    await page.touchscreen.tap(40, 300);
    await expect(sheet(page)).toBeHidden();
    expect(page.url()).toBe(url);

    // Row menus are visible without hover, rows are comfortable targets, and long names stay inside.
    await page.getByRole("button", { name: "Show sidebar" }).tap();
    await expect.poll(() => sheet(page).evaluate((el) => el.getAnimations().length)).toBe(0);
    const more = sheet(page).getByRole("button", { name: /^Settings for / }).first();
    await expect(more).toBeVisible();
    expect(await more.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    // The project row that holds this ⋯ (the account's sidebar order may put a nav row first)
    const row = sheet(page).locator(".td-sidebar-rowwrap:has(.td-sidebar-more)").first();
    const rowBox = (await row.boundingBox())!;
    const moreBox = (await more.boundingBox())!;
    expect(rowBox.height).toBeGreaterThanOrEqual(44);
    expect(moreBox.y).toBeGreaterThanOrEqual(rowBox.y);
    expect(moreBox.y + moreBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height);
    const sheetBox = (await sheet(page).boundingBox())!;
    expect(moreBox.x + moreBox.width).toBeLessThanOrEqual(sheetBox.x + sheetBox.width);

    // A menu inside the sheet: Escape closes the menu first, the sheet second. (Rounded, the default
    // theme, always shows Sidebar icons, so the menu offers "Change icon".)
    await more.tap();
    await expect(page.getByRole("menuitem", { name: "Project settings" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Change icon" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Project settings" })).toBeHidden();
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();

    // Choosing a destination navigates and closes the sheet.
    await page.getByRole("button", { name: "Show sidebar" }).tap();
    await sheet(page).getByRole("button", { name: /^Inbox/ }).first().tap();
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(sheet(page)).toBeHidden();
  });

  for (const scope of ["rounded-light", "minimal-light"] as const) {
    test(`${scope}: a row's glyph, name, count and button share one line, and nothing runs under the button`, async ({ page }) => {
      // The Inbox row shows its count whatever other tests have read (in this page only)
      await page.route("**/api/items", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: ((await response.json()) as object[]).map((it) => ({ ...it, unread: true })) });
      });
      await useScope(page, scope);
      await signIn(page);
      await page.goto("/projects");
      await page.getByRole("button", { name: "Show sidebar" }).tap();
      await expect(sheet(page).locator(".td-sidebar-unread")).toBeVisible();
      await expect.poll(() => sheet(page).evaluate((el) => el.getAnimations().length)).toBe(0);
      const rows = await sheet(page).locator(".td-sidebar-rowwrap:has(.td-sidebar-more, .td-sidebar-add)").evaluateAll((els) =>
        els.map((row) => {
          const middle = (r: DOMRect) => (r.top + r.bottom) / 2;
          const box = (selector: string) => row.querySelector(selector)?.getBoundingClientRect();
          const name = document.createRange();
          name.selectNodeContents(row.querySelector(".td-sidebar-label")!);
          // One box per line: the parts sit on the first, and every line ends before the button
          const lines = [...name.getClientRects()];
          const count = box(".td-sidebar-unread");
          const button = box(".td-sidebar-more, .td-sidebar-add")!;
          return {
            name: row.querySelector(".td-sidebar-label")!.textContent,
            hasCount: !!count,
            offLine: Math.max(...[lines[0]!, box(".td-sidebar-iconwrap svg")!, ...(count ? [count] : [])].map((r) => Math.abs(middle(r) - middle(button)))),
            room: button.left - Math.max(...lines.map((r) => r.right), count?.right ?? 0),
          };
        }),
      );
      expect(rows.some((r) => r.hasCount)).toBe(true);
      for (const r of rows) {
        expect(r.offLine, `${r.name}: off the button's line`).toBeLessThanOrEqual(0.5);
        expect(r.room, `${r.name}: room before the button`).toBeGreaterThanOrEqual(4);
      }
    });
  }
});

test.describe("tablet", () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

  test("+ in the page header makes a new Item without opening the sheet", async ({ page }) => {
    await signIn(page);
    await page.goto(`/p/${await seedProjectId(page)}?v=list`);
    const header = page.locator("header.td-pagehead");
    await header.getByRole("button", { name: "Create", exact: true }).tap();
    await page.getByRole("menu", { name: "Create" }).getByRole("menuitem", { name: "New Item" }).tap();
    const newItem = page.getByRole("dialog", { name: "New Item" });
    await expect(newItem.getByRole("textbox", { name: "Item title" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(newItem).toBeHidden();
    await expect(sheet(page)).toBeHidden();
  });

  test("the sheet is modal and full height, with its own top rows", async ({ page }) => {
    await signIn(page);
    await page.goto("/projects");
    // Closed, the page header ends with +, the account button and the toggle
    const header = page.locator("header.td-pagehead");
    await expect(header.locator(".td-pagehead-edge .td-nav-avatarbtn")).toBeVisible();
    await header.getByRole("button", { name: "Show sidebar" }).tap();
    await expect(sheet(page)).toBeVisible();
    await expect.poll(() => sheet(page).evaluate((el) => el.getAnimations().length)).toBe(0);

    // Sheet and scrim cover the window from its top; the page behind takes no pointer input
    const box = await page.evaluate(() => [".td-sidebar-scrim", ".td-sidebar-sheet"].map((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return [r.top, Math.round(r.bottom)]; }));
    expect(box).toEqual([[0, 1180], [0, 1180]]);
    expect(await page.evaluate(() => document.elementFromPoint(20, 600)?.closest("main") != null)).toBe(false);
    // Its top: Create, the account button and × (Hide sidebar), then the search field
    const top = sheet(page).locator(".td-sidebar-top");
    await expect(top.getByRole("button", { name: "Create" })).toBeVisible();
    await expect(top.locator(".td-nav-avatarbtn")).toBeVisible();
    await expect(top.locator(".td-sidebar-close")).toHaveAccessibleName("Hide sidebar");
    await expect(top.getByRole("combobox", { name: "Search" })).toBeVisible();

    // The account menu opens above the sheet; its Escape closes the menu, not the sheet.
    await top.locator(".td-nav-avatarbtn").tap();
    const menu = page.getByRole("menu", { name: "Account" });
    await expect(menu).toBeVisible();
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(sheet(page)).toBeVisible();

    // × closes it, and it stays closed.
    await top.locator(".td-sidebar-close").tap();
    await expect(sheet(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "Show sidebar" })).toBeVisible();

    // The scrim closes it without the tap reaching the page.
    const url = page.url();
    await page.getByRole("button", { name: "Show sidebar" }).tap();
    await expect(sheet(page)).toBeVisible();
    await expect.poll(() => sheet(page).evaluate((el) => el.getAnimations().length)).toBe(0);
    const sheetBox = (await sheet(page).boundingBox())!;
    // The scrim is on the side away from the sheet
    await page.touchscreen.tap(sheetBox.x > 400 ? 40 : 780, 600);
    await expect(sheet(page)).toBeHidden();
    expect(page.url()).toBe(url);

    // Escape closes it and focus returns to the toggle; Tab stays in the sheet meanwhile.
    const toggle = page.getByRole("button", { name: "Show sidebar" });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toBeVisible();
    for (const key of [...Array(15).fill("Tab"), ...Array(5).fill("Shift+Tab")]) {
      await page.keyboard.press(key);
      await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-label="Sidebar"]')), { message: `focus after ${key}`, timeout: 1000 }).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
    await expect(toggle).toBeFocused();

    // Choosing a destination navigates and closes the sheet.
    await toggle.tap();
    await sheet(page).getByRole("button", { name: /^Inbox/ }).first().tap();
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(sheet(page)).toBeHidden();
  });
});

test("desktop keeps the docked sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page);
  await page.goto("/projects");
  const aside = page.getByRole("complementary", { name: "Sidebar" });
  await expect(page.getByRole("button", { name: /(Show|Hide) sidebar/ })).toBeVisible();
  if (await page.getByRole("button", { name: "Show sidebar" }).isVisible()) await page.getByRole("button", { name: "Show sidebar" }).click();
  await expect(aside).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Sidebar" })).toHaveCount(0);
  expect(await page.locator("main").evaluate((el) => !!el.closest('[aria-hidden="true"], [inert]'))).toBe(false);
  // Shown, the account button and the toggle are the sidebar's; the page header has none of its own
  await expect(aside.locator(".td-sidebar-top .td-nav-avatarbtn")).toBeVisible();
  await expect(page.locator(".td-pagehead-edge")).toHaveCount(0);

  // Hidden, the sidebar is inert (nothing in it takes focus) and the page header ends with the two
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  await expect(page.locator("aside.td-sidebar")).toHaveAttribute("inert", "");
  await expect(page.locator(".td-pagehead-edge .td-nav-avatarbtn")).toBeVisible();
  const toggle = page.locator(".td-pagehead-edge").getByRole("button", { name: "Show sidebar" });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.locator("aside.td-sidebar")).not.toHaveAttribute("inert");
  await expect(page.locator(".td-pagehead-edge")).toHaveCount(0);
});
