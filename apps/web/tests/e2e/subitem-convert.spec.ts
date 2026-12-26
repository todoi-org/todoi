// An Item into a Subitem and back, by the menus: a card's and the Item window's ⋯ › Make Subitem of…, a Subitem row's
// ⋯ › Convert to Item, and the same from the Subitem's own ⋯. Each says where the Item went and its Undo puts it back
// where it was. (Dragging a Subitem out: subitem-drag.spec.ts.)
import { expect, test as base, type Page } from "@playwright/test";

import type { Item } from "../../src/client/data/api";
import { checkA11y, expectScope, freshProject, SCOPES, signIn, useScope, type FreshProject } from "./helpers";

type Fixture = FreshProject & { launch: string; venue: string; invites: string; badges: string };
const test = base.extend<{ f: Fixture }>({
  f: async ({ page }, use) => {
    await signIn(page);
    const own = await freshProject(page, "Subitem convert", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
    try {
      const launch = await own.item("Plan the launch");
      const venue = await own.item("Book the venue", { parentItemId: launch });
      const invites = await own.item("Send the invites", { parentItemId: launch });
      const badges = await own.item("Order badges");
      await use({ ...own, launch, venue, invites, badges });
    } finally {
      await own.cleanup();
    }
  },
});

const all = async (page: Page, f: Fixture) => (await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Item[];
const inOrder = (items: Item[]) => items.sort((a, b) => a.position - b.position).map((it) => it.title);
/** The titles of an Item's Subitems, in order */
const subs = async (page: Page, f: Fixture, parent: string) => inOrder((await all(page, f)).filter((it) => it.parentItemId === parent));
/** The titles of a List's own Items, in order */
const top = async (page: Page, f: Fixture, list = 0) => inOrder((await all(page, f)).filter((it) => !it.parentItemId && it.listId === f.lists[list]!.id));

const toast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const undo = (page: Page) => page.getByRole("button", { name: /^Undo/ }).last().click();
const dialog = (page: Page, title: string) => page.getByRole("dialog", { name: title });
/** The open Item's own ⋯ */
const options = async (page: Page, title: string) => {
  await dialog(page, title).getByRole("button", { name: "Item options" }).click();
  return page.getByRole("menu", { name: "Item options" });
};

test("a card's Make Subitem of… puts it last among the picked Item's Subitems, and Undo back in its List", async ({ page, f }) => {
  const doing = await f.item("Print the banner", { listId: f.lists[1]!.id });
  await f.item("Pack the van", { listId: f.lists[1]!.id });
  await page.goto(`/${f.slug}?v=board`);
  const card = page.locator(`[data-drag-id="${doing}"]`);
  await card.hover();
  await card.getByRole("button", { name: "Item options" }).click();
  const menu = page.getByRole("menu");
  await menu.getByRole("menuitem", { name: "Make Subitem of…" }).click();
  await menu.getByRole("combobox", { name: "Search Items…" }).fill("launch");
  await menu.getByRole("option", { name: /Plan the launch/ }).click();

  await expect(toast(page, "“Print the banner” is now a Subitem of “Plan the launch” in To-do")).toBeVisible();
  await expect.poll(() => subs(page, f, f.launch)).toEqual(["Book the venue", "Send the invites", "Print the banner"]);
  await undo(page);
  await expect.poll(() => top(page, f, 1)).toEqual(["Print the banner", "Pack the van"]);
  await expect.poll(() => subs(page, f, f.launch)).toEqual(["Book the venue", "Send the invites"]);
});

test("a Subitem row's Convert to Item puts it at the end of the List, and Undo back at its place", async ({ page, f }) => {
  await page.goto(`/${f.slug}?v=list&item=${f.launch}`);
  const row = dialog(page, "Plan the launch").getByRole("group", { name: "Subitems" });
  await row.getByText("Book the venue").hover();
  await row.getByRole("button", { name: "Actions for Book the venue" }).click();
  await page.getByRole("menuitem", { name: "Convert to Item" }).click();

  await expect(toast(page, "“Book the venue” is now an Item in To-do")).toBeVisible();
  await expect.poll(() => top(page, f)).toEqual(["Plan the launch", "Order badges", "Book the venue"]);
  await undo(page);
  await expect.poll(() => subs(page, f, f.launch)).toEqual(["Book the venue", "Send the invites"]);
});

test("a converted Subitem lands last also where the List's places have gaps", async ({ page, f }) => {
  // Places 0, 1 and 7: a count of the Items (3) would put it before the last one
  const last = await f.item("Thank the crew");
  expect((await page.request.patch(`/api/items/${last}`, { data: { position: 7 } })).ok()).toBeTruthy();
  await page.goto(`/${f.slug}?v=list&item=${f.launch}`);
  const row = dialog(page, "Plan the launch").getByRole("group", { name: "Subitems" });
  await row.getByText("Book the venue").hover();
  await row.getByRole("button", { name: "Actions for Book the venue" }).click();
  await page.getByRole("menuitem", { name: "Convert to Item" }).click();
  await expect.poll(() => top(page, f)).toEqual(["Plan the launch", "Order badges", "Thank the crew", "Book the venue"]);
  await undo(page);
  await expect.poll(() => subs(page, f, f.launch)).toEqual(["Book the venue", "Send the invites"]);
});

for (const scope of SCOPES) {
  test(`a Subitem's own ⋯ converts it to an Item, with Undo (${scope})`, async ({ page, f }) => {
    await useScope(page, scope);
    await page.goto(`/${f.slug}?v=list&item=${f.venue}`);
    await expectScope(page, scope);
    let menu = await options(page, "Book the venue");
    // In the words its row in the parent uses; "Make Subitem of…" is for Items that aren't one
    await expect(menu.getByRole("menuitem", { name: "Make Subitem of…" })).toHaveCount(0);
    const move = menu.getByRole("menuitem", { name: "Move to another Item…" });
    await expect(move).toBeVisible();
    expect(await move.locator(".td-menu-item-label").evaluate((e) => e.scrollWidth - e.clientWidth), "the label isn't cut").toBeLessThanOrEqual(0);
    await checkA11y(page, `${scope} subitem menu`);
    await menu.getByRole("menuitem", { name: "Convert to Item" }).click();

    await expect(toast(page, "“Book the venue” is now an Item in To-do")).toBeVisible();
    await expect.poll(() => top(page, f)).toEqual(["Plan the launch", "Order badges", "Book the venue"]);
    // The window stays on it, and its menu now offers the way back
    await expect(dialog(page, "Book the venue")).toBeVisible();
    menu = await options(page, "Book the venue");
    await expect(menu.getByRole("menuitem", { name: "Make Subitem of…" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Convert to Item" })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await undo(page);
    await expect.poll(() => subs(page, f, f.launch)).toEqual(["Book the venue", "Send the invites"]);
  });
}

test("a Subitem's own ⋯ moves it to another Item, and Undo back under the one it left", async ({ page, f }) => {
  await page.goto(`/${f.slug}?v=list&item=${f.venue}`);
  const menu = await options(page, "Book the venue");
  await menu.getByRole("menuitem", { name: "Move to another Item…" }).click();
  // Neither itself nor the Item it is under
  await expect(menu.getByRole("option")).toHaveText([/Order badges/]);
  await menu.getByRole("option", { name: /Order badges/ }).click();

  await expect(toast(page, "Moved “Book the venue” under")).toBeVisible();
  await expect.poll(() => subs(page, f, f.badges)).toEqual(["Book the venue"]);
  await undo(page);
  await expect.poll(() => subs(page, f, f.launch)).toEqual(["Book the venue", "Send the invites"]);
});
