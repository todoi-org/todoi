// A list takes its Status role from its name (docs/adr/0010): a list added in the app and named "Done" is linked to
// Done, a rename asks before it changes the items already there, and a role picked by hand survives a rename.
import { expect, test, type Page } from "@playwright/test";

import type { Item, ProjectDetail } from "../../src/client/data/api";
import { freshProject, keyOf, signIn } from "./helpers";

const lists = async (page: Page, projectId: string) => ((await (await page.request.get(`/api/projects/${projectId}`)).json()) as ProjectDetail).lists;
const roleOf = async (page: Page, projectId: string, name: string) => (await lists(page, projectId)).find((l) => l.name === name)?.statusRole;
const statuses = async (page: Page, projectId: string) => ((await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Item[]).map((it) => `${it.title}:${it.status}`).sort();
const column = (page: Page, name: string) => page.locator(`.td-list-column[data-list-name="${name}"]`);

/** Rename through the header: click the name (unless its field is open already, as on a just-added list), type, Enter. */
async function rename(page: Page, from: string, to: string) {
  const field = page.getByRole("textbox", { name: "List name" });
  const name = column(page, from).locator(".td-list-column-name");
  await field.or(name).first().waitFor();
  if (!(await field.isVisible())) await name.click();
  await field.fill(to);
  await field.press("Enter");
}

test("a list added in the app is linked once it is named like a Status, and the Item window then hides Status", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "List roles", { lists: [["To-do", "TODO"], ["Backlog", "BACKLOG"]] });
  try {
    await page.goto(`/${f.slug}?v=board`);
    await page.getByRole("button", { name: "Add List" }).click();
    await expect(column(page, "List 3")).toBeVisible();
    // The placeholder name reads as no Status: no role, a pool tint
    await expect(column(page, "List 3")).not.toHaveAttribute("data-status-role");
    await rename(page, "List 3", "Done");
    await expect(column(page, "Done")).toHaveAttribute("data-status-role", "DONE");
    await expect.poll(() => roleOf(page, f.projectId, "Done")).toBe("DONE");

    // An item added to it is Done, and with a role on every list the List field stands for the Status too
    const done = (await lists(page, f.projectId)).find((l) => l.name === "Done")!;
    const id = await f.item("Shipped the thing", { listId: done.id });
    expect(await statuses(page, f.projectId)).toEqual(["Shipped the thing:DONE"]);
    await page.goto(`/${f.slug}?item=${await keyOf(page, id)}&v=board`);
    const dialog = page.getByRole("dialog", { name: "Shipped the thing" });
    await expect(dialog.getByRole("combobox", { name: "Move to List. Sets Status, now Done" })).toBeVisible();
    await expect(dialog.getByRole("combobox", { name: /^(Status |No status)/ })).toHaveCount(0);

    // A list without a role changes nothing for this Item: its own list still sets its Status
    await page.keyboard.press("Escape");
    expect((await page.request.post("/api/lists", { data: { id: `${id.slice(0, 20)}n`, projectId: f.projectId, name: "Notes" } })).status()).toBe(201);
    const note = await f.item("A loose note", { listId: `${id.slice(0, 20)}n` });
    await page.goto(`/${f.slug}?item=${await keyOf(page, id)}&v=board`);
    await expect(dialog.getByRole("combobox", { name: "Move to List. Sets Status, now Done" })).toBeVisible();
    await expect(dialog.getByRole("combobox", { name: /^(Status |No status)/ })).toHaveCount(0);
    // …while an item in that list keeps an editable Status
    await page.goto(`/${f.slug}?item=${await keyOf(page, note)}&v=board`);
    await expect(page.getByRole("dialog", { name: "A loose note" }).getByRole("combobox", { name: "Status" })).toBeVisible();
  } finally {
    await f.cleanup();
  }
});

test("renaming a list that has items asks before it changes them", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "List roles", { lists: [["Stuff", null]] });
  try {
    await f.item("One");
    await f.item("Two");
    await page.goto(`/${f.slug}?v=board`);
    await rename(page, "Stuff", "In progress");
    const review = page.getByRole("alertdialog").or(page.getByRole("dialog")).filter({ hasText: "Apply Doing to the 2 items already in “In progress”?" });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Apply to existing Items" }).click();
    await expect(page.locator(".td-toast")).toContainText("Set 2 items in “In progress” to Doing");
    expect(await roleOf(page, f.projectId, "In progress")).toBe("DOING");
    expect(await statuses(page, f.projectId)).toEqual(["One:DOING", "Two:DOING"]);

    // "Future moves only" keeps the new name and role and leaves the items as they are
    await rename(page, "In progress", "Done");
    const again = page.getByRole("alertdialog").or(page.getByRole("dialog")).filter({ hasText: "Apply Done to the 2 items already in “Done”?" });
    await again.getByText("Future moves only", { exact: true }).click();
    await expect(column(page, "Done")).toHaveAttribute("data-status-role", "DONE");
    await expect.poll(() => roleOf(page, f.projectId, "Done")).toBe("DONE");
    expect(await statuses(page, f.projectId)).toEqual(["One:DOING", "Two:DOING"]);

    // A name that reads as no Status keeps the link, without asking
    await rename(page, "Done", "Finito");
    await expect(column(page, "Finito")).toHaveAttribute("data-status-role", "DONE");
  } finally {
    await f.cleanup();
  }
});

test("a role picked in the List's menu stays through a rename, and the List no longer shows as linked", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "List roles", { lists: [["Done", "DONE"]] });
  try {
    await page.goto(`/${f.slug}?v=board`);
    await page.getByRole("button", { name: "List actions for Done" }).click();
    await page.getByRole("menuitem", { name: "Status role" }).click();
    await page.getByRole("menuitemradio", { name: "None" }).or(page.getByRole("menuitem", { name: "None" })).first().click();
    await expect(column(page, "Done")).not.toHaveAttribute("data-status-role");
    await rename(page, "Done", "Done ✅");
    await expect(column(page, "Done ✅")).toBeVisible();
    await expect(column(page, "Done ✅")).not.toHaveAttribute("data-status-role");
    // The page shows an edit before the server has it: wait for the server's own answer
    await expect.poll(() => roleOf(page, f.projectId, "Done ✅")).toBeNull();
  } finally {
    await f.cleanup();
  }
});

test("a List added past the board's edge scrolls into view with its name field open", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await signIn(page);
  const f = await freshProject(page, "List edge", { lists: [["New", "NEW"], ["Backlog", "BACKLOG"], ["To-do", "TODO"], ["Doing", "DOING"], ["Done", "DONE"]] });
  try {
    await page.goto(`/${f.slug}?v=board`);
    await expect(column(page, "Done")).toBeVisible();
    const board = page.locator(".td-board");
    // Add List just past the edge: only its first 60px show, so the new column would land half outside
    await board.evaluate((el) => { const add = el.querySelector<HTMLElement>(".td-board-addlist")!; el.scrollLeft = add.offsetLeft - el.clientWidth + 60; });
    await page.locator(".td-board-addlist").click({ position: { x: 20, y: 20 } });
    const field = page.getByRole("textbox", { name: "List name" });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("List 6");
    // The whole new column is on screen, not half under the edge
    await expect.poll(async () => {
      const [b, c] = await Promise.all([board.boundingBox(), column(page, "List 6").boundingBox()]);
      return !!b && !!c && c.x >= b.x - 1 && c.x + c.width <= b.x + b.width + 1;
    }).toBe(true);
  } finally {
    await f.cleanup();
  }
});

test("a List the filter emptied says how many Items it hides, on the Board and in List view", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Filtered", { lists: [["To-do", "TODO"], ["Backlog", "BACKLOG"]] });
  try {
    await f.item("Pick the paint", { priority: "HIGH" });
    const backlog = f.lists.find((l) => l.name === "Backlog")!.id;
    for (const t of ["Order rotor blades", "Book the hangar"]) await f.item(t, { listId: backlog });
    // The emptied List doesn't look empty; the List with a match shows no line
    await page.goto(`/p/${f.projectId}?v=board&f=priority:High`);
    await expect(column(page, "Backlog").locator(".td-list-column-empty")).toHaveText("2 items hidden by the filter");
    await expect(column(page, "To-do").locator(".td-list-column-empty")).toHaveCount(0);
    await page.goto(`/p/${f.projectId}?v=list&f=priority:High`);
    await expect(page.locator(".td-list-section", { hasText: "Backlog" }).locator(".td-list-section-empty")).toHaveText("2 items hidden by the filter");
    // No filter, no line
    await page.goto(`/p/${f.projectId}?v=board`);
    await expect(column(page, "Backlog").getByText("Order rotor blades")).toBeVisible();
    await expect(page.locator(".td-list-column-empty")).toHaveCount(0);
  } finally {
    await f.cleanup();
  }
});

test("an Item whose List sets its Status is canceled and reopened from its ⋯ menu, staying in its List without a Canceled List (ADR 0012)", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Cancel in place", { lists: [["Doing", "DOING"], ["Done", "DONE"]] });
  try {
    const doing = (await lists(page, f.projectId)).find((l) => l.name === "Doing")!;
    const id = await f.item("Old analytics export", { listId: doing.id });
    const state = async () => ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Item[]).map((it) => `${it.listId === doing.id ? "Doing" : "elsewhere"}:${it.status}:${it.done}`);
    await page.goto(`/${f.slug}?item=${await keyOf(page, id)}&v=board`);
    const dialog = page.getByRole("dialog", { name: "Old analytics export" });
    await dialog.getByRole("button", { name: "Item options" }).click();
    await page.getByRole("menuitem", { name: "Cancel Item" }).click();
    await expect.poll(state).toEqual(["Doing:CANCELED:true"]);
    // The toast says where the card went
    await expect(page.locator(".td-toast").last()).toContainText("Canceled “Old analytics export” — stays in Doing");
    await dialog.getByRole("button", { name: "Item options" }).click();
    await page.getByRole("menuitem", { name: "Reopen" }).click();
    await expect.poll(state).toEqual(["Doing:DOING:false"]);
  } finally {
    await f.cleanup();
  }
});

test("Cancel Item on a card moves it to the Canceled List, and Undo brings it back with its Status", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Cancel to List", { lists: [["Doing", "DOING"], ["Done", "DONE"], ["Won't do", "CANCELED"]] });
  try {
    const all = await lists(page, f.projectId);
    const doing = all.find((l) => l.name === "Doing")!;
    await f.item("Keep me", { listId: doing.id });
    const id = await f.item("Old analytics export", { listId: doing.id });
    const state = async () => ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Item[]).filter((it) => it.id === id).map((it) => `${all.find((l) => l.id === it.listId)?.name}:${it.status}:${it.done}`);
    await page.goto(`/${f.slug}?v=board`);
    const card = column(page, "Doing").locator(".td-card", { hasText: "Old analytics export" });
    await card.hover();
    await card.getByRole("button", { name: "Item options" }).click();
    await page.getByRole("menuitem", { name: "Cancel Item" }).click();
    await expect(column(page, "Won't do").locator(".td-card", { hasText: "Old analytics export" })).toBeVisible();
    await expect.poll(state).toEqual(["Won't do:CANCELED:true"]);
    const toast = page.locator(".td-toast").last();
    await expect(toast).toContainText("Canceled “Old analytics export” — moved to Won't do");
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect.poll(state).toEqual(["Doing:DOING:false"]);
    await expect(column(page, "Doing").locator(".td-card")).toHaveText([/Keep me/, /Old analytics export/]);
  } finally {
    await f.cleanup();
  }
});
