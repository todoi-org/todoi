// A Project that is gone (deleted forever, or never there). Where the app sent the tab by itself (where a log-in
// continues, home's first Project), it goes on to home without a word; a link someone follows says so instead
// (project-links.spec.ts). The case: a guest logged in from their untouched starter, which the log-in drops,
// and the page the log-in continued to said "We could not load this Project. Please check the connection".
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { PROJECT_URL, trackAccounts } from "./helpers";

const password = "gone-project-password";
const { watch, own } = trackAccounts(test);

/** A new account, signed in on `page`, with Projects Alpha and Beta (home opens Alpha). */
async function account(page: Page) {
  const email = `gone-${nanoid()}@example.test`;
  expect((await page.request.post("/api/auth/sign-up/email", { data: { name: "Gone Project test", email, password } })).ok(), "sign-up").toBe(true);
  own(((await (await page.request.get("/api/auth/get-session")).json()) as { user: { id: string } }).user.id);
  const groupId = nanoid();
  expect((await page.request.post("/api/groups", { data: { id: groupId, name: "Gone tests", keyPrefix: "GON" } })).ok()).toBe(true);
  const make = async (name: string) => {
    const r = await page.request.post("/api/projects", { data: { id: nanoid(), groupId, name, lists: [["To do", "TODO"]] } });
    expect(r.status()).toBe(201);
    return ((await r.json()) as { project: { id: string; slug: string } }).project;
  };
  return { email, alpha: await make("Alpha"), beta: await make("Beta") };
}

/** Neither the not-found state nor the failed-load one is on screen. */
async function noError(page: Page) {
  await expect(page.getByText("This Project doesn't exist")).toHaveCount(0);
  await expect(page.getByText("We could not load this Project")).toHaveCount(0);
}

async function logIn(page: Page, email: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
}

const lookups404 = (page: Page) => {
  const seen: string[] = [];
  page.on("response", (r) => void (r.status() === 404 && new URL(r.url()).pathname.startsWith("/api/projects") && seen.push(new URL(r.url()).pathname + new URL(r.url()).search)));
  return seen;
};

test("a guest who logs in from their untouched starter lands on the account's first Project, not on the dropped starter", async ({ page, browser }) => {
  const accountContext = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  watch(accountContext);
  const { email, alpha } = await account(await accountContext.newPage());
  await accountContext.close();

  await page.goto("/");
  await expect(page).toHaveURL(PROJECT_URL);
  const starter = new URL(page.url()).pathname.slice(1);
  await expect(page).toHaveTitle(/ - Project$/);
  const missed = lookups404(page);
  await page.getByRole("button", { name: "Account (not logged in)" }).click();
  await page.getByRole("menuitem", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/login\\?next=%2F${starter}`));
  await logIn(page, email);

  // The log-in dropped the starter (nothing in it), so its address names nothing now: home opens instead, in place.
  await expect(page).toHaveURL(new RegExp(`/${alpha.slug}$`));
  await expect(page.getByRole("button", { name: "Rename Project: Alpha" })).toBeVisible();
  await noError(page);
  expect(missed).toContain(`/api/projects?slug=${starter}`);
});

test("a log-in that continues to a Project deleted meanwhile lands on home", async ({ page }) => {
  const { email, alpha, beta } = await account(page);
  expect((await page.request.delete(`/api/archive/projects/${beta.id}`)).status()).toBe(204);
  // Signed out (the session ended): Log in continues to where the page was.
  await page.context().clearCookies();

  await page.goto(`/login?next=/${beta.slug}?v=board`);
  await logIn(page, email);
  await expect(page).toHaveURL(new RegExp(`/${alpha.slug}$`));
  await expect(page.getByRole("button", { name: "Rename Project: Alpha" })).toBeVisible();
  await noError(page);
});

test("home passes over a first Project deleted since this device last saw the sidebar", async ({ page }) => {
  const { alpha, beta } = await account(page);
  await page.goto("/");
  await expect(page).toHaveURL(new RegExp(`/${alpha.slug}$`));
  const sidebar = page.locator(".td-sidebar-row");
  await expect(sidebar.filter({ hasText: "Beta" })).toBeVisible();
  // Deleted elsewhere; this device still holds a sidebar with Alpha first.
  expect((await page.request.delete(`/api/archive/projects/${alpha.id}`)).status()).toBe(204);

  const missed = lookups404(page);
  await page.goto("/");
  await expect(page).toHaveURL(new RegExp(`/${beta.slug}$`));
  await expect(page.getByRole("button", { name: "Rename Project: Beta" })).toBeVisible();
  await noError(page);
  await expect(sidebar.filter({ hasText: "Alpha" })).toHaveCount(0);
  // The stored sidebar did send it to Alpha first.
  expect(missed.some((path) => path.includes(alpha.id) || path.includes(alpha.slug))).toBe(true);
});
