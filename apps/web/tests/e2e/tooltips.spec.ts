import { expect, test } from "@playwright/test";

import { checkA11y, freshProject, SCOPES, signIn, useScope } from "./helpers";

for (const scope of SCOPES) test(`styled connection and unclipped picker hints in ${scope}`, async ({ page, context }) => {
  await useScope(page, scope);
  await signIn(page);
  const f = await freshProject(page, "Picker hints");
  try {
    if (scope === "minimal-light") await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/p/${f.projectId}?v=list`);
    await page.getByRole("button", { name: "List actions for To-do" }).click();
    await page.getByRole("menuitem", { name: "Icon", exact: true }).click();
    await page.getByRole("button", { name: "More icons", exact: true }).click();
    const tiles = page.locator(".td-icon-picker-body .td-icon-picker-option");
    const last = tiles.last();
    await last.scrollIntoViewIfNeeded();
    await last.hover();
    const name = await last.getAttribute("aria-label");
    const hint = page.locator(".td-tooltip-popup").filter({ hasText: name! });
    await expect(hint).toBeVisible();
    await expect(last).not.toHaveAttribute("title");
    expect(await hint.evaluate((element) => !!element.closest(".td-icon-picker-body"))).toBe(false);
    const body = await page.locator(".td-icon-picker-body").boundingBox();
    const box = await hint.boundingBox();
    expect(box!.y + box!.height > body!.y + body!.height || box!.x < body!.x || box!.x + box!.width > body!.x + body!.width).toBe(true);
    await page.screenshot({ path: `.tmp/tooltips/${scope}-scroll-edge.png` });
    // Keyboard navigation still reaches the last tile, and choosing it keeps the original handler.
    await tiles.first().focus();
    await page.keyboard.press("End");
    await expect(last).toBeFocused();
    await expect(hint).toBeVisible();
    // The icon change must reach the server before going offline, or the pill counts it as a saved edit.
    const saved = page.waitForResponse((r) => r.url().includes("/api/lists/") && r.request().method() === "PATCH");
    await page.keyboard.press("Enter");
    await saved;
    await expect(page.locator(".td-icon-picker")).toHaveCount(0);
    await expect(hint).toHaveCount(0);
    await context.setOffline(true);
    const pill = page.getByRole("button", { name: "Offline: You're offline", exact: true });
    await expect(pill).toBeVisible();
    await expect(pill).not.toHaveAttribute("title");
    await pill.hover();
    await expect.poll(() => pill.evaluate((el) => getComputedStyle(el, "::after").opacity)).toBe("1");
    expect(await pill.evaluate((el) => getComputedStyle(el, "::after").content)).toBe('"You\'re offline" / ""');
    await pill.click();
    await expect(pill).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => pill.evaluate((el) => getComputedStyle(el, "::after").opacity)).toBe("0");
    await page.keyboard.press("Escape");
    await context.setOffline(false);
    // Minimal shows no project icons (sidebar, Project settings, the New Project dialog); Rounded's dialog has the picker.
    await page.goto("/projects");
    await page.getByRole("main").getByRole("button", { name: "New Project", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New Project" });
    if (scope.startsWith("minimal")) {
      await expect(dialog.getByRole("textbox", { name: "Project name" })).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Change icon and color" })).toHaveCount(0);
    } else {
      await dialog.getByRole("button", { name: "Change icon and color" }).click();
      const swatch = page.getByRole("group", { name: "Icon color" }).getByRole("button", { name: "Blue", exact: true });
      await page.mouse.move(1, 1);
      await swatch.hover();
      const modalHint = page.locator(".td-tooltip-popup").filter({ hasText: "Blue" });
      await expect(modalHint).toBeVisible();
      expect(await modalHint.evaluate((el) => !!el.closest('.td-dialog'))).toBe(true);
      expect(await modalHint.evaluate((el) => !!el.parentElement?.closest('[aria-hidden="true"], [inert]'))).toBe(false);
    }
    await checkA11y(page, `${scope} picker hints`);
    await page.screenshot({ path: `.tmp/tooltips/${scope}-dialog.png` });
  } finally { await context.setOffline(false); await f.cleanup(); }
});

// A pointer left resting on a control (an hour away from the tab) pinned its hint. Every hint now
// times out after TIP_LINGER_MS (6 s) and stays down until the pointer leaves and comes back, or focus moves on.
test("hints time out while the pointer rests and come back on the next visit", async ({ page }) => {
  test.slow();
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await freshProject(page, "Hint timeout");
  try {
    await page.goto(`/p/${f.projectId}?v=list`);
    // The Project's buttons are on the title row
    await expect(page.getByRole("group", { name: "Project", exact: true })).toBeVisible();
    // An icon-only control whose hint no menu of its own holds off.
    const toggle = page.getByRole("button", { name: "Add Item at the top of To-do" });
    await expect(toggle).toBeVisible();
    const tip = () => toggle.evaluate((el) => getComputedStyle(el, "::after").opacity);
    await page.mouse.move(1, 300);
    await toggle.hover();
    await expect.poll(tip).toBe("1");
    await page.waitForTimeout(3000);
    expect(await tip()).toBe("1");
    await expect.poll(tip, { timeout: 6000 }).toBe("0");
    await expect(toggle).toHaveAttribute("data-tip-spent", "");
    // Moving within the control leaves it down; leaving and coming back shows it again.
    const box = (await toggle.boundingBox())!;
    await page.mouse.move(box.x + 2, box.y + 2);
    await page.waitForTimeout(800);
    expect(await tip()).toBe("0");
    await page.mouse.move(1, 300);
    await expect(toggle).not.toHaveAttribute("data-tip-spent");
    await toggle.hover();
    await expect.poll(tip).toBe("1");
    // Escape puts a showing hint away at once (WCAG 1.4.13 "dismissible"); the next visit shows it again.
    await page.keyboard.press("Escape");
    await expect.poll(tip).toBe("0");
    await page.mouse.move(1, 300);
    await toggle.hover();
    await expect.poll(tip).toBe("1");
    // Keyboard focus: Tab onto the control shows the hint, which times out too and returns when focus comes back.
    await page.mouse.move(1, 300);
    await toggle.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(toggle).toBeFocused();
    await expect.poll(tip).toBe("1");
    await expect.poll(tip, { timeout: 9000 }).toBe("0");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect.poll(tip).toBe("1");

    // The floating hint (Base UI portal, the icon picker's tiles) times out the same way.
    await page.getByRole("button", { name: "List actions for To-do" }).click();
    await page.getByRole("menuitem", { name: "Icon", exact: true }).click();
    const tile = page.locator(".td-icon-picker-option").first();
    await page.mouse.move(1, 300);
    await tile.hover();
    const name = await tile.getAttribute("aria-label");
    const hint = page.locator(".td-tooltip-popup").filter({ hasText: name! });
    await expect(hint).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(hint).toBeVisible();
    await expect(hint).toBeHidden({ timeout: 6000 });
    const tileBox = (await tile.boundingBox())!;
    await page.mouse.move(tileBox.x + 3, tileBox.y + 3);
    await page.waitForTimeout(800);
    await expect(hint).toBeHidden();
    await page.locator(".td-icon-picker-option").nth(1).hover();
    await tile.hover();
    await expect(hint).toBeVisible();
  } finally { await f.cleanup(); }
});

// On /groups, the Projects row's + hint (below the button, over the next row) was painted
// under the selected Project groups row. A sidebar row's ⋯ or + hint must sit above its neighbours, selected or not.
for (const scope of ["rounded-dark", "minimal-light"] as const) test(`sidebar row hints stay above the next row in ${scope}`, async ({ page }) => {
  await useScope(page, scope);
  await signIn(page);
  await page.goto("/groups");
  const nav = page.locator(".td-sidebar-nav");
  const groupsRow = nav.locator(".td-sidebar-row", { hasText: "Project groups" });
  await expect(groupsRow).toHaveAttribute("aria-current", "true");
  const add = nav.locator(".td-sidebar-rowwrap").first().locator(".td-sidebar-add");
  await nav.locator(".td-sidebar-rowwrap").first().hover();
  await add.hover();
  await expect.poll(() => add.evaluate((el) => getComputedStyle(el, "::after").opacity)).toBe("1");
  // The hint is a ::after with pointer-events: none, so hit-testing skips it; let it take hits for the probe, and
  // what the browser finds at a point inside the hint is then whatever is painted on top there.
  await page.addStyleTag({ content: ".td-sidebar-add::after { pointer-events: auto !important; }" });
  const hit = await add.evaluate((el) => {
    const button = el.getBoundingClientRect();
    const tip = getComputedStyle(el, "::after");
    const width = parseFloat(tip.width);
    const height = parseFloat(tip.height);
    // bottom-end: the hint's right edge is the button's, its top 6px below it
    const x = button.right - width / 2;
    const y = button.bottom + 6 + height / 2;
    const under = document.elementFromPoint(x, y);
    return { inTip: under === el, overNextRow: !!document.elementsFromPoint(x, y).find((e) => e.closest(".td-sidebar-rowwrap") && e.closest(".td-sidebar-rowwrap") !== el.closest(".td-sidebar-rowwrap")) };
  });
  await page.screenshot({ path: `.tmp/tooltips/${scope}-sidebar-add-hint.png` });
  expect(hit.overNextRow, "the hint reaches over the next row").toBe(true);
  expect(hit.inTip, "the hint is on top").toBe(true);
});

// On a phone-width window, focus left on one page header control (its hint shown by focus)
// and the pointer resting on the next one showed both hints, overlapping. One hint at a time: the pointer's wins.
test("only the hovered control's hint shows while another holds focus", async ({ page }) => {
  await useScope(page, "rounded-light");
  await page.setViewportSize({ width: 531, height: 741 });
  await signIn(page);
  const f = await freshProject(page, "One hint");
  try {
    await page.goto(`/p/${f.projectId}?v=list`);
    const bar = page.locator("header.td-pagehead");
    const account = bar.getByRole("button", { name: /^Account/ });
    const toggle = bar.getByRole("button", { name: "Show sidebar", exact: true });
    const tip = (el: typeof toggle) => () => el.evaluate((e) => getComputedStyle(e, "::after").opacity);
    await page.mouse.move(1, 400);
    // Keyboard focus on Account shows its hint.
    await toggle.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(account).toBeFocused();
    await expect.poll(tip(account)).toBe("1");
    // The pointer on Show sidebar: its hint shows, Account's goes down while focus stays.
    await toggle.hover();
    await expect.poll(tip(toggle)).toBe("1");
    await expect.poll(tip(account)).toBe("0");
    await expect(account).toBeFocused();
    await page.screenshot({ path: ".tmp/tooltips/one-hint-at-a-time.png", clip: { x: 0, y: 0, width: 531, height: 140 } });
    // The pointer leaving the bar brings the focused control's hint back.
    await page.mouse.move(1, 400);
    await expect.poll(tip(account)).toBe("1");
  } finally { await f.cleanup(); }
});
