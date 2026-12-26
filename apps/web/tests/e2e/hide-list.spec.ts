// Hide List hides a List for everyone in the Project: in a Project shared with others it asks
// first, naming how many people it reaches; alone, it hides at once with the usual toast and Undo.
import { expect, test, type Page } from "@playwright/test";

import type { ProjectDetail } from "../../src/client/data/api";
import { freshProject, seedProjectId, signIn } from "./helpers";

const hidden = async (page: Page, projectId: string, name: string) => ((await (await page.request.get(`/api/projects/${projectId}`)).json()) as ProjectDetail).lists.find((l) => l.name === name)?.hidden;

async function hideFromMenu(page: Page, name: string) {
  await page.getByRole("button", { name: `List actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Hide List" }).click();
}

test("Hide List asks first in a shared Project, naming how many people it hides the List for", async ({ page }) => {
  await signIn(page);
  const seed = (await (await page.request.get(`/api/projects/${await seedProjectId(page)}`)).json()) as ProjectDetail;
  const sam = seed.members.find((m) => m.role !== "owner")!;
  const f = await freshProject(page, "Hide shared", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
  try {
    expect((await page.request.put(`/api/projects/${f.projectId}/members/${sam.userId}`, { data: { role: "editor" } })).ok()).toBeTruthy();
    await page.goto(`/${f.slug}?v=board`);
    await hideFromMenu(page, "Doing");
    const dialog = page.getByRole("alertdialog", { name: "Hide “Doing” for all 2 people in this Project?" });
    await expect(dialog).toBeVisible();
    // Cancel leaves it
    await dialog.getByText("Cancel", { exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await hidden(page, f.projectId, "Doing")).toBe(false);
    await hideFromMenu(page, "Doing");
    await page.getByRole("alertdialog").getByRole("button", { name: "Hide List" }).click();
    await expect.poll(() => hidden(page, f.projectId, "Doing")).toBe(true);
    await expect(page.locator('.td-list-column[data-list-name="Doing"]')).toHaveCount(0);
  } finally {
    await f.cleanup();
  }
});

test("Hide List hides at once in a Project only you are in", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Hide alone", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
  try {
    await page.goto(`/${f.slug}?v=board`);
    await hideFromMenu(page, "Doing");
    await expect.poll(() => hidden(page, f.projectId, "Doing")).toBe(true);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.locator(".td-toast").last()).toContainText("Hid “Doing” for everyone in this Project");
  } finally {
    await f.cleanup();
  }
});
