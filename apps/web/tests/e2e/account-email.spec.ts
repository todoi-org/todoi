// Account emails end to end through the development transport (EMAIL_DIR): reset a password, change the
// sign-in email (after confirming it's you), the Email notifications switches, and deleting an account. Every account here is a fresh
// sign-up that trackAccounts removes afterwards (the deleted one is already gone).
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { checkA11y, confirmWithPassword, emailTo, freshProject, trackAccounts, useScope } from "./helpers";

trackAccounts(test);
const PASSWORD = "account-email-password";

async function signUp(page: Page, name = "Email test") {
  const email = `email-${nanoid(10).toLowerCase()}@example.test`;
  const r = await page.request.post("/api/auth/sign-up/email", { data: { name, email, password: PASSWORD } });
  expect(r.ok(), "sign-up").toBeTruthy();
  return { email };
}

test("reset a forgotten password through the emailed link", async ({ page }) => {
  await useScope(page, "minimal-light");
  const { email } = await signUp(page, "Reset test");
  await page.context().clearCookies();
  await page.goto(`/login?email=${encodeURIComponent(email)}`);
  await page.getByRole("button", { name: "Forgot password?", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);
  // The address rides in history state, not in the URL.
  expect(new URL(page.url()).search).toBe("");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  const mail = await emailTo(email, "Reset your Todoi password");
  expect(mail.text).toContain("The link works once and expires in 1 hour.");
  await page.goto(mail.link);
  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  expect(new URL(page.url()).searchParams.get("email")).toBeNull();
  await checkA11y(page, "reset new password");
  await page.getByLabel(/^New password/).fill("a brand new passphrase");
  await page.getByRole("button", { name: "Save password and log in" }).click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  expect(((await (await page.request.get("/api/me")).json()) as { email: string }).email).toBe(email);
  // The link worked once.
  await page.goto(mail.link);
  await expect(page.getByRole("heading", { name: "This reset link has expired" })).toBeVisible();
});

test("log in with an emailed login link, on another device, back where the log-in was headed", async ({ page, browser }) => {
  await useScope(page, "minimal-light");
  const { email } = await signUp(page, "Link test");
  await page.context().clearCookies();
  await page.goto("/login?next=%2Faccount%3Fs%3Dsignin");
  // The link needs only the email: an empty one is named, the password never.
  await page.getByRole("button", { name: "Email me a login link" }).click();
  await expect(page.getByLabel("Email")).toBeFocused();
  await expect(page.getByText("Enter your email address")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a login link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(page.getByText(`If ${email} has a Todoi account, a login link is on its way.`, { exact: false })).toBeVisible();
  await checkA11y(page, "login link sent");
  const mail = await emailTo(email, "Your Todoi login link");
  expect(mail.text).toContain("The link works once and expires in 15 minutes.");
  expect(new URL(mail.link).pathname).toBe("/login-link");

  // Opened on a device that never logged in: it opens the account, at the page the log-in was for.
  const other = await browser.newContext();
  const phone = await other.newPage();
  await phone.goto(mail.link);
  await expect(phone).toHaveURL(/\/account\?s=signin$/);
  expect(((await (await phone.request.get("/api/me")).json()) as { email: string }).email).toBe(email);
  await other.close();

  // The link worked once.
  await page.goto(mail.link);
  await expect(page.getByRole("heading", { name: "This login link has expired" })).toBeVisible();
  await checkA11y(page, "login link expired");
  await page.getByRole("button", { name: "Back to log in" }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});

test("change the sign-in email: confirm it's you, link to the new address, confirmed", async ({ page }) => {
  await useScope(page, "rounded-light");
  const { email } = await signUp(page, "Change test");
  const next = `new-${nanoid(8).toLowerCase()}@example.test`;
  // The sign-up's log-in isn't a confirmation: sending asks for the password first.
  await page.goto("/account?s=signin");
  await page.getByRole("button", { name: "Change email" }).click();
  const dialog = page.getByRole("dialog", { name: "Change email" });
  await expect(dialog.getByLabel("New email")).toBeFocused();
  await dialog.getByLabel("New email").fill(next);
  await dialog.getByRole("button", { name: "Send confirmation link" }).click();
  const confirm = page.getByRole("dialog", { name: "Confirm it's you" });
  await expect(confirm.getByText(/^To change your email, enter your password\./)).toBeVisible();
  await confirm.getByLabel(/^Password/).fill("not my password");
  await confirm.getByRole("button", { name: "Confirm" }).click();
  await expect(confirm.getByText("That password isn't right.")).toBeVisible();
  await confirm.getByLabel(/^Password/).fill(PASSWORD);
  await confirm.getByLabel(/^Password/).press("Enter");
  await expect(dialog.getByText("Check your inbox")).toBeVisible();
  await checkA11y(page, "change email sent");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(`${email} · Waiting for you to confirm ${next}`)).toBeVisible();

  const mail = await emailTo(next, "Confirm your new email for Todoi");
  expect(mail.text).toContain(`Until you confirm, you log in with ${email}.`);
  await page.goto(mail.link);
  await expect(page.getByRole("heading", { name: "Email changed" })).toBeVisible();
  await expect(page.getByText(next)).toBeVisible();
  await checkA11y(page, "email changed");
  await page.goto("/account?s=signin");
  await expect(page.getByText(`${next} · Verified`)).toBeVisible();
  await page.goto(mail.link);
  await expect(page.getByRole("heading", { name: "This link was already used" })).toBeVisible();
});

test("confirm the address, then the Email notifications switches save to the account", async ({ page }) => {
  await useScope(page, "minimal-dark");
  const { email } = await signUp(page, "Switches test");
  await page.goto("/settings?s=notifications");
  const group = page.getByRole("region", { name: "Email notifications" });
  await expect(group.getByRole("switch", { name: "Email me about invites" })).toBeDisabled();
  await group.getByRole("button", { name: "Send confirmation" }).click();
  await expect(group.getByText(`Sent. Open the link in the email to ${email}`)).toBeVisible();
  const mail = await emailTo(email, "Confirm your email for Todoi");
  await page.goto(mail.link);
  await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
  await page.goto("/settings?s=notifications");
  const comments = group.getByRole("switch", { name: "Email me about comments" });
  await expect(comments).toBeEnabled();
  await expect(comments).toHaveAttribute("aria-checked", "false");
  await comments.click();
  await expect.poll(async () => ((await (await page.request.get("/api/me")).json()) as { prefs: { emailComments: boolean } }).prefs.emailComments).toBe(true);
  await checkA11y(page, "email notifications");
  await page.reload();
  await expect(group.getByRole("switch", { name: "Email me about comments" })).toHaveAttribute("aria-checked", "true");
});

test("delete an account: review, typed email, signed out on the deleted page", async ({ page }) => {
  await useScope(page, "rounded-dark");
  const { email } = await signUp(page, "Delete test");
  const groupId = nanoid();
  expect((await page.request.post("/api/groups", { data: { id: groupId, name: "Going away", keyPrefix: "GA" } })).status()).toBe(201);
  const f = await freshProject(page, "Doomed", { groupId });
  await f.item("Last item");
  await page.goto("/account?s=data");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Delete account" });
  await expect(dialog.getByRole("button", { name: "Keep my account" })).toBeFocused();
  await expect(dialog.getByText(/Doomed/)).toBeVisible();
  await expect(dialog.getByText("1 project group you own")).toBeVisible();
  await checkA11y(page, "delete account review");
  await dialog.getByRole("button", { name: "Continue" }).click();
  const field = dialog.getByLabel("Account email");
  await expect(field).toBeFocused();
  const remove = dialog.getByRole("button", { name: "Delete account" });
  await expect(remove).toBeDisabled();
  await field.fill(email.toUpperCase());
  await remove.click();
  await confirmWithPassword(page, PASSWORD);
  await expect(page).toHaveURL(/\/account-deleted/);
  await expect(page.getByRole("heading", { name: "Your account is deleted" })).toBeVisible();
  await checkA11y(page, "account deleted");
  expect((await page.request.get("/api/me")).status()).toBe(401);
  expect((await page.request.get(`/api/projects/${f.projectId}`)).status()).toBe(404);
  const signIn = await page.request.post("/api/auth/sign-in/email", { data: { email, password: PASSWORD } });
  expect(signIn.ok()).toBeFalsy();
});

test("change password submits on Enter and resets after Cancel", async ({ page }) => {
  await signUp(page, "Change password test");
  await page.goto("/account?s=signin");
  const open = page.getByRole("button", { name: "Change password", exact: true });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Change password" });
  const current = dialog.getByLabel("Current password", { exact: true });
  const next = dialog.getByLabel("New password", { exact: true });
  await current.fill("incorrect password");
  await next.fill("a different password");
  await next.press("Enter");
  await expect(current).toHaveAttribute("aria-invalid", "true");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).last().click();
  await open.click();
  await expect(current).toHaveValue("");
  await expect(next).toHaveValue("");
  await current.fill(PASSWORD);
  await next.fill("a different password");
  await current.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Password updated" })).toBeVisible();
});
