// "Show closed Items" where the Board is: a switch in the Filter menu, and a quiet
// "N closed items hidden" line in a column whose closed Items it keeps out, which shows them. Each test runs in a
// fresh guest workspace (its own account and prefs), removed afterwards.
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { projectIdOnPage, trackAccounts } from "./helpers";

trackAccounts(test);

const prefs = async (page: Page) => (await (await page.request.get("/api/me")).json()).prefs as Record<string, unknown>;

async function boardWithClosedItems(page: Page) {
  await page.goto("/");
  const projectId = await projectIdOnPage(page);
  const project = (await (await page.request.get(`/api/projects/${projectId}`)).json()) as { lists: Array<{ id: string; name: string }> };
  const list = project.lists[0]!;
  for (const title of ["Closed one", "Closed two"]) {
    const id = nanoid();
    await page.request.post("/api/items", { data: { id, title, listId: list.id } });
    await page.request.patch(`/api/items/${id}`, { data: { done: true } });
  }
  await page.request.post("/api/items", { data: { id: nanoid(), title: "Still open", listId: list.id } });
  await page.goto(`/p/${projectId}?v=board`);
  return { column: page.locator(`.td-list-column[data-list-name="${list.name}"]`) };
}

test("the Filter menu turns Show closed Items off and on, and a column says how many closed Items it hides", async ({ page }) => {
  const { column } = await boardWithClosedItems(page);
  await expect(column.getByText("Closed one")).toBeVisible();
  // Nothing hidden: no line
  await expect(column.locator(".td-list-column-closed")).toHaveCount(0);

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  const sw = page.getByRole("switch", { name: "Show closed Items" });
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await expect.poll(async () => (await prefs(page)).showCompleted).toBe(false);
  await page.keyboard.press("Escape");

  await expect(column.getByText("Closed one")).toHaveCount(0);
  await expect(column.getByText("Still open")).toBeVisible();
  const line = column.getByRole("button", { name: "2 closed items hidden" });
  await expect(line).toBeVisible();
  await line.click();
  await expect(column.getByText("Closed one")).toBeVisible();
  await expect(line).toHaveCount(0);
  await expect.poll(async () => (await prefs(page)).showCompleted).toBe(true);
});
