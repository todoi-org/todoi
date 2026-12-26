// A guest's log-in, as the tab goes from the guest's workspace to the account's (four
// phases flashed by, the guest's look, half a page, a placeholder, then a bright flash to the account's dark look). The
// page loads once, in the account's look from its first paint, and changes as few times as it can on the way: one
// placeholder throughout, the Project's views row showing with the Project's name, the sidebar's links with its Projects.
import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";

import { PROJECT_URL, trackAccounts } from "./helpers";

const password = "login-transition-password";
const { watch, own } = trackAccounts(test);

/** What one painted frame of the page after the log-in showed. */
interface Frame {
  shell: boolean;
  placeholder: boolean;
  content: boolean;
  bar: boolean;
  title: string;
  links: boolean;
  projects: boolean;
  guest: boolean;
}
declare global {
  interface Window {
    e2eFrames?: Frame[];
  }
}

test("a guest who logs in gets the account's workspace and look in one page load, with no steps in between", async ({ page, browser }) => {
  // The account, made on another browser: Minimal dark, and a Project home opens.
  const elsewhere = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  watch(elsewhere);
  const email = `transition-${nanoid(8).toLowerCase()}@example.test`;
  expect((await elsewhere.request.post("/api/auth/sign-up/email", { data: { name: "Transition test", email, password } })).ok(), "sign-up").toBe(true);
  own(((await (await elsewhere.request.get("/api/auth/get-session")).json()) as { user: { id: string } }).user.id);
  expect((await elsewhere.request.patch("/api/me/prefs", { data: { appearance: { theme: "minimal", mode: "dark" } } })).ok()).toBe(true);
  const groupId = nanoid();
  expect((await elsewhere.request.post("/api/groups", { data: { id: groupId, name: "Transition", keyPrefix: "TRN" } })).ok()).toBe(true);
  expect((await elsewhere.request.post("/api/projects", { data: { id: nanoid(), groupId, name: "Helicopters", lists: [["To do", "TODO"]] } })).status()).toBe(201);
  await elsewhere.close();

  // Every page load notes its look as it first paints (the pre-paint script has run by DOMContentLoaded), every change
  // of mode is noted with the page it happened on, and every frame of a page outside /login is sampled.
  await page.addInitScript(() => {
    const note = (key: string, entry: unknown) => sessionStorage.setItem(key, JSON.stringify([...(JSON.parse(sessionStorage.getItem(key) ?? "[]") as unknown[]), entry]));
    document.addEventListener("DOMContentLoaded", () => {
      note("e2e-loads", { path: location.pathname, mode: document.documentElement.dataset.mode });
      new MutationObserver(() => note("e2e-modes", { path: location.pathname, mode: document.documentElement.dataset.mode })).observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode"] });
    });
    if (location.pathname === "/login") return;
    const frames: Frame[] = (window.e2eFrames = []);
    const sample = () => {
      const q = (s: string) => document.querySelector(s);
      const sidebar = q('aside[aria-label="Sidebar"]');
      frames.push({
        shell: !!q(".td-pagehead"),
        placeholder: !!q(".td-skeleton-view .td-skeleton"),
        content: !!q(".td-list-view"),
        // The views row shown: while the Project loads it holds its place unseen (.td-app-subrow[data-pending])
        bar: !!q(".td-app-subrow:not([data-pending]) .td-subnav"),
        title: q(".td-nav-title")?.textContent ?? "",
        links: !!sidebar?.querySelector(".td-sidebar-nav"),
        projects: !!sidebar?.textContent?.includes("Helicopters"),
        guest: !!q('[aria-label="Account (not logged in)"]'),
      });
      if (frames.length < 900) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });

  // The guest, in the default look (Rounded light), logs in from the account button.
  await page.goto("/");
  await expect(page).toHaveURL(PROJECT_URL);
  await expect(page.getByRole("button", { name: "Account (not logged in)" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.mode)).toBe("light");
  await page.getByRole("button", { name: "Account (not logged in)" }).click();
  await page.getByRole("menuitem", { name: "Log in", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel(/^Password/).fill(password);
  // The account's Projects come slowly, as over a long connection, so each loading step has frames to show in.
  await page.route(/\/api\/(groups|projects|items|labels|saved-views)(\/|\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.continue().catch(() => undefined);
  });
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Rename Project: Helicopters" })).toBeVisible();
  await expect(page.locator(".td-list-view")).toBeVisible();

  const { loads, modes, frames } = await page.evaluate(() => ({
    loads: JSON.parse(sessionStorage.getItem("e2e-loads") ?? "[]") as { path: string; mode: string }[],
    modes: JSON.parse(sessionStorage.getItem("e2e-modes") ?? "[]") as { path: string; mode: string }[],
    frames: window.e2eFrames ?? [],
  }));
  // One page load after the guest's, dark from its first paint; the log-in page kept its own look until it left.
  expect(loads.map((l) => l.mode)).toEqual(["light", "dark"]);
  expect(modes.filter((m) => m.path === "/login")).toEqual([]);

  const painted = frames.filter((f) => f.shell);
  expect(painted.length, "frames of the account's page").toBeGreaterThan(0);
  // Never the guest's workspace, never an empty canvas under the shell: the placeholder, then the Project.
  expect(painted.filter((f) => f.guest)).toEqual([]);
  expect(painted.filter((f) => !f.placeholder && !f.content)).toEqual([]);
  // The views row only shows with the Project's name; the sidebar's links only with its Projects (nothing moves down).
  expect(painted.filter((f) => f.bar && f.title !== "Helicopters")).toEqual([]);
  expect(painted.filter((f) => f.links && !f.projects)).toEqual([]);
});
