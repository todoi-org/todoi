// Suggest shortcuts (DESIGN.md › Shortcut suggestions): at desktop width the pill sits at
// the bottom centre of the content area, above the Toast, and keyboard focus on each surface shows that surface's keys —
// a List row, an Inbox row, a Projects and a Project groups row, the open Item, a navbar menu and panel, the search field.
// Narrower, or with the option off, there is no pill.
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { APPEARANCE_STORAGE_KEY, APPEARANCE_STORAGE_VERSION } from "../../src/client/design/core/themes";
import { freshProject, pinAppearance, signIn } from "./helpers";

const VIEWPORT = { width: 1052, height: 736 };
test.use({ viewport: VIEWPORT });

/** Rounded dark with Suggest shortcuts on (or off), kept on this page's reloads */
async function suggestShortcuts(page: Page, on = true) {
  await pinAppearance(page);
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem("e2e-suggest")) return;
      sessionStorage.setItem("e2e-suggest", "1");
      localStorage.setItem(key!, value!);
    },
    [APPEARANCE_STORAGE_KEY, JSON.stringify({ state: { theme: "rounded", mode: "dark", themePrefs: { rounded: { suggestShortcuts: on } } }, version: APPEARANCE_STORAGE_VERSION })],
  );
  await signIn(page);
}

const pill = (page: Page) => page.locator(".td-hint");

/** The pill's centre is on `x` (± 2px) and it sits `gap` px above `bottom()` (the window's edge by default), once
 * the pill and what it sits on have slid in. */
async function expectPlaced(page: Page, x: number, bottom = async () => VIEWPORT.height, gap = 16) {
  await expect(async () => {
    const box = (await pill(page).boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - x)).toBeLessThanOrEqual(2);
    expect(Math.round((await bottom()) - (box.y + box.height))).toBe(gap);
  }).toPass({ timeout: 3000 });
}
const contentCentre = async (page: Page) => {
  const box = (await page.locator("main#content").boundingBox())!;
  return box.x + box.width / 2;
};

test("a List row: the pill is centred on the content area, and sits above the Toast", async ({ page }) => {
  await suggestShortcuts(page);
  const f = await freshProject(page, "Hint centre");
  try {
    await f.item("Paint the hangar door");
    await f.item("Sweep the apron");
    await page.goto(`/p/${f.projectId}?v=list`);
    await expect(page.locator(".td-list-row", { hasText: "Paint the hangar door" })).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator(".td-list-row:focus")).toHaveCount(1);
    await expect(pill(page)).toHaveText(/↵\s*open.*E\s*rename.*D\s*done.*\?\s*all shortcuts/);
    await expectPlaced(page, await contentCentre(page));
    // Not over the right sidebar: wholly inside the content area
    const box = (await pill(page).boundingBox())!;
    const content = (await page.locator("main#content").boundingBox())!;
    expect(box.x + box.width).toBeLessThan(content.x + content.width);
    // An outcome with Undo comes up: the pill stays and sits 8px above it
    await page.keyboard.press("Shift+Backspace");
    const toast = page.locator(".td-toast");
    await expect(toast).toContainText("Archived");
    await expectPlaced(page, await contentCentre(page), async () => (await toast.boundingBox())!.y, 8);
    await expect(pill(page)).toBeVisible();
  } finally {
    await f.cleanup();
  }
});

test("the open Item: its keys, its typing keys, and centred on the window", async ({ page }) => {
  await suggestShortcuts(page);
  const f = await freshProject(page, "Hint overlay");
  try {
    await f.item("Check the rotor");
    await f.item("Order the paint");
    await page.goto(`/p/${f.projectId}?v=list`);
    await page.locator(".td-list-row").first().waitFor();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog").first();
    await expect(dialog).toBeVisible();
    await expect(pill(page)).toHaveText(/J\s*K\s*next \/ previous.*E\s*rename.*D\s*done.*esc\s*close/);
    await expectPlaced(page, VIEWPORT.width / 2);
    // Renaming: typing keeps the pill, with the keys that work in a field
    await page.keyboard.press("e");
    await expect(dialog.getByRole("textbox", { name: "Item title" })).toBeFocused();
    await expect(pill(page)).toHaveText(/save and close.*esc\s*cancel/);
    await page.keyboard.type(" now");
    await expect(pill(page)).toHaveText(/save and close/);
    await page.keyboard.press("Escape");
    await expect(pill(page)).toHaveText(/next \/ previous/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    // Back on the row: the row's keys
    await expect(pill(page)).toHaveText(/all shortcuts/);
  } finally {
    await f.cleanup();
  }
});

test("Inbox, Projects and Project groups rows show their own keys", async ({ page }) => {
  await suggestShortcuts(page);
  const id = nanoid();
  expect((await page.request.post("/api/items", { data: { id, title: `Hint inbox ${id.slice(0, 6)}` } })).status()).toBe(201);
  try {
    await page.goto("/inbox");
    const row = page.locator(".td-list-row", { hasText: `Hint inbox ${id.slice(0, 6)}` });
    await expect(row).toBeVisible();
    await row.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await expect(page.locator(".td-inbox .td-list-row:focus")).toHaveCount(1);
    await expect(pill(page)).toHaveText(/↵\s*open.*D\s*done.*R\s*read \/ unread.*M\s*move to a Project.*all shortcuts/);
    await expectPlaced(page, await contentCentre(page));
  } finally {
    expect([204, 404]).toContain((await page.request.delete(`/api/items/${id}`)).status());
  }

  await page.goto("/projects");
  const rows = page.locator("tbody .td-table-row");
  await expect(rows.first()).toBeVisible();
  await rows.first().focus();
  // Focused by script with no key pressed yet: a key first, as a person would
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await expect(pill(page)).toHaveText(/↑\s*↓\s*navigate.*↵\s*open.*all shortcuts/);
  await expect(pill(page)).not.toContainText("reorder");
  await page.keyboard.press("ArrowUp");
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press("j");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("k");
  await expect(rows.first()).toBeFocused();
  // A control inside the row has its own keys: no pill
  await page.keyboard.press("Tab");
  await expect(rows.first()).not.toBeFocused();
  await expect(pill(page)).toHaveCount(0);

  await page.goto("/groups");
  const groups = page.locator("tbody .td-table-row");
  await expect(groups.first()).toBeVisible();
  const movable = (await groups.count()) > 1;
  await groups.first().focus();
  await page.keyboard.press("End");
  await expect(groups.last()).toBeFocused();
  await expect(pill(page)).toHaveText(movable ? /navigate.*open.*alt\s*\+\s*↑\s*↓\s*reorder/ : /navigate.*open/);
});

test("navbar menus, panels and the search field show their keys", async ({ page }) => {
  await suggestShortcuts(page);
  const f = await freshProject(page, "Hint navbar");
  try {
    await page.goto(`/p/${f.projectId}?v=list`);
    await expect(page.locator(".td-list-section").first()).toBeVisible();
    // The Create menu (TopNavbar), opened from the keyboard
    const create = page.getByRole("button", { name: "Create" });
    await create.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Create" });
    await expect(menu).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(pill(page)).toHaveText(/↑\s*↓\s*navigate.*↵\s*pick.*esc\s*close/);
    await expectPlaced(page, await contentCentre(page));
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(pill(page)).toHaveCount(0);
    // The Sort panel (SubNavbar): Tab onto its options
    await page.keyboard.press("o");
    const sort = page.getByRole("dialog", { name: "Sort options" });
    await expect(sort).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(pill(page)).toHaveText(/tab\s*navigate.*space\s*pick.*esc\s*close/);
    await page.keyboard.press("Escape");
    await expect(sort).toBeHidden();
    // The search field: its keys while typing, too; on desktop the pill carries them, not the dropdown's footer
    await page.keyboard.press("/");
    const search = page.getByRole("combobox", { name: "Search" });
    await expect(search).toBeFocused();
    await expect(pill(page)).toHaveText(/↑\s*↓\s*navigate.*↵\s*open.*esc\s*close/);
    await page.keyboard.type("hint");
    await expect(pill(page)).toHaveText(/navigate/);
    await expect(page.locator(".td-search-dropdown-foot")).toHaveCount(0);
    await page.keyboard.press("Escape");
  } finally {
    await f.cleanup();
  }
});

test("Project views show a few consistent shortcuts and other pages rotate their suggestions", async ({ page }) => {
  await suggestShortcuts(page);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("e2e-page-hint")) localStorage.removeItem("td-hint-page");
    sessionStorage.setItem("e2e-page-hint", "1");
  });
  const f = await freshProject(page, "Hint page");
  try {
    await f.item("Polish the rotor blades");
    await page.goto(`/p/${f.projectId}?v=list`);
    const listKeys = /J\s*K\s*down \/ up.*↵\s*open.*D\s*done/;
    await expect(pill(page).locator(".td-hint-part")).toHaveCount(3);
    await expect(pill(page)).toHaveText(listKeys);
    await expectPlaced(page, await contentCentre(page));
    // A menu takes its place while it is open, and Escape out of it brings it back
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("menu", { name: "Create" })).toBeVisible();
    await expect(pill(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(pill(page)).toHaveText(listKeys);
    await page.goto(`/p/${f.projectId}?v=board`);
    await expect(pill(page).locator(".td-hint-part")).toHaveCount(3);
    await expect(pill(page)).toHaveText(/N\s*new Item.*move focus.*↵\s*open/);
    await page.goto(`/p/${f.projectId}?v=calendar`);
    await expect(pill(page).locator(".td-hint-part")).toHaveCount(3);
    await expect(pill(page)).toHaveText(/T\s*today.*W\s*M\s*Y\s*week, month, year.*N\s*new Item/);
    await page.goto(`/p/${f.projectId}?v=list`);
    await expect(pill(page)).toHaveText(listKeys);
    // A key used on the page: gone for this visit
    await page.keyboard.press("Shift+L");
    await expect(pill(page)).toHaveCount(0);
    // Pages outside a Project have theirs
    await page.goto("/inbox");
    await expect(pill(page)).toHaveText(/R\s*read \/ unread/);
    await page.goto("/projects");
    await expect(pill(page)).toHaveText(/↑\s*↓\s*move between rows/);
    // ↓ on the fresh page starts at the first row, whose own keys take over
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("tbody .td-table-row").first()).toBeFocused();
    await expect(pill(page)).toHaveText(/navigate.*open.*all shortcuts/);
    // Archive and Trash share the same page shortcuts. Switching tabs advances that page's suggestions.
    await page.goto("/archive");
    await expect(pill(page)).toContainText("command palette");
    await page.getByRole("button", { name: /^Trash(?: \d+)?$/ }).click();
    await expect(pill(page)).toContainText("back to your Project");
    await expect(pill(page)).not.toContainText("command palette");
  } finally {
    await f.cleanup();
  }
});

test("no pill below desktop width", async ({ page }) => {
  await suggestShortcuts(page);
  const f = await freshProject(page, "Hint narrow");
  try {
    await f.item("Wash the cockpit");
    await page.setViewportSize({ width: 900, height: 736 });
    await page.goto(`/p/${f.projectId}?v=list`);
    const row = page.locator(".td-list-row", { hasText: "Wash the cockpit" });
    await expect(row).toBeVisible();
    await row.focus();
    // K, not ↑: on the first Item ↑ goes on to the page header
    await page.keyboard.press("k");
    await expect(row).toBeFocused();
    await page.waitForTimeout(300);
    await expect(pill(page)).toHaveCount(0);
    // Back to desktop width: the focused row's keys come back on the next key
    await page.setViewportSize(VIEWPORT);
    await page.keyboard.press("k");
    await expect(pill(page)).toHaveText(/all shortcuts/);
  } finally {
    await f.cleanup();
  }
});

test("with Suggest shortcuts off there is no pill", async ({ page }) => {
  await suggestShortcuts(page, false);
  const f = await freshProject(page, "Hint off");
  try {
    await f.item("Fuel the jet");
    await page.goto(`/p/${f.projectId}?v=list`);
    await expect(page.locator(".td-list-row", { hasText: "Fuel the jet" })).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator(".td-list-row", { hasText: "Fuel the jet" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog").first()).toBeVisible();
    await page.waitForTimeout(300);
    await expect(pill(page)).toHaveCount(0);
  } finally {
    await f.cleanup();
  }
});
