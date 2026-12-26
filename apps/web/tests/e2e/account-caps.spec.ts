// The guest and account caps in the app, here an account's Projects cap (shared/accountLimits.ts, todoi_account_limit): Settings shows how many Projects the
// account is in of the most it may have, and at the most, New Project says why it can't make one and makes nothing. The
// account's other 999 Projects are written straight to the database (they are its own; trackAccounts removes them).
import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";
import { Pool } from "pg";

import { trackAccounts, useScope } from "./helpers";

trackAccounts(test);
const MESSAGE = "You're in 1,000 projects, the most an account can have. Leave or delete a Project to add another.";

test("an account in 1,000 Projects sees it in Settings and is told so in New Project, and nothing is made", async ({ page }) => {
  await useScope(page, "minimal-light");
  const email = `caps-${nanoid(10).toLowerCase()}@example.test`;
  const signedUp = await page.request.post("/api/auth/sign-up/email", { data: { name: "Capped", email, password: "account-caps-test-password" } });
  expect(signedUp.ok(), "sign-up").toBeTruthy();
  const { user } = (await signedUp.json()) as { user: { id: string } };
  const groupId = nanoid();
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query("insert into groups (id, name, key_prefix, owner_id) values ($1, 'Plenty', 'PL', $2)", [groupId, user.id]);
    const { rows } = await pool.query<{ n: number }>("select todoi_account_projects($1) as n", [user.id]);
    const missing = 1000 - Number(rows[0]!.n);
    await pool.query("insert into projects (id, group_id, name) select $1 || '-' || g, $1, 'Project ' || g from generate_series(1, $2::int) g", [groupId, missing]);
    await pool.query("insert into members (project_id, user_id, role) select $1 || '-' || g, $2, 'owner' from generate_series(1, $3::int) g", [groupId, user.id, missing]);
  } finally {
    await pool.end();
  }

  await page.goto("/settings?s=storage");
  await expect(page.getByText("1,000 of 1,000", { exact: true })).toBeVisible();

  await page.goto("/projects");
  await page.getByRole("main").getByRole("button", { name: "New Project", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New Project" });
  const name = `One too many ${nanoid(6)}`;
  await dialog.getByRole("textbox", { name: "Project name" }).fill(name);
  await dialog.getByRole("button", { name: "Create Project" }).click();
  // With 1,000 Projects on screen the refusal takes a few seconds to show.
  await expect(dialog).toContainText(MESSAGE, { timeout: 30_000 });
  await expect(dialog).toBeVisible();
  const groups = (await (await page.request.get("/api/groups")).json()) as Array<{ projects: Array<{ name: string }> }>;
  expect(groups.flatMap((g) => g.projects).some((p) => p.name === name)).toBe(false);
  // Nothing waits in the outbox, and the message isn't said twice.
  await page.goto("/settings?s=storage");
  await expect(page.getByText(/Nothing waiting to be sent/)).toBeVisible();
});
