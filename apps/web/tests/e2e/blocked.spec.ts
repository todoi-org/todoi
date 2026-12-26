// Blocked on cards, rows and Calendar chips: an Item blocked by an open one shows a red ban before its
// due date, its hint naming the blocker; Filter › Relations › Blocked keeps only those; completing the blocker clears it
// at once and reopening it brings it back. Minimal says "Blocked" in red. The Calendar's No-date tray shows it too, and
// a blocker that is archived or in the Trash blocks nothing, in the Item window as on the cards. Every row lives in the
// test's own Project, removed afterwards. Spec: DESIGN.md › Relations.
import { mkdir } from "node:fs/promises";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

import { checkA11y, freshProject, keyOf, signIn, useScope, type FreshProject } from "./helpers";
import { itemCheckbox } from "./sync-helpers";

const test = base.extend<{ own: FreshProject }>({
  own: async ({ page }, use) => {
    await signIn(page);
    const own = await freshProject(page, "Blocked");
    try {
      await use(own);
    } finally {
      await own.cleanup();
    }
  },
});

/** Screenshots for the report, when SHOTS names a folder */
const SHOTS = process.env.SHOTS;
async function shot(page: Page, name: string, around?: Locator, pad = { x: 24, top: 16, bottom: 56 }) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  const box = around ? await around.boundingBox() : null;
  const clip = box ? { x: Math.max(0, box.x - pad.x), y: Math.max(0, box.y - pad.top), width: box.width + 2 * pad.x, height: box.height + pad.top + pad.bottom } : undefined;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, clip });
}

/** Today in the browser's zone, as the Calendar shows it */
const todayISO = (page: Page) => page.evaluate(() => new Date().toLocaleDateString("en-CA"));
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Project views and actions" });
const card = (page: Page, id: string) => page.locator(`.td-card[data-drag-id="${id}"]`);
const row = (page: Page, id: string) => page.locator(`.td-list-row[data-drag-id="${id}"]`);
const chip = (page: Page, id: string) => page.locator(`.td-calendar-chip[data-drag-id="${id}"]`);
const tooltip = (page: Page) => page.locator(".td-tooltip-popup");
/** The theme's danger red, as computed */
const danger = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--danger)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });

/**
 * The badge carries the hint as its name, and hovering it shows the same text. Hovered again until it does: right
 * after a change the rows are still settling (the blocker's row moves back among the open ones), and a badge that
 * moves out from under a resting pointer shows no tooltip (it failed one run in four at the last hint).
 */
async function expectHint(page: Page, within: Locator, hint: string) {
  const badge = within.getByRole("img", { name: hint, exact: true });
  await expect(badge).toBeVisible();
  await expect(async () => {
    await page.mouse.move(0, 0);
    await badge.hover();
    await expect(tooltip(page)).toHaveText(hint, { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  return badge;
}

test("a blocked Item shows the red ban on its card, row and Calendar chip, filters as Blocked, and clears when the blocker is done", async ({ page, own }) => {
  // Four views and two accessibility audits: about 15 s, 20 s beside another worker
  test.slow();
  const due = await todayISO(page);
  const blocker = await own.item("Prepare the helicopter quote");
  const blocked = await own.item("Renew the airworthiness certificate", { dueDate: due, priority: "URGENT" });
  const other = await own.item("Order spare rotor blades", { dueDate: due });
  const hint = `Blocked by ${await keyOf(page, blocker)} · Prepare the helicopter quote`;
  await useScope(page, "rounded-light");

  // The Item window: Relations › Blocked by › the blocker
  await page.goto(`/p/${own.projectId}?v=board&item=${blocked}`);
  const overlay = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Relations" }) });
  await overlay.getByRole("button", { name: "Relations" }).click();
  const add = page.getByRole("dialog", { name: "Add relation" });
  await expect(add.getByRole("radio", { name: "Blocked by" })).toHaveAttribute("aria-checked", "true");
  await add.getByRole("option", { name: /Prepare the helicopter quote/ }).click();
  await expect(overlay.locator(".td-relations-blocked")).toHaveText("Blocked");
  await page.keyboard.press("Escape");
  await expect(overlay).toBeHidden();

  // Board: the card says so, before its due date; the blocker and the free card don't
  const badge = await expectHint(page, card(page, blocked), hint);
  const dueBox = (await card(page, blocked).locator(".td-due").boundingBox())!;
  expect((await badge.boundingBox())!.x).toBeLessThan(dueBox.x);
  await expect(badge.locator("svg")).toHaveCSS("stroke", await danger(page));
  await expect(card(page, blocker).getByRole("img", { name: /^Blocked by/ })).toHaveCount(0);
  await expect(card(page, other).getByRole("img", { name: /^Blocked by/ })).toHaveCount(0);
  await checkA11y(page, "blocked card");
  await badge.hover();
  await expect(tooltip(page)).toBeVisible();
  await shot(page, "r74-board", page.locator(".td-list-column").filter({ has: card(page, blocked) }), { x: 24, top: 16, bottom: 24 });

  // List view
  await page.goto(`/p/${own.projectId}?v=list`);
  await expectHint(page, row(page, blocked), hint);
  await expect(row(page, other).getByRole("img", { name: /^Blocked by/ })).toHaveCount(0);
  await shot(page, "r74-list", page.locator(".td-list-section").filter({ has: row(page, blocked) }), { x: 16, top: 16, bottom: 16 });

  // Calendar: the chip leads with the ban; the chip's own title doesn't cover the hint
  await page.goto(`/p/${own.projectId}?v=calendar`);
  await expectHint(page, chip(page, blocked), hint);
  await expect(chip(page, blocked)).toHaveAccessibleName(new RegExp(hint));
  await checkA11y(page, "blocked chip");
  await expect(chip(page, other).getByRole("img", { name: /^Blocked by/ })).toHaveCount(0);
  await shot(page, "r74-calendar", chip(page, blocked), { x: 160, top: 60, bottom: 90 });

  // Filter › Relations › Blocked: only the blocked Item, and the link says so
  await page.goto(`/p/${own.projectId}?v=board`);
  await expect(card(page, other)).toBeVisible();
  await toolbar(page).getByRole("button", { name: /^Filter/ }).click();
  const menu = page.getByRole("group", { name: "Filter options" });
  const option = menu.getByRole("checkbox", { name: "Blocked" });
  await expect(menu.getByRole("group", { name: "Relations" })).toBeVisible();
  await expect(option.locator(".td-filter-menu-count")).toHaveText("1");
  await option.click();
  await expect(page).toHaveURL(/[?&]f=relation(%3A|:)Blocked/);
  await expect(card(page, blocked)).toBeVisible();
  await expect(card(page, other)).toBeHidden();
  await expect(card(page, blocker)).toBeHidden();
  await shot(page, "r74-filter", page.locator("main"), { x: 0, top: 110, bottom: 0 });
  await page.keyboard.press("Escape");

  // Completing the blocker clears the ban at once (no reload); reopening it brings it back
  await page.goto(`/p/${own.projectId}?v=list`);
  await expectHint(page, row(page, blocked), hint);
  await itemCheckbox(page, blocker).click();
  await expect(row(page, blocked).getByRole("img", { name: /^Blocked by/ })).toHaveCount(0);
  await page.goto(`/p/${own.projectId}?v=board`);
  await expect(card(page, blocked)).toBeVisible();
  await expect(card(page, blocked).getByRole("img", { name: /^Blocked by/ })).toHaveCount(0);
  await page.goto(`/p/${own.projectId}?v=list`);
  await itemCheckbox(page, blocker, true).click();
  await expectHint(page, row(page, blocked), hint);
  // Removing the relation in the Item window clears it too
  await page.goto(`/p/${own.projectId}?v=list&item=${blocked}`);
  const relationRow = page.locator(".td-relations-row").filter({ hasText: "Prepare the helicopter quote" });
  await relationRow.hover();
  await relationRow.getByRole("button", { name: "Remove relation" }).click();
  await page.keyboard.press("Escape");
  await expect(row(page, blocked).getByRole("img", { name: /^Blocked by/ })).toHaveCount(0);
});

test("Minimal says Blocked in red among the meta words; several blockers are counted, a Blocks counts too", async ({ page, own }) => {
  const due = await todayISO(page);
  const first = await own.item("Prepare the helicopter quote");
  const second = await own.item("Book the hangar");
  const blocked = await own.item("Renew the airworthiness certificate", { dueDate: due });
  expect((await page.request.post(`/api/items/${blocked}/relations`, { data: { targetId: first, type: "blocked_by" } })).status()).toBe(201);
  // Made from the other end: "Book the hangar" blocks it
  expect((await page.request.post(`/api/items/${second}/relations`, { data: { targetId: blocked, type: "blocks" } })).status()).toBe(201);
  await useScope(page, "minimal-light");
  await page.goto(`/p/${own.projectId}?v=board`);
  const badge = await expectHint(page, card(page, blocked), "Blocked by 2 items");
  const word = badge.locator(".td-blocked-word");
  await expect(word).toBeVisible();
  await expect(word).toHaveText("Blocked");
  await expect(badge.locator("svg")).toBeHidden();
  await expect(word).toHaveCSS("color", await danger(page));
  await badge.hover();
  await expect(tooltip(page)).toBeVisible();
  await shot(page, "r74-minimal", card(page, blocked), { x: 24, top: 60, bottom: 48 });
  // One blocker done leaves the other, named
  await page.goto(`/p/${own.projectId}?v=list`);
  await itemCheckbox(page, first).click();
  await expectHint(page, row(page, blocked), `Blocked by ${await keyOf(page, second)} · Book the hangar`);
  await expect(row(page, blocked).locator(".td-blocked-word")).toHaveText("Blocked");
  await shot(page, "r74-minimal-list", row(page, blocked), { x: 16, top: 50, bottom: 50 });
  // A Calendar chip has no room for the word: it keeps the red ban, in the chip's own 11px
  await page.goto(`/p/${own.projectId}?v=calendar`);
  const glyph = await expectHint(page, chip(page, blocked), `Blocked by ${await keyOf(page, second)} · Book the hangar`);
  await expect(glyph.locator("svg")).toBeVisible();
  await expect(glyph.locator(".td-blocked-word")).toHaveCount(0);
  await shot(page, "r74-minimal-calendar", chip(page, blocked), { x: 160, top: 60, bottom: 90 });
});

test("an undated blocked Item shows the ban in the No-date tray; an archived or trashed blocker blocks nothing, in the Item window as on the cards", async ({ page, own }) => {
  const quote = await own.item("Prepare the helicopter quote");
  const hangar = await own.item("Book the hangar");
  const blocked = await own.item("Renew the airworthiness certificate");
  for (const targetId of [quote, hangar]) expect((await page.request.post(`/api/items/${blocked}/relations`, { data: { targetId, type: "blocked_by" } })).status()).toBe(201);
  const set = async (id: string, data: { archived?: boolean; deleted?: boolean }) => expect((await page.request.patch(`/api/items/${id}`, { data })).ok()).toBeTruthy();
  const trayRow = (title: string) => page.locator(".td-calendar-tray-row").filter({ hasText: title });
  await useScope(page, "rounded-light");

  // The tray: the ban leads the row's meta line, the hint counts both blockers; the free blocker rows have none
  await page.goto(`/p/${own.projectId}?v=calendar`);
  await expectHint(page, trayRow("Renew the airworthiness certificate"), "Blocked by 2 items");
  await expect(trayRow("Book the hangar").getByRole("img", { name: /^Blocked by/ })).toHaveCount(0);
  await expect(trayRow("Renew the airworthiness certificate").getByRole("button", { name: /^Renew the airworthiness certificate/ })).toHaveAccessibleName(/Blocked by 2 items/);
  await checkA11y(page, "blocked tray row");
  await shot(page, "r74-tray", page.locator(".td-calendar-tray"), { x: 8, top: 8, bottom: 8 });
  // Minimal: the word, in red, like a List row
  await useScope(page, "minimal-light");
  await page.goto(`/p/${own.projectId}?v=calendar`);
  const word = trayRow("Renew the airworthiness certificate").locator(".td-blocked-word");
  await expect(word).toHaveText("Blocked");
  await expect(word).toHaveCSS("color", await danger(page));
  await shot(page, "r74-tray-minimal", page.locator(".td-calendar-tray"), { x: 8, top: 8, bottom: 8 });

  // Archiving one blocker: the card names the other; the window still says Blocked and marks the archived one
  await useScope(page, "rounded-light");
  await set(quote, { archived: true });
  await page.goto(`/p/${own.projectId}?v=board`);
  await expectHint(page, card(page, blocked), `Blocked by ${await keyOf(page, hangar)} · Book the hangar`);
  await page.goto(`/p/${own.projectId}?v=board&item=${blocked}`);
  const relations = page.locator(".td-relations-section");
  const relationRow = (title: string) => relations.locator(".td-relations-row").filter({ hasText: title });
  await expect(relations.locator(".td-relations-blocked")).toHaveText("Blocked");
  await expect(relationRow("Prepare the helicopter quote").locator(".td-relations-list")).toHaveText("Archived");
  await expect(relationRow("Book the hangar").locator(".td-relations-list")).not.toHaveText(/Archived|In the Trash/);

  // Trashing the other too: neither the card nor the window counts them, and the window says where each one is
  await set(hangar, { deleted: true });
  await page.goto(`/p/${own.projectId}?v=board`);
  await expect(card(page, blocked)).toBeVisible();
  await expect(card(page, blocked).getByRole("img", { name: /^Blocked by/ })).toHaveCount(0);
  await page.goto(`/p/${own.projectId}?v=board&item=${blocked}`);
  await expect(relationRow("Book the hangar").locator(".td-relations-list")).toHaveText("In the Trash");
  await expect(relationRow("Prepare the helicopter quote").locator(".td-relations-list")).toHaveText("Archived");
  await expect(relations.locator(".td-relations-blocked")).toHaveCount(0);
  await expect(relations.locator(".td-relations-head").first()).not.toHaveAttribute("data-tone", "danger");
  await checkA11y(page, "away blockers");
  await shot(page, "r74-window-away", relations, { x: 16, top: 16, bottom: 16 });
  // Its row still opens it, where Restore brings it back, and then it blocks again
  await relationRow("Book the hangar").getByRole("button", { name: /Book the hangar/ }).click();
  const missing = page.getByRole("dialog");
  await expect(missing).toContainText("“Book the hangar” is in the Trash");
  await missing.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("dialog", { name: "Book the hangar", exact: true })).toBeVisible();
  await page.goto(`/p/${own.projectId}?v=board&item=${blocked}`);
  await expect(relations.locator(".td-relations-blocked")).toHaveText("Blocked");
  await expect(relationRow("Book the hangar").locator(".td-relations-list")).not.toHaveText(/In the Trash/);
});
