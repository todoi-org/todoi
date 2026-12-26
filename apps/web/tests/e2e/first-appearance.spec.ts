import { expect, test, type Page } from "@playwright/test";
import { freshProject, keyOf, signIn, checkA11y, PROJECT_URL, trackAccounts } from "./helpers";

test.use({ storageState: { cookies: [], origins: [] } });
const accounts = trackAccounts(test);

const welcome = (page: Page) => page.getByRole("dialog", { name: "Welcome to Todoi" });
const picker = (page: Page) => page.getByRole("dialog", { name: "Choose your look" });
/** A look's radio: Light or Dark under the theme's picture */
const look = (page: Page, theme: string, mode: string) => picker(page).getByRole("group", { name: theme }).getByRole("radio", { name: mode });
const start = (page: Page) => picker(page).getByRole("button", { name: "Get started" });
const prefs = async (page: Page) => (await (await page.request.get("/api/me")).json()).prefs;
/** The visitor's one Project, as the sidebar has it, with its Lists */
const starter = async (page: Page) => {
  const groups = (await (await page.request.get("/api/groups")).json()) as Array<{ projects: Array<{ id: string; name: string; defaultView: string }> }>;
  const [project] = groups.flatMap((g) => g.projects);
  const detail = (await (await page.request.get(`/api/projects/${project!.id}`)).json()) as { lists: Array<{ name: string }> };
  return { name: project!.name, view: project!.defaultView, lists: detail.lists.map((l) => l.name) };
};

for (const theme of ["Minimal", "Rounded"]) {
  for (const mode of ["light", "dark"]) {
    test(`first visit picks the first Project, then applies ${theme} ${mode}`, async ({ page }) => {
      await page.goto("/");
      await expect(page).toHaveURL(PROJECT_URL);
      const first = welcome(page);
      // Blank, Three steps, Kanban and Close
      await expect(first.getByRole("button")).toHaveCount(4);
      const keyboard = theme === "Rounded" && mode === "light";
      if (keyboard) {
        await checkA11y(page, "welcome");
        await expect(page.getByRole("region", { name: "Welcome tour" })).toHaveCount(0);
        // It opens on its sentence, with nothing outlined: Enter closes nothing, and Tab goes to the first choice
        const lead = first.getByText("How should it start?");
        await expect(lead).toBeFocused();
        await expect(lead).toHaveCSS("outline-style", "none");
        await page.keyboard.press("Enter");
        await expect(first).toBeVisible();
        await page.keyboard.press("Tab");
        await expect(first.getByRole("button", { name: /^Blank/ })).toBeFocused();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");
        await expect(first.getByRole("button", { name: /^Kanban/ })).toBeFocused();
        await page.keyboard.press("Enter");
        // The default is picked already, so Enter goes on with it; the arrow keys go through all four
        await expect(look(page, "Rounded", "Light")).toBeFocused();
        await expect(look(page, "Rounded", "Light")).toBeChecked();
        await checkA11y(page, "appearance picker");
        for (const [t, m] of [["Rounded", "Dark"], ["Minimal", "Light"], ["Minimal", "Dark"], ["Rounded", "Light"]] as const) {
          await page.keyboard.press("ArrowRight");
          await expect(look(page, t, m)).toBeChecked();
        }
        await page.keyboard.press("Enter");
      } else {
        await first.getByRole("button", { name: /^Blank/ }).click();
        const dialog = picker(page);
        // Back, Get started and Close
        await expect(dialog.getByRole("button")).toHaveCount(3);
        await expect(dialog.getByRole("radio")).toHaveCount(4);
        // Dark is picked under its theme; the picture picks the theme and keeps the mode
        if (mode === "dark") await dialog.getByRole("group", { name: "Rounded" }).getByText("Dark").click();
        if (theme === "Minimal") await dialog.getByText("Minimal", { exact: true }).click();
        await expect(look(page, theme, mode === "dark" ? "Dark" : "Light")).toBeChecked();
        // Nothing changes behind the dialog until they go on
        await expect(page.locator('html[data-theme="rounded"][data-mode="light"]')).toHaveCount(1);
        await start(page).click();
      }
      await expect(picker(page)).toHaveCount(0);
      const applied = page.locator(`html[data-theme="${theme.toLowerCase()}"][data-mode="${mode}"]`);
      await expect(applied).toHaveCount(1);
      await expect.poll(async () => (await prefs(page)).offerAppearance).toBe(false);
      if (theme !== "Rounded" || mode !== "light")
        await expect.poll(async () => (await prefs(page)).appearance).toMatchObject({ theme: theme.toLowerCase(), mode });
      if (keyboard) {
        await expect.poll(() => starter(page)).toEqual({ name: "Project", view: "board", lists: ["New", "To-do", "Doing", "Review", "Done", "Backlog"] });
        await expect(page.getByText("Backlog", { exact: true }).first()).toBeVisible();
      } else expect(await starter(page)).toEqual({ name: "Project", view: "list", lists: ["To do"] });
      await page.reload();
      await expect(page.getByRole("region", { name: "Welcome tour" })).toBeVisible();
      await expect(applied).toHaveCount(1);
      await expect(welcome(page)).toHaveCount(0);
    });
  }
}

test("Back returns to the first step, and closing the look keeps the template picked", async ({ page }) => {
  await page.goto("/");
  await welcome(page).getByRole("button", { name: /^Kanban/ }).click();
  await picker(page).getByRole("button", { name: "Back" }).click();
  await expect(welcome(page).getByRole("button", { name: /^Blank/ })).toBeFocused();
  await welcome(page).getByRole("button", { name: /^Three steps/ }).click();
  await expect(picker(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker(page)).toHaveCount(0);
  await expect.poll(() => starter(page)).toEqual({ name: "Project", view: "list", lists: ["To-do", "Doing", "Done"] });
  await expect.poll(async () => await prefs(page)).toMatchObject({ offerAppearance: false, appearance: null });
});

test("a look picked survives Back, and closing keeps it", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await welcome(page).getByRole("button", { name: /^Blank/ }).click();
  await expect(start(page)).toBeInViewport({ ratio: 1 });
  // No sideways overflow on the narrowest phone
  expect(await picker(page).locator(".td-dialog-body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await picker(page).getByRole("group", { name: "Minimal" }).getByText("Dark").click();
  await picker(page).getByRole("button", { name: "Back" }).click();
  await welcome(page).getByRole("button", { name: /^Blank/ }).click();
  await expect(look(page, "Minimal", "Dark")).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(picker(page)).toHaveCount(0);
  await expect(page.locator('html[data-theme="minimal"][data-mode="dark"]')).toHaveCount(1);
  await expect.poll(async () => (await prefs(page)).appearance).toMatchObject({ theme: "minimal", mode: "dark" });
});

for (const action of ["Escape", "Close", "outside"]) {
  test(`first visit via Inbox can dismiss with ${action}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/inbox");
    const dialog = welcome(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Kanban/ })).toBeInViewport({ ratio: 1 });
    if (action === "Escape") await page.keyboard.press("Escape");
    else if (action === "Close") await dialog.getByRole("button", { name: "Close", exact: true }).click();
    else await page.mouse.click(5, 5);
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/inbox/);
    await expect.poll(async () => await prefs(page)).toMatchObject({ offerAppearance: false, appearance: null });
    expect((await starter(page)).name).toBe("Project");
    await page.evaluate(() => localStorage.clear());
    await page.goto("/");
    await expect(page).toHaveURL(PROJECT_URL);
    await expect(page.getByRole("region", { name: "Welcome tour" })).toBeVisible();
    await expect(dialog).toHaveCount(0);
  });
}

test("a public Item link opens its Item after the welcome closes", async ({ page, browser }) => {
  await signIn(page);
  const project = await freshProject(page, "Public link");
  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  accounts.watch(guest);
  try {
    const key = await keyOf(page, await project.item("Shared Item"));
    expect((await page.request.patch(`/api/projects/${project.projectId}`, { data: { visibility: "public" } })).ok()).toBe(true);
    const visitor = await guest.newPage();
    await visitor.goto(`/${project.slug}?item=${key}`);
    await expect(welcome(visitor)).toBeVisible();
    await expect(visitor.getByText("Shared Item", { exact: true }).first()).toBeVisible();
    await expect(visitor.locator(".td-modal")).toHaveCount(0);
    await visitor.keyboard.press("Escape");
    await expect(welcome(visitor)).toHaveCount(0);
    await expect(visitor.locator(".td-modal-title")).toHaveText("Shared Item");
    expect(new URL(visitor.url()).searchParams.get("item")).toBe(key);
  } finally {
    await guest.close();
    await project.cleanup();
  }
});
