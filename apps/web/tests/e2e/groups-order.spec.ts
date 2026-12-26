// The Project groups page lists the groups in the sidebar's order and reorders it: a grip handle on each row drags
// (pointer events, so a finger drags it on a phone, where the sidebar has no drag and drop) and Alt+↑↓ moves the
// focused row. Both write the account's sidebar order, so the sidebar follows, and a sidebar move shows here. A Project's
// settings link here on its group, for its Item ID prefix.
// A fresh account per test: the order is saved to the account.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { trackAccounts } from "./helpers";

const accounts = trackAccounts(test);

const NAMES = ["Alpha", "Bravo", "Charlie"];

async function setUp(page: Page, baseURL: string | undefined) {
  const up = await page.request.post("/api/auth/sign-up/email", { data: { name: "Group order", email: `group-order-${nanoid(8).toLowerCase()}@example.test`, password: "group-order-test-password" }, headers: { origin: new URL(baseURL!).origin } });
  expect(up.ok(), await up.text()).toBeTruthy();
  for (const [i, name] of NAMES.entries()) {
    const groupId = nanoid();
    expect((await page.request.post("/api/groups", { data: { id: groupId, name, keyPrefix: `GO${i}` } })).status()).toBe(201);
    expect((await page.request.post("/api/projects", { data: { id: nanoid(), groupId, name: `${name} plan`, lists: [["To-do", "TODO"]] } })).ok()).toBeTruthy();
  }
  await page.goto("/groups");
  await expect(page.getByRole("row", { name: "Open Charlie" })).toBeVisible();
}

/** The test's groups, in the order the page shows them (the account starts with a group of its own) */
const tableOrder = async (page: Page) => (await page.locator(".td-table tbody .td-table-name").allTextContents()).filter((n) => NAMES.includes(n));
const sidebarOrder = async (page: Page) => (await page.locator(".td-sidebar-group .td-sidebar-label").allTextContents()).filter((n) => NAMES.includes(n));
const settingsOrder = async (list: Locator) => (await list.locator('.td-sbo-row[data-kind="group"] .td-sbo-name').allTextContents()).filter((n) => NAMES.includes(n));

/** Drag a row's handle until the pointer is `dy` px past the middle of `to`; `drop: false` leaves the button down */
async function dragHandle(page: Page, from: Locator, to: Locator, dy: number, drop = true) {
  const a = (await from.locator(".td-table-handle").boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  for (let s = 1; s <= 8; s++) await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + ((b.y + b.height / 2 + dy - a.y - a.height / 2) * s) / 8);
  await expect(page.locator(".td-table-line")).toBeVisible();
  if (drop) await page.mouse.up();
}

/** A finger on the handle at `x`, `y0`, moved to `y1` (Chromium's touch input) */
async function touch(page: Page, x: number, y0: number, y1: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y0, id: 1 }] });
  for (let s = 1; s <= 10; s++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y0 + ((y1 - y0) * s) / 10, id: 1 }] });
  return cdp;
}

test("Alt+↑↓ and the handle reorder the groups, and the sidebar follows both ways", async ({ page, baseURL }) => {
  await setUp(page, baseURL);
  expect(await tableOrder(page)).toEqual(["Alpha", "Bravo", "Charlie"]);
  expect(await sidebarOrder(page)).toEqual(["Alpha", "Bravo", "Charlie"]);

  // Keyboard: the focused row moves up, keeps the focus, and says where it landed
  const charlie = page.getByRole("row", { name: "Open Charlie" });
  await expect(charlie).toHaveAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
  await charlie.focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(() => tableOrder(page)).toEqual(["Alpha", "Charlie", "Bravo"]);
  await expect(charlie).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Charlie moved." })).toBeAttached();
  await expect.poll(() => sidebarOrder(page)).toEqual(["Alpha", "Charlie", "Bravo"]);

  // Handle: Alpha dragged below Bravo; the drag doesn't open a project
  const url = page.url();
  await dragHandle(page, page.getByRole("row", { name: "Open Alpha" }), page.getByRole("row", { name: "Open Bravo" }), 10);
  await expect.poll(() => tableOrder(page)).toEqual(["Charlie", "Bravo", "Alpha"]);
  await expect.poll(() => sidebarOrder(page)).toEqual(["Charlie", "Bravo", "Alpha"]);
  expect(page.url()).toBe(url);

  // Saved to the account: it holds after a reload
  await page.reload();
  await expect.poll(() => tableOrder(page)).toEqual(["Charlie", "Bravo", "Alpha"]);

  // Alt+↑↓ in the rename field moves the caret, not the row
  await page.getByRole("button", { name: "Rename Bravo" }).click();
  await page.getByRole("textbox", { name: "Rename Bravo" }).press("Alt+ArrowUp");
  await page.getByRole("textbox", { name: "Rename Bravo" }).press("Escape");
  expect(await tableOrder(page)).toEqual(["Charlie", "Bravo", "Alpha"]);

  // The sidebar's own Alt+↓ on a group header shows here too
  await page.locator(".td-sidebar-headbtn", { hasText: "Charlie" }).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => sidebarOrder(page)).toEqual(["Bravo", "Charlie", "Alpha"]);
  await expect.poll(() => tableOrder(page)).toEqual(["Bravo", "Charlie", "Alpha"]);
});

// The owner renames a group where its name is, with a pencil after it on the row's hover
test("a click on a group's name renames it inline, with the caret where it landed, and the hover shows a pencil", async ({ page, baseURL }) => {
  await setUp(page, baseURL);
  const row = page.getByRole("row", { name: "Open Bravo" });
  const pencil = row.getByRole("button", { name: "Rename Bravo" });
  const name = row.locator(".td-table-nametext");
  const field = row.getByRole("textbox", { name: "Rename Bravo" });
  // The pencil sits right after the name and shows with the row's hover
  await page.mouse.move(0, 0);
  await expect(pencil).toHaveCSS("opacity", "0");
  await row.hover();
  await expect(pencil).toHaveCSS("opacity", "1");
  const [n, p] = [(await name.boundingBox())!, (await pencil.boundingBox())!];
  expect(p.x - (n.x + n.width)).toBeGreaterThanOrEqual(0);
  expect(p.x - (n.x + n.width)).toBeLessThan(12);

  // A click on the name: a field, focused, the caret where the click landed (after "Br"), the page stays
  const url = page.url();
  const caretX = await name.evaluate((el) => {
    const r = document.createRange();
    r.setStart(el.firstChild!, 2);
    r.setEnd(el.firstChild!, 2);
    return r.getBoundingClientRect().x;
  });
  await page.mouse.click(caretX + 1, n.y + n.height / 2);
  await expect(field).toBeFocused();
  expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([2, 2]);
  expect(page.url()).toBe(url);
  // Escape cancels
  await page.keyboard.type("xx");
  await expect(field).toHaveValue("Brxxavo");
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(name).toHaveText("Bravo");
  // An emptied name reverts
  await name.click();
  await field.fill("  ");
  await page.keyboard.press("Enter");
  await expect(name).toHaveText("Bravo");
  // Enter saves, and it holds after a reload
  await name.click();
  await field.fill("Bravo renamed");
  await page.keyboard.press("Enter");
  const renamed = page.getByRole("row", { name: "Open Bravo renamed" });
  await expect(renamed.locator(".td-table-nametext")).toHaveText("Bravo renamed");
  expect(page.url()).toBe(url);
  await page.reload();
  await expect(renamed.locator(".td-table-nametext")).toHaveText("Bravo renamed");
  // The pencil selects the whole name; a blur saves
  await renamed.hover();
  await renamed.getByRole("button", { name: "Rename Bravo renamed" }).click();
  const again = renamed.getByRole("textbox", { name: "Rename Bravo renamed" });
  await expect(again).toBeFocused();
  expect(await again.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, "Bravo renamed".length]);
  await page.keyboard.type("Bravo");
  // A click elsewhere: the page's empty margin above the table
  await page.locator(".td-table-page").click({ position: { x: 5, y: 5 } });
  await expect(row.locator(".td-table-nametext")).toHaveText("Bravo");
  expect(page.url()).toBe(url);
});

test("Escape cancels a handle drag, and a row opens the first Project the sidebar shows in its group", async ({ page, baseURL }) => {
  await setUp(page, baseURL);
  await dragHandle(page, page.getByRole("row", { name: "Open Alpha" }), page.getByRole("row", { name: "Open Charlie" }), 10, false);
  await page.keyboard.press("Escape");
  await expect(page.locator(".td-table-line")).toHaveCount(0);
  await page.mouse.up();
  expect(await tableOrder(page)).toEqual(NAMES);

  // A second Project in Alpha, first in the sidebar's order for this account
  const groups = (await (await page.request.get("/api/groups")).json()) as Array<{ id: string; name: string; projects: Array<{ id: string }> }>;
  const alpha = groups.find((g) => g.name === "Alpha")!;
  expect((await page.request.post("/api/projects", { data: { id: nanoid(), groupId: alpha.id, name: "Alpha second", lists: [["To-do", "TODO"]] } })).ok()).toBeTruthy();
  const second = ((await (await page.request.get("/api/groups")).json()) as typeof groups).find((g) => g.id === alpha.id)!.projects.find((p) => p.id !== alpha.projects[0]!.id)!;
  await page.reload();
  const head = page.locator(".td-sidebar-group", { hasText: "Alpha" });
  await head.locator(".td-sidebar-rowwrap", { hasText: "Alpha second" }).getByRole("button").first().focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(head.locator(".td-sidebar-rowwrap").first()).toContainText("Alpha second");
  await page.getByRole("row", { name: "Open Alpha" }).click();
  await expect(page).toHaveURL(new RegExp(`/${(await (await page.request.get(`/api/projects/${second.id}`)).json()).slug}`));
});

// Project settings › Defaults shows the group's Item ID prefix: for the group's owner the link and the value beside it
// open this page on the group, its row brought into view and lit, its prefix focused so Enter edits it.
const zuluGroup = async (page: Page) => {
  // Enough groups above it that the group lands below the fold unless the page scrolls to it
  for (let i = 0; i < 14; i++) expect((await page.request.post("/api/groups", { data: { id: nanoid(), name: `Filler ${i}`, keyPrefix: `FL${i}` } })).status()).toBe(201);
  const groupId = nanoid(), projectId = nanoid();
  expect((await page.request.post("/api/groups", { data: { id: groupId, name: "Zulu", keyPrefix: "ZULU" } })).status()).toBe(201);
  expect((await page.request.post("/api/projects", { data: { id: projectId, groupId, name: "Zulu plan", lists: [["To-do", "TODO"]] } })).ok()).toBeTruthy();
  return { groupId, projectId };
};
const openZuluSettings = async (page: Page) => {
  await page.getByRole("complementary", { name: "Sidebar" }).getByRole("button", { name: "Settings for Zulu plan", exact: true }).click();
  await page.getByRole("menuitem", { name: "Project settings", exact: true }).click();
  const defaults = page.getByRole("dialog", { name: /Zulu plan/ }).getByRole("region", { name: "Defaults" });
  await expect(defaults).toBeAttached();
  return defaults;
};

test("the Item ID prefix in Project settings opens this page on its group, its prefix focused, again from this page", async ({ page, baseURL }) => {
  await setUp(page, baseURL);
  const { groupId } = await zuluGroup(page);
  await page.goto("/projects");
  const row = page.getByRole("row", { name: "Open Zulu" });
  const prefix = row.getByRole("button", { name: "Edit Item ID prefix ZULU for Zulu", exact: true });
  // Each wash flips the row's data-moved between b and a, so a second one restarts
  const landed = async (wash: "a" | "b") => {
    await expect(page).toHaveURL(/\/groups\?/);
    expect(new URL(page.url()).searchParams.get("group")).toBe(groupId);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(prefix).toBeFocused();
    await expect(prefix).toBeInViewport();
    await expect(row).toHaveAttribute("data-moved", wash);
  };

  // The value, from another page: a pointer target, with no tab stop of its own
  let defaults = await openZuluSettings(page);
  const value = defaults.getByText("ZULU-", { exact: true });
  expect(await value.evaluate((el) => [el.tabIndex, getComputedStyle(el).cursor])).toEqual([-1, "pointer"]);
  await value.click();
  await landed("b");
  await page.keyboard.press("Enter");
  await expect(row.getByRole("textbox", { name: "Item ID prefix for Zulu" })).toBeFocused();
  await page.keyboard.press("Escape");

  // The link, the row's one control, from this page: the same address, and it lands again (a fresh wash, the focus back)
  await page.locator(".td-table-page").evaluate((el) => el.scrollTo(0, 0));
  defaults = await openZuluSettings(page);
  await defaults.getByRole("button", { name: "Change the Item ID prefix set at group level" }).click();
  await landed("a");
  // It took this page's place in the history: Back leaves the page
  await page.goBack();
  await expect(page).toHaveURL(/\/projects$/);

  // A group the page doesn't have yet is landed on once it arrives. Here the page draws from this device's copy while its
  // own fetch is held, and the group comes with the answer, in the middle of a rename: the typing goes on, and the
  // landing waits for it to end.
  let answer!: () => void;
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route("**/api/groups", async (route) => {
    if (route.request().method() === "GET") await held;
    await route.continue();
  });
  const lateId = nanoid();
  await page.goto(`/groups?group=${lateId}`);
  await expect(row).toBeVisible();
  expect((await page.request.post("/api/groups", { data: { id: lateId, name: "Yankee", keyPrefix: "YANK" } })).status()).toBe(201);
  await page.getByRole("button", { name: "Rename Alpha" }).click();
  const rename = page.getByRole("textbox", { name: "Rename Alpha" });
  await rename.fill("Alpha re");
  answer();
  const late = page.getByRole("row", { name: "Open Yankee" });
  await expect(late).toBeVisible();
  // Past the frame a landing takes to move the focus
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(rename).toBeFocused();
  await expect(late).not.toHaveAttribute("data-moved");
  await rename.pressSequentially("named");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("row", { name: "Open Alpha renamed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit Item ID prefix YANK for Yankee", exact: true })).toBeFocused();
  await expect(late).toHaveAttribute("data-moved", "b");
});

// Only the group's owner may change its prefix (server: access.ts): a member of a Project in another account's group
// reads it, on this page and in Project settings, with nothing offered that the server would refuse.
test("someone who doesn't own the group reads its Item ID prefix, here and in Project settings", async ({ page, baseURL, browser }) => {
  await setUp(page, baseURL);
  const { groupId, projectId } = await zuluGroup(page);
  const other = await browser.newContext();
  accounts.watch(other);
  const member = await other.newPage();
  const up = await member.request.post("/api/auth/sign-up/email", { data: { name: "Zulu member", email: `zulu-member-${nanoid(8).toLowerCase()}@example.test`, password: "zulu-member-test-password" }, headers: { origin: new URL(baseURL!).origin } });
  expect(up.ok(), await up.text()).toBeTruthy();
  const { user } = (await up.json()) as { user: { id: string } };
  expect((await page.request.put(`/api/projects/${projectId}/members/${user.id}`, { data: { role: "admin" } })).ok()).toBeTruthy();
  try {
    await member.goto("/groups");
    const row = member.getByRole("row", { name: "Open Zulu" });
    await expect(row).toBeVisible();
    // The prefix as text in the row, as Rename and Delete aren't offered either; the cell stays, so the columns line up
    const cell = row.locator(".td-table-idcell");
    await expect(cell).toHaveText("ZULU");
    await expect(cell.locator('[role="button"], [tabindex], button, input')).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Rename Zulu" })).toHaveCount(0);
    // The name is plain text: a click there opens the row's Project too (below, from the prefix)
    await expect(row.locator(".td-table-nametext")).toHaveCount(0);
    // A landing focuses the row, which opens the Project
    await member.goto(`/groups?group=${groupId}`);
    await expect(row).toBeFocused();
    await expect(row).toHaveAttribute("data-moved", "b");
    // A click on the prefix opens the row's Project, as anywhere else on the row
    await cell.click();
    await expect(member).not.toHaveURL(/\/groups/);
    // Project settings say where the prefix is set, and offer no way there
    const defaults = await openZuluSettings(member);
    await expect(defaults.getByText("Item ID prefix set at group level", { exact: true })).toBeVisible();
    await expect(defaults.getByRole("button")).toHaveCount(0);
    const url = member.url();
    await defaults.getByText("ZULU-", { exact: true }).click();
    await expect(member.getByRole("dialog", { name: /Zulu plan/ })).toBeVisible();
    expect(member.url()).toBe(url);
  } finally {
    await other.close();
  }
});

// The same handle drag (design/core/useGripDrag) behind Settings › Appearance › Sidebar order
test("Settings › Sidebar order drags a group by its handle", async ({ page, baseURL }) => {
  await setUp(page, baseURL);
  await page.goto("/settings?s=appearance");
  const list = page.getByRole("list", { name: "Sidebar order" });
  await expect.poll(() => settingsOrder(list)).toEqual(["Alpha", "Bravo", "Charlie"]);
  await list.scrollIntoViewIfNeeded();
  const a = (await list.locator(".td-sbo-row", { hasText: /^Bravo$/ }).locator(".td-sbo-grip").boundingBox())!;
  const b = (await list.locator(".td-sbo-row", { hasText: /^Alpha$/ }).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  for (let s = 1; s <= 6; s++) await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + ((b.y + 2 - a.y - a.height / 2) * s) / 6);
  await expect(page.locator(".td-sbo-line")).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => settingsOrder(list)).toEqual(["Bravo", "Alpha", "Charlie"]);
  await page.goto("/groups");
  await expect.poll(() => tableOrder(page)).toEqual(["Bravo", "Alpha", "Charlie"]);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("a finger drags a group by its handle", async ({ page, baseURL }) => {
    await setUp(page, baseURL);
    const handle = page.getByRole("row", { name: "Open Charlie" }).locator(".td-table-handle");
    await expect(handle).toBeVisible();
    const a = (await handle.boundingBox())!;
    expect(a.width).toBeGreaterThanOrEqual(44);
    const alpha = (await page.getByRole("row", { name: "Open Alpha" }).boundingBox())!;
    const x = a.x + a.width / 2, y0 = a.y + a.height / 2, y1 = alpha.y + 4;
    const cdp = await touch(page, x, y0, y1);
    await expect(page.locator(".td-table-line")).toBeVisible();
    // A second finger on another handle neither takes the drag over nor starts one
    const b = (await page.getByRole("row", { name: "Open Bravo" }).locator(".td-table-handle").boundingBox())!;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y1, id: 1 }, { x, y: b.y + b.height / 2, id: 2 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y1, id: 1 }, { x, y: b.y + b.height / 2 + 200, id: 2 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => tableOrder(page)).toEqual(["Charlie", "Alpha", "Bravo"]);
    await expect(page).toHaveURL(/\/groups$/);
  });

  test("a finger drags a group in Settings › Sidebar order", async ({ page, baseURL }) => {
    await setUp(page, baseURL);
    await page.goto("/settings?s=appearance");
    const list = page.getByRole("list", { name: "Sidebar order" });
    await expect.poll(() => settingsOrder(list)).toEqual(NAMES);
    await list.locator(".td-sbo-row", { hasText: /^Charlie$/ }).scrollIntoViewIfNeeded();
    const a = (await list.locator(".td-sbo-row", { hasText: /^Charlie$/ }).locator(".td-sbo-grip").boundingBox())!;
    const b = (await list.locator(".td-sbo-row", { hasText: /^Alpha$/ }).boundingBox())!;
    const cdp = await touch(page, a.x + a.width / 2, a.y + a.height / 2, b.y + 3);
    await expect(page.locator(".td-sbo-line")).toBeVisible();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => settingsOrder(list)).toEqual(["Charlie", "Alpha", "Bravo"]);
  });
});
