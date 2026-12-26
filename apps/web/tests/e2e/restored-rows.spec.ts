// A label or a List deleted and put back keeps its id, and other browsers remember it from before: it shows there again
// without a reload, and can be changed from there as well as here.
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { freshProject, signIn } from "./helpers";

/** The changes the server refused as made elsewhere, for all these pages */
function refusals(...pages: Page[]) {
  const refused: string[] = [];
  for (const p of pages) p.on("response", (r) => void (r.status() === 409 && refused.push(`${r.request().method()} ${new URL(r.url()).pathname}`)));
  return refused;
}

test("a label renamed in one browser, deleted and undone in another, is there again in both tabs of the first", async ({ page, browser }) => {
  await signIn(page);
  const f = await freshProject(page, "Label back");
  const elsewhere = await browser.newContext({ baseURL: test.info().project.use.baseURL, storageState: await page.context().storageState() });
  try {
    const id = nanoid();
    expect((await page.request.post("/api/labels", { data: { id, projectId: f.projectId, name: "Spring", color: "teal" } })).status()).toBe(201);
    const [there, tab] = [await elsewhere.newPage(), await elsewhere.newPage()];
    const refused = refusals(page, there, tab);
    const options = (p: Page, name: string) => p.getByRole("button", { name: `Options for ${name}`, exact: true });
    const rename = async (p: Page, from: string, to: string) => {
      await options(p, from).click();
      await p.getByRole("menuitem", { name: "Name and color" }).click();
      const field = p.getByRole("textbox", { name: "Label name" });
      await field.fill(to);
      await field.press("Enter");
      await expect(options(p, to)).toBeVisible();
      await expect(field).toHaveCount(0);
    };
    for (const p of [page, there, tab]) {
      // The Project last open is the one Labels opens on
      await p.goto(`/${f.slug}?v=list`);
      await expect(p.getByRole("button", { name: `Rename Project: ${f.name}` })).toBeVisible();
      await p.goto("/settings?s=labels");
      await expect(options(p, "Spring")).toBeVisible();
    }
    await rename(there, "Spring", "Summer");
    await rename(there, "Summer", "Autumn");
    await expect(options(page, "Autumn")).toBeVisible();

    await options(page, "Autumn").click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    for (const p of [there, tab]) await expect(options(p, "Autumn")).toHaveCount(0);
    await page.locator(".td-toast").getByRole("button", { name: "Undo" }).click();
    for (const p of [page, there, tab]) await expect(options(p, "Autumn")).toBeVisible();

    // Its later changes arrive, and it can be renamed from the browsers that knew it
    await rename(page, "Autumn", "Winter");
    for (const p of [there, tab]) await expect(options(p, "Winter")).toBeVisible();
    await rename(tab, "Winter", "Year");
    for (const p of [page, there]) await expect(options(p, "Year")).toBeVisible();
    expect(refused).toEqual([]);
  } finally {
    await elsewhere.close();
    await f.cleanup();
  }
});

test("a List renamed here can be deleted, undone, restored from the Trash and renamed again", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "List back", { lists: [["To-do", "TODO"], ["Ideas", null]] });
  try {
    const refused = refusals(page);
    const actions = (name: string) => page.getByRole("button", { name: `List actions for ${name}`, exact: true });
    const act = async (name: string, item: string) => {
      await actions(name).click();
      await page.getByRole("menuitem", { name: item, exact: true }).click();
    };
    const rename = async (from: string, to: string) => {
      const answer = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith(`/api/lists/${f.lists[1]!.id}`));
      await act(from, "Rename");
      const field = page.getByRole("textbox", { name: "List name" });
      await field.fill(to);
      await field.press("Enter");
      expect((await answer).status(), `renaming ${from}`).toBe(200);
      await expect(actions(to)).toBeVisible();
    };
    await page.goto(`/${f.slug}?v=board`);
    await rename("Ideas", "Plans");
    await act("Plans", "Delete List");
    await expect(actions("Plans")).toHaveCount(0);
    await page.locator(".td-toast").getByRole("button", { name: "Undo" }).click();
    await expect(page.locator(".td-toast")).toContainText("Undid");
    await expect(actions("Plans")).toBeVisible();
    await rename("Plans", "Later");

    // With an Item in it, it goes to the Trash and comes back from there
    await f.item("Goes with its List", { listId: f.lists[1]!.id });
    await page.reload();
    await expect(page.locator(".td-card", { hasText: "Goes with its List" })).toBeVisible();
    await act("Later", "Delete List");
    const ask = page.getByRole("alertdialog");
    await ask.getByRole("radio", { name: /Delete it too/ }).check();
    // The List leaves the Board at once, while its deletion is still being stored for sending: a page that left then
    // took the deletion with it. A person is asked before leaving (useLeaveGuard); goto isn't. So wait for the server's answer.
    const deleted = page.waitForResponse((r) => r.request().method() === "DELETE" && r.url().includes(`/api/lists/${f.lists[1]!.id}`));
    await ask.getByRole("button", { name: "Delete List" }).click();
    expect((await deleted).status(), "deleting Later").toBe(200);
    await expect(actions("Later")).toHaveCount(0);
    await page.goto(`/archive?tab=trash&project=${f.slug}`);
    const entry = page.locator(".td-archive-row", { hasText: "Later" }).filter({ hasNotText: "Goes with" });
    await entry.getByRole("button", { name: "Restore" }).click();
    await expect(page.locator(".td-toast")).toContainText("Restored the List");
    await page.goto(`/${f.slug}?v=board`);
    await expect(page.locator(".td-card", { hasText: "Goes with its List" })).toBeVisible();
    await rename("Later", "Ideas again");
    expect(refused).toEqual([]);
  } finally {
    await f.cleanup();
  }
});
