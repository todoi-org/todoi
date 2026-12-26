// Quick add in the ungrouped List and Board views (as Linear and Todoist do): no toast when the new item
// shows where it was typed; one toast with Undo when the view won't show it — "Added · hidden by the current filters".
// Every item lives in the test's own project, removed afterwards. Spec: DESIGN.md › Group by, Toasts.
import { expect, test as base, type Page } from "@playwright/test";

import type { Item } from "../../src/client/data/api";
import { freshProject, signIn, type FreshProject } from "./helpers";

const test = base.extend<{ own: FreshProject }>({
  own: async ({ page }, use) => {
    await signIn(page);
    const own = await freshProject(page, "Quick add");
    try {
      await use(own);
    } finally {
      await own.cleanup();
    }
  },
});

const byTitle = async (page: Page, projectId: string, title: string) => ((await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Item[]).find((it) => it.title === title);

for (const view of ["list", "board"] as const) {
  test(`${view} view with a filter: an added item the filters hide raises one toast, and its Undo removes it`, async ({ page, own }) => {
    await own.item("Pick the paint", { priority: "HIGH" });
    await page.goto(`/p/${own.projectId}?v=${view}&f=priority:High`);
    await page.getByRole("button", { name: view === "list" ? "Add Item at the top of To-do" : "Add Item", exact: true }).first().click();
    const field = page.getByRole("textbox", { name: /New (first )?Item in To-do/ });
    await field.fill("Fuel the tanks !high");
    await field.press("Enter");
    await expect(page.getByRole("listitem").filter({ hasText: "Fuel the tanks" })).toBeVisible();
    // The Board's foot "Add Item" appends: the new card is last, by the field it was typed in.
    if (view === "board") await expect(page.getByRole("list", { name: "To-do cards" }).getByRole("listitem").last()).toContainText("Fuel the tanks");
    // It shows where it was typed: no toast
    await expect(page.locator(".td-toast")).toHaveCount(0);
    await field.fill("Polish the canopy !low");
    await field.press("Enter");
    await field.press("Escape");
    await expect(page.getByRole("status").filter({ hasText: "Added · hidden by the current filters · “Polish the canopy”" })).toBeVisible();
    await expect.poll(async () => (await byTitle(page, own.projectId, "Polish the canopy"))?.priority).toBe("LOW");
    await page.getByRole("button", { name: /^Undo/ }).click();
    await expect.poll(async () => await byTitle(page, own.projectId, "Polish the canopy")).toBeUndefined();
    expect(await byTitle(page, own.projectId, "Fuel the tanks")).toBeTruthy();
  });
}

test("Board: the foot Add Item appends to the List, ⋯ › Add Item puts the Item first", async ({ page, own }) => {
  await own.item("Pick the paint");
  await own.item("Sand the hull");
  await page.goto(`/p/${own.projectId}?v=board`);
  const cards = page.getByRole("list", { name: "To-do cards" }).getByRole("listitem");
  await expect(cards).toHaveCount(2);
  const order = async () => (await cards.locator(".td-card-title").allTextContents()).map((t) => t.trim());
  await page.locator('.td-list-column[data-list-name="To-do"]').getByRole("button", { name: "Add Item", exact: true }).click();
  const foot = page.getByRole("textbox", { name: "New Item in To-do" });
  await foot.fill("Fuel the tanks");
  await foot.press("Enter");
  // The composer stays open: a second Item goes under the first one
  await foot.fill("Check the tyres");
  await foot.press("Enter");
  await foot.press("Escape");
  await expect.poll(order).toEqual(["Pick the paint", "Sand the hull", "Fuel the tanks", "Check the tyres"]);
  await page.getByRole("button", { name: "List actions for To-do" }).click();
  await page.getByRole("menuitem", { name: "Add Item" }).click();
  const top = page.getByRole("textbox", { name: "New first Item in To-do" });
  await top.fill("Book the hangar");
  await top.press("Enter");
  await top.press("Escape");
  await expect.poll(order).toEqual(["Book the hangar", "Pick the paint", "Sand the hull", "Fuel the tanks", "Check the tyres"]);
  // The order is saved, not only shown
  await page.reload();
  await expect.poll(order).toEqual(["Book the hangar", "Pick the paint", "Sand the hull", "Fuel the tanks", "Check the tyres"]);
});

test("Board: in a List longer than the screen, the cards scroll to the Item added at the foot", async ({ page, own }) => {
  for (let i = 1; i <= 18; i++) await own.item(`Check panel ${i}`);
  await page.goto(`/p/${own.projectId}?v=board`);
  const cards = page.getByRole("list", { name: "To-do cards" }).getByRole("listitem");
  await expect(cards).toHaveCount(18);
  await page.getByRole("button", { name: "Add Item", exact: true }).click();
  const foot = page.getByRole("textbox", { name: "New Item in To-do" });
  await foot.fill("Fuel the tanks");
  await foot.press("Enter");
  await expect(cards.last()).toContainText("Fuel the tanks");
  await expect(cards.last()).toBeInViewport();
});

test("an unknown #label makes the label, and the Item carries it", async ({ page, own }) => {
  await page.goto(`/p/${own.projectId}?v=list`);
  await page.getByRole("button", { name: "Add Item at the top of To-do", exact: true }).click();
  const field = page.getByRole("textbox", { name: /New (first )?Item in To-do/ });
  await field.fill("Book the hangar #logistics #Logistics");
  await expect(page.locator(".td-quick-add-new")).toHaveCount(2);
  await field.press("Enter");
  await field.press("Escape");
  const labels = async () => (await (await page.request.get(`/api/labels?projectId=${own.projectId}`)).json()) as Array<{ id: string; name: string }>;
  await expect.poll(async () => (await labels()).filter((l) => l.name.toLowerCase() === "logistics").length).toBe(1);
  const label = (await labels()).find((l) => l.name === "logistics")!;
  await expect.poll(async () => (await byTitle(page, own.projectId, "Book the hangar"))?.labelIds).toEqual([label.id]);
  await expect(page.getByRole("listitem").filter({ hasText: "Book the hangar" })).toContainText("logistics");
});

test("a >List no List matches shows dimmed as No List named X and stays in the title", async ({ page, own }) => {
  await page.goto(`/p/${own.projectId}?v=list`);
  await page.getByRole("button", { name: "Add Item at the top of To-do", exact: true }).click();
  const field = page.getByRole("textbox", { name: /New (first )?Item in To-do/ });
  await field.fill("Order the rotor >Later");
  const chip = page.locator(".td-quick-add-chip.is-new").filter({ hasText: "No List named Later" });
  await expect(chip).toBeVisible();
  await page.locator(".td-quick-add").screenshot({ path: ".tmp/quick-add/unknown-list.png" });
  // A List that exists is still picked up, by its first letters too
  await field.fill("Order the rotor >to");
  await expect(page.locator(".td-quick-add-chip.is-new")).toHaveCount(0);
  await field.fill("Order the rotor >Later");
  await field.press("Enter");
  await field.press("Escape");
  await expect.poll(async () => (await byTitle(page, own.projectId, "Order the rotor >Later"))?.listId).toBe(own.lists[0]!.id);
});
