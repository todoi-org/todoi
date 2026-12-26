// An operator suspends an account (server/services/suspension.ts) while its person has todoi open: the tab's next
// request shows the suspended page in place of the app, with whom to ask and Log out, not toasts or a broken screen. Logging in again shows the same page on the log-in screen, with the way back to the form.
import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";

import { DEV_USER } from "../../src/shared/devUser";
import { emailTo, pinAppearance, trackAccounts } from "./helpers";

const password = "suspension-test-password";
const { own } = trackAccounts(test);

test("a signed-in person who is suspended sees why and whom to ask, and so does their next log-in", async ({ page, browser }) => {
  await pinAppearance(page);
  const email = `suspended-${nanoid(8).toLowerCase()}@example.test`;
  const signUp = await page.request.post("/api/auth/sign-up/email", { data: { name: "Suspended test", email, password } });
  expect(signUp.ok(), "sign-up").toBe(true);
  const userId = ((await signUp.json()) as { user: { id: string } }).user.id;
  own(userId);
  await page.goto("/inbox");
  await expect(page.getByRole("list", { name: "Inbox Items" })).toBeVisible();

  // The operator (the seeded account is one in development) suspends the account from another browser.
  const operator = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  expect((await operator.request.post("/api/auth/sign-in/email", { data: DEV_USER })).ok(), "operator sign-in").toBe(true);
  expect((await operator.request.post(`/api/admin/accounts/${userId}/suspension`, { data: { reason: "E2E: suspension page check" } })).status()).toBe(204);
  await operator.close();

  // Within the minute Better Auth caches the session in the cookie: the tab's next request is refused all the same.
  await page.getByRole("complementary", { name: "Sidebar" }).getByRole("button", { name: "Projects", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "This account is suspended" })).toBeVisible();
  await expect(page.getByText("ask whoever runs this server")).toBeVisible();
  await expect(page.locator(".td-toast")).toHaveCount(0);
  await expect(page.locator(".td-pagehead, .td-sidebar-top")).toHaveCount(0);

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "This account is suspended" })).toBeVisible();
  await expect(page.getByText("ask whoever runs this server")).toBeVisible();
  await page.getByRole("button", { name: "Back to log in" }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});

test("a login link sent before the suspension, and a GitHub or Google log-in, show the suspended page too", async ({ page, browser }) => {
  await pinAppearance(page);
  const email = `suspended-link-${nanoid(8).toLowerCase()}@example.test`;
  const signUp = await page.request.post("/api/auth/sign-up/email", { data: { name: "Suspended link test", email, password } });
  expect(signUp.ok(), "sign-up").toBe(true);
  const userId = ((await signUp.json()) as { user: { id: string } }).user.id;
  own(userId);
  const asked = await page.request.post("/api/auth/sign-in/magic-link", { data: { email }, headers: { origin: new URL(test.info().project.use.baseURL!).origin } });
  expect(asked.ok(), `login link: ${asked.status()} ${await asked.text()}`).toBe(true);
  const mail = await emailTo(email, "Your Todoi login link");

  const operator = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  expect((await operator.request.post("/api/auth/sign-in/email", { data: DEV_USER })).ok(), "operator sign-in").toBe(true);
  expect((await operator.request.post(`/api/admin/accounts/${userId}/suspension`, { data: { reason: "E2E: login link check" } })).status()).toBe(204);
  await operator.close();

  // Not "This login link has expired": the link was good, the account is what's refused.
  await page.context().clearCookies();
  await page.goto(mail.link);
  await expect(page.getByRole("heading", { level: 1, name: "This account is suspended" })).toBeVisible();
  await page.getByRole("button", { name: "Back to log in" }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();

  // Better Auth sends a refused social log-in back to /login with its code.
  await page.goto("/login?error=ACCOUNT_SUSPENDED");
  await expect(page.getByRole("heading", { level: 1, name: "This account is suspended" })).toBeVisible();
  await page.getByRole("button", { name: "Back to log in" }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});
