// Undo takes back the change made last, whatever the server is still busy with: its answers here are held back, crossed
// or refused (DESIGN.md › Undo history; data/itemChange.ts).
import { expect, test, type Page } from "@playwright/test";

import type { Item } from "../../src/client/data/api";
import { freshProject, signIn, type FreshProject } from "./helpers";

const LISTS: Array<[string, string | null]> = [["To-do", "TODO"], ["Doing", "DOING"], ["Later", null]];
const ONE_ITEM = /\/api\/items\/[^/]+$/;
let own: FreshProject;
test.beforeEach(async ({ page }) => {
  await signIn(page);
  own = await freshProject(page, "Undo order", { lists: LISTS });
});
test.afterEach(async ({ context }) => {
  await context.setOffline(false);
  await own.cleanup();
});

const row = (page: Page, id: string) => page.locator(`.td-list-row[data-drag-id="${id}"]`);
const toast = (page: Page) => page.locator(".td-toast");
const flag = (page: Page, id: string, name: string) => row(page, id).getByRole("img", { name: `${name} priority` });
const press = async (page: Page, id: string, key: string) => {
  await row(page, id).focus();
  await page.keyboard.press(key);
};
const items = async (page: Page, projectId = own.projectId) => (await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Item[];
/** What the server has, once the page has nothing left to send */
const saved = (page: Page, id: string, field: keyof Item) => expect.poll(async () => (await items(page)).find((it) => it.id === id)?.[field]);
const bulkPriority = async (page: Page, ids: string[], name: string) => {
  for (const id of ids) await row(page, id).click({ modifiers: ["ControlOrMeta"] });
  await page.getByRole("toolbar", { name: /selected item/ }).getByRole("button", { name: "Priority", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  await expect(flag(page, ids.at(-1)!, name).or(flag(page, ids[0]!, name)).first()).toBeVisible();
  await page.keyboard.press("Escape");
};
/** The answers to these requests wait until the returned function is called */
async function hold(page: Page, url: RegExp, method: string, refuse?: (url: string) => boolean) {
  let answer!: () => void;
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route(url, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    await held;
    if (refuse?.(route.request().url())) return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "That was refused" }) });
    return route.continue();
  });
  return answer;
}
async function open(page: Page, query = "", ...titles: string[]) {
  const ids: string[] = [];
  for (const title of titles) ids.push(await own.item(title));
  await page.goto(`/p/${own.projectId}?v=list${query}`);
  await expect(row(page, ids[0]!)).toBeVisible();
  return ids as [string, string];
}

test("a change made while Undo waits stays", async ({ page }) => {
  const [a, b] = await open(page, "", "A", "B");
  const answer = await hold(page, ONE_ITEM, "PATCH");
  await press(page, a, "1");
  await expect(flag(page, a, "Urgent")).toBeVisible();
  await page.keyboard.press("z");
  await expect(toast(page)).toContainText("Undoing…");
  await press(page, b, "2");
  await expect(flag(page, b, "High")).toBeVisible();
  answer();
  await expect(flag(page, a, "Urgent")).toHaveCount(0);
  await saved(page, a, "priority").toBeNull();
  await saved(page, b, "priority").toBe("HIGH");
  await expect(flag(page, b, "High")).toBeVisible();
});

test("when the last change is refused, the one before it stays, and the reason too", async ({ page }) => {
  const [a, b] = await open(page, "", "A", "B");
  const answer = await hold(page, ONE_ITEM, "PATCH", (url) => url.includes(b));
  await press(page, a, "1");
  await expect(flag(page, a, "Urgent")).toBeVisible();
  await press(page, b, "2");
  await expect(flag(page, b, "High")).toBeVisible();
  await page.keyboard.press("z");
  await expect(toast(page)).toContainText("Undoing…");
  answer();
  await expect(toast(page)).toContainText("That was refused");
  await page.waitForTimeout(500);
  await expect(toast(page)).toContainText("That was refused");
  await expect(flag(page, a, "Urgent")).toBeVisible();
  await saved(page, a, "priority").toBe("URGENT");
});

test("a late answer doesn't come before a newer change", async ({ page }) => {
  const [a, b] = await open(page, "", "A", "B");
  const answer = await hold(page, ONE_ITEM, "PATCH");
  await press(page, a, "1");
  await expect(flag(page, a, "Urgent")).toBeVisible();
  await press(page, b, "Shift+Backspace");
  await expect(toast(page)).toContainText("Archived “B”");
  answer();
  await saved(page, a, "priority").toBe("URGENT");
  await expect(toast(page)).toContainText("Archived “B”");
  await page.keyboard.press("z");
  await expect(row(page, b)).toBeVisible();
  await expect(toast(page)).toContainText("Undid: archived “B”");
  await expect(flag(page, a, "Urgent")).toBeVisible();
  await page.keyboard.press("z");
  await expect(flag(page, a, "Urgent")).toHaveCount(0);
  await saved(page, a, "priority").toBeNull();
});

test("a change made in the Item window can be undone after the window has closed", async ({ page }) => {
  const [a, b] = await open(page, "", "A", "B");
  await press(page, a, "1");
  await expect(toast(page)).toContainText("Priority set to Urgent");
  await row(page, b).getByText("B", { exact: true }).click();
  const list = page.getByRole("dialog").getByRole("combobox", { name: /^Move to List/ }).first();
  const answer = await hold(page, /\/move$/, "POST");
  await list.click();
  await page.getByRole("option", { name: "Doing" }).click();
  await expect(list).toContainText("Doing");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("z");
  await expect(toast(page)).toContainText("Undoing…");
  answer();
  await expect(toast(page)).toContainText("Undid: moved “B” to Doing");
  await saved(page, b, "listId").toBe(own.lists[0]!.id);
  await expect(flag(page, a, "Urgent")).toBeVisible();
});

test("Undo right after Duplicate removes the copy, not the change before it", async ({ page }) => {
  const [a, b] = await open(page, "", "A", "B");
  await press(page, a, "1");
  await expect(toast(page)).toContainText("Priority set to Urgent");
  const answer = await hold(page, /\/duplicate$/, "POST");
  await press(page, b, "Shift+C");
  await page.waitForTimeout(150);
  await page.keyboard.press("z");
  await expect(toast(page)).toContainText("Undoing…");
  answer();
  await expect(toast(page)).toContainText("Undid: duplicated “B”");
  await expect.poll(async () => (await items(page)).map((it) => it.title).sort()).toEqual(["A", "B"]);
  await expect(flag(page, a, "Urgent")).toBeVisible();
});

test("offline, a change that an Undo took back doesn't come back with an Undo of its own", async ({ page, context }) => {
  const me = (await (await page.request.get("/api/me")).json()) as { id: string };
  const mine = await own.item("Mine", { assigneeIds: [me.id] });
  const [a] = await open(page, "&g=assignee", "A");
  const assigned = async () => (await items(page)).find((it) => it.id === a)!.assigneeIds.length;
  await expect(row(page, mine)).toBeVisible();
  await press(page, a, "ControlOrMeta+Shift+ArrowUp");
  await expect.poll(assigned).toBe(1);
  await expect(toast(page)).toContainText("“A”");
  await context.setOffline(true);
  await press(page, a, "ControlOrMeta+Shift+ArrowDown");
  await page.waitForTimeout(300);
  await page.keyboard.press("z");
  await expect(toast(page)).toContainText("Undoing…");
  await context.setOffline(false);
  await expect(toast(page)).toContainText("Undid:");
  await page.waitForTimeout(500);
  await expect(toast(page)).toContainText("Undid:");
  await expect.poll(assigned).toBe(0);
  await page.keyboard.press("z");
  await page.waitForTimeout(500);
  expect(await assigned()).toBe(0);
});

test("on another Project, Undo leaves the one before alone", async ({ page }) => {
  const other = await freshProject(page, "Undo elsewhere", { lists: LISTS });
  try {
    await other.item("Elsewhere");
    const [a, b] = await open(page, "", "A", "B");
    const go = (p: FreshProject) => page.evaluate((slug) => { history.pushState({}, "", `/${slug}?v=list`); dispatchEvent(new PopStateEvent("popstate")); }, p.slug);
    await go(other);
    await expect(page.getByText("Elsewhere")).toBeVisible();
    await go(own);
    const answer = await hold(page, ONE_ITEM, "PATCH");
    await press(page, a, "1");
    await press(page, b, "2");
    await expect(flag(page, b, "High")).toBeVisible();
    await go(other);
    await expect(page.getByText("Elsewhere")).toBeVisible();
    answer();
    await saved(page, b, "priority").toBe("HIGH");
    await expect(page.locator(".td-toast").getByRole("button", { name: /^Undo/ })).toHaveCount(0);
    await page.keyboard.press("z");
    await page.waitForTimeout(500);
    await saved(page, a, "priority").toBe("URGENT");
    await saved(page, b, "priority").toBe("HIGH");
  } finally { await other.cleanup(); }
});

test("offline, a change to several Items keeps its Undo when an Undo took back only one of them", async ({ page, context }) => {
  const [a, b] = await open(page, "", "A", "B");
  await press(page, a, "1");
  await expect(toast(page)).toContainText("Priority set to Urgent");
  await context.setOffline(true);
  await bulkPriority(page, [a, b], "Low");
  await press(page, a, "z");
  await expect(toast(page)).toContainText("Undoing…");
  await context.setOffline(false);
  await expect(toast(page)).toContainText("2 items", { timeout: 15_000 });
  await saved(page, b, "priority").toBe("LOW");
  await page.keyboard.press("z");
  await saved(page, b, "priority").toBeNull();
});

test("offline, changes made while an Undo waits for the connection each keep their own Undo", async ({ page, context }) => {
  const [a, b] = await open(page, "", "A", "B");
  await press(page, a, "1");
  await expect(toast(page)).toContainText("Priority set to Urgent");
  await context.setOffline(true);
  await press(page, a, "z");
  await expect(toast(page)).toContainText("Undoing…");
  await press(page, b, "2");
  await expect(flag(page, b, "High")).toBeVisible();
  await press(page, b, "4");
  await expect(flag(page, b, "Low")).toBeVisible();
  await context.setOffline(false);
  await saved(page, b, "priority").toBe("LOW");
  await saved(page, a, "priority").toBeNull();
  await page.waitForTimeout(500);
  await page.keyboard.press("z");
  await saved(page, b, "priority").toBe("HIGH");
  await page.waitForTimeout(500);
  await page.keyboard.press("z");
  await saved(page, b, "priority").toBeNull();
});

test("a change to several Items, saved after a newer one, is told once that toast has gone", async ({ page }) => {
  const [a, b] = await open(page, "", "A", "B", "C");
  const c = (await items(page)).find((it) => it.title === "C")!.id;
  const answer = await hold(page, ONE_ITEM, "PATCH");
  await bulkPriority(page, [a, b], "Low");
  await press(page, c, "1");
  await expect(flag(page, c, "Urgent")).toBeVisible();
  answer();
  await expect(toast(page)).toContainText("Priority set to Urgent");
  await expect(toast(page)).toContainText("2 items", { timeout: 15_000 });
  await page.keyboard.press("z");
  await saved(page, a, "priority").toBeNull();
  await saved(page, b, "priority").toBeNull();
  await saved(page, c, "priority").toBe("URGENT");
});

test("a change saved after its Project was left doesn't take the place of a newer toast", async ({ page }) => {
  const other = await freshProject(page, "Undo elsewhere", { lists: LISTS });
  try {
    const elsewhere = await other.item("Elsewhere");
    const [a] = await open(page, "", "A");
    const go = (p: FreshProject) => page.evaluate((slug) => { history.pushState({}, "", `/${slug}?v=list`); dispatchEvent(new PopStateEvent("popstate")); }, p.slug);
    const answer = await hold(page, ONE_ITEM, "PATCH");
    await press(page, a, "1");
    await expect(flag(page, a, "Urgent")).toBeVisible();
    await go(other);
    await expect(row(page, elsewhere)).toBeVisible();
    await press(page, elsewhere, "Shift+Backspace");
    await expect(toast(page)).toContainText("Archived “Elsewhere”");
    answer();
    await saved(page, a, "priority").toBe("URGENT");
    await page.waitForTimeout(500);
    await expect(toast(page)).toContainText("Archived “Elsewhere”");
    await page.keyboard.press("z");
    await expect(row(page, elsewhere)).toBeVisible();
    await saved(page, a, "priority").toBe("URGENT");
  } finally { await other.cleanup(); }
});

test("offline, a List moved after another one keeps its Undo when that one is put back", async ({ page, context }) => {
  const board = await freshProject(page, "Undo Lists", { lists: [["Alpha", null], ["Beta", null], ["Gamma", null], ["Delta", null]] });
  try {
    await page.goto(`/p/${board.projectId}?v=board`);
    const order = async () => ((await (await page.request.get(`/api/projects/${board.projectId}`)).json()) as { lists: Array<{ name: string; position: number }> }).lists.sort((x, y) => x.position - y.position).map((l) => l.name).join(" ");
    const moveList = async (name: string, item: string) => {
      await page.getByRole("button", { name: `List actions for ${name}` }).click();
      await page.getByRole("menuitem", { name: item }).click();
    };
    await moveList("Alpha", "Move right");
    await expect(toast(page)).toContainText("Moved “Alpha”");
    await expect.poll(order).toBe("Beta Alpha Gamma Delta");
    await page.waitForTimeout(400);
    await context.setOffline(true);
    await moveList("Delta", "Move left");
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await page.keyboard.press("z");
    await expect(toast(page)).toContainText("Undoing…");
    await context.setOffline(false);
    await expect.poll(order).toBe("Alpha Beta Delta Gamma");
    await expect(toast(page)).toContainText("Moved “Delta”", { timeout: 15_000 });
    await expect(toast(page).getByRole("button", { name: /^Undo/ })).toBeVisible();
  } finally { await context.setOffline(false); await board.cleanup(); }
});

test("the Undo button takes back what its toast says, also with a change to another Item on its way", async ({ page }) => {
  const [a, b] = await open(page, "", "A", "B");
  await press(page, a, "1");
  await expect(toast(page)).toContainText("Priority set to Urgent");
  await page.waitForTimeout(300);
  const answer = await hold(page, ONE_ITEM, "PATCH");
  await press(page, b, "2");
  await expect(flag(page, b, "High")).toBeVisible();
  await toast(page).getByRole("button", { name: /^Undo/ }).click();
  await expect(toast(page)).toContainText("Undoing…");
  answer();
  await saved(page, a, "priority").toBeNull();
  await saved(page, b, "priority").toBe("HIGH");
});

test("offline, a second Undo says it has to wait, and later changes still show their toast", async ({ page, context }) => {
  const [a, b] = await open(page, "", "A", "B", "C");
  const c = (await items(page)).find((it) => it.title === "C")!.id;
  await press(page, a, "1");
  await expect(toast(page)).toContainText("Priority set to Urgent");
  await page.waitForTimeout(300);
  await context.setOffline(true);
  await press(page, a, "z");
  await expect(toast(page)).toContainText("Undoing…");
  await press(page, b, "Shift+Backspace");
  await expect(toast(page)).toContainText("Archived “B”");
  await expect(row(page, b)).toHaveCount(0);
  await page.keyboard.press("z");
  await expect(toast(page)).toContainText("Your last Undo is still being saved");
  await press(page, c, "Shift+Backspace");
  await expect(toast(page)).toContainText("Archived “C”");
  await context.setOffline(false);
  await saved(page, a, "priority").toBeNull();
  await page.waitForTimeout(500);
  await page.keyboard.press("z");
  await expect(row(page, c)).toBeVisible();
  await expect(row(page, b)).toHaveCount(0);
});
