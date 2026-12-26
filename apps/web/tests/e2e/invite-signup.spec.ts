// Someone who signs up from the invite email has proven the mailbox, so Accept
// joins at once and the address counts as confirmed. The inviter's copy of the link still needs a confirmed address.
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";
import { Pool } from "pg";

import { emailTo, freshProject, trackAccounts } from "./helpers";

const accounts = trackAccounts(test);

async function inviter(page: Page) {
  const response = await page.request.post("/api/auth/sign-up/email", { data: { name: "Inviter", email: `inviter-${nanoid()}@example.test`, password: "invite-test-password" } });
  expect(response.ok()).toBeTruthy();
  const { user } = await response.json();
  accounts.own(user.id);
  // As if they'd opened the confirmation link: inviting needs it.
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query("update users set email_verified = true where id=$1", [user.id]);
  await pool.end();
}

async function signUpFromInvite(page: Page, link: string, email: string) {
  await page.goto(link);
  // The emailed link knows the address has no account yet: sign-up is the one way in, log-in would be a dead end.
  await expect(page.getByText(`The invite was sent to ${email}, which has no Todoi account yet`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in to accept" })).toHaveCount(0);
  await page.screenshot({ path: ".tmp/invite/signup-landing.png" });
  await page.getByRole("button", { name: "Create an account to accept", exact: true }).click();
  await expect(page.getByText("Create an account to accept the invite.")).toBeVisible();
  await page.getByLabel("Name").fill("Invitee");
  await page.getByLabel("Password", { exact: true }).fill("invite-test-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: "Accept invite" })).toBeVisible();
}

test("signing up from the invite email joins at Accept and confirms the address", async ({ page, browser }) => {
  await inviter(page);
  const groupId = nanoid();
  expect((await page.request.post("/api/groups", { data: { id: groupId, name: "Invites", keyPrefix: "IV" } })).status()).toBe(201);
  const f = await freshProject(page, "Invite sign-up", { groupId });
  const email = `invitee-${nanoid(8).toLowerCase()}@example.test`;
  expect((await page.request.post(`/api/projects/${f.projectId}/invites`, { data: { email, role: "editor" } })).status()).toBe(201);
  const mail = await emailTo(email, `Inviter invited you to “${f.name}” on Todoi`);
  expect(new URL(mail.link).searchParams.get("m")).toBeTruthy();

  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  accounts.watch(context);
  try {
    const invitee = await context.newPage();
    await signUpFromInvite(invitee, mail.link, email);
    await invitee.getByRole("button", { name: "Accept invite" }).click();
    await expect(invitee.getByRole("heading", { name: "You're in" })).toBeVisible();
    await invitee.screenshot({ path: ".tmp/invite/signup-accepted.png" });
    const picker = invitee.getByRole("dialog", { name: "Welcome to Todoi" });
    await expect(picker).toHaveCount(0);
    await invitee.getByRole("button", { name: "Open Project" }).click();
    await expect(picker).toBeVisible();
    await invitee.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    const me = await (await invitee.request.get("/api/me")).json();
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const { rows } = await pool.query("select email_verified from users where id=$1", [me.id ?? me.user?.id]);
    await pool.end();
    expect(rows[0]?.email_verified).toBe(true);
    expect((await invitee.request.get(`/api/projects/${f.projectId}`)).status()).toBe(200);
  } finally { await context.close(); }

  // The inviter's copy of the link (no proof of the mailbox) still asks the newcomer to confirm first.
  const other = `invitee-${nanoid(8).toLowerCase()}@example.test`;
  const copied = await (await page.request.post(`/api/projects/${f.projectId}/invites`, { data: { email: other, role: "viewer" } })).json();
  expect(new URL(copied.url).searchParams.has("m")).toBe(false);
  const second = await browser.newContext();
  accounts.watch(second);
  try {
    const person = await second.newPage();
    await person.goto(copied.url);
    await person.getByRole("button", { name: "Create an account" }).click();
    await person.getByLabel("Name").fill("Copied link");
    await person.getByLabel("Password", { exact: true }).fill("invite-test-password");
    await person.getByRole("button", { name: "Create account" }).click();
    await person.getByRole("button", { name: "Accept invite" }).click();
    await expect(person.getByText(/confirm your email address first/)).toBeVisible();
    expect((await person.request.get(`/api/projects/${f.projectId}`)).status()).toBe(403);
  } finally { await second.close(); }
});
