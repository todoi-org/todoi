// N opens the New Item window from anywhere (Linear's C): in the focused Item's List, else the List used last
// (lastList.ts), from a Project or from a page outside one; Enter adds the Item there and opens it. A adds in place,
// and on a focused card stays its Assignees. Every Item lives in the test's own Project, removed afterwards.
// Spec: DESIGN.md › Interaction & keyboard.
import { expect, test as base, type Page } from "@playwright/test";

import type { Item } from "../../src/client/data/api";
import { freshProject, signIn, type FreshProject } from "./helpers";

const test = base.extend<{ own: FreshProject }>({
  own: async ({ page }, use) => {
    await signIn(page);
    const own = await freshProject(page, "New Item N", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
    try {
      await use(own);
    } finally {
      await own.cleanup();
    }
  },
});

const items = async (page: Page, projectId: string) => (await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Item[];
/** Nothing focused: the keys belong to the page, not to a card */
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

test("N adds an Item to the List last used and opens it", async ({ page, own }) => {
  const doing = own.lists.find((l) => l.name === "Doing")!;
  const id = await own.item("Paint the hangar", { listId: doing.id });
  // Opening an Item makes its List the one last used
  await page.goto(`/p/${own.projectId}?v=list&item=${id}`);
  await expect(page.getByRole("dialog")).toContainText("Paint the hangar");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await blur(page);
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "New Item" });
  await expect(dialog.getByRole("button", { name: `Project: ${own.name} › Doing, change` })).toBeVisible();
  await dialog.getByRole("textbox", { name: "Item title" }).fill("Order the varnish !high");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  // It opens in the item overlay
  await expect(page).toHaveURL(/[?&]item=/);
  await expect(page.getByRole("dialog")).toContainText("Order the varnish");
  await expect.poll(async () => (await items(page, own.projectId)).find((it) => it.title === "Order the varnish")).toMatchObject({ listId: doing.id, priority: "HIGH" });
});

test("the N window's fields go with the new Item: Priority, Description and Subitems", async ({ page, own }) => {
  await own.item("Inspect the runway");
  await page.goto(`/p/${own.projectId}?v=board`);
  await expect(page.getByRole("button", { name: "Add Item", exact: true }).first()).toBeVisible();
  await blur(page);
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "New Item" });
  await dialog.getByRole("textbox", { name: "Item title" }).fill("Rent the crane");
  await dialog.getByRole("combobox", { name: "Priority" }).click();
  await page.getByRole("option", { name: /Urgent/ }).click();
  await dialog.getByText("Add a more detailed description…").click();
  // The editor loads on first use: type once it has focus
  await expect(dialog.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type("Ask for the 40 m arm.");
  await dialog.getByRole("button", { name: "Add a Subitem" }).click();
  await page.keyboard.type("Compare two offers");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Add Item" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]item=/);
  await expect.poll(async () => (await items(page, own.projectId)).find((it) => it.title === "Rent the crane")).toMatchObject({ priority: "URGENT", description: expect.stringContaining("Ask for the 40 m arm.") });
  // Its Subitems follow it in the outbox
  await expect.poll(async () => {
    const all = await items(page, own.projectId);
    const parent = all.find((it) => it.title === "Rent the crane")!;
    return all.filter((it) => it.parentItemId === parent.id).map((it) => it.title);
  }).toEqual(["Compare two offers"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("list", { name: "To-do cards" }).getByRole("listitem").first()).toContainText("Rent the crane");
});

test("N on a focused card starts in that card's List", async ({ page, own }) => {
  const doing = own.lists.find((l) => l.name === "Doing")!;
  await own.item("Sand the doors", { listId: doing.id });
  await page.goto(`/p/${own.projectId}?v=board`);
  await page.locator(".td-card").filter({ hasText: "Sand the doors" }).focus();
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "New Item" });
  await expect(dialog.getByRole("button", { name: `Project: ${own.name} › Doing, change` })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("on a Project's page, N starts in that Project, not the one used last; its field sits under Priority", async ({ page, own }) => {
  const doing = own.lists.find((l) => l.name === "Doing")!;
  const id = await own.item("Wax the skids", { listId: doing.id });
  // Opening an Item makes own the Project used last, and Doing its List
  await page.goto(`/p/${own.projectId}?v=list&item=${id}`);
  await expect(page.getByRole("dialog")).toContainText("Wax the skids");
  const other = await freshProject(page, "New Item here", { lists: [["Backlog", null], ["Next", null]] });
  try {
    await page.goto(`/p/${other.projectId}?v=board`);
    await expect(page.getByRole("button", { name: "Add Item", exact: true }).first()).toBeVisible();
    await blur(page);
    await page.keyboard.press("n");
    const dialog = page.getByRole("dialog", { name: "New Item" });
    const project = dialog.getByRole("button", { name: `Project: ${other.name} › Backlog, change` });
    await expect(project).toHaveText(`Project: ${other.name}`);
    // The last of the aside's first group: below Priority, above Dates
    const top = async (name: string | RegExp) => (await dialog.getByRole("combobox", { name }).boundingBox())!.y;
    const y = (await project.boundingBox())!.y;
    expect(y).toBeGreaterThan(await top("Priority"));
    expect(y).toBeGreaterThan(await top("List"));
    await dialog.getByRole("textbox", { name: "Item title" }).fill("Check the floats");
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await items(page, other.projectId)).find((it) => it.title === "Check the floats")?.listId).toBe(other.lists[0]!.id);
    expect((await items(page, own.projectId)).map((it) => it.title)).toEqual(["Wax the skids"]);
  } finally {
    await other.cleanup();
  }
});

test("from a page outside a Project, N files it in the Project last open; Escape adds nothing", async ({ page, own }) => {
  await page.goto(`/p/${own.projectId}?v=board`);
  await expect(page.getByRole("button", { name: "Add Item", exact: true }).first()).toBeVisible();
  await page.goto("/settings");
  // Back names the Project once the account's Projects are in: where N looks for one it may add to
  await expect(page.getByRole("button", { name: `Settings: Back to ${own.name}` })).toBeVisible();
  await blur(page);
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "New Item" });
  await expect(dialog.getByRole("button", { name: `Project: ${own.name} › To-do, change` })).toBeVisible();
  await dialog.getByRole("textbox", { name: "Item title" }).fill("Never mind");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings/);
  expect(await items(page, own.projectId)).toHaveLength(0);
});

test("A adds in place with no Item focused, and on a focused card opens its Assignees", async ({ page, own }) => {
  await own.item("Check the rotor");
  await page.goto(`/p/${own.projectId}?v=board`);
  const card = page.locator(".td-card").filter({ hasText: "Check the rotor" });
  await card.focus();
  await page.keyboard.press("a");
  await expect(page.getByRole("dialog", { name: "New Item" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: /Assignees/ }).or(page.getByRole("listbox", { name: /Assign/ })).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await blur(page);
  await page.keyboard.press("a");
  const field = page.getByRole("textbox", { name: /New (first )?Item in To-do/ });
  await expect(field).toBeFocused();
  await field.fill("Grease the hinges");
  await field.press("Enter");
  await field.press("Escape");
  await expect(page.getByRole("dialog", { name: "New Item" })).toHaveCount(0);
  await expect.poll(async () => (await items(page, own.projectId)).some((it) => it.title === "Grease the hinges")).toBe(true);
});
