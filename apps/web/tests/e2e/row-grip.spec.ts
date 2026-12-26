// List view: a six-dot grip hangs in the margin left of a hovered row and carries it to another place, in its List or in
// another one (DESIGN.md › Drag & drop). A real mouse drags here: Chrome's own drag, not dispatched events.
import { expect, test, type Locator, type Page } from "@playwright/test";

import type { Item } from "../../src/client/data/api";
import { VIRTUAL_FROM } from "../../src/client/design/list/VirtualRows";
import { fontsLoaded, freshProject, SCOPES, signIn, useScope, type FreshProject } from "./helpers";

let own: FreshProject;
test.beforeEach(async ({ page }) => {
  await signIn(page);
  own = await freshProject(page, "Row handle", { lists: [["To-do", "TODO"], ["Doing", "DOING"], ["Later", null]] });
});
test.afterEach(async () => own.cleanup());

const row = (page: Page, id: string) => page.locator(`.td-list-row[data-drag-id="${id}"]`);
const grip = (page: Page, id: string) => row(page, id).locator(".td-list-row-grip");
const section = (page: Page, name: string) => page.locator(`.td-list-section[data-list-name="${name}"]`);
const box = async (l: Locator) => (await l.boundingBox())!;
/** Where a grip draws its dots: a mask on the strip it takes in the margin */
const dotsOf = (page: Page, id: string) =>
  grip(page, id).evaluate((el) => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el), size = parseFloat(s.maskSize);
    const [x, y] = s.maskPosition.split(" ").map(parseFloat);
    return { x: r.x + x!, y: r.y + y!, width: size, height: size, dots: s.maskImage.match(/circle/g)?.length };
  });
/** What a drag leaves on the page: nothing, once it has settled */
const TRACES = ".td-drag-src, .td-drop-before, .td-drop-after, .td-drop-end, .td-drop-into, .td-drop-list, .td-list-drag-image, .td-list-row-landing, [data-row-landing]";
const CUES = ".td-drop-before, .td-drop-after, .td-drop-end, .td-drop-list";

/** Titles under each List, as the page shows them */
const shown = (page: Page) =>
  page.locator(".td-list-section[data-list-name]").evaluateAll((lists) => Object.fromEntries(lists.map((l) => [l.getAttribute("data-list-name"), [...l.querySelectorAll(".td-list-row:not(.td-list-row-sub) .td-list-row-title")].map((t) => t.textContent)])));
/** Titles of a List's Items in their saved order */
const saved = async (page: Page, listId: string) => ((await (await page.request.get(`/api/items?projectId=${own.projectId}`)).json()) as Item[]).filter((it) => it.listId === listId && !it.parentItemId).sort((a, b) => a.position - b.position).map((it) => it.title);

/** Moves to (x, y) and rests there: a drag repeats dragover while the hand rests, a script only when it moves. */
async function rest(page: Page, x: number, y: number, moves = 5) {
  for (let i = 0; i < moves; i++) {
    await page.mouse.move(x, y + (i % 2));
    await page.waitForTimeout(30);
  }
}

/** Picks a row up by its grip; the hand then only goes up and down, in the margin the grip hangs in */
async function lift(page: Page, id: string) {
  await row(page, id).hover();
  const g = await box(grip(page, id));
  const x = g.x + g.width / 2, y = g.y + Math.min(18, g.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await rest(page, x, y + 6, 3);
  await expect(row(page, id)).toHaveClass(/td-drag-src/);
  let from = y + 6;
  return {
    x,
    async to(target: number, dx = 0) {
      for (let i = 1; i <= 6; i++) {
        await page.mouse.move(x + (dx * i) / 6, from + ((target - from) * i) / 6);
        await page.waitForTimeout(16);
      }
      from = target;
      await rest(page, x + dx, target);
    },
    drop: () => page.mouse.up(),
  };
}

async function open(page: Page, query = "") {
  await page.goto(`/p/${own.projectId}?v=list${query}`);
  await expect(section(page, "Later")).toBeVisible();
}

for (const scope of SCOPES) {
  test(`${scope}: the grip shows on hover alone, clear of the row and its frames, and moves nothing`, async ({ page }) => {
    await useScope(page, scope);
    const [a, b] = [await own.item("Order rotor blades", { priority: "HIGH" }), await own.item("Prepare the quote")];
    const sub = await own.item("Ask three suppliers", { parentItemId: a });
    await open(page);
    await fontsLoaded(page);
    const seen = (id: string) => grip(page, id).evaluate((el) => Number(getComputedStyle(el).opacity));
    const inside = () => row(page, b).evaluate((el) => [...el.children].filter((c) => !c.matches(".td-list-row-grip")).map((c) => { const r = c.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
    await page.mouse.move(5, 5);
    await expect.poll(() => seen(b)).toBe(0);
    const before = await inside();

    await row(page, b).hover();
    await expect.poll(() => seen(b)).toBe(0.5);
    expect(await seen(a)).toBe(0);
    expect(await inside()).toEqual(before);
    // Six dots, in the page's margin left of the row, on the checkbox's line
    const [dots, r, check] = [await dotsOf(page, b), await box(row(page, b)), await box(row(page, b).locator(".td-check-box"))];
    expect(dots.dots).toBe(6);
    expect(dots.x).toBeGreaterThanOrEqual(0);
    expect(dots.x + dots.width).toBeLessThanOrEqual(r.x);
    expect(Math.abs(dots.y + dots.height / 2 - (check.y + check.height / 2))).toBeLessThanOrEqual(1);
    // Nothing clips it, and the pointer on it has the row, with the hand cursor
    await page.mouse.move(dots.x + dots.width / 2, r.y + r.height - 3);
    await expect.poll(() => seen(b)).toBe(1);
    expect(await grip(page, b).evaluate((el) => getComputedStyle(el).cursor)).toBe("grab");
    expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest(".td-list-row-grip"), [dots.x + 1, dots.y + 1])).toBe(true);

    // A Subitem's grip hangs in the same column
    await row(page, `${a}/${sub}`).hover();
    await expect.poll(() => seen(`${a}/${sub}`)).toBe(0.5);
    expect((await dotsOf(page, `${a}/${sub}`)).x).toBeCloseTo(dots.x, 0);

    // Selected, and with the keyboard's focus: the dots stay where they are, outside both frames
    await row(page, b).click({ modifiers: ["ControlOrMeta"] });
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowDown");
    await expect(row(page, b)).toBeFocused();
    await row(page, b).hover();
    const frame = await row(page, b).evaluate((el) => Math.min(el.getBoundingClientRect().x, el.closest(".td-list-row-group")!.getBoundingClientRect().x));
    const framed = await dotsOf(page, b);
    expect(framed.x).toBeCloseTo(dots.x, 0);
    expect(framed.x + framed.width).toBeLessThanOrEqual(frame + 1);
  });

  test(`${scope}: a row carried by its grip lands in its List, in another one, and in an empty one`, async ({ page }) => {
    await useScope(page, scope);
    const [a, b] = [await own.item("A"), await own.item("B")];
    await own.item("C");
    const [d] = [await own.item("D", { listId: own.lists[1]!.id }), await own.item("E", { listId: own.lists[1]!.id })];
    await open(page);

    // Its own place takes nothing; past the next row the line shows where it goes
    let hand = await lift(page, a);
    await expect(page.locator(CUES)).toHaveCount(0);
    // A compact card in the hand: grip, checkbox, title and key
    const card = page.locator(".td-list-row-carried");
    await expect(card.locator(".td-list-row-title")).toHaveText("A");
    await expect(card.locator(".td-list-row-grip, .td-list-row-check, .td-list-row-idkey")).toHaveCount(3);
    expect((await box(card)).width).toBeLessThanOrEqual(360);
    const rb = await box(row(page, b));
    await hand.to(rb.y + rb.height - 4);
    await expect(page.locator(CUES)).toHaveCount(1);
    await hand.drop();
    await expect.poll(() => shown(page)).toEqual({ "To-do": ["B", "A", "C"], Doing: ["D", "E"], Later: [] });
    await expect(page.locator(TRACES)).toHaveCount(0);
    // Chrome hovers where the pointer was before the drag until it moves: no row lights up for it
    expect(await page.locator(".td-list-row:hover").count()).toBe(0);

    // Straight down the margin to another List, before its first row
    hand = await lift(page, a);
    const rd = await box(row(page, d));
    await hand.to(rd.y + 5);
    await expect(row(page, d)).toHaveClass(/td-drop-before/);
    await hand.drop();
    await expect.poll(() => shown(page)).toEqual({ "To-do": ["B", "C"], Doing: ["A", "D", "E"], Later: [] });
    await expect(page.locator(".td-toast")).toContainText("Moved “A” to Doing");
    await expect(page.locator(TRACES)).toHaveCount(0);

    // Over an empty List's heading, in the margin where the heading isn't
    hand = await lift(page, a);
    const head = await box(section(page, "Later").locator(".td-list-section-head"));
    await hand.to(head.y + head.height / 2);
    await expect(section(page, "Later").locator(".td-drop-end")).toHaveCount(1);
    await hand.drop();
    await expect.poll(() => shown(page)).toEqual({ "To-do": ["B", "C"], Doing: ["D", "E"], Later: ["A"] });
    await expect.poll(() => saved(page, own.lists[2]!.id)).toEqual(["A"]);

    // Back up into the space between two Lists: the nearer one takes it
    hand = await lift(page, a);
    const doing = await box(section(page, "Doing"));
    await hand.to(doing.y - 4, 200);
    await expect(page.locator(CUES)).toHaveCount(1);
    await hand.drop();
    await expect.poll(() => shown(page)).toEqual({ "To-do": ["B", "C"], Doing: ["A", "D", "E"], Later: [] });
    await expect(page.locator(TRACES)).toHaveCount(0);
    await page.getByRole("button", { name: /^Undo/ }).click();
    await expect.poll(() => shown(page)).toEqual({ "To-do": ["B", "C"], Doing: ["D", "E"], Later: ["A"] });
  });
}

test("Escape and a click leave everything as it was", async ({ page }) => {
  const a = await own.item("A");
  await own.item("B");
  await own.item("C", { listId: own.lists[1]!.id });
  const moves: string[] = [];
  page.on("request", (r) => { if (/\/move$/.test(r.url())) moves.push(r.url()); });
  await open(page);
  const before = await shown(page);
  const hand = await lift(page, a);
  const doing = await box(section(page, "Doing"));
  await hand.to(doing.y + 50);
  await expect(page.locator(CUES)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(TRACES)).toHaveCount(0);
  // Let go where it stood: no change, no request, no message
  await page.mouse.move(5, 5);
  const again = await lift(page, a);
  await again.to((await box(row(page, a))).y + 10);
  await again.drop();
  await expect(page.locator(TRACES)).toHaveCount(0);
  // A click on the grip doesn't open the Item
  await grip(page, a).click();
  await page.waitForTimeout(400);
  await expect(page).not.toHaveURL(/item=/);
  expect(await shown(page)).toEqual(before);
  expect(moves).toEqual([]);
  await expect(page.locator(".td-toast")).toHaveCount(0);
});

test("the row slides from the hand to its place, the others close up, and nothing jumps", async ({ page }) => {
  const a = await own.item("A");
  for (const t of ["B", "C", "D"]) await own.item(t);
  const e = await own.item("E", { listId: own.lists[1]!.id });
  await own.item("F", { listId: own.lists[1]!.id });
  await open(page);
  /** Each frame's top of a row, from here on */
  const record = (id: string) => page.evaluate((dragId) => {
    const w = window as unknown as { tops: number[] };
    w.tops = [];
    const tick = () => {
      const el = document.querySelector(`.td-list-row[data-drag-id="${dragId}"]`);
      if (el) w.tops.push(Math.round(el.getBoundingClientRect().top));
      if (w.tops.length < 90) requestAnimationFrame(tick);
    };
    tick();
  }, id);
  const tops = () => page.evaluate(() => (window as unknown as { tops: number[] }).tops.filter((y, i, all) => y !== all[i - 1]));
  const hand = await lift(page, a);
  const start = (await box(row(page, a))).y;
  const re = await box(row(page, e));
  const at = re.y + re.height - 4;
  await hand.to(at);
  await record(a);
  await hand.drop();
  await expect.poll(() => shown(page)).toEqual({ "To-do": ["B", "C", "D"], Doing: ["E", "A", "F"], Later: [] });
  await expect(page.locator(TRACES)).toHaveCount(0);
  const end = Math.round((await box(row(page, a))).y);
  const path = await tops();
  // At rest where it was, then at the hand, then on to its place without a step back
  expect(path[0]).toBe(Math.round(start));
  expect(Math.abs(path[1]! + 18 - at)).toBeLessThanOrEqual(8);
  expect(path.at(-1)).toBe(end);
  const slide = path.slice(1);
  expect(slide.length).toBeGreaterThan(2);
  expect(slide.every((y, i) => i === 0 || Math.sign(y - slide[i - 1]!) === Math.sign(end - slide[0]!))).toBe(true);
});

test("a row grabbed while the one before is still landing goes on from there", async ({ page }) => {
  const [a, b, c] = [await own.item("A"), await own.item("B"), await own.item("C")];
  await open(page);
  // The first save is slow: its row lands on the page long before the server answers
  let held = 0;
  await page.route(/\/api\/items\/[^/]+\/move$/, async (route) => {
    if (!held++) await new Promise((r) => setTimeout(r, 900));
    await route.continue();
  });
  let hand = await lift(page, a);
  const rc = await box(row(page, c));
  await hand.to(rc.y + rc.height - 4);
  await hand.drop();
  hand = await lift(page, b);
  await hand.to((await box(section(page, "Doing").locator(".td-list-section-head"))).y + 8);
  await hand.drop();
  await expect.poll(() => shown(page)).toEqual({ "To-do": ["C", "A"], Doing: ["B"], Later: [] });
  await expect(page.locator(TRACES)).toHaveCount(0);
  await expect.poll(() => saved(page, own.lists[0]!.id)).toEqual(["C", "A"]);
  await expect.poll(() => saved(page, own.lists[1]!.id)).toEqual(["B"]);
});

test("the row stays in its new place while the save is on its way, and its Subitems come along", async ({ page }) => {
  const ids: Record<string, string> = {};
  for (const t of ["A", "B", "C", "D", "E"]) ids[t] = await own.item(t);
  await own.item("e1", { parentItemId: ids.E });
  await own.item("e2", { parentItemId: ids.E });
  // Longer than the queue takes to draw its own prediction, which once put the row a place off until the server answered
  await page.route(/\/api\/items\/[^/]+\/move$/, async (route) => {
    await new Promise((r) => setTimeout(r, 600));
    await route.continue();
  });
  await open(page);
  /** Every order the page has shown from here on */
  const watch = () => page.evaluate(() => {
    const w = window as unknown as { orders: string[]; watching?: number };
    w.orders = [];
    cancelAnimationFrame(w.watching ?? 0);
    const tick = () => {
      const order = [...document.querySelectorAll(".td-list-row .td-list-row-title")].map((e) => e.textContent).join(" ");
      if (w.orders.at(-1) !== order) w.orders.push(order);
      w.watching = requestAnimationFrame(tick);
    };
    tick();
  });
  const orders = () => page.evaluate(() => (window as unknown as { orders: string[] }).orders);
  for (const [id, to, at, was, now] of [["E", "A", 4, "A B C D E e1 e2", "E e1 e2 A B C D"], ["A", "C", -4, "E e1 e2 A B C D", "E e1 e2 B C A D"]] as const) {
    const hand = await lift(page, ids[id]!);
    const r = await box(row(page, ids[to]!));
    await hand.to(at > 0 ? r.y + at : r.y + r.height + at);
    await watch();
    const answered = page.waitForResponse(/\/move$/);
    await hand.drop();
    await answered;
    await page.waitForTimeout(300);
    expect(await orders()).toEqual([was, now]);
  }
});

test.describe("grouped, a drop that moves no row", () => {
  /** The marks and the pane over the view are gone well before the wait for a new order would end them */
  const settled = async (page: Page) => {
    await expect.poll(() => page.locator(".td-list-landing").evaluateAll((all) => all.every((el) => el.getBoundingClientRect().width <= 1)), { timeout: 350, intervals: [30] }).toBe(true);
    await expect(page.locator(TRACES)).toHaveCount(0);
    await expect(page.locator(".td-list-section[data-drop]")).toHaveCount(0);
  };
  test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem("td-list-groups", JSON.stringify({ state: { showEmpty: true, collapsed: {} }, version: 0 }))));

  test("the last row a filter shows: its note takes the view's place, ready to use", async ({ page }) => {
    const a = await own.item("A", { priority: "HIGH" });
    await page.goto(`/p/${own.projectId}?v=list&g=priority&f=priority:High`);
    const hand = await lift(page, a);
    const low = await box(page.locator('.td-list-section[data-group-id="LOW"]'));
    await hand.to(low.y + low.height / 2);
    await expect(page.locator('.td-list-section[data-group-id="LOW"]')).toHaveAttribute("data-drop", "accept");
    await hand.drop();
    await expect(row(page, a)).toHaveCount(0);
    await settled(page);
    await page.getByRole("button", { name: /Reset filters|Clear filters/ }).first().click();
    await expect(row(page, a)).toBeVisible();
    await expect(page.locator(".td-list-section[data-drop]")).toHaveCount(0);
  });

  test("a repeating Item dropped on Done moves on to its next date where it is", async ({ page }) => {
    expect((await page.request.patch(`/api/projects/${own.projectId}`, { data: { linkStatuses: false } })).ok()).toBe(true);
    const a = await own.item("A", { status: "TODO", dueDate: "2026-12-01" });
    expect((await page.request.patch(`/api/items/${a}`, { data: { repeatRule: { freq: "weekly" } } })).ok()).toBe(true);
    await page.goto(`/p/${own.projectId}?v=list&g=status`);
    const hand = await lift(page, a);
    const done = page.locator('.td-list-section[data-group-id="DONE"]');
    const d = await box(done);
    await hand.to(d.y + d.height / 2);
    await expect(done).toHaveAttribute("data-drop", "accept");
    const due = await row(page, a).textContent();
    await hand.drop();
    await expect(row(page, a)).not.toHaveText(due!);
    await settled(page);
    await expect(page.locator('.td-list-section[data-group-id="TODO"]').locator(`[data-drag-id="${a}"]`)).toHaveCount(1);
  });
});

test("let go outside the Lists, the row stays where it was", async ({ page }) => {
  const a = await own.item("A");
  await own.item("B");
  await open(page);
  const hand = await lift(page, a);
  const rb = await box(row(page, a));
  await hand.to(rb.y + 60);
  await expect(page.locator(CUES)).toHaveCount(1);
  const head = await box(page.getByRole("banner").first());
  await hand.to(head.y + head.height / 2, 300);
  await expect(page.locator(CUES)).toHaveCount(0);
  await hand.drop();
  await expect(page.locator(TRACES)).toHaveCount(0);
  expect(await shown(page)).toEqual({ "To-do": ["A", "B"], Doing: [], Later: [] });
  expect(await saved(page, own.lists[0]!.id)).toEqual(["A", "B"]);
});

test("a drop among rows with others filtered out lands where the line was", async ({ page }) => {
  for (const t of ["Hidden 1", "Hidden 2"]) await own.item(t);
  const high = { priority: "HIGH" };
  const [a] = [await own.item("A", high), await own.item("B", high), await own.item("C", high)];
  const d = await own.item("D", { ...high, listId: own.lists[1]!.id });
  await open(page, "&f=priority:High");
  await expect.poll(() => shown(page)).toEqual({ "To-do": ["A", "B", "C"], Doing: ["D"], Later: [] });
  const hand = await lift(page, d);
  const ra = await box(row(page, a));
  await hand.to(ra.y + ra.height - 4);
  await hand.drop();
  await expect.poll(() => shown(page)).toEqual({ "To-do": ["A", "D", "B", "C"], Doing: [], Later: [] });
  await expect.poll(() => saved(page, own.lists[0]!.id)).toEqual(["Hidden 1", "Hidden 2", "A", "D", "B", "C"]);
});

test("a collapsed List takes a row as a whole; sorted Lists take one from another List and never reorder", async ({ page }) => {
  const a = await own.item("A", { priority: "LOW" });
  const b = await own.item("B", { priority: "URGENT" });
  await own.item("C", { listId: own.lists[1]!.id, priority: "HIGH" });
  await open(page);
  await section(page, "Doing").locator(".td-list-section-head").hover();
  await page.getByRole("button", { name: "Collapse Doing" }).click();
  let hand = await lift(page, a);
  let doing = await box(section(page, "Doing"));
  await hand.to(doing.y + doing.height / 2);
  await expect(section(page, "Doing")).toHaveClass(/td-drop-list/);
  await hand.drop();
  await expect.poll(() => saved(page, own.lists[1]!.id)).toEqual(["C", "A"]);
  await expect(page.locator(TRACES)).toHaveCount(0);

  await open(page, "&s=items.priority.asc");
  await section(page, "Doing").locator(".td-list-section-head").hover();
  const expand = page.getByRole("button", { name: "Expand Doing" });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expand.click();
  await expect.poll(() => shown(page)).toEqual({ "To-do": ["B"], Doing: ["C", "A"], Later: [] });
  hand = await lift(page, a);
  doing = await box(section(page, "Doing"));
  await hand.to(doing.y + 45);
  await expect(page.locator(CUES)).toHaveCount(0);
  await hand.to((await box(row(page, b))).y + 10);
  await expect(section(page, "To-do")).toHaveClass(/td-drop-list/);
  await hand.drop();
  await expect.poll(() => shown(page)).toEqual({ "To-do": ["B", "A"], Doing: ["C"], Later: [] });
});

test("a Subitem's grip carries it to another place under its Item, and between Items", async ({ page }) => {
  const a = await own.item("A");
  const [x, y] = [await own.item("X", { parentItemId: a }), await own.item("Y", { parentItemId: a })];
  await own.item("B");
  const subs = () => page.locator(".td-list-row-sub .td-list-row-title").allTextContents();
  await open(page);
  let hand = await lift(page, `${a}/${y}`);
  await hand.to((await box(row(page, `${a}/${x}`))).y + 6);
  await hand.drop();
  await expect.poll(subs).toEqual(["Y", "X"]);
  await expect(page.locator(TRACES)).toHaveCount(0);
  // Down the margin onto another List's heading, off every row: an Item there
  hand = await lift(page, `${a}/${x}`);
  const head = await box(section(page, "Later").locator(".td-list-section-head"));
  await hand.to(head.y + head.height / 2);
  await hand.drop();
  await expect.poll(() => shown(page)).toEqual({ "To-do": ["A", "B"], Doing: [], Later: ["X"] });
  await expect.poll(subs).toEqual(["Y"]);
});

test("in a long List a row held at the edge scrolls it, and lands where the line was", async ({ page }) => {
  test.slow();
  const count = VIRTUAL_FROM + 20;
  const names = Array.from({ length: count }, (_, i) => `Row ${String(i + 1).padStart(3, "0")}`);
  const ids: string[] = [];
  for (const name of names) ids.push(await own.item(name));
  await open(page);
  const view = page.locator(".td-list-view");
  await expect(row(page, ids[1]!)).toBeVisible();
  const hand = await lift(page, ids[1]!);
  const v = await box(view);
  await hand.to(v.y + v.height - 6);
  for (let i = 0; i < 60 && (await view.evaluate((el) => el.scrollTop)) < 1200; i++) await rest(page, hand.x, v.y + v.height - 6, 2);
  expect(await view.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(1200);
  await hand.to(v.y + v.height / 2);
  const line = page.locator(".td-list-row.td-drop-before");
  await expect(line).toHaveCount(1);
  const next = await line.locator(".td-list-row-title").textContent();
  await hand.drop();
  const order = names.filter((n) => n !== "Row 002");
  order.splice(order.indexOf(next!), 0, "Row 002");
  await expect.poll(() => saved(page, own.lists[0]!.id)).toEqual(order);
  await expect(page.locator(TRACES)).toHaveCount(0);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("the row is in its place at once", async ({ page }) => {
    const a = await own.item("A");
    const b = await own.item("B");
    await open(page);
    const hand = await lift(page, a);
    const rb = await box(row(page, b));
    await hand.to(rb.y + rb.height - 4);
    await hand.drop();
    await expect.poll(() => shown(page)).toEqual({ "To-do": ["B", "A"], Doing: [], Later: [] });
    expect(await page.evaluate(() => document.querySelector(".td-list-view")!.getAnimations({ subtree: true }).filter((an) => !(an instanceof CSSTransition)).length)).toBe(0);
    await expect(page.locator(TRACES)).toHaveCount(0);
  });
});

test("the Inbox has the grip on its rows, not on their Subitems", async ({ page }) => {
  await page.goto("/inbox");
  const rows = page.locator(".td-list-row[data-drag-id]:not(.td-list-row-sub)");
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().locator(".td-list-row-grip")).toHaveCount(1);
  await expect(page.locator(".td-list-row-sub .td-list-row-grip")).toHaveCount(0);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 820, height: 1180 } });
  test("a touch screen has no grip: a long-press lifts the row", async ({ page }) => {
    const a = await own.item("A");
    await open(page);
    await expect(row(page, a)).toBeVisible();
    await expect(grip(page, a)).toBeHidden();
  });
});
