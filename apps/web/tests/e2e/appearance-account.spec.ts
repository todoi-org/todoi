// Appearance per account: the look is saved with the account, so the next person on a shared browser
// gets their own look (not the last person's), and a person gets theirs on a browser they never used. The browser's
// copy is only the first paint's cache. These tests use fresh accounts and never pin the look (helpers.ts ›
// pinAppearance), so the account's copy is really adopted and saved.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { APPEARANCE_STORAGE_KEY, APPEARANCE_STORAGE_VERSION } from "../../src/client/design/core/themes";
import { trackAccounts } from "./helpers";

const accounts = trackAccounts(test);
const PASSWORD = "appearance-test-password";
const BUTTER = "#f6d653";
const SHOTS = process.env.R38_SHOTS;

interface Person { name: string; email: string }

/** A new account, signed up in `context` (its session cookie stays there). */
async function signUp(context: BrowserContext, name: string): Promise<Person> {
  const email = `appearance-${nanoid(8).toLowerCase()}@example.test`;
  const r = await context.request.post("/api/auth/sign-up/email", { data: { name, email, password: PASSWORD } });
  expect(r.ok(), "sign-up").toBeTruthy();
  accounts.own(((await r.json()) as { user: { id: string } }).user.id);
  return { name, email };
}

/** Log in through the form, as a person at the shared browser would, and land in the Inbox. */
async function logIn(page: Page, person: Person) {
  await page.goto("/login?next=/inbox");
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(person.email);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("button", { name: `Account: ${person.name}` })).toBeVisible();
  await expect(page.getByRole("list", { name: "Inbox Items" })).toBeVisible();
}

async function logOut(page: Page, person: Person) {
  await page.getByRole("button", { name: `Account: ${person.name}` }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await expect(page.getByRole("button", { name: "Account (not logged in)" })).toBeVisible();
}

/** What is on screen: theme, mode and the Background (the chrome canvas); null while a page is being replaced. */
const onScreen = (page: Page) =>
  page
    .evaluate(() => {
      const html = document.documentElement;
      return { theme: html.dataset.theme, mode: html.dataset.mode, background: html.style.getPropertyValue("--chrome-canvas") };
    })
    .catch(() => null);
/** The look the account has on the server. */
const saved = async (page: Page) => ((await (await page.request.get("/api/me")).json()) as { prefs: { appearance: Record<string, unknown> | null } }).prefs.appearance;

/** Rounded light with the Butter Background, picked in Settings › Appearance, and saved to the account. */
async function pickButter(page: Page) {
  await page.goto("/settings?s=appearance");
  await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "Rounded" }).click();
  await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Light" }).click();
  await page.getByRole("group", { name: "Background color" }).getByRole("button", { name: "Butter" }).click();
  await expect.poll(() => onScreen(page)).toEqual({ theme: "rounded", mode: "light", background: BUTTER });
  await expect.poll(() => saved(page)).toMatchObject({ theme: "rounded", mode: "light", slots: { "rounded-light": { background: BUTTER } } });
}

test("the next account on a shared browser gets its own look, and the first gets Butter back", async ({ page, browser }) => {
  test.slow();
  // Bea already has a look of her own: Minimal dark, saved from another browser.
  const elsewhere = await browser.newContext();
  accounts.watch(elsewhere);
  const bea = await signUp(elsewhere, "Bea Appearance");
  expect((await elsewhere.request.patch("/api/me/prefs", { data: { appearance: { theme: "minimal", mode: "dark" } } })).ok()).toBe(true);
  await elsewhere.close();

  const ada = await signUp(page.context(), "Ada Appearance");
  await pickButter(page);
  // Logging out opens a guest workspace: a new account, so it has the defaults (Rounded light on Powder), not Ada's look.
  await logOut(page, ada);
  // Ada's look is Rounded light too, so wait for the Background to leave Butter before checking the rest
  await expect.poll(async () => (await onScreen(page))?.background).not.toBe(BUTTER);
  expect(await onScreen(page)).toMatchObject({ theme: "rounded", mode: "light" });

  await logIn(page, bea);
  await expect.poll(() => onScreen(page)).toMatchObject({ theme: "minimal", mode: "dark" });
  expect((await onScreen(page))?.background).not.toBe(BUTTER);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/r38-after-2-shared-browser-next-account.png` });
  expect(await saved(page)).toEqual({ theme: "minimal", mode: "dark" });

  await logOut(page, bea);
  await logIn(page, ada);
  await expect.poll(() => onScreen(page)).toEqual({ theme: "rounded", mode: "light", background: BUTTER });
});

test("an account without a look starts from the defaults on a browser another account used", async ({ page, browser }) => {
  const elsewhere = await browser.newContext();
  accounts.watch(elsewhere);
  const newcomer = await signUp(elsewhere, "Cy Appearance");
  await elsewhere.close();
  await signUp(page.context(), "Ada Appearance");
  await pickButter(page);
  // Ada's session ends without a guest workspace taking over (it expired); nothing is reset, so the log-in page
  // still paints her look.
  await page.context().clearCookies();
  await page.goto("/login?next=/inbox");
  expect(await onScreen(page)).toMatchObject({ theme: "rounded", background: BUTTER });

  await logIn(page, newcomer);
  // Ada's look is Rounded light too, so wait for the Background to leave Butter before checking the rest
  await expect.poll(async () => (await onScreen(page))?.background).not.toBe(BUTTER);
  expect(await onScreen(page)).toMatchObject({ theme: "rounded", mode: "light" });
  // Ada's look is not saved to the newcomer's account; the newcomer's own first pick will be.
  expect(await saved(page)).toBeNull();
  await page.goto("/settings?s=appearance");
  await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Dark" }).click();
  await expect.poll(() => saved(page)).toMatchObject({ theme: "rounded", mode: "dark" });
});

test("a person gets their look on a browser they never used", async ({ page, browser }) => {
  const ada = await signUp(page.context(), "Ada Appearance");
  await pickButter(page);

  const fresh = await browser.newContext();
  accounts.watch(fresh);
  const other = await fresh.newPage();
  try {
    await lookAtDomReady(other);
    await logIn(other, ada);
    // The page the log-in opens paints her theme and mode before anything loads
    expect(await domReadyLook(other)).toBe("rounded-light");
    await expect.poll(() => onScreen(other)).toEqual({ theme: "rounded", mode: "light", background: BUTTER });
    if (SHOTS) await other.screenshot({ path: `${SHOTS}/r38-after-1-fresh-browser.png` });
    // The cache now holds it, so the next visit paints it before anything loads.
    expect(JSON.parse((await other.evaluate((key) => localStorage.getItem(key), APPEARANCE_STORAGE_KEY))!).state).toMatchObject({ theme: "rounded", mode: "light" });
    await other.goto("/settings?s=appearance");
    await expect(other.getByText("Saved to your account — nothing here changes what your team sees.")).toBeVisible();
    await expect(other.getByRole("group", { name: "Background color" }).getByRole("button", { name: "Butter" })).toHaveAttribute("aria-pressed", "true");
    if (SHOTS) await other.screenshot({ path: `${SHOTS}/r38-after-3-settings.png` });
  } finally {
    await fresh.close();
  }
});

test("a look picked before accounts kept one is saved to the account, once", async ({ page }) => {
  // As on the day this shipped: the browser has a look, the account has none.
  await page.addInitScript(
    ([key, value]) => { if (!localStorage.getItem(key!)) localStorage.setItem(key!, value!); },
    [APPEARANCE_STORAGE_KEY, JSON.stringify({ state: { theme: "rounded", mode: "dark", showLabels: false }, version: APPEARANCE_STORAGE_VERSION })],
  );
  await signUp(page.context(), "Dee Appearance");
  await page.goto("/inbox");
  await expect.poll(() => saved(page)).toMatchObject({ theme: "rounded", mode: "dark", showLabels: false });
  expect(await onScreen(page)).toMatchObject({ theme: "rounded", mode: "dark" });
});

test("a guest who creates an account keeps the look they picked", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Account (not logged in)" })).toBeVisible();
  await pickButter(page);
  await page.getByRole("button", { name: "Account (not logged in)" }).click();
  await page.getByRole("menuitem", { name: "Create account", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Guest Appearance");
  await page.getByLabel("Email", { exact: true }).fill(`appearance-${nanoid(8).toLowerCase()}@example.test`);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("button", { name: "Account: Guest Appearance" })).toBeVisible();
  await expect.poll(() => saved(page)).toMatchObject({ theme: "rounded", mode: "light", slots: { "rounded-light": { background: BUTTER } } });
  await page.reload();
  await expect.poll(() => onScreen(page)).toEqual({ theme: "rounded", mode: "light", background: BUTTER });
});

/** Hold the account's look (GET /api/me) for `ms`, so what paints before it is the device's cached look. */
async function holdMe(page: Page, ms: number) {
  await page.route(/\/api\/me(\?|$)/, async (route) => {
    if (route.request().method() === "GET") await new Promise((r) => setTimeout(r, ms));
    await route.continue().catch(() => undefined);
  });
}
/** The look on <html> when the document is parsed, before any script module or reply. */
async function lookAtDomReady(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const h = document.documentElement;
      (window as unknown as { domReadyLook: string }).domReadyLook = `${h.dataset.theme}-${h.dataset.mode}`;
    });
  });
}
const domReadyLook = (page: Page) => page.evaluate(() => (window as unknown as { domReadyLook?: string }).domReadyLook);

test("a return visit paints the account's look before its preferences answer", async ({ page, context }) => {
  await signUp(context, "Rae Appearance");
  expect((await context.request.patch("/api/me/prefs", { data: { appearance: { theme: "rounded", mode: "dark" } } })).ok()).toBe(true);
  // First visit on this device: nothing cached, the look arrives with the preferences and is cached
  await page.goto("/inbox");
  await expect.poll(() => onScreen(page)).toMatchObject({ theme: "rounded", mode: "dark" });
  await page.close();

  // Next visit, preferences held back 2 s: the head script already paints Rounded dark
  const next = await context.newPage();
  await holdMe(next, 2000);
  await lookAtDomReady(next);
  await next.goto("/inbox");
  expect(await domReadyLook(next)).toBe("rounded-dark");
  await expect(next.getByRole("list", { name: "Inbox Items" })).toBeVisible();
  expect(await onScreen(next)).toMatchObject({ theme: "rounded", mode: "dark" });

  // A look changed on another device reaches this one with the next preferences, and the visit after paints it at once
  expect((await context.request.patch("/api/me/prefs", { data: { appearance: { theme: "minimal", mode: "dark" } } })).ok()).toBe(true);
  await next.reload();
  await expect.poll(() => onScreen(next)).toMatchObject({ theme: "minimal", mode: "dark" });
  await next.unrouteAll({ behavior: "ignoreErrors" });
  await holdMe(next, 2000);
  await next.reload();
  expect(await domReadyLook(next)).toBe("minimal-dark");
});

test("another account's session on the device converges to its own look, and paints it from then on", async ({ page, context, browser }) => {
  // Bea's look is Rounded light, saved from another browser
  const elsewhere = await browser.newContext();
  accounts.watch(elsewhere);
  const bea = await signUp(elsewhere, "Bea Appearance");
  expect((await elsewhere.request.patch("/api/me/prefs", { data: { appearance: { theme: "rounded", mode: "light" } } })).ok()).toBe(true);
  await elsewhere.close();
  // This device has Ada's Minimal dark cached
  await signUp(context, "Ada Appearance");
  expect((await context.request.patch("/api/me/prefs", { data: { appearance: { theme: "minimal", mode: "dark" } } })).ok()).toBe(true);
  await page.goto("/inbox");
  await expect.poll(() => onScreen(page)).toMatchObject({ theme: "minimal", mode: "dark" });

  // Bea's session starts without the log-in form (a link, another tab): the first paint can only be Ada's cached look,
  // then Bea's preferences replace it. The look Bea's log-in carries (shared/lookHint.ts) is for a device with nothing
  // stored: here Ada's stored workspace answers first and would bring her look straight back.
  await context.clearCookies();
  const r = await context.request.post("/api/auth/sign-in/email", { data: { email: bea.email, password: PASSWORD } });
  expect(r.ok()).toBe(true);
  await page.goto("/inbox");
  await expect.poll(() => onScreen(page)).toMatchObject({ theme: "rounded", mode: "light" });
  // Bea changes her mode here: saved to her account, and the next visit paints it before her preferences answer
  await page.goto("/settings?s=appearance");
  await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Dark" }).click();
  await expect.poll(() => saved(page)).toMatchObject({ theme: "rounded", mode: "dark" });
  await holdMe(page, 2000);
  await lookAtDomReady(page);
  await page.goto("/inbox");
  expect(await domReadyLook(page)).toBe("rounded-dark");
});

test("a log-in on a device with nothing stored paints the account's look from the first frame", async ({ page, context, browser }) => {
  // Rae's look is Rounded dark, saved from another browser
  const elsewhere = await browser.newContext();
  accounts.watch(elsewhere);
  const rae = await signUp(elsewhere, "Rae Appearance");
  expect((await elsewhere.request.patch("/api/me/prefs", { data: { appearance: { theme: "rounded", mode: "dark" } } })).ok()).toBe(true);
  await elsewhere.close();

  // A new device: her session starts, and the first page loads while her preferences are held back 2 s
  expect((await context.request.post("/api/auth/sign-in/email", { data: { email: rae.email, password: PASSWORD } })).ok()).toBe(true);
  expect((await context.cookies()).find((c) => c.name === "td-look")).toMatchObject({ value: "rounded.dark", httpOnly: false });
  await holdMe(page, 2000);
  await lookAtDomReady(page);
  await page.goto("/inbox");
  expect(await domReadyLook(page)).toBe("rounded-dark");
  expect(await onScreen(page)).toMatchObject({ theme: "rounded", mode: "dark" });
  // Used once: the device's cache carries it from here
  expect((await context.cookies()).find((c) => c.name === "td-look")).toBeUndefined();
  expect(JSON.parse((await page.evaluate((key) => localStorage.getItem(key), APPEARANCE_STORAGE_KEY))!).state).toMatchObject({ theme: "rounded", mode: "dark" });
  await expect(page.getByRole("list", { name: "Inbox Items" })).toBeVisible();
  expect(await onScreen(page)).toMatchObject({ theme: "rounded", mode: "dark" });

  // Logging out leaves no look behind for the guest workspace that follows
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await logOut(page, rae);
  expect((await context.cookies()).find((c) => c.name === "td-look")).toBeUndefined();
  await expect.poll(() => onScreen(page)).toMatchObject({ theme: "rounded", mode: "light" });
});
