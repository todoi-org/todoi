// The list rows follow the List / listitem pattern (controls inside stay real buttons), so this guards
// the keyboard model that rides on them: roving focus with arrows, S to select, Enter to open.
import { expect, test } from "@playwright/test";
import { DOCS_URL, REPO_URL } from "../../src/shared/docs";
import { nanoid } from "nanoid";

import { freshProject, seedProjectId, signIn, useScope } from "./helpers";

test("list rows: arrows move focus, S selects, Enter opens the Item", async ({ page }) => {
  await useScope(page, "rounded-dark");
  await signIn(page);
  const pid = await seedProjectId(page);
  await page.goto(`/p/${pid}?v=list`);
  const list = page.getByRole("list", { name: / Items$/ }).first();
  await expect(list).toBeVisible();
  // Rows are the draggable items; a row with subitems wraps its listitem role around the group.
  const rows = list.locator("[data-drag-id]");
  await expect(rows.first()).toBeVisible();
  await rows.first().focus();
  await page.keyboard.press("ArrowDown");
  const second = rows.nth(1);
  await expect(second).toBeFocused();
  await page.keyboard.press("s");
  await expect(second).toHaveAttribute("data-selected", "true");
  await expect(second.getByText("Selected", { exact: true })).toBeAttached();
  await expect(page.getByRole("toolbar", { name: /selected item/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(second).not.toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").first()).toBeVisible();
  await expect(page).toHaveURL(/item=/);
});

// ⌫ deletes the focused Item and hands focus to the next row (the one before at the end), so J / K go on.
test("deleting the focused row with Backspace keeps focus in the List", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Delete focus");
  try {
    for (const t of ["Row one", "Row two", "Row three"]) await f.item(t);
    await page.goto(`/p/${f.projectId}?v=list`);
    const row = (t: string) => page.locator("[data-drag-id]", { hasText: t }).first();
    await expect(row("Row three")).toBeVisible();
    const order = await page.locator(".td-list-row").allTextContents();
    const [first, middle, last] = ["Row one", "Row two", "Row three"].sort((a, b) => order.findIndex((t) => t.includes(a)) - order.findIndex((t) => t.includes(b)));
    await row(middle!).focus();
    await page.keyboard.press("Backspace");
    await expect(row(middle!)).toHaveCount(0);
    await expect(row(last!)).toBeFocused();
    await page.keyboard.press("Backspace");
    await expect(row(last!)).toHaveCount(0);
    await expect(row(first!)).toBeFocused();
  } finally {
    await f.cleanup();
  }
});

// A List view subitem row is an item to the keyboard too: Enter opens the subitem, E renames it in place,
// D marks it done. With Suggest shortcuts on, keyboard focus on a row shows its keys (DESIGN.md › Shortcut suggestions).
test("subitem rows: Enter, E and D act on the subitem, and Suggest shortcuts shows the focused row's keys", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("e2e-appearance")) return;
    sessionStorage.setItem("e2e-appearance", "1");
    localStorage.setItem("td-appearance", JSON.stringify({ state: { theme: "minimal", mode: "light", themePrefs: { minimal: { suggestShortcuts: true } } }, version: 0 }));
  });
  await signIn(page);
  const f = await freshProject(page, "Subitem keys");
  try {
    const parent = await f.item("Parent row");
    const subId = await f.item("Sub row", { parentItemId: parent });
    await page.goto(`/p/${f.projectId}?v=list`);
    const parentRow = page.locator(".td-list-row", { hasText: "Parent row" }).first();
    const sub = page.locator(".td-list-row-sub", { hasText: "Sub row" });
    await parentRow.focus();
    await page.keyboard.press("ArrowDown");
    await expect(sub).toBeFocused();
    await expect(page.locator(".td-hint")).toContainText("all shortcuts");
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog").first();
    await expect(dialog).toContainText("Sub row");
    // The open Item's own keys now
    await expect(page.locator(".td-hint")).toContainText("next / previous");
    await page.keyboard.press("Escape");
    await expect(sub).toBeFocused();
    await expect(dialog).toBeHidden();
    // E renames the subitem in place, as on any List row; Escape leaves it as it was.
    await page.keyboard.press("e");
    const field = sub.getByRole("textbox", { name: "Item title" });
    await expect(field).toBeFocused();
    await expect(field).toHaveText("Sub row");
    await expect(dialog).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(sub).toBeFocused();
    await sub.focus();
    await page.keyboard.press("d");
    await expect(sub.getByRole("checkbox").first()).toBeChecked();
    await expect(page.locator(".td-hint")).toContainText("all shortcuts");
    // Saved before the cleanup deletes the Project (a write still on its way makes that delete a 409).
    await expect.poll(async () => ((await (await page.request.get(`/api/items/${subId}`)).json()) as { done: boolean }).done).toBe(true);
  } finally {
    await f.cleanup();
  }
});

// A keyboard step announces where the Item landed and offers Undo (DESIGN.md › Drag & drop); a drag only announces.
test("a same-list keyboard move is announced and can be undone", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Reorder");
  try {
    for (const t of ["First", "Second", "Third"]) await f.item(`${t} ${f.projectId.slice(0, 4)}`);
    await page.goto(`/p/${f.projectId}?v=list`);
    const first = page.locator("[data-drag-id]", { hasText: "First" });
    await first.focus();
    await page.keyboard.press("ControlOrMeta+ArrowDown");
    await expect(page.locator("[data-announcer]")).toContainText(/Moved “First [\w-]+” to position 2 of 3 in To-do/);
    const toast = page.locator(".td-toast");
    await expect(toast).toContainText(/Moved “First [\w-]+” to position 2 of 3/);
    await toast.getByRole("button", { name: "Undo" }).click();
    const order = async () => ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ title: string; position: number }>).sort((x, y) => x.position - y.position).map((x) => x.title.split(" ")[0]);
    await expect.poll(order).toEqual(["First", "Second", "Third"]);
  } finally {
    await f.cleanup();
  }
});

// Priority keys (1–4, 0) and E rename raise the same Undo toast as the Priority picker; Undo restores the old value.
test("priority keys and E rename offer Undo", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Keyed undo");
  try {
    const id = await f.item(`Keyed ${f.projectId.slice(0, 4)}`);
    await page.goto(`/p/${f.projectId}?v=list`);
    const row = page.locator(`.td-list-row[data-drag-id="${id}"]`);
    const toast = page.locator(".td-toast");
    const field = async () => ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ id: string; priority: string | null; title: string }>).find((x) => x.id === id)!;
    await row.focus();
    await page.keyboard.press("2");
    await expect(toast).toContainText("Priority set to High");
    await expect.poll(async () => (await field()).priority).toBe("HIGH");
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await field()).priority ?? null).toBe(null);
    await row.focus();
    await page.keyboard.press("e");
    await page.keyboard.type(" renamed");
    await page.keyboard.press("Enter");
    await expect(toast).toContainText("Renamed");
    await expect.poll(async () => (await field()).title).toContain("renamed");
    await row.focus();
    await page.keyboard.press("z");
    await expect.poll(async () => (await field()).title).not.toContain("renamed");
  } finally {
    await f.cleanup();
  }
});

// The focused item's single keys beyond D / E / ⌫ (DESIGN.md › Shortcut map): M moves it to a list picked by name,
// I assigns it to me, C opens it with the comment field ready, and the open item steps on with J / K.
test("item keys: M moves to a list, I assigns to me, C comments, J / K step through the open item", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Keys", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
  try {
    const tag = f.projectId.slice(0, 4);
    for (const t of ["First", "Second"]) await f.item(`${t} ${tag}`);
    await page.goto(`/p/${f.projectId}?v=list`);
    const first = page.locator("[data-drag-id]", { hasText: "First" });
    await first.focus();
    await page.keyboard.press("m");
    await page.getByRole("combobox", { name: "Move to List…" }).fill("doi");
    await page.keyboard.press("Enter");
    await expect(page.locator(".td-toast")).toContainText(`Moved “First ${tag}” to Doing`);
    await expect(page.locator('.td-list-section[data-list-id]', { hasText: "Doing" }).locator("[data-drag-id]", { hasText: "First" })).toBeFocused();
    await page.keyboard.press("i");
    await expect(page.locator(".td-toast")).toContainText("Assigned to");
    // G then L is the List view, never the Labels picker of the focused row
    await page.keyboard.press("g");
    await page.keyboard.press("l");
    await expect(page.getByRole("dialog", { name: /^Labels/ })).toHaveCount(0);
    await page.keyboard.press("l");
    await expect(page.getByRole("dialog", { name: /^Labels/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("[data-drag-id]", { hasText: "Second" }).focus();
    await page.keyboard.press("c");
    await expect(page.getByPlaceholder("Write a Comment…")).toBeFocused();
    await page.getByRole("heading", { name: `Second ${tag}` }).focus();
    await page.keyboard.press("j");
    await expect(page.getByRole("heading", { name: `First ${tag}` })).toBeVisible();
    await page.keyboard.press("k");
    await expect(page.getByRole("heading", { name: `Second ${tag}` })).toBeVisible();
  } finally {
    await f.cleanup();
  }
});

// The palette runs commands as well as opening items; the G sequence reaches the pages outside a project.
test("the command palette runs commands, and G then A opens the Archive", async ({ page }) => {
  await signIn(page);
  const pid = await seedProjectId(page);
  await page.goto(`/p/${pid}?v=list`);
  await expect(page.locator("[data-drag-id]").first()).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const field = page.getByRole("combobox", { name: "Jump to an Item or run a command…" });
  await field.fill(">");
  await expect(page.getByRole("option", { name: /Switch to Board view/ })).toBeVisible();
  await field.fill("calendar view");
  await expect(page.getByRole("option", { name: /Switch to Calendar view/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/v=calendar/);
  await page.keyboard.press("g");
  await page.keyboard.press("a");
  await expect(page).toHaveURL(/\/archive$/);
});

// After a List's ⋯ menu closes with Esc, focus is back on its ⋯ button and the page keys work
// from there, B (sidebar) included. Opened by pointer and by keyboard, on the Board and in List view.
test("page keys work on a List's ⋯ button after its menu closes with Esc", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Menu keys", { lists: [["To-do", "TODO"], ["Backlog", "BACKLOG"]] });
  try {
    const hide = page.getByRole("button", { name: "Hide sidebar", exact: true });
    const show = page.getByRole("button", { name: "Show sidebar", exact: true });
    for (const view of ["board", "list"] as const) {
      await page.goto(`/p/${f.projectId}?v=${view}`);
      const more = page.getByRole("button", { name: "List actions for Backlog" });
      for (const open of ["pointer", "keyboard"] as const) {
        if (open === "pointer") await more.click();
        else {
          await more.focus();
          await page.keyboard.press("Enter");
          await page.keyboard.press("ArrowDown");
        }
        await expect(page.getByRole("menu")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menu")).toHaveCount(0);
        await expect(more).toBeFocused();
        await expect(hide).toBeVisible();
        await page.keyboard.press("b");
        await expect(show).toBeVisible();
        await page.keyboard.press("b");
        await expect(hide).toBeVisible();
      }
    }
  } finally {
    await f.cleanup();
  }
});

// On a fresh page nothing has focus: J starts at the first card in sight and K at the last, so a keyboard user needn't
// open and close an Item first.
test("J and K start from nothing on a fresh Board", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Start keys");
  try {
    for (const t of ["Card one", "Card two"]) await f.item(t);
    await page.goto(`/p/${f.projectId}?v=board`);
    const cards = page.locator(".td-card[data-drag-id]");
    await expect(cards).toHaveCount(2);
    await expect(page.locator("body")).toBeFocused();
    await page.keyboard.press("j");
    await expect(cards.first()).toBeFocused();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("k");
    await expect(cards.last()).toBeFocused();
  } finally {
    await f.cleanup();
  }
});

// ⇧ C's copy takes focus where it lands, so the next key acts on it rather than on the original, and the toast names
// its key.
test("Shift+C duplicates the focused row and moves focus to the copy", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Copy focus");
  try {
    const original = await f.item("Copy me");
    await page.goto(`/p/${f.projectId}?v=list`);
    const rows = page.locator(".td-list-row[data-drag-id]", { hasText: "Copy me" });
    await rows.first().focus();
    await page.keyboard.press("Shift+C");
    await expect(page.locator(".td-toast")).toContainText(/Duplicated “Copy me” as [A-Z0-9]+-\d+/);
    await expect(rows).toHaveCount(2);
    const focused = page.locator(".td-list-row[data-drag-id]:focus");
    await expect(focused).toContainText("Copy me");
    expect(await focused.getAttribute("data-drag-id")).not.toBe(original);
  } finally {
    await f.cleanup();
  }
});

// The bulk Label menu reads like the Item's picker: colours, a dash on a label some of the selection has, and New label…,
// which makes a label and puts it on every selected Item.
test("bulk Label: a dash for some of the selection, and New label… labels them all", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Bulk labels");
  try {
    const labelId = nanoid();
    expect((await page.request.post("/api/labels", { data: { id: labelId, projectId: f.projectId, name: "half", color: "teal" } })).status()).toBe(201);
    const a = await f.item("Has half");
    const b = await f.item("Has none");
    expect((await page.request.put(`/api/items/${a}/labels`, { data: { labelIds: [labelId] } })).ok()).toBeTruthy();
    await page.goto(`/p/${f.projectId}?v=list`);
    const row = (t: string) => page.locator(".td-list-row[data-drag-id]", { hasText: t });
    await row("Has half").click({ modifiers: ["ControlOrMeta"] });
    await row("Has none").click({ modifiers: ["ControlOrMeta"] });
    const bar = page.getByRole("toolbar", { name: /2 selected items/ });
    await bar.getByRole("button", { name: "Label" }).click();
    const menu = page.getByRole("menu", { name: "Label" });
    await expect(menu.getByRole("menuitemcheckbox", { name: "half" })).toHaveAttribute("aria-checked", "mixed");
    await menu.getByRole("menuitem", { name: "New label…" }).click();
    await page.getByRole("textbox", { name: "Label name" }).fill("both");
    await page.keyboard.press("Enter");
    await expect(page.locator(".td-toast")).toContainText("Added the label both to 2 items");
    const items = (await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ id: string; labelIds: string[] }>;
    const labels = (await (await page.request.get(`/api/labels?projectId=${f.projectId}`)).json()) as Array<{ id: string; name: string }>;
    const both = labels.find((l) => l.name === "both")!.id;
    expect([a, b].map((id) => items.find((it) => it.id === id)!.labelIds.includes(both))).toEqual([true, true]);
  } finally {
    await f.cleanup();
  }
});

// Shift alone selects rows: the first shift+click starts the selection (it opened the Item before), the next one takes
// the rows in between, and after Clear a shift+click starts again rather than ranging from the old place.
test("Shift-click starts a selection in the List view and ranges from it", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Shift select");
  try {
    for (const t of ["Row one", "Row two", "Row three", "Row four"]) await f.item(t);
    await page.goto(`/p/${f.projectId}?v=list`);
    const row = (t: string) => page.locator(".td-list-row[data-drag-id]", { hasText: t });
    await row("Row two").click({ modifiers: ["Shift"] });
    await expect(page.getByRole("toolbar", { name: /1 selected item/ })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).not.toHaveURL(/item=/);
    await row("Row four").click({ modifiers: ["Shift"] });
    await expect(page.getByRole("toolbar", { name: /3 selected items/ })).toBeVisible();
    for (const t of ["Row two", "Row three", "Row four"]) await expect(row(t)).toHaveAttribute("data-selected", "true");
    await expect(row("Row one")).not.toHaveAttribute("data-selected", "true");
    expect(await page.evaluate(() => String(getSelection()))).toBe("");
    // With Shift still held, a click on a selected row takes it out: the top one (where the range began) and the bottom one.
    await row("Row two").click({ modifiers: ["Shift"] });
    await expect(page.getByRole("toolbar", { name: /2 selected items/ })).toBeVisible();
    await expect(row("Row two")).not.toHaveAttribute("data-selected", "true");
    await row("Row four").click({ modifiers: ["Shift"] });
    await expect(page.getByRole("toolbar", { name: /1 selected item/ })).toBeVisible();
    await expect(row("Row three")).toHaveAttribute("data-selected", "true");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // The range goes on from the nearest row still selected.
    await row("Row one").click({ modifiers: ["Shift"] });
    await expect(page.getByRole("toolbar", { name: /3 selected items/ })).toBeVisible();
    await expect(row("Row four")).not.toHaveAttribute("data-selected", "true");
    await row("Row three").click({ modifiers: ["Shift"] });
    await row("Row two").click({ modifiers: ["Shift"] });
    await row("Row one").click({ modifiers: ["Shift"] });
    await expect(page.getByRole("toolbar", { name: /selected/ })).toHaveCount(0);
    await row("Row two").click({ modifiers: ["Shift"] });
    await row("Row four").click({ modifiers: ["Shift"] });
    await expect(page.getByRole("toolbar", { name: /3 selected items/ })).toBeVisible();
    await page.getByRole("button", { name: "Clear selection" }).click();
    await row("Row one").click({ modifiers: ["Shift"] });
    await expect(page.getByRole("toolbar", { name: /1 selected item/ })).toBeVisible();
    await expect(row("Row one")).toHaveAttribute("data-selected", "true");
  } finally {
    await f.cleanup();
  }
});

// The bar's Due date: a quick pick or a day of the month grid goes on every selected Item, No date takes it off, and
// each is one toast whose Undo puts every Item's own date back.
test("bulk Due date: a picked day, No date and Undo apply to the whole selection", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Bulk dates");
  try {
    const a = await f.item("Has a date", { dueDate: "2026-01-15", startDate: "2026-01-10" });
    const b = await f.item("Has none");
    const dates = async () => {
      const items = (await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ id: string; dueDate: string | null; startDate: string | null }>;
      return [a, b].map((id) => items.find((it) => it.id === id)!).map((it) => [it.startDate, it.dueDate]);
    };
    await page.goto(`/p/${f.projectId}?v=list`);
    const row = (t: string) => page.locator(".td-list-row[data-drag-id]", { hasText: t });
    await row("Has a date").click({ modifiers: ["Shift"] });
    await row("Has none").click({ modifiers: ["Shift"] });
    const bar = page.getByRole("toolbar", { name: /2 selected items/ });
    const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
    await bar.getByRole("button", { name: "Due date" }).click();
    await page.getByRole("menu", { name: "Due date" }).getByRole("menuitem", { name: "Today" }).click();
    await expect(page.locator(".td-toast")).toContainText("on 2 items");
    // A start after the new due date moves back to it, as in one Item's Dates picker.
    await expect.poll(dates).toEqual([["2026-01-10", today], [null, today]]);
    await expect(bar).toBeVisible();
    await page.locator(".td-toast").getByRole("button", { name: "Undo" }).click();
    await expect.poll(dates).toEqual([["2026-01-10", "2026-01-15"], [null, null]]);
    // Pick a date…: the month grid in the menu, Back to the options
    await bar.getByRole("button", { name: "Due date" }).click();
    await page.getByRole("menu", { name: "Due date" }).getByRole("menuitem", { name: "Pick a date…" }).click();
    await page.locator(`[data-date="${today}"]`).click();
    await expect.poll(dates).toEqual([["2026-01-10", today], [null, today]]);
    await bar.getByRole("button", { name: "Due date" }).click();
    await page.getByRole("menu", { name: "Due date" }).getByRole("menuitem", { name: "No date" }).click();
    await expect(page.locator(".td-toast")).toContainText("Due date cleared on 2 items");
    await expect.poll(dates).toEqual([["2026-01-10", null], [null, null]]);
  } finally {
    await f.cleanup();
  }
});

// A Subitem isn't selected on its own: ⌘ / Ctrl-click on one selects its Item instead of doing nothing.
test("Ctrl/Cmd-click on a Subitem row selects its Item", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Subitem select");
  try {
    const parent = await f.item("Parent of one");
    await f.item("Its subitem", { parentItemId: parent });
    await page.goto(`/p/${f.projectId}?v=list`);
    const parentRow = page.locator(".td-list-row[data-drag-id]", { hasText: "Parent of one" }).first();
    await page.locator(".td-list-row-sub", { hasText: "Its subitem" }).click({ modifiers: ["ControlOrMeta"] });
    await expect(parentRow).toHaveAttribute("data-selected", "true");
    await expect(page.getByRole("toolbar", { name: /1 selected item/ })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    await f.cleanup();
  }
});

test("G then D opens the guide in a new tab and leaves the workspace where it was", async ({ page, context }) => {
  // Nothing leaves this machine: the guide's address is answered here
  await context.route(`${REPO_URL}/**`, (route) => route.fulfill({ contentType: "text/html", body: "<title>Guide</title>" }));
  await signIn(page);
  await page.goto(`/p/${await seedProjectId(page)}?v=list`);
  await expect(page.locator("[data-drag-id]").first()).toBeVisible();
  const before = page.url();
  const opened = context.waitForEvent("page");
  await page.keyboard.press("g");
  await page.keyboard.press("d");
  const guide = await opened;
  await guide.waitForLoadState();
  expect(guide.url()).toBe(DOCS_URL);
  expect(page.url()).toBe(before);
});

// G waits three seconds for its second key, and a "G…" chip (announced politely) says it is waiting.
for (const scope of ["rounded-light", "minimal-dark"] as const) {
  test(`G shows a G… chip and waits three seconds for its second key (${scope})`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const pid = await seedProjectId(page);
    await page.goto(`/p/${pid}?v=list`);
    await expect(page.locator("[data-drag-id]").first()).toBeVisible();
    const chip = page.locator(".td-hint-chord");
    const said = page.getByRole("status").filter({ hasText: "Go to: press the next key" });
    await page.keyboard.press("g");
    await expect(chip).toBeVisible();
    await expect(chip).toContainText("G");
    await expect(said).toHaveCount(1);
    await page.screenshot({ path: `.tmp/shots/g-chip-${scope}.png`, animations: "disabled" });
    // A slow second key still counts
    await page.waitForTimeout(2200);
    await page.keyboard.press("i");
    await expect(page).toHaveURL(/\/inbox/);
    await expect(chip).toHaveCount(0);
    await expect(said).toHaveCount(0);
    // Escape lets it go: the next key is only itself
    await page.keyboard.press("g");
    await expect(chip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(chip).toHaveCount(0);
    await page.keyboard.press("p");
    await expect(page).toHaveURL(/\/inbox/);
    // Unanswered, it goes after three seconds
    await page.keyboard.press("g");
    await expect(chip).toBeVisible();
    await expect(chip).toHaveCount(0, { timeout: 4000 });
    await page.keyboard.press("p");
    await expect(page).toHaveURL(/\/inbox/);
  });
}

// The view tabs' row is a toolbar: ← / → walk its buttons and wrap, Home / End jump, and landing on a view opens it.
test("view tabs: arrow keys move along the row and open the view they land on", async ({ page }) => {
  await signIn(page);
  const pid = await seedProjectId(page);
  await page.goto(`/p/${pid}?v=list`);
  const bar = page.getByRole("toolbar", { name: "Project views and actions" });
  const tab = (name: string) => bar.getByRole("group", { name: "View" }).getByRole("button", { name, exact: true });
  await tab("List").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("Board")).toBeFocused();
  await expect(tab("Board")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/v=board/);
  await page.keyboard.press("ArrowLeft");
  await expect(tab("List")).toBeFocused();
  await expect(page).toHaveURL(/v=list/);
  // Past the views the row's other buttons take focus, and nothing opens until Enter.
  await page.keyboard.press("End");
  const last = bar.getByRole("button").last();
  await expect(last).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(bar.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(bar.getByRole("button").first()).toBeFocused();
  await expect(page).toHaveURL(/v=list/);
});

// The frame around the content takes the arrow keys once one of its buttons has focus: ← / → along a row, ↑ / ↓
// between the rows, and ↓ from the views row into the content.
test("page header: arrows walk the title row, step down to the views row and on into the content", async ({ page }) => {
  await signIn(page);
  const pid = await seedProjectId(page);
  await page.goto(`/p/${pid}?v=list`);
  const titleRow = page.locator(".td-pagehead-row");
  const bar = page.getByRole("toolbar", { name: "Project views and actions" });
  const title = titleRow.getByRole("button", { name: /^Rename Project: / });
  await title.focus();
  await page.keyboard.press("ArrowRight");
  await expect(title).not.toBeFocused();
  await expect(titleRow.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("ArrowLeft");
  await expect(title).toBeFocused();
  // Past the row's end the keys wrap, and nothing opens until Enter
  await page.keyboard.press("ArrowLeft");
  await expect(titleRow.locator(":focus")).toHaveCount(1);
  await expect(title).not.toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.keyboard.press("Home");
  await expect(title).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(title).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(bar.locator("button:focus")).toHaveCount(1);
  await expect(page).toHaveURL(/v=list/);
  await page.keyboard.press("ArrowUp");
  await expect(titleRow.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("main [data-drag-id]:focus")).toHaveCount(1);
  // ↑ on the first Item comes back to the open view's tab, and ↓ returns to the Item
  await page.locator("main [data-drag-id]").first().focus();
  await page.keyboard.press("ArrowUp");
  await expect(bar.getByRole("button", { name: "List", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("main [data-drag-id]").first()).toBeFocused();
  // The title row runs on into the sidebar's top row, level with it, and back
  await title.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight");
  const create = page.getByRole("complementary", { name: "Sidebar" }).getByRole("button", { name: "Create", exact: true });
  await expect(create).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(titleRow.locator(":focus")).toHaveCount(1);
  await expect(title).not.toBeFocused();
  // No button of the title row opens anything on ↓ or ↑: from each one ↓ lands in the views row
  await title.focus();
  const count = await titleRow.locator('button, [role="button"]').count();
  for (let i = 0; i < count; i++) {
    await page.keyboard.press("ArrowUp");
    await expect(titleRow.locator(":focus")).toHaveCount(1);
    await page.keyboard.press("ArrowDown");
    await expect(bar.locator("button:focus")).toHaveCount(1);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowRight");
  }
});

test("sidebar: arrows walk the top row, a row's own buttons and fold a Project group", async ({ page }) => {
  await signIn(page);
  const pid = await seedProjectId(page);
  await page.goto(`/p/${pid}?v=list`);
  await expect(page.locator("main [data-drag-id]").first()).toBeVisible();
  const path = () => new URL(page.url()).pathname;
  const url = path();
  const rail = page.getByRole("complementary", { name: "Sidebar" });
  const create = rail.getByRole("button", { name: "Create", exact: true });
  await create.focus();
  await page.keyboard.press("ArrowRight");
  await expect(rail.getByRole("button", { name: /^Account/ })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(create).toBeFocused();
  // ↑ and ↓ never open a menu from its button: ↑ has nowhere to go, ↓ lands on the
  // first row without opening it, and ↑ goes back up. Enter still opens the menu.
  await page.keyboard.press("ArrowUp");
  await expect(create).toBeFocused();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "Create" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(create).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(rail.locator("button.td-sidebar-row").first()).toBeFocused();
  expect(path()).toBe(url);
  await page.keyboard.press("ArrowUp");
  await expect(rail.locator(".td-sidebar-toprow :focus")).toHaveCount(1);
  // A Project's row: → its ⋯, ← back, ← again its group's header, which ← folds and → unfolds
  const row = rail.locator('button.td-sidebar-row[aria-current="true"]');
  await row.focus();
  await page.keyboard.press("ArrowRight");
  const more = rail.getByRole("button", { name: /^Settings for / }).and(page.locator(":focus"));
  await expect(more).toHaveCount(1);
  await expect(page.getByRole("menu")).toHaveCount(0);
  // ↓ on the ⋯ steps to the next row instead of opening the Project's menu
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(rail.locator("button.td-sidebar-row:focus")).toHaveCount(1);
  await page.keyboard.press("ArrowUp");
  await expect(row).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(more).toHaveCount(1);
  await page.keyboard.press("ArrowLeft");
  await expect(row).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  const head = rail.locator("button.td-sidebar-headbtn:focus");
  await expect(head).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await expect(row).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(head).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowRight");
  await expect(rail.getByRole("button", { name: /^Add a Project to / }).and(page.locator(":focus"))).toHaveCount(1);
  await page.keyboard.press("ArrowLeft");
  await expect(head).toHaveCount(1);
  expect(path()).toBe(url);
});
