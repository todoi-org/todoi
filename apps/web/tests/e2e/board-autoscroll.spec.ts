import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";

import { VIRTUAL_FROM } from "../../src/client/design/list/VirtualRows";
import { freshProject, signIn, useScope } from "./helpers";

// A card held near the top of a Board column (over its heading too) scrolls the column up, near the
// bottom (over "Add Item" too) down, so a slot out of view can take the drop (design/board/dragAutoScroll.ts). Every
// frame's scrollTop is sampled during the hold: the motion is the test, not only where it ends. The run is filmed
// (.tmp/test-results) for a look at the motion itself.
test.use({ video: { mode: "on", size: { width: 1280, height: 720 } }, viewport: { width: 1280, height: 720 } });

/** The mouse, moved like a hand. A drag repeats dragover while the hand rests (Chrome every ~50ms) and a script does
 * not: between moves the hand keeps sending updates on the spot until it lets go, as the drag's edge scroll stops after
 * a second without one (a drag that ended unseen). Entering an element, Chrome also holds dragover back to the next
 * update, which the resting updates deliver. */
function hand(page: Page) {
  let at = { x: 0, y: 0 };
  let resting: { on: boolean; done?: Promise<void> } | null = null;
  const rest = () => {
    const r: { on: boolean; done?: Promise<void> } = { on: true };
    r.done = (async () => {
      while (r.on) {
        await page.mouse.move(at.x, at.y);
        await page.waitForTimeout(50);
      }
    })();
    resting = r;
  };
  const stir = async () => {
    if (!resting) return;
    resting.on = false;
    await resting.done;
    resting = null;
  };
  return {
    async press(x: number, y: number) {
      await stir();
      at = { x, y };
      await page.mouse.move(x, y);
      await page.mouse.down();
    },
    /** To (x, y) in `steps` even moves 30ms apart, then rest there */
    async glide(x: number, y: number, steps = 6) {
      await stir();
      const from = at;
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(from.x + ((x - from.x) * i) / steps, from.y + ((y - from.y) * i) / steps);
        await page.waitForTimeout(30);
      }
      at = { x, y };
      rest();
    },
    /** Through the points at a hand's pace (~60 Hz), then rest at the last */
    async sweep(points: ReadonlyArray<readonly [number, number]>) {
      await stir();
      for (const [x, y] of points) {
        await page.mouse.move(x, y);
        await page.waitForTimeout(16);
        at = { x, y };
      }
      rest();
    },
    /** Hold without sending updates, as a drag that ended unseen does */
    freeze: stir,
    /** Let go, after Escape when `cancel` */
    async release(cancel = false) {
      await stir();
      if (cancel) await page.keyboard.press("Escape");
      await page.mouse.up();
    },
  };
}

/** Samples the column's scrollTop on every animation frame for `ms`, while the pointer rests. */
const sample = (page: Page, duration: number) =>
  page.locator(".td-list-column[data-list-id]").first().locator(".td-list-column-cards").evaluate((el, ms) => new Promise<number[]>((done) => {
    const out: number[] = [];
    const t0 = performance.now();
    const tick = (now: number) => {
      out.push(el.scrollTop);
      if (now - t0 < ms) requestAnimationFrame(tick);
      else done(out);
    };
    requestAnimationFrame(tick);
  }), duration);

/** The frames' steps: it moves, never jumps, and never stalls once it is under way (until it reaches the end). */
function expectSmooth(frames: number[], dir: 1 | -1) {
  const steps = frames.slice(1).map((v, i) => (v - frames[i]!) * dir);
  expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
  // ≤ 900px/s over the 64ms longest frame the loop counts: a slow frame under load moves more, never a jump
  expect(Math.max(...steps)).toBeLessThanOrEqual(64);
  const first = steps.findIndex((s) => s > 0);
  const last = steps.length - 1 - [...steps].reverse().findIndex((s) => s > 0);
  expect(first).toBeGreaterThanOrEqual(0);
  // Eases in: the first step is well under the steady speed it reaches
  const steady = [...steps.slice(first, last + 1)].sort((a, b) => a - b)[Math.floor((last - first) / 2)]!;
  expect(steps[first]!).toBeLessThanOrEqual(steady * 0.75);
  // A still frame or two may fall between steps at a slow speed; never a run of them while it is scrolling
  let still = 0;
  for (const s of steps.slice(first, last + 1)) {
    still = s > 0 ? 0 : still + 1;
    expect(still).toBeLessThanOrEqual(3);
  }
}

test("a card held at a Board column's edge scrolls the column, smoothly, and drops out of the first view", async ({ page }) => {
  test.slow();
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await freshProject(page, "Column scroll", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
  try {
    const titles = Array.from({ length: 30 }, (_, i) => `Card ${String(i + 1).padStart(2, "0")}`);
    for (const t of titles) await f.item(t);
    await page.goto(`/p/${f.projectId}?v=board`);
    const column = page.locator(`.td-list-column[data-list-id="${f.lists[0]!.id}"]`);
    const cards = column.locator(".td-list-column-cards");
    const card = (t: string) => column.locator(".td-card[data-drag-id]").filter({ hasText: t });
    await expect(card("Card 01")).toBeVisible();
    await expect(card("Card 30")).not.toBeInViewport();
    const box = (await column.boundingBox())!;
    const cardsBox = (await cards.boundingBox())!;
    const cx = box.x + box.width / 2;
    const mouse = hand(page);

    // Pick up the first card and carry it down to the column's footer (below the cards' scroller).
    const from = (await card("Card 01").boundingBox())!;
    await mouse.press(from.x + from.width / 2, from.y + from.height / 2);
    await mouse.glide(cx, from.y + 40, 4);
    // The middle of the column scrolls nothing
    await mouse.glide(cx, cardsBox.y + cardsBox.height / 2, 8);
    const still = await sample(page, 400);
    expect(new Set(still).size).toBe(1);
    // Sampled from before the card reaches the zone, so the dwell and the ease-in are in the record
    const downing = sample(page, 2200);
    await mouse.glide(cx, box.y + box.height - 12, 6);
    const down = await downing;
    // The thin blue bar marks the edge that is scrolling
    await expect(page.locator(".td-touch-drag-edge")).toBeVisible();
    await page.screenshot({ path: ".tmp/board-autoscroll/held-at-bottom.png" });
    expect(down.at(-1)! - down[0]!).toBeGreaterThan(400);
    expectSmooth(down, 1);
    // No dragover for a second (the drag ended where the view can't see it): the column comes to rest, short of its end.
    await mouse.freeze();
    expect(await cards.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeGreaterThan(100);
    await page.waitForTimeout(1300);
    expect(new Set(await sample(page, 400)).size).toBe(1);
    await mouse.glide(cx, box.y + box.height - 12, 1);
    // Held there until the end comes into view, the last card shows and the slot line follows the pointer to it.
    await expect(card("Card 30")).toBeInViewport({ timeout: 5000 });
    const last = (await card("Card 30").boundingBox())!;
    await mouse.glide(cx, last.y + last.height * 0.75, 6);
    await expect(card("Card 30")).toHaveClass(/td-drop-after/);
    await expect(page.locator(".td-touch-drag-edge")).toHaveCount(0);
    await mouse.release();
    await expect.poll(async () => (await column.locator(".td-card[data-drag-id]").last().textContent()) ?? "").toContain("Card 01");

    // And back up: a card from the bottom, held over the column's heading, scrolls to the top and drops first.
    const atEnd = await cards.evaluate((el) => el.scrollTop);
    expect(atEnd).toBeGreaterThan(400);
    const from2 = (await card("Card 29").boundingBox())!;
    // Swept across the column's heading on its way to the next column (a hand's pace, ~60 Hz), the card leaves it still.
    await mouse.press(from2.x + from2.width / 2, from2.y + from2.height / 2);
    await mouse.glide(cx, from2.y - 40, 4);
    const doing = (await page.locator(`.td-list-column[data-list-id="${f.lists[1]!.id}"]`).boundingBox())!;
    await mouse.sweep([[cx, box.y + 300], [cx, box.y + 120], [cx, box.y + 20], [box.x + box.width - 10, box.y + 20], [doing.x + 20, doing.y + 20], [doing.x + doing.width / 2, doing.y + 60]]);
    await page.waitForTimeout(400);
    expect(await cards.evaluate((el) => el.scrollTop)).toBe(atEnd);
    await mouse.release(true);
    await expect(card("Card 29")).not.toHaveClass(/td-drag-src/);
    await mouse.press(from2.x + from2.width / 2, from2.y + from2.height / 2);
    await mouse.glide(cx, from2.y - 40, 4);
    const upping = sample(page, 2200);
    await mouse.glide(cx, box.y + 16, 8);
    const up = await upping;
    expectSmooth(up, -1);
    await expect.poll(() => cards.evaluate((el) => el.scrollTop), { timeout: 5000 }).toBe(0);
    const first = (await card("Card 02").boundingBox())!;
    await mouse.glide(cx, first.y + first.height * 0.25, 6);
    await expect(card("Card 02")).toHaveClass(/td-drop-before/);
    await mouse.release();
    await expect.poll(async () => (await column.locator(".td-card[data-drag-id]").first().textContent()) ?? "").toContain("Card 29");
    // Saved, in that order.
    await expect.poll(async () => {
      const items = (await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ title: string; listId: string; position: number }>;
      const order = items.filter((i) => i.listId === f.lists[0]!.id).sort((a, b) => a.position - b.position).map((i) => i.title);
      return [order[0], order.at(-1)];
    }).toEqual(["Card 29", "Card 01"]);
  } finally { await f.cleanup(); }
});

// A column longer than VIRTUAL_FROM draws only the cards near its viewport (VirtualRows): a card carried far down by the
// edge scroll drops where its slot line shows, counted among all the column's cards, not among those drawn.
test("a card scrolled far down a long column drops at the slot it shows", async ({ page }) => {
  test.slow();
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await freshProject(page, "Long column scroll", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const count = VIRTUAL_FROM + 50;
  try {
    const me = (await (await page.request.get("/api/me")).json()) as { id: string };
    // Straight into the database: hundreds through the API would take most of the test's time (long-list.spec).
    await pool.query("insert into items (id, project_id, list_id, title, position, created_by) select substr(md5(random()::text), 1, 21), $1, $2, 'Long ' || lpad(g::text, 3, '0'), g - 1, $3 from generate_series(1, $4) g", [f.projectId, f.lists[0]!.id, me.id, count]);
    await page.goto(`/p/${f.projectId}?v=board`);
    const column = page.locator(`.td-list-column[data-list-id="${f.lists[0]!.id}"]`);
    const cards = column.locator(".td-list-column-cards");
    const card = (t: string) => column.locator(".td-card[data-drag-id]").filter({ hasText: t });
    await expect(card("Long 001")).toBeVisible();
    expect(await column.locator(".td-card[data-drag-id]").count()).toBeLessThan(count / 2);
    const box = (await column.boundingBox())!;
    const cx = box.x + box.width / 2;
    const mouse = hand(page);
    const from = await card("Long 002").boundingBox();
    await mouse.press(from!.x + from!.width / 2, from!.y + from!.height / 2);
    await mouse.glide(cx, from!.y + 40, 4);
    // Held at the very bottom until the cards around 120 come into view, then carried back into the middle to drop.
    await mouse.glide(cx, box.y + box.height - 4, 6);
    await expect.poll(() => cards.evaluate((el) => el.scrollTop), { timeout: 20_000 }).toBeGreaterThan(110 * 60);
    const mid = (await cards.boundingBox())!;
    await mouse.glide(cx, mid.y + mid.height / 2, 6);
    const slot = column.locator(".td-card.td-drop-before");
    await expect(slot).toHaveCount(1);
    const before = (await slot.locator(".td-card-title").textContent())!.trim();
    const n = Number(before.slice(5));
    expect(n).toBeGreaterThan(100);
    expect(await column.locator(".td-card[data-drag-id]").count()).toBeLessThan(count / 2);
    await mouse.release();
    // "Long 002" sits right before the card the slot line was on, in the column and once saved.
    await expect.poll(async () => {
      const items = (await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ title: string; listId: string; position: number }>;
      const order = items.filter((i) => i.listId === f.lists[0]!.id).sort((a, b) => a.position - b.position).map((i) => i.title);
      return order.slice(order.indexOf("Long 002"), order.indexOf("Long 002") + 2);
    }, { timeout: 10_000 }).toEqual(["Long 002", before]);
  } finally { await pool.end(); await f.cleanup(); }
});
