// "New List" in the Item overlay's List picker: the row under the Project's last List turns into a
// name field; ↵ makes the List and moves the Item into it, Escape steps back and makes nothing, and someone who may
// not add Lists (a Viewer) has no such row, while the server refuses them too. Spec: DESIGN.md › Item overlay.
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import type { Item, ProjectDetail } from "../../src/client/data/api";
import { freshProject, keyOf, signIn, trackAccounts } from "./helpers";

const accounts = trackAccounts(test);
const detail = async (page: Page, projectId: string) => (await (await page.request.get(`/api/projects/${projectId}`)).json()) as ProjectDetail;
const listOf = async (page: Page, projectId: string, itemId: string) => {
  const items = (await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Item[];
  const listId = items.find((it) => it.id === itemId)?.listId;
  return (await detail(page, projectId)).lists.find((l) => l.id === listId)?.name;
};

test("New List in the List picker makes the List and moves the Item; Escape makes nothing", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "New List", { lists: [["To do", "TODO"], ["Doing", "DOING"]] });
  try {
    const id = await f.item("Plan the hangar visit");
    await page.goto(`/${f.slug}?item=${await keyOf(page, id)}&v=board`);
    const dialog = page.getByRole("dialog", { name: "Plan the hangar visit" });
    const picker = dialog.locator('button[role="combobox"][aria-label^="Move to List"]');
    await expect(picker).toHaveText("List: To do");

    // Escape steps back to the row, a second Escape closes the picker and leaves the Item open; nothing is made
    await picker.click();
    await page.getByRole("button", { name: "New List" }).click();
    const field = page.getByRole("textbox", { name: "New List" });
    await expect(field).toBeFocused();
    await field.fill("Research");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "New List" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(dialog).toBeVisible();
    expect((await detail(page, f.projectId)).lists.map((l) => l.name)).toEqual(["To do", "Doing"]);

    // From the keyboard: Tab reaches the row after the Lists; ↵ makes the List, at the end, with the Item in it
    await picker.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    // The popup takes focus a moment after it shows; a Tab before that would leave from the trigger
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest(".td-popover"))).toBe(true);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "New List" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.type("  Research  ");
    await page.keyboard.press("Enter");
    await expect(picker).toHaveText("List: Research");
    await expect(dialog).toBeVisible();
    await expect(page.getByText("Moved “Plan the hangar visit” to Research")).toBeVisible();
    await expect.poll(async () => (await detail(page, f.projectId)).lists.map((l) => l.name)).toEqual(["To do", "Doing", "Research"]);
    await expect.poll(() => listOf(page, f.projectId, id)).toBe("Research");

    // A name the picker already shows (case and spaces aside) moves the Item there: no second "Doing"
    await picker.click();
    await page.getByRole("button", { name: "New List" }).click();
    await page.keyboard.type(" doing");
    await page.keyboard.press("Enter");
    await expect(picker).toHaveText("List: Doing");
    await expect.poll(() => listOf(page, f.projectId, id)).toBe("Doing");
    expect((await detail(page, f.projectId)).lists.map((l) => l.name)).toEqual(["To do", "Doing", "Research"]);

    // The board shows the new List as its last column
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".td-list-column").last()).toContainText("Research");
  } finally {
    await f.cleanup();
  }
});

test("offline, New List shows the List and the Item in it at once, and both reach the server in order", async ({ page, context }) => {
  await signIn(page);
  const f = await freshProject(page, "New List offline", { lists: [["To do", "TODO"]] });
  try {
    const id = await f.item("Call the insurer");
    await page.goto(`/${f.slug}?item=${await keyOf(page, id)}&v=board`);
    const dialog = page.getByRole("dialog", { name: "Call the insurer" });
    const picker = dialog.locator('button[role="combobox"][aria-label^="Move to List"]');
    await expect(picker).toHaveText("List: To do");
    await context.setOffline(true);
    await picker.click();
    await page.getByRole("button", { name: "New List" }).click();
    await page.keyboard.type("Waiting");
    await page.keyboard.press("Enter");
    await expect(picker).toHaveText("List: Waiting");
    await page.keyboard.press("Escape");
    await expect(page.locator(".td-list-column").last()).toContainText("Call the insurer");
    await context.setOffline(false);
    await expect.poll(() => listOf(page, f.projectId, id), { timeout: 20_000 }).toBe("Waiting");
  } finally {
    await context.setOffline(false);
    await f.cleanup();
  }
});

test("a Viewer has no New List row, and the server refuses them a List", async ({ page, browser }) => {
  await signIn(page);
  const f = await freshProject(page, "New List viewer", { lists: [["To do", "TODO"], ["Doing", "DOING"]] });
  const other = await browser.newContext();
  accounts.watch(other);
  const viewer = await other.newPage();
  try {
    const id = await f.item("Check the rotor blades");
    const email = `viewer-${nanoid()}@example.test`;
    const signedUp = await viewer.request.post("/api/auth/sign-up/email", { data: { name: "Vera Viewer", email, password: "new-list-viewer-password" } });
    expect(signedUp.ok()).toBeTruthy();
    const { user } = await signedUp.json();
    accounts.own(user.id);
    expect((await page.request.put(`/api/projects/${f.projectId}/members/${user.id}`, { data: { role: "viewer" } })).status()).toBe(200);

    await viewer.goto(`/${f.slug}?item=${await keyOf(page, id)}&v=board`);
    await viewer.getByRole("dialog", { name: "Check the rotor blades" }).getByRole("combobox", { name: /^Move to List/ }).click();
    await expect(viewer.getByRole("option", { name: "Doing" })).toBeVisible();
    await expect(viewer.getByRole("button", { name: "New List" })).toHaveCount(0);
    expect((await viewer.request.post("/api/lists", { data: { id: nanoid(), projectId: f.projectId, name: "Sneaky" } })).status()).toBe(403);
  } finally {
    await other.close();
    await f.cleanup();
  }
});
