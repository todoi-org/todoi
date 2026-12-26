import { expect, test as base, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import type { Item, ProjectDetail } from "../../src/client/data/api";
import { freshProject, seedProjectId, signIn } from "./helpers";

// One weekly item, six occurrences, completed once from every surface: each must advance it exactly one
// week, say so in the same words, and undo the same way; the last one finishes it.
type Fixture = { projectId: string; id: string; title: string; created: string[]; doneListId: string };
const test = base.extend<{ fixture: Fixture }>({
  fixture: async ({ page }, use) => {
    await signIn(page);
    const projectId = await seedProjectId(page);
    const project = await (await page.request.get(`/api/projects/${projectId}`)).json() as ProjectDetail;
    const listId = project.lists.find((l) => !l.hidden && l.statusRole === "TODO")?.id ?? project.lists.find((l) => !l.hidden && l.statusRole !== "DONE")!.id;
    const doneListId = project.lists.find((l) => l.statusRole === "DONE")!.id;
    const id = nanoid(), title = `Recurring fixture ${id.slice(0, 6)}`;
    const created = [id];
    expect((await page.request.post("/api/items", { data: { id, title, listId, dueDate: TODAY } })).status()).toBe(201);
    expect((await page.request.patch(`/api/items/${id}`, { data: { repeatRule: { freq: "weekly", ends: { type: "after", count: 6 } } } })).ok()).toBeTruthy();
    try {
      await use({ projectId, id, title, created, doneListId });
    } finally {
      for (const x of created) expect([204, 404]).toContain((await page.request.delete(`/api/archive/items/${x}`)).status());
    }
  },
});

/** Today in the browser's zone (Europe/Brussels, from the Playwright config). */
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date());
const plusWeeks = (n: number) => {
  const [y, m, d] = TODAY.split("-").map(Number);
  const x = new Date(Date.UTC(y!, m! - 1, d! + 7 * n));
  return x.toISOString().slice(0, 10);
};
const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

async function read(page: Page, f: Fixture) {
  const it = ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Item[]).find((x) => x.id === f.id)!;
  return { dueDate: it.dueDate, repeatCount: it.repeatCount, done: it.done, status: it.status };
}

test("a recurring item advances identically from every surface, and Undo restores it", async ({ page, fixture: f }) => {
  // Six surfaces in one test: on CI's runner it ran 22 to 24 s of the 30 s limit when it passed, and over it when the runner was slower.
  test.slow();
  const toast = page.locator(".td-toast");
  const row = () => page.locator(`[data-drag-id="${f.id}"]`);
  const expectAdvanced = async (n: number, status: string | null = "TODO") => {
    await expect.poll(() => read(page, f)).toEqual({ dueDate: plusWeeks(n), repeatCount: n, done: false, status });
  };
  const expectToast = async (n: number) => {
    await expect(toast).toContainText(`Completed “${f.title}” — next due ${short(plusWeeks(n))}`);
    await expect(toast).toContainText(`${n} of 6`);
  };

  // 1. The row's checkbox; Undo puts the occurrence back, and checking again redoes it.
  await page.goto(`/p/${f.projectId}?v=list`);
  await row().getByRole("checkbox", { name: "Mark done" }).first().click();
  await expectToast(1);
  await page.screenshot({ path: ".tmp/test-results/completion-row-toast.png" });
  await expectAdvanced(1);
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(toast).toContainText("Undid: completed");
  await expect.poll(() => read(page, f)).toEqual({ dueDate: TODAY, repeatCount: 0, done: false, status: "TODO" });
  await row().getByRole("checkbox", { name: "Mark done" }).first().click();
  await expectAdvanced(1);

  // 2. The keyboard.
  await row().focus();
  await page.keyboard.press("d");
  await expectToast(2);
  await expectAdvanced(2);

  // 3. The overlay's Status picker: Done completes the occurrence like the checkbox. With "Status follows List" on, the
  // list's role locks a matching Status, so the Item first gets a Status that differs from it (editable, the Item stays).
  expect((await page.request.patch(`/api/items/${f.id}`, { data: { status: null } })).ok()).toBeTruthy();
  await page.goto(`/p/${f.projectId}?v=list&item=${f.id}`);
  // Exact: while the cached item still reads Status = To-do the field is hidden and the List field's label says "Sets Status".
  await page.getByRole("dialog").getByRole("combobox", { name: "Status", exact: true }).click();
  await page.getByRole("option", { name: "Done" }).click();
  await expectToast(3);
  await page.screenshot({ path: ".tmp/test-results/completion-overlay-toast.png" });
  await expectAdvanced(3, null);
  await page.keyboard.press("Escape");
  expect((await page.request.patch(`/api/items/${f.id}`, { data: { status: "TODO" } })).ok()).toBeTruthy();

  // 4. The BulkBar.
  await page.goto(`/p/${f.projectId}?v=list`);
  await row().click({ modifiers: ["ControlOrMeta"] });
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(toast).toContainText("Marked 1 item done — 1 recurring item moved to the next date");
  await page.screenshot({ path: ".tmp/test-results/completion-bulk-toast.png" });
  await expectAdvanced(4);

  // 5. The calendar's day list (bring the due back to today so the day view shows it).
  expect((await page.request.patch(`/api/items/${f.id}`, { data: { dueDate: TODAY } })).ok()).toBeTruthy();
  await page.goto(`/p/${f.projectId}?v=calendar`);
  await page.getByRole("combobox", { name: "Calendar period" }).click();
  // First its previews: with 4 of 6 completed, the next week shows the one date left after today's, and it opens the Item.
  await page.getByRole("option", { name: "Week" }).click();
  await page.getByRole("button", { name: "Next week" }).click();
  // By title: the sample workspace has a weekly Item too, due today.
  const preview = page.locator(".td-calendar-chip.is-upcoming", { hasText: f.title });
  await expect(preview).toHaveCount(1);
  await expect(page.locator(`.td-calendar-cell[data-iso="${plusWeeks(1)}"]`).locator(preview)).toBeVisible();
  await preview.click();
  // By name: the period menu, still fading out, is a dialog too.
  await expect(page.getByRole("dialog", { name: f.title })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(preview).toHaveCount(0);
  await page.getByRole("button", { name: "Today" }).click();
  await page.getByRole("combobox", { name: "Calendar period" }).click();
  await page.getByRole("option", { name: "Day" }).click();
  await row().getByRole("checkbox", { name: "Mark done" }).first().click();
  await expect(toast).toContainText(`next due ${short(plusWeeks(1))}`);
  await expect(toast).toContainText("5 of 6");
  await expect.poll(() => read(page, f)).toEqual({ dueDate: plusWeeks(1), repeatCount: 5, done: false, status: "TODO" });

  // 6. The API, twice with the same precondition: the last occurrence finishes it once.
  for (let i = 0; i < 2; i++) {
    const r = await page.request.patch(`/api/items/${f.id}`, { data: { done: true, ifDue: plusWeeks(1) } });
    expect(r.ok()).toBeTruthy();
    const body = await r.json() as { occurrence: unknown };
    expect(body.occurrence).toEqual(i === 0 ? { from: plusWeeks(1), next: null, count: 6, ended: true } : null);
  }
  await expect.poll(() => read(page, f)).toEqual({ dueDate: plusWeeks(1), repeatCount: 6, done: true, status: "DONE" });

  // Reopening restores the Status it had.
  await page.goto(`/p/${f.projectId}?v=list`);
  await row().getByRole("checkbox", { name: "Mark not done" }).first().click();
  await expect.poll(() => read(page, f)).toEqual({ dueDate: plusWeeks(1), repeatCount: 6, done: false, status: "TODO" });
});

test("an item created in a Done list is done, and a Done Status is literal", async ({ page, fixture: f }) => {
  const id = nanoid();
  f.created.push(id);
  const made = await page.request.post("/api/items", { data: { id, title: `Done-list fixture ${id.slice(0, 6)}`, listId: f.doneListId } });
  expect(made.status()).toBe(201);
  expect(await made.json()).toMatchObject({ status: "DONE", done: true, priorStatus: null });
  const reopened = await (await page.request.patch(`/api/items/${id}`, { data: { done: false } })).json() as Item;
  expect(reopened).toMatchObject({ status: null, done: false });
  // Status Done on a recurring item finishes it without moving to the next occurrence.
  const literal = await (await page.request.patch(`/api/items/${f.id}`, { data: { status: "DONE" } })).json() as Item & { occurrence: unknown };
  expect(literal).toMatchObject({ status: "DONE", done: true, priorStatus: "TODO", dueDate: TODAY, repeatCount: 0, occurrence: null });
});

// Subitems belong to the occurrence they were ticked in. Completing a weekly Item moves it on with its
// checklist unticked, and Undo puts the due and exactly the old ticks back.
test("a recurring Item comes round with its Subitems unticked, and Undo ticks the same ones again", async ({ page }) => {
  await signIn(page);
  const p = await freshProject(page, "Weekly review", { lists: [["To-do", "TODO"], ["Done", "DONE"]] });
  try {
    const id = await p.item("Weekly review", { dueDate: TODAY });
    expect((await page.request.patch(`/api/items/${id}`, { data: { repeatRule: { freq: "weekly" } } })).ok()).toBeTruthy();
    const subs: string[] = [];
    for (const title of ["Inbox to zero", "Plan the week", "Tidy the desk"]) subs.push(await p.item(title, { parentItemId: id }));
    expect((await page.request.patch(`/api/items/${subs[1]}`, { data: { done: true } })).ok()).toBeTruthy();
    const state = async () => {
      const rows = (await (await page.request.get(`/api/items?projectId=${p.projectId}`)).json()) as Item[];
      return { due: rows.find((r) => r.id === id)!.dueDate, ticked: subs.filter((s) => rows.find((r) => r.id === s)!.done).length };
    };
    await page.goto(`/p/${p.projectId}?v=board`);
    const card = page.locator(`[data-drag-id="${id}"]`);
    await expect(card).toContainText("1 of 3");
    await card.focus();
    await page.keyboard.press("d");
    const toast = page.locator(".td-toast");
    await expect(toast).toContainText(`Completed “Weekly review” — next due ${short(plusWeeks(1))}`);
    await expect(card).toContainText("0 of 3");
    await expect.poll(state).toEqual({ due: plusWeeks(1), ticked: 0 });
    await page.screenshot({ path: ".tmp/test-results/r79-rolled-forward.png" });
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect(toast).toContainText("Undid: completed");
    await expect(card).toContainText("1 of 3");
    await expect.poll(state).toEqual({ due: TODAY, ticked: 1 });
    expect(((await (await page.request.get(`/api/items?projectId=${p.projectId}`)).json()) as Item[]).find((r) => r.id === subs[1])).toMatchObject({ done: true, status: "DONE" });
    await page.screenshot({ path: ".tmp/test-results/r79-after-undo.png" });
  } finally {
    await p.cleanup();
  }
});
