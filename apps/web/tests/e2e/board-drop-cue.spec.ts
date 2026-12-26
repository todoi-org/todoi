import { expect, test, type Locator, type Page } from "@playwright/test";

import { freshProject, signIn, useScope, type Scope } from "./helpers";

// A card carried from its own column into another showed no landing place there. The column under the
// card is ringed (ListColumn is-drop-target), and the slot opens a little room with the line in it, whatever state the
// card next to it is in — at the top, in the middle, at the end and in an empty column — and the drop lands right there.
test.use({ viewport: { width: 1367, height: 808 } });

/** Moves to (x, y) and rests there: a drag repeats dragover while the hand rests, a script only when it moves. */
async function rest(page: Page, x: number, y: number) {
  for (let i = 0; i < 8; i++) {
    await page.mouse.move(x, y + (i % 2));
    await page.waitForTimeout(40);
  }
}

/** The slot line (the cards scroller's ::after), its height and top in the page; null without one */
const line = (cards: Locator) => cards.evaluate((el) => {
  const a = getComputedStyle(el, "::after");
  if (a.content === "none") return null;
  // ::after has no box to ask for: it lies between the last card before it (order 0) and the first after it (order 1).
  const kids = [...el.children] as HTMLElement[];
  const before = kids.filter((k) => getComputedStyle(k).order === "0").at(-1);
  const after = kids.find((k) => getComputedStyle(k).order === "1");
  return { height: parseFloat(a.height), color: a.backgroundColor, above: before?.getBoundingClientRect().bottom ?? null, below: after?.getBoundingClientRect().top ?? null };
});

const scopes: Scope[] = ["rounded-light", "rounded-dark", "minimal-light"];
for (const scope of scopes) {
  test(`${scope}: a card over another column shows its slot there, top, middle, end and empty, and drops on it`, async ({ page }) => {
    test.slow();
    await useScope(page, scope);
    await signIn(page);
    // The tester's board: Doing first, the colorized lists after it; New's cards carry a ring of their own.
    const f = await freshProject(page, "Drop cue", { lists: [["Doing", "DOING"], ["To-do", "TODO"], ["New", "NEW"], ["Empty", null]] });
    try {
      for (const t of ["Dragged 1", "Dragged 2", "Dragged 3", "Dragged 4"]) await f.item(t);
      for (const t of ["To-do 1", "To-do 2", "To-do 3"]) await f.item(t, { listId: f.lists[1]!.id });
      await f.item("New 1", { listId: f.lists[2]!.id });
      await page.goto(`/p/${f.projectId}?v=board`);
      const column = (i: number) => page.locator(`.td-list-column[data-list-id="${f.lists[i]!.id}"]`);
      const cards = (i: number) => column(i).locator(".td-list-column-cards");
      const card = (t: string) => page.locator(".td-card[data-drag-id]").filter({ hasText: t });
      const titles = (i: number) => column(i).locator(".td-card[data-drag-id] .td-card-title").allTextContents();
      await expect(card("Dragged 1")).toBeVisible();

      /** Lifts `title`, carries it to the point `to` gives (asked once the drag is on), checks the cue, then drops */
      async function carry(title: string, to: () => Promise<{ x: number; y: number }>, expectCue: () => Promise<void>) {
        const from = (await card(title).boundingBox())!;
        await page.mouse.move(from.x + from.width / 2, from.y + 20);
        await page.mouse.down();
        await rest(page, from.x + from.width / 2, from.y + 40);
        await expect(card(title)).toHaveClass(/td-drag-src/);
        const at = await to();
        await rest(page, at.x, at.y);
        await expectCue();
        // Only the column under the card is ringed, never the card's own
        await expect(page.locator(".td-list-column.is-drop-target")).toHaveCount(1);
        await expect(column(0)).not.toHaveClass(/is-drop-target/);
        await page.mouse.up();
        await expect(page.locator(".td-drop-before, .td-drop-after, .td-drop-end, .is-drop-target")).toHaveCount(0);
      }
      const lineSize = scope.startsWith("minimal") ? 1 : 2;

      // Middle: over the top half of "To-do 2" in the next column, the slot opens above it, with the line in the room.
      await carry("Dragged 1", async () => {
        const b = (await card("To-do 2").boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + b.height * 0.3 };
      }, async () => {
        await expect(column(1)).toHaveClass(/is-drop-target/);
        await expect(card("To-do 2")).toHaveClass(/td-drop-before/);
        const l = (await line(cards(1)))!;
        expect(l.height).toBe(lineSize);
        // Room on both sides of the line: more than the column's usual gap between two cards
        expect(l.below! - l.above!).toBeGreaterThan(lineSize + 8);
        await page.screenshot({ path: `.tmp/board-drop-cue/${scope}-middle.png` });
      });
      await expect.poll(() => titles(1)).toEqual(["To-do 1", "Dragged 1", "To-do 2", "To-do 3"]);

      // Top: over the first card's top half.
      await carry("Dragged 2", async () => {
        const b = (await card("To-do 1").boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + 6 };
      }, async () => {
        await expect(card("To-do 1")).toHaveClass(/td-drop-before/);
        const l = (await line(cards(1)))!;
        expect(l.above).toBeNull();
        expect(l.height).toBe(lineSize);
      });
      await expect.poll(() => titles(1)).toEqual(["Dragged 2", "To-do 1", "Dragged 1", "To-do 2", "To-do 3"]);

      // End: below the middle of a colorized New column's only card (whose own ring once replaced the cue).
      await carry("Dragged 3", async () => {
        const b = (await card("New 1").boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + b.height * 0.8 };
      }, async () => {
        await expect(column(2)).toHaveClass(/is-drop-target/);
        await expect(card("New 1")).toHaveClass(/td-drop-after/);
        const l = (await line(cards(2)))!;
        expect(l.below).toBeNull();
        expect(l.height).toBe(lineSize);
        await page.screenshot({ path: `.tmp/board-drop-cue/${scope}-end.png` });
      });
      await expect.poll(() => titles(2)).toEqual(["New 1", "Dragged 3"]);

      // Empty: anywhere over the empty column's cards area; the line has room of its own there too.
      const emptyHeight = (await cards(3).boundingBox())!.height;
      await carry("Dragged 4", async () => {
        const b = (await cards(3).boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }, async () => {
        await expect(column(3)).toHaveClass(/is-drop-target/);
        await expect(cards(3)).toHaveClass(/td-drop-end/);
        expect((await line(cards(3)))!.height).toBe(lineSize);
        expect((await cards(3).boundingBox())!.height).toBeGreaterThan(emptyHeight + 2);
        await page.screenshot({ path: `.tmp/board-drop-cue/${scope}-empty.png` });
      });
      await expect.poll(() => titles(3)).toEqual(["Dragged 4"]);

      // Saved where it showed
      await expect.poll(async () => {
        const items = (await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ title: string; listId: string; position: number }>;
        return f.lists.map((l) => items.filter((i) => i.listId === l.id).sort((a, b) => a.position - b.position).map((i) => i.title));
      }, { timeout: 10_000 }).toEqual([[], ["Dragged 2", "To-do 1", "Dragged 1", "To-do 2", "To-do 3"], ["New 1", "Dragged 3"], ["Dragged 4"]]);
    } finally { await f.cleanup(); }
  });
}
