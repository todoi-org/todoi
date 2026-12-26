// A List deleted with its Items goes to the Trash with them: the Trash shows the
// List with its Item count, Restore brings the List back in its place with its Items and its Status role, and
// restoring one of its Items alone brings the List back with it instead of dropping the Item into another List.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { freshProject, signIn, useScope, type Scope } from "./helpers";

const column = (page: Page, name: string) => page.locator(`.td-list-column[data-list-name="${name}"]`);
const listNames = async (page: Page, projectId: string) => ((await (await page.request.get(`/api/projects/${projectId}`)).json()) as { lists: Array<{ name: string }> }).lists.map((l) => l.name);
const shots = process.env.TRASH_SHOTS;

for (const scope of ["rounded-light", "minimal-dark"] as Scope[]) {
  test(`a List deleted with its Items comes back from the Trash in place, with them, in ${scope}`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const f = await freshProject(page, "Trashed List", { lists: [["To-do", "TODO"], ["Canceled", "CANCELED"], ["Later", null]] });
    try {
      const canceled = f.lists.find((l) => l.name === "Canceled")!.id;
      await f.item("Demo flight in March", { listId: canceled });
      await f.item("Print the old brochure", { listId: canceled });
      await page.goto(`/${f.slug}?v=board`);
      await expect(column(page, "Canceled").getByText("Demo flight in March")).toBeVisible();

      await page.getByRole("button", { name: "List actions for Canceled" }).click();
      await page.getByRole("menuitem", { name: "Delete List" }).click();
      const dialog = page.getByRole("alertdialog", { name: "Delete the List “Canceled”?" });
      await dialog.getByRole("radio", { name: "Delete them too" }).check();
      await expect(dialog.getByText("The List goes to the Trash with them.")).toBeVisible();
      if (shots) await page.screenshot({ path: `${shots}/delete-dialog-${scope}.png` });
      await dialog.getByRole("button", { name: "Delete List" }).click();
      await expect(column(page, "Canceled")).toHaveCount(0);
      await expect.poll(() => listNames(page, f.projectId)).toEqual(["To-do", "Later"]);

      await page.goto(`/archive?project=${f.slug}&tab=trash`);
      const trash = page.getByRole("list", { name: "Trash", exact: true });
      const row = trash.getByRole("listitem").filter({ has: page.getByText("Canceled", { exact: true }) }).filter({ hasText: "2 items" });
      await expect(row).toBeVisible();
      await expect(trash.getByText("Lists · 1")).toBeVisible();
      // Its Items are in the Trash too, under the List they were in
      await expect(trash.getByRole("listitem").filter({ hasText: "Demo flight in March" })).toContainText("Canceled");
      if (shots) await page.screenshot({ path: `${shots}/trash-${scope}.png` });

      await row.getByRole("button", { name: "Restore", exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: "Restored the List “Canceled”" })).toBeVisible();
      await expect(trash).toHaveCount(0);
      await expect.poll(() => listNames(page, f.projectId)).toEqual(["To-do", "Canceled", "Later"]);

      await page.goto(`/${f.slug}?v=board`);
      await expect(column(page, "Canceled")).toHaveAttribute("data-status-role", "CANCELED");
      await expect(column(page, "Canceled").getByText("Demo flight in March")).toBeVisible();
      await expect(column(page, "Canceled").getByText("Print the old brochure")).toBeVisible();
      // In its old place on the Board, between the Lists it was between
      await expect.poll(() => page.locator(".td-list-column[data-list-name]").evaluateAll((els) => els.map((el) => el.getAttribute("data-list-name")))).toEqual(["To-do", "Canceled", "Later"]);
      if (shots) await page.screenshot({ path: `${shots}/board-restored-${scope}.png` });
    } finally {
      await f.cleanup();
    }
  });
}

test("restoring one Item of a List in the Trash brings the List back with it", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Trashed List item", { lists: [["To-do", "TODO"], ["Ideas", null]] });
  try {
    const ideas = f.lists.find((l) => l.name === "Ideas")!.id;
    await f.item("Raised bed", { listId: ideas });
    await f.item("Herb spiral", { listId: ideas });
    expect((await page.request.delete(`/api/lists/${ideas}?withItems=true`)).ok()).toBeTruthy();

    await page.goto(`/archive?project=${f.slug}&tab=trash`);
    const trash = page.getByRole("list", { name: "Trash", exact: true });
    const one = trash.getByRole("listitem").filter({ hasText: "Raised bed" });
    await expect(one).toContainText("Ideas");
    await one.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Restored “Raised bed” to Ideas" })).toBeVisible();
    // The List is back, so it has no entry of its own anymore; the other Item still waits, under it
    await expect(trash.getByText("Lists · 1")).toHaveCount(0);
    await expect(trash.getByRole("listitem").filter({ hasText: "Herb spiral" })).toContainText("Ideas");
    await expect.poll(() => listNames(page, f.projectId)).toEqual(["To-do", "Ideas"]);

    await page.goto(`/${f.slug}?v=board`);
    await expect(column(page, "Ideas").getByText("Raised bed")).toBeVisible();
    await expect(column(page, "To-do").getByText("Raised bed")).toHaveCount(0);
  } finally {
    await f.cleanup();
  }
});

test("two Lists in the Trash keep their own Items when one held the other's", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Trashed List pair", { lists: [["Holder", null], ["Spare", null], ["First", null]] });
  try {
    const [holder, first] = ["Holder", "First"].map((name) => f.lists.find((l) => l.name === name)!.id);
    await f.item("Seed tray", { listId: first! });
    await f.item("Cold frame", { listId: first! });
    await f.item("Holder's own", { listId: holder! });
    // First's Items wait in Holder, then Holder goes to the Trash with its own
    expect((await page.request.delete(`/api/lists/${first}?withItems=true`)).ok()).toBeTruthy();
    expect((await page.request.delete(`/api/lists/${holder}?withItems=true`)).ok()).toBeTruthy();

    await page.goto(`/archive?project=${f.slug}&tab=trash`);
    const trash = page.getByRole("list", { name: "Trash", exact: true });
    // A List's entry, by its name and Item count (its Items' rows name it too)
    const entry = (name: string, count: string) => trash.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) }).filter({ hasText: count });
    await expect(entry("Holder", "1 item")).toBeVisible();
    await expect(entry("First", "2 items")).toBeVisible();
    await expect(trash.getByRole("listitem").filter({ hasText: "Seed tray" })).toContainText("First");

    await entry("Holder", "1 item").getByRole("button", { name: "Restore", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Restored the List “Holder”" })).toBeVisible();
    // First and its Items are still in the Trash, still its own
    await expect(entry("First", "2 items")).toBeVisible();
    await expect(trash.getByRole("listitem").filter({ hasText: "Cold frame" })).toContainText("First");

    await entry("First", "2 items").getByRole("button", { name: "Restore", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Restored the List “First”" })).toBeVisible();
    await expect(trash).toHaveCount(0);
    await expect.poll(() => listNames(page, f.projectId)).toEqual(["Holder", "Spare", "First"]);

    await page.goto(`/${f.slug}?v=board`);
    await expect(column(page, "Holder").getByText("Holder's own")).toBeVisible();
    await expect(column(page, "Holder").getByText("Seed tray")).toHaveCount(0);
    await expect(column(page, "First").getByText("Seed tray")).toBeVisible();
    await expect(column(page, "First").getByText("Cold frame")).toBeVisible();
  } finally {
    await f.cleanup();
  }
});

// The bar's rules for its plain word buttons ("Empty trash") also took the Project filter's underline and chevron
test("Minimal's Project filter in the Trash is drawn like the selects in Settings", async ({ page }) => {
  await useScope(page, "minimal-light");
  await signIn(page);
  const look = (trigger: Locator) =>
    trigger.evaluate((el) => {
      const chevron = el.querySelector(":scope > svg:last-child")!;
      return { underline: getComputedStyle(el).boxShadow, chevron: getComputedStyle(chevron).display, size: chevron.getBoundingClientRect().width };
    });
  await page.goto("/settings?s=labels");
  const settings = page.locator(".td-settings-row-control .td-select-trigger").first();
  await expect(settings).toBeVisible();
  const expected = await look(settings);
  expect(expected.underline).toContain("inset");
  expect(expected.chevron).not.toBe("none");
  const filter = page.locator(".td-archive-bar").getByRole("combobox", { name: "Project" });
  // Loaded again if it stays on its placeholder, as it can when changes made elsewhere arrive while it loads
  await expect(async () => {
    await page.goto("/archive?tab=trash");
    await expect(filter).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 20_000 });
  expect(await look(filter)).toEqual(expected);
});
