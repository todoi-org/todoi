// Past the limit on invite emails (shared/inviteLimits.ts) the invite is still made: the toast says why it wasn't
// emailed, stays until dismissed, and the link is the admin's to send, from the toast or Pending invites.
import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";
import { Pool } from "pg";

import { INVITE_EMAILS_PER_DAY } from "../../src/shared/inviteLimits";
import { freshProject, trackAccounts } from "./helpers";

const accounts = trackAccounts(test);

test("an admin past the day's invite emails gets the link to send themselves", async ({ page }) => {
  const signedUp = await page.request.post("/api/auth/sign-up/email", { data: { name: "Busy inviter", email: `limit-${nanoid()}@example.test`, password: "invite-limit-password" } });
  expect(signedUp.ok()).toBeTruthy();
  const { user } = await signedUp.json();
  accounts.own(user.id);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  // Only the rows this test makes, by id; the account's cleanup takes the rest with it
  const seeded = Array.from({ length: INVITE_EMAILS_PER_DAY }, () => nanoid());
  try {
    // As if they'd opened the confirmation link (inviting needs it), and sent a day's invite emails
    await pool.query("update users set email_verified = true where id = $1", [user.id]);
    await pool.query("insert into invite_emails (id, inviter_id, address, sent_at) select unnest($1::text[]), $2, 'sent-' || unnest($1::text[]) || '@example.test', now() - interval '1 hour'", [seeded, user.id]);
    const groupId = nanoid();
    expect((await page.request.post("/api/groups", { data: { id: groupId, name: "Invite limits", keyPrefix: "IL" } })).status()).toBe(201);
    const f = await freshProject(page, "Invite limit", { groupId });

    await page.goto(`/p/${f.projectId}`);
    await page.locator('button[data-menu="members"]').click();
    await page.getByRole("button", { name: "Invite members…", exact: true }).click();
    const address = `over-${nanoid()}@example.test`;
    await page.getByRole("textbox", { name: "Invite by email" }).fill(address);
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    const toast = page.getByRole("status").filter({ hasText: "Todoi has sent 50 invite emails for you in the last 24 hours, the most per account." });
    await expect(toast).toContainText(/(Copied the invite link\. Send it to them yourself\.|Copy the link to send it yourself\.)$/);
    await expect(page.getByRole("region", { name: "Pending invites" }).getByText(address)).toBeVisible();
    // It stays: there's more to read than in the usual toast
    await page.waitForTimeout(6000);
    await expect(toast).toBeVisible();
    // Nothing was recorded as sent for it
    expect((await pool.query("select count(*)::int as n from invite_emails where address = $1", [address])).rows[0].n).toBe(0);
  } finally {
    await pool.query("delete from invite_emails where id = any($1)", [seeded]);
    await pool.end();
  }
});
