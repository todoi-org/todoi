// The welcome tour (docs/welcome-tour.md): a pointer plays the helicopter story in a temporary project, through
// the app's own controls, and leaves nothing behind. These tests play the whole tour, so they also fail when a class
// the story names (src/client/app/tour/story.ts) is renamed in the List view, the Board or the page header.
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { DEMO_STORY } from "../../src/shared/demoStory";
import { checkA11y, PROJECT_URL, trackAccounts, useScope } from "./helpers";

trackAccounts(test);
test.describe.configure({ timeout: 120_000 });

const bar = (page: Page) => page.getByRole("region", { name: "Welcome tour" });
const row = (page: Page, title: string) => page.locator(".td-list-row", { hasText: title });
const projects = async (page: Page) => ((await (await page.request.get("/api/groups")).json()) as Array<{ projects: Array<{ name: string }> }>).flatMap((g) => g.projects.map((p) => p.name));
const trashed = async (page: Page) => ((await (await page.request.get("/api/archive")).json()) as { projects: unknown[] }).projects.length;

/** A new guest workspace, with the offer on screen */
async function newWorkspace(page: Page) {
  await page.goto("/");
  await expect(page).toHaveURL(PROJECT_URL);
  await expect(bar(page)).toContainText("New to Todoi?");
  return page.url();
}

/** Nothing of the tour is left: in the workspace, in its Trash, on the device, on screen */
async function expectNoTrace(page: Page) {
  expect(await projects(page)).toEqual(["Project"]);
  expect(await trashed(page)).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem("td-tour-project"))).toBeNull();
  await expect(page.locator(".td-tour-stage")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-tour", "on");
  await expect(page.getByText(DEMO_STORY.project)).toHaveCount(0);
  // No edit of the story is kept for review (Settings › Storage & sync).
  await expect(page.getByText(/need review/)).toHaveCount(0);
}

test("the tour plays the story in a temporary project and hands the person their own project back", async ({ page }) => {
  await useScope(page, "rounded-light");
  const home = await newWorkspace(page);
  await checkA11y(page, "tour offer");
  await bar(page).getByRole("button", { name: "Start tour" }).click();

  // The story happens in the app itself, in a project of its own.
  await expect(page.locator(".td-nav-title")).toContainText(DEMO_STORY.project);
  // …which isn't listed among the person's own: the bar says it is temporary
  await expect(bar(page)).toContainText("A temporary Project");
  await expect(page.locator(".td-sidebar")).not.toContainText(DEMO_STORY.project);
  await expect(bar(page)).toContainText("Add Item");
  await expect(row(page, DEMO_STORY.added[0])).toBeVisible({ timeout: 20_000 });
  await checkA11y(page, "tour playing");
  // The person's own clicks and keys stay off the app while the pointer works.
  await row(page, DEMO_STORY.first).locator(".td-check").click({ force: true });
  await expect(bar(page)).toContainText("Tour is playing");
  await page.keyboard.press("n");
  await expect(row(page, DEMO_STORY.added[1])).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".td-list-row")).toHaveCount(3);

  await expect(bar(page)).toContainText("Check it off", { timeout: 20_000 });
  await expect(row(page, DEMO_STORY.first).locator(".td-check")).toHaveAttribute("aria-checked", "true", { timeout: 20_000 });
  await expect(page.locator(".td-card", { hasText: DEMO_STORY.first })).toBeVisible({ timeout: 20_000 });
  const done = page.locator(`.td-list-column[data-list-name="${DEMO_STORY.doneList}"]`);
  await expect(done).toBeVisible({ timeout: 20_000 });
  await expect(done.locator(".td-card")).toHaveText(new RegExp(DEMO_STORY.first), { timeout: 20_000 });
  await expect(page.locator(".td-list-section")).toHaveCount(2, { timeout: 20_000 });

  // Then it is over: their own project, its first field ready, and the tour's project gone for good.
  await expect(bar(page).getByRole("button", { name: "Replay" })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(home);
  await expect(page.locator(".td-quick-add-input")).toBeFocused();
  await expectNoTrace(page);
  await checkA11y(page, "tour done");
  // Tab is how a keyboard reaches Replay: it does not send the bar away. A press elsewhere, or typing, does.
  await page.keyboard.press("Shift+Tab");
  await expect(bar(page).getByRole("button", { name: "Replay" })).toBeVisible();
  await page.locator(".td-quick-add-input, .td-list-section-add").first().click();
  await expect(bar(page)).toHaveCount(0);
  await page.keyboard.type("Mine");
  await expect(page.locator(".td-quick-add-input")).toHaveValue("Mine");
});

test("Space pauses, Escape leaves, and leaving deletes the temporary project", async ({ page }) => {
  const home = await newWorkspace(page);
  await bar(page).getByRole("button", { name: "Start tour" }).click();
  await expect(row(page, DEMO_STORY.added[0])).toBeVisible({ timeout: 20_000 });

  await page.keyboard.press("Space");
  await expect(bar(page)).toContainText("Paused");
  // Nothing moves while paused: the pointer stays put and no letter is typed.
  const still = () =>
    page.evaluate(() => {
      const at = document.querySelector(".td-tour-cursor")!.getBoundingClientRect();
      return [Math.round(at.x), Math.round(at.y), document.querySelector<HTMLInputElement>(".td-quick-add-input")?.value, document.querySelectorAll(".td-list-row").length].join("|");
    });
  // A glide in flight when Space was pressed has stopped by now.
  await page.waitForTimeout(150);
  const paused = await still();
  await page.waitForTimeout(1200);
  expect(await still()).toBe(paused);
  // A press on the bar must not take the focus from the field the pointer is typing in.
  await bar(page).getByRole("button", { name: /Play/ }).click();
  await expect(bar(page)).not.toContainText("Paused");
  await expect(row(page, DEMO_STORY.added[1])).toBeVisible({ timeout: 20_000 });

  await page.keyboard.press("Escape");
  // Said once where the bar was.
  await expect(bar(page)).toContainText("Tour ended", { timeout: 15_000 });
  await expect(bar(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page).toHaveURL(home);
  await expect(page.locator(".td-nav-title-text")).toHaveText("Project");
  await expectNoTrace(page);
  // Back and forward never lead into the deleted project.
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(3);
});

test("“No thanks” says where the tour is, and the offer is not made again", async ({ page }) => {
  await newWorkspace(page);
  await bar(page).getByRole("button", { name: "No thanks" }).click();
  await expect(bar(page)).toContainText("Settings › Help");
  await expect(bar(page).getByRole("button")).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0, { timeout: 8000 });
  await page.reload();
  await expect(page.locator(".td-list-section-add")).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(bar(page)).toHaveCount(0);
});

test("someone already at work is not offered the tour, but starts it from Settings › Help and returns to their project", async ({ page }) => {
  await useScope(page, "minimal-dark");
  // A phone: the pointer is a fingertip, the Board scrolls sideways, and motion is reduced.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page).toHaveURL(PROJECT_URL);
  const home = page.url();
  await page.locator(".td-list-section-add").click();
  await page.keyboard.type("My own item");
  await page.keyboard.press("Enter");
  await expect(row(page, "My own item")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(2500);
  await expect(bar(page)).toHaveCount(0);

  await page.goto("/settings?s=help");
  let started = Date.now();
  await page.getByRole("button", { name: "Start tour" }).click();
  await expect(page.locator(".td-nav-title")).toContainText(DEMO_STORY.project, { timeout: 20_000 });
  await expect(bar(page).getByRole("button", { name: "Replay" })).toBeVisible({ timeout: 90_000 });
  const first = Date.now() - started;
  await expect(page).toHaveURL(home);
  await expect(row(page, "My own item")).toBeVisible();
  await expect(page.locator(".td-list-row")).toHaveCount(1);
  await expectNoTrace(page);

  // Replay tells the story again, in a new temporary project, at about twice the pace.
  started = Date.now();
  await bar(page).getByRole("button", { name: "Replay" }).click();
  await expect(page.locator(".td-nav-title")).toContainText(DEMO_STORY.project, { timeout: 20_000 });
  await expect(bar(page).getByRole("button", { name: "Replay" })).toBeVisible({ timeout: 90_000 });
  expect(Date.now() - started, "Replay is quicker than the first showing").toBeLessThan(first * 0.8);
  await expect(page).toHaveURL(home);
  await expect(page.locator(".td-list-row")).toHaveCount(1);
  await expectNoTrace(page);
  await bar(page).getByRole("button", { name: "Close" }).click();
  await expect(bar(page)).toHaveCount(0);
});

test("a tour cut short by a reload leaves nothing behind", async ({ page }) => {
  const home = await newWorkspace(page);
  await bar(page).getByRole("button", { name: "Start tour" }).click();
  await expect(row(page, DEMO_STORY.added[0])).toBeVisible({ timeout: 20_000 });
  await page.reload();
  // The page that reloads is the temporary project's: it is deleted, and the person lands in their own.
  await expect(page).toHaveURL(home, { timeout: 15_000 });
  await expect(page.locator(".td-nav-title-text")).toHaveText("Project");
  await expect.poll(() => projects(page), { timeout: 15_000 }).toEqual(["Project"]);
  await expectNoTrace(page);
  await expect(bar(page)).toHaveCount(0);
});

test("offline, or when the temporary project can't be made, the tour says so and changes nothing", async ({ page, context }) => {
  const home = await newWorkspace(page);
  await context.setOffline(true);
  await bar(page).getByRole("button", { name: "Start tour" }).click();
  await expect(page.locator(".td-toast")).toContainText("You’re offline");
  // The offer stands: it could not be taken up.
  await expect(bar(page)).toContainText("New to Todoi?");
  await context.setOffline(false);

  // The server refuses the Project: nothing was opened, so the person stays where they are.
  await page.route("**/api/projects", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "todoi couldn't finish that. Try again in a moment." }) }) : route.fallback()));
  await page.goto("/settings?s=help");
  await page.getByRole("button", { name: "Start tour" }).click();
  await expect(page.locator(".td-toast")).toContainText("The tour couldn’t start");
  await expect(bar(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings\?s=help/);
  await page.unroute("**/api/projects");
  await page.goto(home);
  await expectNoTrace(page);
});

for (const scope of ["minimal-light", "rounded-light"] as const) {
  test(`the tour invitation stays compact across viewport sizes (${scope})`, async ({ page }) => {
    await useScope(page, scope);
    await page.setViewportSize({ width: 360, height: 800 });
    await newWorkspace(page);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 360, 390, 430, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(async () => {
        return bar(page).evaluate((element) => {
          const box = element.getBoundingClientRect();
          const caption = element.querySelector(".td-tour-caption")!.getBoundingClientRect();
          const actions = element.querySelector(".td-tour-actions")!.getBoundingClientRect();
          return box.height <= 60 && box.left >= 0 && box.right <= innerWidth
            && caption.right <= actions.left && Math.abs((caption.top + caption.height / 2) - (actions.top + actions.height / 2)) <= 1;
        });
      }, { message: `compact invitation without overflow at ${width}px` }).toBe(true);
      await expect(bar(page).getByRole("button", { name: "Start tour" })).toBeVisible();
      await expect(bar(page).getByRole("button", { name: "No thanks" })).toBeVisible();
    }
  });
}

test("on a phone the offer stays under a menu's sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await newWorkspace(page);
  await page.getByRole("button", { name: "Account (not logged in)" }).click();
  // The sheet rises from the bottom, where the bar is: its rows are reachable, the offer waits underneath.
  await page.getByRole("menuitem", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});

const tourLink = (page: Page) => page.getByRole("button", { name: "Take the 30-second tour" });

test("a first, empty Project offers the tour in a quiet link, which starts it and is then not offered again", async ({ page }) => {
  await useScope(page, "rounded-light");
  const home = await newWorkspace(page);
  // Never beside the bar's own offer: the link waits until that is answered.
  await expect(tourLink(page)).toHaveCount(0);
  await bar(page).getByRole("button", { name: "No thanks" }).click();
  await expect(tourLink(page)).toBeVisible();
  await page.goto(`${home.split("?")[0]}?v=board`);
  await expect(tourLink(page)).toBeVisible();
  await page.goto(home);
  await tourLink(page).click();
  await expect(page.locator(".td-nav-title")).toContainText(DEMO_STORY.project);
  await expect(bar(page)).toContainText("A temporary Project");
  // The tour's own Project is empty at first, and never offers it.
  await expect(tourLink(page)).toHaveCount(0);
  await expect(row(page, DEMO_STORY.added[0])).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Escape");
  await expect(bar(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".td-nav-title-text")).toHaveText("Project");
  await expectNoTrace(page);
  // Their Project is still empty, but the tour has been taken here.
  await expect(page.locator(".td-list-section-add")).toBeVisible();
  await expect(tourLink(page)).toHaveCount(0);
});

test("the tour link goes with the first Item, and a second empty Project doesn't offer it", async ({ page }) => {
  await useScope(page, "minimal-light");
  await newWorkspace(page);
  await bar(page).getByRole("button", { name: "No thanks" }).click();
  await expect(tourLink(page)).toBeVisible();
  await page.locator(".td-list-section-add").click();
  await page.keyboard.type("My first item");
  await page.keyboard.press("Enter");
  await expect(row(page, "My first item")).toBeVisible();
  await expect(tourLink(page)).toHaveCount(0);

  // Someone with Items somewhere is past their first Project.
  const groups = (await (await page.request.get("/api/groups")).json()) as Array<{ id: string }>;
  const made = await page.request.post("/api/projects", { data: { id: nanoid(), groupId: groups[0]!.id, name: "Second project", lists: [["To-do", "TODO"]] } });
  expect(made.status()).toBe(201);
  const { project } = (await made.json()) as { project: { slug: string } };
  await page.goto(`/${project.slug}`);
  await expect(page.locator(".td-list-section-add")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(tourLink(page)).toHaveCount(0);
});
