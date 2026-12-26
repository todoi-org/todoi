// Settings › Labels: it opens on the Project you were last in, counts each labelled Item once,
// Enter in the name field makes the label, and deleting a label that is on Items asks first and can be undone.
import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";

import { freshProject, signIn } from "./helpers";

test("Labels: opens on the last Project, counts Items once, Enter creates, delete asks and undoes", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Settings labels");
  const other = await freshProject(page, "Other labels");
  try {
    const [red, blue] = [nanoid(), nanoid()];
    for (const [id, name] of [[red, "red"], [blue, "blue"]] as const) expect((await page.request.post("/api/labels", { data: { id, projectId: f.projectId, name, color: "teal" } })).status()).toBe(201);
    const both = await f.item("Both labels");
    const one = await f.item("One label");
    expect((await page.request.put(`/api/items/${both}/labels`, { data: { labelIds: [red, blue] } })).ok()).toBeTruthy();
    expect((await page.request.put(`/api/items/${one}/labels`, { data: { labelIds: [red] } })).ok()).toBeTruthy();

    // Last in this Project, so Labels opens on it
    await page.goto(`/p/${f.projectId}?v=list`);
    await expect(page.locator(".td-list-row[data-drag-id]", { hasText: "Both labels" })).toBeVisible();
    await page.goto("/settings?s=labels");
    await expect(page.getByRole("combobox", { name: "Project" })).toContainText("Settings labels");
    // 2 labels on 2 Items: three label uses, two labelled Items
    await expect(page.getByText("2 labels · 2 labeled items")).toBeVisible();

    // Enter in the name field creates the label
    await page.getByRole("button", { name: "New label" }).click();
    await page.getByRole("textbox", { name: "Label name" }).fill("green");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Label name" })).toHaveCount(0);
    await expect(page.getByText("3 labels · 2 labeled items")).toBeVisible();

    // A label on Items asks first; Undo puts it back on them
    await page.getByRole("button", { name: "Options for red" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("It's on 2 items, and comes off them.");
    await ask.getByRole("button", { name: "Delete label" }).click();
    const toast = page.locator(".td-toast");
    await expect(toast).toContainText("Deleted the label red — removed from 2 items");
    // Another Project picked before Undo: the label still goes back where it came from
    // The trigger, not the search field of its popup (also a "Project" combobox while it closes)
    const picker = page.getByRole("region", { name: "Project" }).getByRole("combobox", { name: "Project" });
    await picker.click();
    await page.getByRole("option", { name: other.name }).click();
    await expect(picker).toContainText(other.name);
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect(toast).toContainText("Undid");
    const back = (await (await page.request.get(`/api/labels?projectId=${f.projectId}`)).json()) as Array<{ id: string }>;
    expect(back.map((l) => l.id)).toContain(red);
    expect(((await (await page.request.get(`/api/labels?projectId=${other.projectId}`)).json()) as unknown[]).length).toBe(0);
    const items = (await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ id: string; labelIds: string[] }>;
    expect([both, one].map((id) => items.find((it) => it.id === id)!.labelIds.includes(red))).toEqual([true, true]);
  } finally {
    await f.cleanup();
    await other.cleanup();
  }
});
