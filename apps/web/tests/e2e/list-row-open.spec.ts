// A List row's title: a click opens the Item, as a click on a Board card does; a double-click or E on
// the focused row renames it in place, and Enter opens. A tap opens at once. On a Board card E still opens the Item with
// its title ready.
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { freshProject, signIn, useScope, type Scope } from "./helpers";

/** Longer than ListRow's TITLE_DOUBLE_CLICK_MS (250 ms), the wait a lone click on the title takes before it opens */
const PAST_DOUBLE_CLICK = 400;

const itemTitle = async (page: Page, id: string) => ((await (await page.request.get(`/api/items/${id}`)).json()) as { title: string }).title;

for (const scope of ["rounded-light", "minimal-dark"] as Scope[])
  test(`a click on a List row title opens the Item, a double-click renames it (${scope})`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const project = await freshProject(page, "Row title");
    try {
      const id = await project.item("Plan the shoot");
      await page.goto(`/${project.slug}?v=list`);
      const row = page.locator(`.td-list-row[data-drag-id="${id}"]`);
      const title = row.locator(".td-list-row-title-text");

      await title.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("Plan the shoot");
      await expect(row.getByRole("textbox")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      // A double-click edits the title in place and opens nothing.
      await title.dblclick();
      const field = row.getByRole("textbox", { name: "Item title" });
      await expect(field).toBeFocused();
      await page.keyboard.type(" at dawn");
      await page.keyboard.press("Enter");
      await expect(row).toContainText("Plan the shoot at dawn");
      await expect(row).toBeFocused();
      await page.waitForTimeout(PAST_DOUBLE_CLICK);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect.poll(() => itemTitle(page, id)).toBe("Plan the shoot at dawn");

      // Enter on the focused row still opens the Item.
      await page.keyboard.press("Enter");
      await expect(dialog).toBeVisible();
    } finally {
      await project.cleanup();
    }
  });

test("List titles wrap to three lines and the inline editor shows the full title", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await useScope(page, "rounded-light");
  await signIn(page);
  const project = await freshProject(page, "Long List titles");
  try {
    const short = await project.item("Book the hangar");
    const longTitle = "Check the rotor and confirm the flight plan with the ground crew before the helicopter leaves the hangar. ".repeat(3).trim();
    const long = await project.item(longTitle);
    await page.goto(`/${project.slug}?v=list`);

    const row = (id: string) => page.locator(`.td-list-row[data-drag-id="${id}"]`);
    const title = row(long).locator(".td-list-row-title");
    const heightInLines = (node: Element) => node.clientHeight / parseFloat(getComputedStyle(node).lineHeight);
    await expect.poll(() => row(short).locator(".td-list-row-title").evaluate(heightInLines)).toBe(1);
    await expect.poll(() => title.evaluate(heightInLines)).toBe(3);
    await expect(title).toHaveText(longTitle);

    await row(long).focus();
    await page.keyboard.press("e");
    const field = row(long).getByRole("textbox", { name: "Item title" });
    await expect(field).toBeFocused();
    await expect(field).toHaveText(longTitle);
    expect(await title.evaluate(heightInLines)).toBeGreaterThan(3);
    await page.keyboard.press("Escape");
    await expect.poll(() => title.evaluate(heightInLines)).toBe(3);
  } finally {
    await project.cleanup();
  }
});

test("hovering a row fans its labels out over the title's end: the title doesn't rewrap and the rows below stay put", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await useScope(page, "rounded-light");
  await signIn(page);
  const project = await freshProject(page, "Fanned labels");
  try {
    const labelIds = [];
    for (const [name, color] of [["note", "teal"], ["shipping", "blue"]]) {
      const id = nanoid();
      expect((await page.request.post("/api/labels", { data: { id, projectId: project.projectId, name, color } })).status()).toBe(201);
      labelIds.push(id);
    }
    // Titles of every length around a line's end: one of them would have wrapped with the labels taking its room
    const words = "Marit from Bergen asked twice now if we ship the two-seaters to Norway, so put shipping info on the site".split(" ");
    const ids = [];
    for (let n = 12; n <= words.length; n++) ids.push(await project.item(words.slice(0, n).join(" "), { labelIds }));
    await page.goto(`/${project.slug}?v=list`);
    const row = (id: string) => page.locator(`.td-list-row[data-drag-id="${id}"]`);
    await expect(row(ids.at(-1)!)).toBeVisible();
    const last = page.locator(".td-list-row").last();
    for (const id of ids) {
      const title = row(id).locator(".td-list-row-title");
      const [before, lastBefore] = [await title.boundingBox(), await last.boundingBox()];
      await row(id).hover();
      // Fanned: the second label shows its name in full
      await expect.poll(() => row(id).locator(".td-list-row-label").nth(1).evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(30);
      expect(await title.boundingBox()).toEqual(before);
      expect(await last.boundingBox()).toEqual(lastBefore);
    }
  } finally {
    await project.cleanup();
  }
});

test("going from row to row, the labels that fold back take no room from their title: no row moves", async ({ page }) => {
  await useScope(page, "rounded-light");
  await signIn(page);
  const project = await freshProject(page, "Folding labels");
  try {
    const labelIds = [];
    for (const [name, color] of [["note", "teal"], ["shipping", "blue"]]) {
      const id = nanoid();
      expect((await page.request.post("/api/labels", { data: { id, projectId: project.projectId, name, color } })).status()).toBe(201);
      labelIds.push(id);
    }
    const title = "Marit from Bergen asked twice now if we ship the two-seaters to Norway, so put it down";
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push(await project.item(title, { labelIds }));
    await page.goto(`/${project.slug}?v=list`);
    const row = (id: string) => page.locator(`.td-list-row[data-drag-id="${id}"]`);
    await expect(row(ids[3]!).locator(".td-list-row-label")).toHaveCount(2);
    // Only a title that ends within the 50px the fanned labels need would wrap: at one of these widths this one does
    for (let width = 1120; width >= 960; width -= 20) {
      await page.setViewportSize({ width, height: 900 });
      await page.mouse.move(5, 5);
      await page.waitForTimeout(250);
      await page.evaluate((id) => {
        const w = window as unknown as { tops: Set<number>; on: boolean };
        w.tops = new Set();
        w.on = true;
        const tick = () => {
          w.tops.add(Math.round(document.querySelector(`.td-list-row[data-drag-id="${id}"]`)!.getBoundingClientRect().top));
          if (w.on) requestAnimationFrame(tick);
        };
        tick();
      }, ids[3]!);
      for (const id of ids) {
        await row(id).hover();
        await page.waitForTimeout(200);
      }
      const tops = await page.evaluate(() => {
        const w = window as unknown as { tops: Set<number>; on: boolean };
        w.on = false;
        return [...w.tops];
      });
      expect(tops, `the last row's tops at ${width}px`).toHaveLength(1);
    }
  } finally {
    await project.cleanup();
  }
});

test("E on a focused List row renames it in place: Enter saves, Escape cancels; on a Board card E opens the Item", async ({ page }) => {
  await signIn(page);
  const project = await freshProject(page, "Row E");
  try {
    const id = await project.item("Fuel the helicopter");
    await page.goto(`/${project.slug}?v=list`);
    const row = page.locator(`.td-list-row[data-drag-id="${id}"]`);
    const field = row.getByRole("textbox", { name: "Item title" });
    await row.focus();
    await page.keyboard.press("e");
    await expect(field).toBeFocused();
    await expect(field).toHaveText("Fuel the helicopter");
    await page.keyboard.type(" before noon");
    await page.keyboard.press("Enter");
    await expect(field).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(row).toContainText("Fuel the helicopter before noon");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => itemTitle(page, id)).toBe("Fuel the helicopter before noon");

    // Escape cancels: the title stays as it was, and focus is back on the row.
    await page.keyboard.press("e");
    await expect(field).toBeFocused();
    await page.keyboard.type(" and wash it");
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(row).toContainText("Fuel the helicopter before noon");
    await expect(row).not.toContainText("wash it");
    expect(await itemTitle(page, id)).toBe("Fuel the helicopter before noon");

    // A selected row (S) renames the same way.
    await page.keyboard.press("s");
    await expect(page.getByRole("toolbar", { name: /1 selected item/ })).toBeVisible();
    await page.keyboard.press("e");
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();

    // On the Board, E is unchanged: the Item opens with its title ready to edit.
    await page.goto(`/${project.slug}?v=board`);
    const card = page.locator(`.td-card[data-drag-id="${id}"]`);
    await card.focus();
    await page.keyboard.press("e");
    await expect(page.getByRole("dialog").getByRole("textbox", { name: "Item title" })).toBeFocused();
  } finally {
    await project.cleanup();
  }
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });
  test("a tap on a List row title opens the Item at once", async ({ page }) => {
    await signIn(page);
    const project = await freshProject(page, "Row tap");
    try {
      const id = await project.item("Check the rotor");
      await page.goto(`/${project.slug}?v=list`);
      const row = page.locator(`.td-list-row[data-drag-id="${id}"]`);
      await row.locator(".td-list-row-title-text").tap();
      await expect(page.getByRole("dialog")).toContainText("Check the rotor");
      await expect(row.getByRole("textbox")).toHaveCount(0);
    } finally {
      await project.cleanup();
    }
  });
});

test("a waiting title click never opens over what came next, and a late second click renames nothing behind the Item", async ({ page }) => {
  await signIn(page);
  const project = await freshProject(page, "Row wait");
  try {
    const first = await project.item("Check the rotor");
    const second = await project.item("Book the hangar");
    await page.goto(`/${project.slug}?v=list`);
    const rowA = page.locator(`.td-list-row[data-drag-id="${first}"]`);
    const rowB = page.locator(`.td-list-row[data-drag-id="${second}"]`);
    const titleA = rowA.locator(".td-list-row-title-text");
    const dialog = page.getByRole("dialog");

    // A's title, then at once Enter on B: B opens, and A's wait never takes over.
    await titleA.click();
    await rowB.focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toContainText("Book the hangar");
    await page.waitForTimeout(PAST_DOUBLE_CLICK);
    await expect(dialog).toContainText("Book the hangar");
    await expect(dialog).not.toContainText("Check the rotor");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // A's title, then at once B's: only B opens.
    await titleA.click();
    await rowB.locator(".td-list-row-title-text").click();
    await expect(dialog).toContainText("Book the hangar");
    await page.waitForTimeout(PAST_DOUBLE_CLICK);
    await expect(dialog).not.toContainText("Check the rotor");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // A double-click slower than the wait: the first click has opened the Item, so the second renames nothing behind it.
    await titleA.click();
    await expect(dialog).toContainText("Check the rotor");
    await titleA.dispatchEvent("dblclick", { detail: 2 });
    await expect(rowA.getByRole("textbox", { name: "Item title" })).toHaveCount(0);
  } finally {
    await project.cleanup();
  }
});

// One click on the open Item's title edits it with the caret where the click landed (it
// used to select the whole title, so placing the caret took a second click), and the text doesn't move as editing starts.
for (const scope of ["rounded-dark", "minimal-light"] as Scope[])
  test(`a click on the Item's title edits it with the caret under the click (${scope})`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const project = await freshProject(page, "Title caret");
    try {
      // `code` renders without its backticks: the caret still lands on the same letter of the raw title
      const raw = "Build the `todo.md` sync for Preview builds";
      const id = await project.item(raw);
      await page.goto(`/p/${project.projectId}?item=${id}`);
      const heading = page.getByRole("dialog").getByRole("heading", { level: 2 });
      await expect(heading).toContainText("Preview");
      // The middle of the "e" in "Preview": the caret goes after the "Pr"
      const word = await heading.evaluate((h) => {
        const text = [...h.querySelectorAll("*"), h].flatMap((el) => [...el.childNodes]).find((n) => n.nodeType === 3 && n.textContent!.includes("Preview"))!;
        const r = document.createRange();
        const at = text.textContent!.indexOf("Preview") + 2;
        r.setStart(text, at);
        r.setEnd(text, at + 1);
        const box = r.getBoundingClientRect();
        return { x: box.left + box.width * 0.4, y: box.top + box.height / 2 };
      });
      const before = await heading.boundingBox();
      await page.screenshot({ path: `.tmp/shots/title-caret-${scope}-view.png` });
      await page.mouse.click(word.x, word.y);
      const field = page.getByRole("dialog").getByRole("textbox", { name: "Item title" });
      await expect(field).toBeFocused();
      await page.screenshot({ path: `.tmp/shots/title-caret-${scope}-edit.png` });
      const at = raw.indexOf("Preview") + 2;
      expect(await field.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([at, at]);
      // The text doesn't move: the field's text box starts where the title's did
      const text = await field.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { x: r.left + el.clientLeft + parseFloat(cs.paddingLeft), y: r.top + el.clientTop + parseFloat(cs.paddingTop) };
      });
      expect(Math.abs(text.x - before!.x)).toBeLessThan(1);
      expect(Math.abs(text.y - before!.y)).toBeLessThan(1);
      await page.keyboard.type("XY");
      await expect(field).toHaveValue("Build the `todo.md` sync for PrXYeview builds");
      await page.keyboard.press("Escape");
      // A rename from the keyboard (E) still selects the whole title, so typing replaces it
      await page.keyboard.press("e");
      await expect(field).toBeFocused();
      expect(await field.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, raw.length]);
    } finally {
      await project.cleanup();
    }
  });
