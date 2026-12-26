// Tab and Shift+Tab in the List view: with an Item focused, Tab steps to the next row
// and Shift+Tab to the previous one, in the order the screen shows them, stopping at each List's "Add Item" placeholder
// on the way; past the last stop (or before the first) the key leaves the List as usual, and in a text field it is
// the browser's own. Every row lives in the test's own project, removed afterwards.
import { expect, test as base, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { freshProject, signIn, type FreshProject } from "./helpers";

const test = base.extend<{ own: FreshProject }>({
  own: async ({ page }, use) => {
    await signIn(page);
    const own = await freshProject(page, "Tab steps", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
    try {
      await use(own);
    } finally {
      await own.cleanup();
    }
  },
});

/** The focused element as the row's title, or "+ <List>" for an Add Item placeholder, or "other" */
const focusedStop = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement as HTMLElement | null;
    if (at?.classList.contains("td-list-row")) return at.querySelector(".td-list-row-title-text")?.textContent ?? "row";
    if (at?.classList.contains("td-card")) return at.querySelector(".td-card-title")?.textContent ?? "card";
    if (at?.classList.contains("td-list-section-add") || at?.classList.contains("td-list-column-add")) return `+ ${at.dataset.addItem}`;
    return "other";
  });

async function addIn(page: Page, own: FreshProject, listIndex: number, title: string) {
  const id = nanoid();
  const r = await page.request.post("/api/items", { data: { id, title, listId: own.lists[listIndex]!.id } });
  expect(r.status()).toBe(201);
  return id;
}

test("Tab and Shift+Tab step down and up through the rows, stopping at each List's Add Item", async ({ page, own }) => {
  await addIn(page, own, 0, "One");
  await addIn(page, own, 0, "Two");
  await addIn(page, own, 1, "Three");
  await page.goto(`/p/${own.projectId}?v=list`);
  const rows = page.locator(".td-list-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("One");
  await rows.nth(0).focus();

  const down = ["Two", "+ To-do", "Three", "+ Doing"];
  for (const stop of down) {
    await page.keyboard.press("Tab");
    expect(await focusedStop(page), `Tab to ${stop}`).toBe(stop);
  }
  // Past the last stop Tab leaves the List: focus is on neither a row nor an Add Item
  await page.keyboard.press("Tab");
  expect(await focusedStop(page)).toBe("other");

  // And back up from the last stop
  await page.locator('.td-list-section-add[data-add-item="Doing"]').focus();
  for (const stop of ["Three", "+ To-do", "Two", "One"]) {
    await page.keyboard.press("Shift+Tab");
    expect(await focusedStop(page), `Shift+Tab to ${stop}`).toBe(stop);
  }
  // Before the first stop Shift+Tab leaves the List too
  await page.keyboard.press("Shift+Tab");
  expect(await focusedStop(page)).toBe("other");
});

test("Tab steps through the groups of a grouped List view", async ({ page, own }) => {
  await addIn(page, own, 0, "Plain");
  const high = nanoid();
  expect((await page.request.post("/api/items", { data: { id: high, title: "Loud", listId: own.lists[0]!.id, priority: "HIGH" } })).status()).toBe(201);
  await page.goto(`/p/${own.projectId}?v=list&g=priority`);
  const rows = page.locator(".td-list-groups .td-list-row");
  await expect(rows).toHaveCount(2);
  const first = (await rows.nth(0).locator(".td-list-row-title-text").textContent())!;
  const second = (await rows.nth(1).locator(".td-list-row-title-text").textContent())!;
  expect(first).not.toBe(second);
  await rows.nth(0).focus();
  await page.keyboard.press("Tab");
  expect(await focusedStop(page)).toBe(second);
  await page.keyboard.press("Shift+Tab");
  expect(await focusedStop(page)).toBe(first);
});

test("Tab steps through the cards of the Board, column by column, stopping at each column's Add Item", async ({ page, own }) => {
  await addIn(page, own, 0, "One");
  await addIn(page, own, 0, "Two");
  await addIn(page, own, 1, "Three");
  await page.goto(`/p/${own.projectId}?v=board`);
  const cards = page.locator(".td-card");
  await expect(cards).toHaveCount(3);
  await cards.nth(0).focus();
  for (const stop of ["Two", "+ To-do", "Three", "+ Doing"]) {
    await page.keyboard.press("Tab");
    expect(await focusedStop(page), `Tab to ${stop}`).toBe(stop);
  }
  for (const stop of ["Three", "+ To-do", "Two", "One"]) {
    await page.keyboard.press("Shift+Tab");
    expect(await focusedStop(page), `Shift+Tab to ${stop}`).toBe(stop);
  }
});

test("Tab in the Add Item text field stays the browser's", async ({ page, own }) => {
  await addIn(page, own, 0, "One");
  await addIn(page, own, 1, "Two");
  await page.goto(`/p/${own.projectId}?v=list`);
  await expect(page.locator(".td-list-row")).toHaveCount(2);
  await page.locator('.td-list-section-add[data-add-item="To-do"]').focus();
  await page.keyboard.press("Enter");
  const field = page.getByRole("textbox", { name: "New Item in To-do" });
  await expect(field).toBeFocused();
  await page.keyboard.type("half a title");
  await page.keyboard.press("Tab");
  // The browser's own Tab: out of the field to the next control (the next List's header), not a step to the next row
  await expect(field).toBeHidden();
  expect(await focusedStop(page)).toBe("other");
});
