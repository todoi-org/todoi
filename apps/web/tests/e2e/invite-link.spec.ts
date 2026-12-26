import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { checkA11y, freshProject, projectBar, signIn, trackAccounts } from "./helpers";

// The Project's invite link (Project settings › Members › Invite link): one link several people join with, the link
// to post in a group chat, since its preview names the Project. Made from the Members menu's "Copy invite link" or the
// settings row; it stays open after people join, and Reset stops the one that was shared.
const accounts = trackAccounts(test);

async function newcomer(page: Page, name: string) {
  const response = await page.request.post("/api/auth/sign-up/email", { data: { name, email: `link-${nanoid().toLowerCase()}@example.test`, password: "invite-link-password" } });
  expect(response.ok()).toBeTruthy();
  accounts.own(((await response.json()) as { user: { id: string } }).user.id);
}

test("an admin copies the invite link, two people join with it, and Reset stops it", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);
  const f = await freshProject(page, "Invite link");
  try {
    await page.goto(`/p/${f.projectId}?v=list`);
    const members = projectBar(page).locator('button[data-tip="Members"]');
    await members.click();
    const menu = page.getByRole("dialog", { name: "Project members and sharing" });
    const copyRow = menu.getByRole("button", { name: /^Copy invite link/ });
    await expect(copyRow).toContainText("Its preview names the Project");
    await copyRow.click();
    await expect(page.getByRole("status").filter({ hasText: "Copied the invite link. Anyone with it can join as Editor." })).toBeVisible();
    const url = await page.evaluate(() => navigator.clipboard.readText());
    expect(url).toMatch(/\/i\/[A-Za-z0-9_-]{12}$/);
    const code = url.split("/").at(-1)!;

    // Two people join with the one link; it stays open for the next
    for (const name of ["Ann Link", "Ben Link"]) {
      const theirs = await browser.newContext();
      accounts.watch(theirs);
      const visitor = await theirs.newPage();
      await newcomer(visitor, name);
      await visitor.goto(`/i/${code}`);
      await visitor.getByRole("button", { name: "Accept invite" }).click();
      await expect(visitor.getByRole("heading", { name: "You're in" })).toBeVisible();
      await theirs.close();
    }

    // The Members menu has no Pending invites row for the link alone; the settings row says how many joined
    await page.reload();
    await members.click();
    await expect(menu.getByRole("button", { name: "Invite members…" })).toBeVisible();
    await expect(menu.getByRole("button", { name: /^Pending invites/ })).toHaveCount(0);
    await menu.getByRole("button", { name: "Invite members…" }).click();
    const panel = page.getByRole("dialog", { name: new RegExp(f.name) });
    const row = panel.locator('[data-setting="invite-link"]');
    await expect(row).toContainText("2 joined · Expires");
    await expect(panel.getByRole("list", { name: "Members" }).getByRole("listitem")).toHaveCount(3);
    await expect(panel.getByRole("region", { name: "Pending invites" })).toHaveCount(0);
    await checkA11y(page, "project settings invite link");
    await panel.getByRole("region", { name: /^Members/ }).screenshot({ path: ".tmp/invite/invite-link-row.png" });

    // Its role changes in place: the same link, Viewer from now on
    await row.getByRole("combobox", { name: "Invite link role" }).click();
    await page.getByRole("option", { name: /Viewer/ }).click();
    await expect(row.getByRole("combobox", { name: "Invite link role" })).toContainText("Viewer");

    // Reset asks first, then the shared link stops and a new one is copied
    await row.getByRole("button", { name: "Reset" }).click();
    await expect(row).toContainText("Reset the link? The one you shared stops working.");
    await row.getByRole("button", { name: "Reset link" }).click();
    await expect(row).toContainText("0 joined · Expires");
    const next = await page.evaluate(() => navigator.clipboard.readText());
    expect(next).not.toBe(url);
    const stranger = await browser.newContext();
    const late = await stranger.newPage();
    await late.goto(`/i/${code}`);
    await expect(late.getByRole("heading", { name: "This invite was withdrawn" })).toBeVisible();
    await stranger.close();
  } finally {
    await f.cleanup();
  }
});
