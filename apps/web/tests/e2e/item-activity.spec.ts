// Field edits leave a line in the Item's Activity: priority, due date and assignees, as Status
// changes and renames did. An edit right after adding is part of the "added" line, so the Item here is made "earlier".
import { expect, test } from "@playwright/test";
import { Pool } from "pg";

import { freshProject, keyOf, signIn } from "./helpers";

test("a priority and a due date change show in the Item's Activity", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Field activity");
  try {
    const id = await f.item("Book the hangar slot", { listId: f.lists[0]!.id });
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    try {
      await pool.query("update activity set created_at = now() - interval '10 minutes' where item_id = $1", [id]);
    } finally {
      await pool.end();
    }
    expect((await page.request.patch(`/api/items/${id}`, { data: { priority: "HIGH", dueDate: "2026-12-18" } })).ok()).toBeTruthy();
    await page.goto(`/${f.slug}?item=${await keyOf(page, id)}&v=board`);
    const dialog = page.getByRole("dialog", { name: "Book the hangar slot" });
    await expect(dialog.getByText("set the priority to High")).toBeVisible();
    await expect(dialog.getByText("set the due date to Dec 18, 2026")).toBeVisible();
    const log = (await (await page.request.get(`/api/activity?projectId=${f.projectId}`)).json()) as Array<{ text: string }>;
    expect(log.map((e) => e.text)).toContain("set the priority of “Book the hangar slot” to High");
  } finally {
    await f.cleanup();
  }
});
