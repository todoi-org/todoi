// A Project dragged into another Project group in the sidebar sits there at once and stays there while the server
// reissues its Item keys; Undo puts it back, in its old place, the same way, and a move the server refuses goes back
// once and stays back. The move's request is held (or refused) until the rows are checked, and every frame's group is
// recorded, so a slow server (~250 ms a round trip) can't hide a row that snaps back and returns later.
// A fresh account owns both groups, so it may move the project between them. Plain ↑↓ step between the Project and nav
// rows, passing over group headers, and open the row they land on.
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { trackAccounts, PROJECT_URL } from "./helpers";

trackAccounts(test);

const GROUPS = { Alpha: ["Alpha plan", "Alpha notes"], Bravo: ["Bravo plan"] };
const group = (page: Page, name: string) => page.locator(".td-sidebar-group").filter({ has: page.locator(".td-sidebar-head .td-sidebar-label", { hasText: new RegExp(`^${name}$`) }) });
const row = (page: Page, name: string) => page.locator(".td-sidebar-rowwrap").filter({ has: page.locator(".td-sidebar-label", { hasText: new RegExp(`^${name}$`) }) });
const shown = (page: Page, name: string) => group(page, name).locator(".td-sidebar-rowwrap .td-sidebar-label");

async function setUp(page: Page, baseURL: string | undefined) {
  const up = await page.request.post("/api/auth/sign-up/email", { data: { name: "Group move", email: `group-move-${nanoid(8).toLowerCase()}@example.test`, password: "group-move-test-password" }, headers: { origin: new URL(baseURL!).origin } });
  expect(up.ok(), await up.text()).toBeTruthy();
  for (const [i, [name, projects]] of Object.entries(GROUPS).entries()) {
    const groupId = nanoid();
    expect((await page.request.post("/api/groups", { data: { id: groupId, name, keyPrefix: `GM${i}` } })).status()).toBe(201);
    for (const p of projects) expect((await page.request.post("/api/projects", { data: { id: nanoid(), groupId, name: p, lists: [["To-do", "TODO"]] } })).ok()).toBeTruthy();
  }
  await page.goto("/groups");
  await expect(shown(page, "Alpha")).toHaveText(GROUPS.Alpha);
  await expect(shown(page, "Bravo")).toHaveText(GROUPS.Bravo);
}

/** Record the group "Alpha plan" sits in, every frame it changes; read it with `trail` */
const watchTrail = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { trail: string[] };
    w.trail = [];
    const tick = () => {
      const label = [...document.querySelectorAll(".td-sidebar-rowwrap .td-sidebar-label")].find((n) => n.textContent === "Alpha plan");
      const g = label?.closest(".td-sidebar-group")?.querySelector(".td-sidebar-head .td-sidebar-label")?.textContent ?? "none";
      if (w.trail.at(-1) !== g) w.trail.push(g);
      requestAnimationFrame(tick);
    };
    tick();
  });
const trail = (page: Page) => page.evaluate(() => (window as unknown as { trail: string[] }).trail);

test("a Project dragged into another group shows there before the server answers, and Undo brings it back the same way", async ({ page, baseURL }) => {
  await setUp(page, baseURL);
  // Every group move waits here until the test lets it through
  const held: Array<() => void> = [];
  await page.route("**/api/projects/*/group", async (route) => {
    await new Promise<void>((go) => held.push(go));
    await route.continue();
  });
  await watchTrail(page);

  try {
    await row(page, "Alpha plan").dragTo(row(page, "Bravo plan"));
    await expect.poll(() => held.length).toBe(1);
    await expect(shown(page, "Bravo")).toContainText(["Alpha plan"]);
    await expect(shown(page, "Alpha")).toHaveText(["Alpha notes"]);
    held[0]!();
    const toast = page.locator(".td-toast");
    await expect(toast).toContainText("Moved “Alpha plan” to Bravo");
    await expect(shown(page, "Bravo")).toContainText(["Alpha plan"]);

    await toast.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => held.length).toBe(2);
    // Back in its old place while the server still has it in Bravo (and then files it last in Alpha)
    await expect(shown(page, "Alpha")).toHaveText(GROUPS.Alpha);
    await expect(shown(page, "Bravo")).toHaveText(GROUPS.Bravo);
    held[1]!();
    await expect.poll(async () => ((await (await page.request.get("/api/groups")).json()) as Array<{ name: string; projects: Array<{ name: string }> }>).find((g) => g.name === "Alpha")?.projects.map((p) => p.name).sort()).toEqual([...GROUPS.Alpha].sort());
  } finally {
    for (const go of held) go();
  }
  // Out of Alpha once, into Bravo once, back once: no frame showed it in its old group while a move was on its way
  expect(await trail(page)).toEqual(["Alpha", "Bravo", "Alpha"]);
  await expect(shown(page, "Alpha")).toHaveText(GROUPS.Alpha);
  await page.reload();
  await expect(shown(page, "Alpha")).toHaveText(GROUPS.Alpha);
});

test("a move the server refuses goes back to its old place once and stays there", async ({ page, baseURL }) => {
  await setUp(page, baseURL);
  await page.route("**/api/projects/*/group", (route) => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "This Project changed elsewhere." }) }));
  await watchTrail(page);
  await row(page, "Alpha plan").dragTo(row(page, "Bravo plan"));
  // The toast comes after the groups downloaded again: the refused move (kept for review) isn't drawn there
  await expect(page.locator(".td-toast")).toContainText("Couldn't move “Alpha plan”");
  await expect(shown(page, "Alpha")).toHaveText(GROUPS.Alpha);
  await expect(shown(page, "Bravo")).toHaveText(GROUPS.Bravo);
  expect(await trail(page)).toEqual(["Alpha", "Bravo", "Alpha"]);
  await page.reload();
  await expect(shown(page, "Alpha")).toHaveText(GROUPS.Alpha);
  await expect(shown(page, "Bravo")).toHaveText(GROUPS.Bravo);
});

test("↑↓ open the neighbouring Project or page in the sidebar, passing over group headers; Home and End go to the ends", async ({ page, baseURL }) => {
  // Short enough that the rail scrolls
  await page.setViewportSize({ width: 1280, height: 320 });
  await setUp(page, baseURL);
  const aside = page.getByRole("complementary", { name: "Sidebar" });
  const project = (name: string) => row(page, name).locator("button.td-sidebar-row");
  const header = (name: string) => aside.getByRole("button", { name, exact: true });
  /** Focus is on the row, it is the current one, and the page is its own (the body follows the rail) */
  const on = async (btn: ReturnType<typeof project>, title: string | RegExp) => {
    await expect(btn).toBeFocused();
    await expect(btn).toHaveAttribute("aria-current", "true");
    await expect(page.locator(".td-nav-title")).toContainText(title);
  };
  expect(await aside.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await project("Alpha plan").click();
  await expect(page).toHaveURL(PROJECT_URL);
  await on(project("Alpha plan"), "Alpha plan");
  await page.keyboard.press("ArrowDown");
  await on(project("Alpha notes"), "Alpha notes");
  // Bravo's header is passed over
  await page.keyboard.press("ArrowDown");
  await on(project("Bravo plan"), "Bravo plan");
  await page.keyboard.press("ArrowUp");
  await on(project("Alpha notes"), "Alpha notes");
  await page.keyboard.press("ArrowUp");
  await on(project("Alpha plan"), "Alpha plan");
  // Nothing above it but Alpha's header: ↑ goes on to the sidebar's top row, and ↓ from a plain button there comes back
  await page.keyboard.press("ArrowUp");
  await expect(aside.locator(".td-sidebar-toprow button:focus")).toHaveCount(1);
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowDown");
  await on(project("Alpha plan"), "Alpha plan");
  // A header reached by Tab steps to the rows around it, and a closed group's projects are skipped
  await header("Bravo").focus();
  await page.keyboard.press("Enter");
  await expect(header("Bravo")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowDown");
  await on(aside.getByRole("button", { name: /^Projects\b/ }), "Projects");
  await expect(page).toHaveURL(/\/projects$/);
  await page.keyboard.press("ArrowDown");
  await on(aside.getByRole("button", { name: /^Project groups\b/i }), /Project groups/i);
  await expect(page).toHaveURL(/\/groups$/);
  // The last row scrolls into the rail's view, and nothing wraps
  await page.keyboard.press("End");
  const inbox = aside.getByRole("button", { name: /^Inbox/ });
  await on(inbox, "Inbox");
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(inbox).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowDown");
  await expect(inbox).toBeFocused();
  await page.keyboard.press("Home");
  await on(project("Alpha plan"), "Alpha plan");
  await expect(project("Alpha plan")).toBeInViewport({ ratio: 1 });
});
