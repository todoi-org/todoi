import { expect, test, type Locator, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { freshProject, signIn, trackAccounts, useScope, type FreshProject, type Scope } from "./helpers";

// In the List view and on the Board, a List drags to a new place by the space around its icon and name, in the
// List view and on the Board. Pressing the icon or the name stays a click, also when the hand slides a little.
// Wide enough for four Board columns beside the sidebar
test.use({ viewport: { width: 1600, height: 800 } });

const accounts = trackAccounts(test);
type View = "list" | "board";
const SECTION: Record<View, string> = { list: ".td-list-section", board: ".td-list-column" };
const LONG = "Things to double-check with the maintenance team before the season starts";
// A List taller than the window, so the List view has to fold for the next gap to be on screen
const TALL = 30;

/** Moves to (x, y) and rests there: a drag repeats dragover while the hand rests, a script only when it moves. */
async function rest(page: Page, x: number, y: number, moves = 8) {
  for (let i = 0; i < moves; i++) {
    await page.mouse.move(x, y + (i % 2));
    await page.waitForTimeout(40);
  }
}

function lists(page: Page, view: View) {
  const root = page.locator(view === "list" ? ".td-list-view" : ".td-board");
  const list = (name: string) => page.locator(`${SECTION[view]}[data-list-name="${name}"]`);
  const box = async (l: Locator) => (await l.boundingBox())!;
  return {
    root,
    list,
    name: (name: string) => list(name).locator(".td-list-name-btn"),
    names: () => page.locator(`${SECTION[view]}[data-list-id]`).evaluateAll((els) => els.map((el) => el.getAttribute("data-list-name"))),
    /** Presses the blank space 45px past the name (or `at`) and moves the hand a few px, still beside the name */
    async lift(name: string, at?: { x: number; y: number }) {
      if (!at) await list(name).locator(".td-list-name-btn").scrollIntoViewIfNeeded();
      const n = await box(list(name).locator(".td-list-name-btn"));
      const from = at ?? { x: n.x + n.width + 45, y: n.y + n.height / 2 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await rest(page, from.x + 4, from.y + 4, 4);
      return from;
    },
    /** Carries the lifted List to a place along `name`: 0 at its start, 1 at its end */
    async carryOver(from: { x: number; y: number }, name: string, part: number) {
      if (view === "list") {
        // Off the heading first: the page folds, and only then are the other Lists where they can be aimed at
        await rest(page, from.x, from.y + 60);
        await expect(root).toHaveAttribute("data-lists-folded", "true");
      }
      const b = await box(list(name));
      await (view === "list" ? rest(page, from.x, b.y + b.height * part) : rest(page, b.x + b.width * part, from.y + 40));
    },
  };
}

/** The landing line on `el` (its ::after): thickness and length; null without one */
const line = (el: Locator, view: View) => el.evaluate((n, board) => {
  const a = getComputedStyle(n, "::after");
  const [w, h] = [parseFloat(a.width), parseFloat(a.height)];
  return a.content === "none" ? null : { size: board ? w : h, length: board ? h : w };
}, view === "board");
/** What a drag leaves on the page: nothing, once it has settled */
const TRACES = ".td-list-drag-src, .td-list-moving, .td-list-drag-image, [data-lists-folded], [data-list-shift], [data-list-drop]";
/** The one toast, which screen readers hear too */
const toast = (page: Page) => page.locator(".td-toast");

const savedOrder = async (page: Page, f: FreshProject) => ((await (await page.request.get(`/api/projects/${f.projectId}`)).json()) as { lists: Array<{ name: string }> }).lists.map((l) => l.name);
const openRows = (page: Page) => page.locator(".td-list-section-fold").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height > 1));

const LISTS: Array<[string, string | null]> = [["Backlog", null], ["Ongoing", "DOING"], ["To-do", "TODO"], ["Done", "DONE"]];
async function project(page: Page, label: string) {
  const f = await freshProject(page, label, { lists: LISTS });
  await f.item("First");
  for (let i = 1; i <= TALL; i++) await f.item(`Ongoing ${i}`, { listId: f.lists[1]!.id });
  await f.item("Last", { listId: f.lists[2]!.id });
  return f;
}

const scopes: Scope[] = ["rounded-light", "minimal-dark"];
for (const view of ["list", "board"] as const) {
  for (const scope of scopes) {
    test(`${view}, ${scope}: a List drops before, after, first and last, stays after a reload, and Escape puts it back`, async ({ page }) => {
      test.slow();
      await useScope(page, scope);
      await signIn(page);
      const f = await project(page, "List drag");
      const orders: string[] = [];
      page.on("request", (r) => { if (r.url().endsWith("/api/lists/order")) orders.push(r.method()); });
      try {
        await page.goto(`/p/${f.projectId}?v=${view}`);
        const v = lists(page, view);
        await expect(v.name("Ongoing")).toBeVisible();
        const minimal = scope.startsWith("minimal");
        const cue = async (name: string, side: "before" | "after") => {
          await expect(v.list(name)).toHaveAttribute("data-list-drop", side);
          await expect(v.root.locator("[data-list-drop]")).toHaveCount(1);
          const l = (await line(v.list(name), view))!;
          expect(l.size).toBe(minimal ? 1 : 2);
          // As long as the view, also beside a List as short as Done
          const room = await v.root.evaluate((el, board) => { const s = getComputedStyle(el); return board ? el.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) : el.querySelector(".td-list-view-inner")!.clientWidth; }, view === "board");
          expect(Math.abs(l.length - room)).toBeLessThanOrEqual(1);
        };
        const settled = async (order: string[]) => {
          await expect.poll(v.names).toEqual(order);
          await expect(page.locator(TRACES)).toHaveCount(0);
        };

        // After the last: the gap opens past Done, with the line in it
        let from = await v.lift("Backlog");
        await expect(v.list("Backlog")).toHaveClass(/td-list-drag-src/);
        // Its heading goes with the pointer, alone: a card in the List's own color, square with a single hairline in Minimal
        const card = page.locator(".td-list-drag-image > *");
        await expect(card).toHaveText(minimal && view === "list" ? /^Backlog/ : "Backlog1");
        await expect(card.locator(".td-list-grip, .td-list-name-pencil, [aria-haspopup=menu]")).toHaveCount(0);
        const look = await card.evaluate((el: HTMLElement) => { const s = getComputedStyle(el); return { width: el.offsetWidth, height: el.offsetHeight, radius: parseFloat(s.borderTopLeftRadius), rings: s.boxShadow.match(/0px 0px 0px 1px/g)?.length, background: s.backgroundColor }; });
        expect(look.width).toBeLessThanOrEqual(320);
        expect(look.height).toBeLessThanOrEqual(48);
        expect(look.rings).toBe(1);
        expect(look.radius > 0).toBe(!minimal);
        const own = await v.list("Backlog").evaluate((el) => getComputedStyle(el).backgroundColor);
        if (own !== "rgba(0, 0, 0, 0)") expect(look.background).toBe(own);
        else expect(look.background).not.toBe(own);
        await v.carryOver(from, "Done", 0.9);
        await cue("Done", "after");
        await page.mouse.up();
        await settled(["Ongoing", "To-do", "Done", "Backlog"]);
        await expect(toast(page)).toContainText("Moved “Backlog” to position 4 of 4");

        // Before the first, on its near half
        from = await v.lift("To-do");
        await v.carryOver(from, "Ongoing", 0.1);
        await cue("Ongoing", "before");
        await page.mouse.up();
        await settled(["To-do", "Ongoing", "Done", "Backlog"]);

        // In between: past the middle of Ongoing is the gap before Done; its own place shows no line and changes nothing
        from = await v.lift("To-do");
        await v.carryOver(from, "Ongoing", 0.2);
        await expect(v.root.locator("[data-list-drop]")).toHaveCount(0);
        await v.carryOver(from, "Ongoing", 0.8);
        await cue("Done", "before");
        await page.mouse.up();
        const order = ["Ongoing", "To-do", "Done", "Backlog"];
        await settled(order);
        await expect.poll(() => savedOrder(page, f)).toEqual(order);
        expect(orders).toHaveLength(3);

        // Escape: back where it was, and nothing is sent
        from = await v.lift("Ongoing");
        await v.carryOver(from, "Done", 0.8);
        await cue("Backlog", "before");
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await settled(order);
        // Nor does a drop on the sidebar do anything
        from = await v.lift("Ongoing");
        await v.carryOver(from, "Done", 0.8);
        const row = (await page.locator(".td-sidebar-row").first().boundingBox())!;
        await rest(page, row.x + row.width / 2, row.y + row.height / 2);
        await expect(v.root.locator("[data-list-drop]")).toHaveCount(0);
        await page.mouse.up();
        await settled(order);
        expect(orders).toHaveLength(3);

        await page.reload();
        await expect(v.name("Ongoing")).toBeVisible();
        expect(await v.names()).toEqual(order);
      } finally { await f.cleanup(); }
    });
  }

  test(`${view}: a click on the icon or the name that slides a little still opens the picker or the rename`, async ({ page }) => {
    await useScope(page, "rounded-light");
    await signIn(page);
    const f = await freshProject(page, "List click", { lists: [["Backlog", null], [LONG, null]] });
    try {
      await page.goto(`/p/${f.projectId}?v=${view}`);
      const v = lists(page, view);
      /** Presses near the target's top left corner and slides `by` px across it before letting go */
      const slide = async (target: Locator, by: number) => {
        const b = (await target.boundingBox())!;
        await page.mouse.move(b.x + 5, b.y + 6);
        await page.mouse.down();
        for (let i = 1; i <= 4; i++) await page.mouse.move(b.x + 5 + (by * i) / 4, b.y + 6 + (by * i) / 8);
        await expect(page.locator(".td-list-drag-src")).toHaveCount(0);
        await page.mouse.up();
      };
      for (const name of ["Backlog", LONG]) {
        await expect(v.name(name)).toBeVisible();
        expect((await v.name(name).boundingBox())!.height).toBeGreaterThanOrEqual(24);
        for (const by of [4, 8, 12]) {
          await slide(v.name(name), by);
          await expect(v.root.getByRole("textbox", { name: "List name" })).toBeFocused();
          // While it is edited nothing beside it drags the List
          await expect(v.list(name).locator(".td-list-grip")).toHaveCount(0);
          await page.keyboard.press("Escape");
          await expect(v.name(name)).toBeVisible();

          await slide(v.list(name).getByRole("button", { name: `Change icon for ${name}` }), by);
          const picker = page.getByRole("dialog", { name: `Icon for ${name}` });
          await expect(picker).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(picker).toHaveCount(0);
        }
      }
      // The Board's header lifts right up to the count, the List view's only a little past the name
      const count = (await v.list("Backlog").locator("[class*=-count]").boundingBox())!;
      const short = (await v.name("Backlog").boundingBox())!;
      const lifts = async (x: number) => {
        await v.lift("Backlog", { x, y: short.y + short.height / 2 });
        const lifted = await page.locator(".td-list-drag-src").count();
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await expect(page.locator(TRACES)).toHaveCount(0);
        return lifted > 0;
      };
      expect(await lifts(count.x - 4)).toBe(view === "board");
      expect(await lifts(count.x + 2)).toBe(false);
      expect(await lifts(short.x + short.width + 80)).toBe(true);
      expect(await lifts(short.x + short.width + 110)).toBe(view === "board");
      // A name that fills its header still leaves a strip above it to hold
      const n = (await v.name(LONG).boundingBox())!;
      const from = await v.lift(LONG, { x: n.x + 60, y: n.y - 5 });
      await expect(v.list(LONG)).toHaveClass(/td-list-drag-src/);
      await v.carryOver(from, "Backlog", 0.1);
      await page.mouse.up();
      await expect.poll(v.names).toEqual([LONG, "Backlog"]);
      await expect(page.locator(TRACES)).toHaveCount(0);
      // From the icon (or the margin) to the pencil a press is always a click: no strip between them flickers the cursor
      for (const name of ["Backlog", LONG]) for (const scope of ["rounded-light", "minimal-dark"] as const) {
        await page.locator("html").evaluate((el, theme) => { el.dataset.theme = theme; }, scope.split("-")[0]!);
        await expect.poll(() => v.list(name).evaluate((el) => {
          const box = (selector: string) => { const r = el.querySelector(selector)!.getBoundingClientRect(); return r.width ? r : null; };
          const [icon, label, pencil] = [box("[class*=-iconbtn]"), box(".td-list-name-btn")!, box(".td-list-name-pencil")!];
          const hits = [];
          for (let x = (icon ?? label).left + 1; x < pencil.right - 1; x += 0.5) if (document.elementFromPoint(x, label.top + label.height / 2)?.closest(".td-list-grip")) hits.push(x);
          return hits;
        }), `${name}, ${scope}`).toEqual([]);
      }
    } finally { await f.cleanup(); }
  });

  test(`${view}: a List held at the view's edge scrolls to a place out of sight`, async ({ page }) => {
    test.slow();
    await useScope(page, "rounded-light");
    await signIn(page);
    const names = Array.from({ length: 16 }, (_, i) => `List ${String.fromCharCode(65 + i)}`);
    const f = await freshProject(page, "List edge", { lists: names.map((n) => [n, null] as [string, null]) });
    try {
      await page.goto(`/p/${f.projectId}?v=${view}`);
      const v = lists(page, view);
      await expect(v.name("List A")).toBeVisible();
      const scrolled = () => v.root.evaluate((el, x) => (x ? el.scrollLeft : el.scrollTop), view === "board");
      const from = await v.lift("List A");
      if (view === "list") await rest(page, from.x, from.y + 60);
      const r = (await v.root.boundingBox())!;
      const edge = view === "list" ? { x: from.x, y: r.y + r.height - 8 } : { x: r.x + r.width - 8, y: from.y + 40 };
      await expect(v.list("List P")).not.toBeInViewport();
      await expect(async () => {
        await rest(page, edge.x, edge.y);
        await expect(v.list("List P")).toBeInViewport({ ratio: 0.9, timeout: 100 });
      }).toPass({ timeout: 20_000 });
      expect(await scrolled()).toBeGreaterThan(200);
      await v.carryOver(from, "List P", 0.9);
      await expect(v.list("List P")).toHaveAttribute("data-list-drop", "after");
      await page.mouse.up();
      await expect.poll(v.names).toEqual([...names.slice(1), "List A"]);
    } finally { await f.cleanup(); }
  });
}

test("the List view folds around the carried List and opens again where it was dropped", async ({ page }) => {
  test.slow();
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await project(page, "List fold");
  try {
    await page.goto(`/p/${f.projectId}?v=list`);
    const v = lists(page, "list");
    const top = async (name: string) => (await v.list(name).boundingBox())!.y;
    const scroll = () => v.root.evaluate((el) => el.scrollTop);
    await expect(v.name("To-do")).toBeVisible();
    // Done was folded by hand: it stays that way throughout
    await page.getByRole("button", { name: "Collapse Done" }).click();
    await expect.poll(() => openRows(page)).toEqual([true, true, true, false]);
    await expect.poll(() => v.root.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition).length)).toBe(0);
    // To-do in the middle of the window, under a List too tall to see past
    await v.list("To-do").evaluate((el) => { el.closest(".td-list-view")!.scrollTop += el.getBoundingClientRect().top - 400; });
    const [at, before] = [await top("To-do"), await scroll()];
    expect(before).toBeGreaterThan(600);

    // A slip beside the name moves nothing
    let from = await v.lift("To-do");
    await rest(page, from.x + 30, from.y + 10);
    await expect(v.root).not.toHaveAttribute("data-lists-folded");
    expect(await openRows(page)).toEqual([true, true, true, false]);

    // Off the heading the page folds, and the heading stays where it was
    await rest(page, from.x, from.y + 60);
    await expect(v.root).toHaveAttribute("data-lists-folded", "true");
    expect(await openRows(page)).toEqual([false, false, false, false]);
    expect(Math.abs((await top("To-do")) - at)).toBeLessThanOrEqual(1);
    // Called off, everything is back to the pixel
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect.poll(() => openRows(page)).toEqual([true, true, true, false]);
    await expect.poll(scroll).toBe(before);
    expect(Math.abs((await top("To-do")) - at)).toBeLessThanOrEqual(1);

    // Dropped before Ongoing: its heading stays where it landed while the Lists open around it
    from = await v.lift("To-do");
    await v.carryOver(from, "Ongoing", 0.2);
    await expect(v.list("Ongoing")).toHaveAttribute("data-list-drop", "before");
    await page.mouse.up();
    await expect.poll(() => openRows(page)).toEqual([true, true, true, false]);
    expect(await v.names()).toEqual(["Backlog", "To-do", "Ongoing", "Done"]);
    await expect(v.name("To-do")).toBeInViewport();
    await expect(page.locator(".td-list-view-inner")).not.toHaveAttribute("style", /padding/);
    // Items still drag, and no List goes with them
    const row = (await page.locator(".td-list-row").filter({ hasText: "Last" }).boundingBox())!;
    await page.mouse.move(row.x + 200, row.y + row.height / 2);
    await page.mouse.down();
    await rest(page, row.x + 200, row.y + row.height / 2 + 60);
    await expect(page.locator(".td-list-row.td-drag-src")).toHaveCount(1);
    // The row's own card is in such a frame too
    await expect(page.locator(TRACES).filter({ hasNot: page.locator(".td-list-row-carried") })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.mouse.up();
  } finally { await f.cleanup(); }
});

test("a List hidden elsewhere while it is carried leaves the page as it was", async ({ page, browser }) => {
  test.slow();
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await project(page, "List gone");
  const other = await browser.newContext();
  try {
    const elsewhere = await other.newPage();
    await signIn(elsewhere);
    await page.goto(`/p/${f.projectId}?v=list`);
    const v = lists(page, "list");
    await expect(v.name("Backlog")).toBeVisible();
    const from = await v.lift("Backlog");
    await rest(page, from.x, from.y + 60);
    await expect(v.root).toHaveAttribute("data-lists-folded", "true");
    // Another device: its change reaches this page through the change feed
    expect((await elsewhere.request.patch(`/api/lists/${f.lists[0]!.id}`, { data: { hidden: true } })).ok()).toBeTruthy();
    await expect(v.list("Backlog")).toHaveCount(0, { timeout: 20_000 });
    await expect(v.root).not.toHaveAttribute("data-lists-folded");
    await expect.poll(() => openRows(page)).toEqual([true, true, true]);
    await page.mouse.up();
  } finally { await other.close(); await f.cleanup(); }
});

test("nothing drags a List where its place isn't the person's to choose", async ({ page, browser }) => {
  test.slow();
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await freshProject(page, "List fixed", { lists: LISTS });
  const one = await freshProject(page, "One List");
  const other = await browser.newContext();
  accounts.watch(other);
  const viewer = await other.newPage();
  try {
    await f.item("First");
    await one.item("First");
    const grips = page.locator(".td-list-grip");
    for (const view of ["list", "board"] as const) {
      // Sorted by the view
      await page.goto(`/p/${f.projectId}?v=${view}&s=lists.name.asc`);
      await expect(lists(page, view).name("Backlog")).toBeVisible();
      await expect(grips).toHaveCount(0);
      // A single List
      await page.goto(`/p/${one.projectId}?v=${view}`);
      await expect(lists(page, view).name("To-do")).toBeVisible();
      await expect(grips).toHaveCount(0);
      // Offered again on a view that comes back from "No matches"
      await page.goto(`/p/${f.projectId}?v=${view}&f=priority:URGENT`);
      await page.getByRole("button", { name: "Reset filters X" }).click();
      await expect(grips).toHaveCount(4);
      const v = lists(page, view);
      const from = await v.lift("Backlog");
      await v.carryOver(from, "Ongoing", 0.9);
      await expect(v.root.locator("[data-list-drop]")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await page.mouse.up();
    }
    // Grouped, and the Inbox
    await page.goto(`/p/${f.projectId}?v=list&g=priority`);
    await expect(page.locator(".td-list-groups .td-list-row")).toHaveCount(1);
    await expect(grips).toHaveCount(0);
    await page.goto("/inbox");
    await expect(page.locator(".td-list-section")).toBeVisible();
    await expect(grips).toHaveCount(0);
    // A Viewer reads the Lists in the order they are in
    const signedUp = await viewer.request.post("/api/auth/sign-up/email", { data: { name: "Vera Viewer", email: `viewer-${nanoid()}@example.test`, password: "list-order-viewer-password" } });
    expect(signedUp.ok()).toBeTruthy();
    const { user } = await signedUp.json();
    accounts.own(user.id);
    expect((await page.request.put(`/api/projects/${f.projectId}/members/${user.id}`, { data: { role: "viewer" } })).status()).toBe(200);
    for (const view of ["list", "board"] as const) {
      await viewer.goto(`/p/${f.projectId}?v=${view}`);
      await expect(viewer.locator(`${SECTION[view]}[data-list-name="Backlog"]`)).toBeVisible();
      await expect(viewer.locator(".td-list-grip")).toHaveCount(0);
    }
  } finally { await other.close(); await f.cleanup(); await one.cleanup(); }
});

test("⋯ › Move down slides the Lists of the List view into place, and nothing slides under reduced motion", async ({ page }) => {
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await freshProject(page, "List move", { lists: LISTS });
  try {
    await page.goto(`/p/${f.projectId}?v=list`);
    const v = lists(page, "list");
    await expect(v.name("Backlog")).toBeVisible();
    // Every animation a section starts, by its first frame
    await page.evaluate(() => {
      const w = window as unknown as { slides: string[] };
      w.slides = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (this.matches(".td-list-section")) w.slides.push(String((frames as Keyframe[])[0]!.transform));
        return animate.call(this, frames, options);
      };
    });
    const slides = () => page.evaluate(() => (window as unknown as { slides: string[] }).slides.splice(0));
    const moveDown = async (name: string) => {
      await page.getByRole("button", { name: `List actions for ${name}` }).click();
      await page.getByRole("menuitem", { name: "Move down" }).click();
    };
    await moveDown("Backlog");
    await expect.poll(v.names).toEqual(["Ongoing", "Backlog", "To-do", "Done"]);
    const moved = await slides();
    expect(moved).toHaveLength(2);
    for (const by of moved) expect(by).toMatch(/^translate\(0px, -?\d/);
    await expect(toast(page)).toContainText("Moved “Backlog” to position 2 of 4");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await moveDown("Backlog");
    await expect.poll(v.names).toEqual(["Ongoing", "To-do", "Backlog", "Done"]);
    const from = await v.lift("Backlog");
    await v.carryOver(from, "Ongoing", 0.1);
    await page.mouse.up();
    await expect.poll(v.names).toEqual(["Backlog", "Ongoing", "To-do", "Done"]);
    await expect(v.root).not.toHaveAttribute("data-lists-folded");
    expect(await slides()).toEqual([]);
  } finally { await f.cleanup(); }
});

for (const view of ["list", "board"] as const) {
  test(`${view}: a dropped List slides to its place from the hand, over the others, and nothing lights up under it`, async ({ page }) => {
    test.slow();
    await useScope(page, "minimal-dark");
    await signIn(page);
    const f = await project(page, "List land");
    try {
      await page.goto(`/p/${f.projectId}?v=${view}`);
      const v = lists(page, view);
      await expect(v.name("Ongoing")).toBeVisible();
      /** From the first move until nothing moves, on every frame: where the name is, what is on top there, and which Lists look hovered */
      const watch = (moved: string) => page.evaluate(([section, name]) => new Promise<Array<{ x: number; y: number; top: string | undefined; opacity: string; surface: string; hovered: string[]; moving: boolean; landing: boolean }>>((done) => {
        const el = document.querySelector<HTMLElement>(`${section}[data-list-name="${name}"]`)!;
        const seen: Awaited<ReturnType<typeof watch>> = [];
        let begun = false;
        let still = 0;
        const tick = () => {
          const n = el.querySelector(".td-list-name-btn")!.getBoundingClientRect();
          const top = document.elementsFromPoint(n.left + 6, n.top + n.height / 2).map((e) => e.closest<HTMLElement>(section!)).find(Boolean);
          const s = getComputedStyle(el);
          const moving = !!document.querySelector(".td-list-moving, [data-list-shift]");
          seen.push({ x: n.left, y: n.top, top: top?.dataset.listName, opacity: s.opacity, surface: s.backgroundColor, hovered: [...document.querySelectorAll<HTMLElement>(`${section}:hover`)].map((l) => l.dataset.listName!), moving: el.matches(".td-list-moving"), landing: (document.querySelector<HTMLElement>(".td-list-landing")?.offsetWidth ?? 0) > 1 });
          begun ||= moving;
          still = begun && !moving ? still + 1 : 0;
          if (still < 6) requestAnimationFrame(tick);
          else done(seen);
        };
        requestAnimationFrame(tick);
      }), [SECTION[view], moved] as const);
      const checkSlide = (frames: Awaited<ReturnType<typeof watch>>, name: string) => {
        const slide = frames.filter((s) => s.moving);
        expect(slide.length).toBeGreaterThan(3);
        for (const s of slide) {
          expect(s.top).toBe(name);
          expect(s.opacity).toBe("1");
          expect(s.surface).not.toMatch(/rgba\(.*, 0\)/);
        }
        return slide;
      };

      const n = (await v.name("Backlog").boundingBox())!;
      const from = await v.lift("Backlog");
      await v.carryOver(from, "To-do", 0.8);
      const at = await v.list("To-do").evaluate((el, x) => { const r = el.getBoundingClientRect(); return { x, y: r.top + r.height * 0.8 }; }, from.x);
      const hand = view === "list" ? { x: from.x + 40, y: at.y } : { x: (await v.list("To-do").boundingBox())!.x + 200, y: from.y + 80 };
      await rest(page, hand.x, hand.y, 4);
      const frames = watch("Backlog");
      await page.mouse.up();
      const slide = checkSlide(await frames, "Backlog");
      // The name starts where it was under the pointer when it was picked up, and not in the List's old place
      const start = slide[0]!;
      expect(Math.abs(start.x - hand.x - (n.x - from.x))).toBeLessThan(24);
      expect(Math.abs(start.y - hand.y - (n.y - from.y))).toBeLessThan(24);
      // No other List shows its hover controls while it lands, and afterwards none where it was picked up: only what lies
      // under the pointer may (Firefox), which rests where it let go
      const landing = (await frames).filter((s) => s.landing);
      expect(landing.length).toBeGreaterThan(3);
      for (const s of landing) expect(s.hovered.filter((l) => l !== "Backlog")).toEqual([]);
      const under = await v.root.evaluate((el, p) => [...el.querySelectorAll<HTMLElement>("[data-list-id]")].filter((l) => { const r = l.getBoundingClientRect(); return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom; }).map((l) => l.dataset.listName), hand);
      const lit = await page.locator(`${SECTION[view]}:hover`).evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.listName));
      expect(under).toEqual(expect.arrayContaining(lit));
      await page.mouse.move(hand.x + 2, hand.y);
      await expect(page.locator(".td-list-landing")).toHaveCount(0);
      expect(await v.names()).toEqual(["Ongoing", "To-do", "Backlog", "Done"]);
      // It moved a List, so no hint about moving Items
      expect(await page.evaluate(() => localStorage.getItem("td-hint-seen") ?? "")).not.toContain("move-item");

      // ⋯ › Move: the whole List passes over the one it changes places with
      await page.getByRole("button", { name: "List actions for Backlog" }).click();
      const moved = watch("Backlog");
      await page.getByRole("menuitem", { name: view === "list" ? "Move up" : "Move left" }).click();
      checkSlide(await moved, "Backlog");
      expect(await v.names()).toEqual(["Ongoing", "Backlog", "To-do", "Done"]);
    } finally { await f.cleanup(); }
  });

  test(`${view}: a List moved with ⋯ stays in view with the focus on its ⋯`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 640 });
    await useScope(page, "rounded-light");
    await signIn(page);
    const f = await project(page, "List follow");
    try {
      await page.goto(`/p/${f.projectId}?v=${view}`);
      const v = lists(page, view);
      const more = page.getByRole("button", { name: "List actions for Backlog" });
      const forth = view === "list" ? "Move down" : "Move right";
      const back = view === "list" ? "Move up" : "Move left";
      const orders = [["Ongoing", "Backlog", "To-do", "Done"], ["Ongoing", "To-do", "Backlog", "Done"], ["Ongoing", "To-do", "Done", "Backlog"]];
      for (const [i, order] of [...orders, orders[1]!, orders[0]!, ["Backlog", "Ongoing", "To-do", "Done"]].entries()) {
        await more.click();
        await page.getByRole("menuitem", { name: i < 3 ? forth : back }).click();
        await expect.poll(v.names).toEqual(order);
        await expect(v.name("Backlog")).toBeInViewport({ ratio: 1 });
        await expect(more).toBeInViewport({ ratio: 1 });
        await expect(more).toBeFocused();
        await expect(toast(page)).toContainText(`Moved “Backlog” to position ${order.indexOf("Backlog") + 1} of 4`);
      }
    } finally { await f.cleanup(); }
  });
}

for (const reduced of [false, true]) {
  test(`a List let go while the List view still folds lands once it has${reduced ? ", under reduced motion too" : ""}`, async ({ page }) => {
    if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
    await useScope(page, "rounded-light");
    await signIn(page);
    const f = await project(page, "List flick");
    try {
      await page.goto(`/p/${f.projectId}?v=list`);
      const v = lists(page, "list");
      await expect(v.name("To-do")).toBeVisible();
      await v.list("To-do").evaluate((el) => { el.closest(".td-list-view")!.scrollTop += el.getBoundingClientRect().top - 400; });
      // Which sections were still on their way when it was let go
      await page.evaluate(() => document.addEventListener("drop", () => { (window as unknown as { folding: boolean }).folding = document.querySelector(".td-list-view")!.getAnimations({ subtree: true }).some((a) => a instanceof CSSTransition && a.transitionProperty === "grid-template-rows"); }, true));
      const n = (await v.name("To-do").boundingBox())!;
      const from = { x: n.x + n.width + 45, y: n.y + n.height / 2 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 4, from.y - 4);
      await page.mouse.move(from.x + 4, from.y - 90);
      // Past Ongoing and Backlog as they lie once folded
      await page.mouse.move(from.x + 4, from.y - 220);
      await page.mouse.up();
      await expect.poll(v.names).toEqual(["To-do", "Backlog", "Ongoing", "Done"]);
      if (!reduced) expect(await page.evaluate(() => (window as unknown as { folding: boolean }).folding)).toBe(true);
      await expect(page.locator(TRACES)).toHaveCount(0);
      expect(await openRows(page)).toEqual([true, true, true, true]);
      await expect(v.name("To-do")).toBeInViewport();
      await expect(toast(page)).toContainText("Moved “To-do” to position 1 of 4");
    } finally { await f.cleanup(); }
  });
}

test("a List carried off the view while it still folds opens no gap, and nothing changes there", async ({ page }) => {
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await project(page, "List away");
  const orders: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/api/lists/order")) orders.push(r.method()); });
  try {
    await page.goto(`/p/${f.projectId}?v=list`);
    const v = lists(page, "list");
    await expect(v.name("Backlog")).toBeVisible();
    const row = (await page.locator(".td-sidebar-row").first().boundingBox())!;
    const from = await v.lift("Backlog");
    // Where a gap opens once the page has folded, and straight on to the sidebar
    await page.mouse.move(from.x, from.y + 330);
    await page.mouse.move(row.x + row.width / 2, row.y + row.height / 2);
    await expect(v.root).toHaveAttribute("data-lists-folded", "true");
    await expect.poll(() => openRows(page)).toEqual([false, false, false, false]);
    await page.waitForTimeout(300);
    await expect(v.root.locator("[data-list-drop]")).toHaveCount(0);
    // Back over the view it opens again
    await v.carryOver(from, "Done", 0.9);
    await expect(v.list("Done")).toHaveAttribute("data-list-drop", "after");
    await rest(page, row.x + row.width / 2, row.y + row.height / 2);
    await expect(v.root.locator("[data-list-drop]")).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator(TRACES)).toHaveCount(0);
    // Let go there while it still folds
    await v.lift("Backlog");
    await page.mouse.move(from.x, from.y + 330);
    await page.mouse.move(row.x + row.width / 2, row.y + row.height / 2);
    await page.mouse.up();
    await expect(page.locator(TRACES)).toHaveCount(0);
    expect(await v.names()).toEqual(["Backlog", "Ongoing", "To-do", "Done"]);
    expect(orders).toEqual([]);
  } finally { await f.cleanup(); }
});

test("a List dropped last under a very long one stays put while the sections open", async ({ page }) => {
  test.slow();
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await project(page, "List last");
  try {
    // Long enough itself for the page to scroll its heading to wherever it is dropped
    for (let i = 1; i <= 20; i++) await f.item(`To-do ${i}`, { listId: f.lists[2]!.id });
    await page.goto(`/p/${f.projectId}?v=list`);
    const v = lists(page, "list");
    await expect(v.name("To-do")).toBeVisible();
    await v.list("To-do").evaluate((el) => { el.closest(".td-list-view")!.scrollTop += el.getBoundingClientRect().top - 300; });
    const from = await v.lift("To-do");
    await v.carryOver(from, "Done", 0.9);
    await expect(v.list("Done")).toHaveAttribute("data-list-drop", "after");
    // As painted, from the end of its slide to the end of the opening
    const tops = page.evaluate(() => new Promise<number[]>((done) => {
      const el = document.querySelector<HTMLElement>('.td-list-section[data-list-name="To-do"]')!;
      const seen: number[] = [];
      let after = 0;
      const tick = () => {
        const open = !document.querySelector("[data-list-shift]") && !document.querySelector(".td-list-drag-src");
        if (!el.matches(".td-list-moving, .td-list-drag-src")) {
          const io = new IntersectionObserver((es) => { io.disconnect(); seen.push(es[0]!.boundingClientRect.top); });
          io.observe(el);
        }
        after = open ? after + 1 : 0;
        if (after < 12) requestAnimationFrame(tick);
        else setTimeout(() => done(seen), 50);
      };
      requestAnimationFrame(tick);
    }));
    await page.mouse.up();
    const seen = await tops;
    expect(seen.length).toBeGreaterThan(8);
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThanOrEqual(1.5);
    expect(await v.names()).toEqual(["Backlog", "Ongoing", "Done", "To-do"]);
  } finally { await f.cleanup(); }
});

for (const view of ["list", "board"] as const) {
  test(`${view}: Undo slides a moved List back beside its old neighbours, and keeps what others changed since`, async ({ page, browser }) => {
    test.slow();
    await useScope(page, "rounded-light");
    await signIn(page);
    const f = await project(page, "List undo");
    const other = await browser.newContext();
    const add = async (name: string) => {
      const res = await page.request.post("/api/lists", { data: { id: nanoid(), projectId: f.projectId, name } });
      expect(res.status()).toBe(201);
    };
    try {
      // A teammate's change reaches this page only from another browser: the server leaves the writer's own out of its nudges
      const elsewhere = await other.newPage();
      await signIn(elsewhere);
      await page.goto(`/p/${f.projectId}?v=${view}`);
      const v = lists(page, view);
      await expect(v.name("Backlog")).toBeVisible();
      const slides = () => page.evaluate((sel) => document.getAnimations().filter((a) => ((a.effect as KeyframeEffect | null)?.target as Element | null)?.matches(sel)).length, SECTION[view]);

      // A drag, taken back with the toast's button: it slides home and the server has the old order
      const from = await v.lift("Backlog");
      await v.carryOver(from, "Done", 0.9);
      await page.mouse.up();
      await expect.poll(v.names).toEqual(["Ongoing", "To-do", "Done", "Backlog"]);
      await expect(toast(page)).toContainText("Moved “Backlog” to position 4 of 4");
      await expect(page.locator(TRACES)).toHaveCount(0);
      const slid = page.waitForFunction(([sel]) => document.getAnimations().some((a) => ((a.effect as KeyframeEffect | null)?.target as Element | null)?.matches(sel!)), [SECTION[view]]);
      await toast(page).getByRole("button", { name: /^Undo/ }).click();
      await slid;
      await expect.poll(v.names).toEqual(["Backlog", "Ongoing", "To-do", "Done"]);
      await expect(toast(page)).toContainText("Undid: moved “Backlog”");
      await expect.poll(slides).toBe(0);
      await expect.poll(() => savedOrder(page, f)).toEqual(["Backlog", "Ongoing", "To-do", "Done"]);
      await expect(v.name("Backlog")).toBeInViewport({ ratio: 1 });

      // ⋯ › Move, then a teammate's new List and new order: Z moves only this List back
      await page.getByRole("button", { name: "List actions for To-do" }).click();
      await page.getByRole("menuitem", { name: view === "list" ? "Move down" : "Move right" }).click();
      await expect.poll(v.names).toEqual(["Backlog", "Ongoing", "Done", "To-do"]);
      await expect(toast(page)).toContainText("Moved “To-do” to position 4 of 4");
      await add("Ideas");
      const id = (name: string) => f.lists.find((l) => l.name === name)!.id;
      expect((await elsewhere.request.post("/api/lists/order", { data: { projectId: f.projectId, ids: [id("Done"), id("Backlog"), id("Ongoing"), id("To-do")] } })).ok()).toBeTruthy();
      await expect.poll(v.names, { timeout: 20_000 }).toEqual(["Done", "Backlog", "Ongoing", "To-do", "Ideas"]);
      await page.keyboard.press("ControlOrMeta+z");
      await expect(toast(page)).toContainText("Undid: moved “To-do”");
      await expect.poll(() => savedOrder(page, f)).toEqual(["Done", "Backlog", "Ongoing", "To-do", "Ideas"]);

      // Gone meanwhile: Undo says so and leaves the rest alone
      await page.getByRole("button", { name: "List actions for Backlog" }).click();
      await page.getByRole("menuitem", { name: view === "list" ? "Move up" : "Move left" }).click();
      await expect.poll(v.names).toEqual(["Backlog", "Done", "Ongoing", "To-do", "Ideas"]);
      await expect(toast(page)).toContainText("Moved “Backlog” to position 1 of 5");
      expect((await elsewhere.request.delete(`/api/lists/${id("Backlog")}?withItems=true`)).ok()).toBeTruthy();
      await expect(v.list("Backlog")).toHaveCount(0, { timeout: 20_000 });
      await page.keyboard.press("ControlOrMeta+z");
      await expect(toast(page)).toContainText("Undo finished. The List “Backlog” is no longer in this Project.");
      expect(await v.names()).toEqual(["Done", "Ongoing", "To-do", "Ideas"]);
    } finally { await other.close(); await f.cleanup(); }
  });
}

test("Undo puts a List back past a hidden one, which keeps its place", async ({ page }) => {
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await freshProject(page, "List hidden", { lists: LISTS });
  try {
    expect((await page.request.patch(`/api/lists/${f.lists[1]!.id}`, { data: { hidden: true } })).ok()).toBeTruthy();
    await page.goto(`/p/${f.projectId}?v=board`);
    const v = lists(page, "board");
    await expect.poll(v.names).toEqual(["Backlog", "To-do", "Done"]);
    await page.getByRole("button", { name: "List actions for Backlog" }).click();
    await page.getByRole("menuitem", { name: "Move right" }).click();
    await expect.poll(() => savedOrder(page, f)).toEqual(["To-do", "Ongoing", "Backlog", "Done"]);
    await toast(page).getByRole("button", { name: /^Undo/ }).click();
    await expect.poll(v.names).toEqual(["Backlog", "To-do", "Done"]);
    await expect.poll(() => savedOrder(page, f)).toEqual(["Backlog", "Ongoing", "To-do", "Done"]);
  } finally { await f.cleanup(); }
});

test("moving a List changes no List's Board color", async ({ page }) => {
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await freshProject(page, "List colors", { lists: [["Ideas", null], ["Suppliers", null], ["Hangar", null], ["Press", null]] });
  try {
    await page.goto(`/p/${f.projectId}?v=board`);
    const v = lists(page, "board");
    await expect(v.name("Ideas")).toBeVisible();
    const tints = () => page.locator(`${SECTION.board}[data-list-id]`).evaluateAll((els) => Object.fromEntries(els.map((el) => [el.getAttribute("data-list-name"), el.getAttribute("data-column-tint")])));
    const before = await tints();
    expect(new Set(Object.values(before))).toEqual(new Set(["1", "2", "3", "4"]));
    const from = await v.lift("Ideas");
    await v.carryOver(from, "Press", 0.9);
    await page.mouse.up();
    await expect.poll(v.names).toEqual(["Suppliers", "Hangar", "Press", "Ideas"]);
    expect(await tints()).toEqual(before);
    await page.reload();
    await expect(v.name("Ideas")).toBeVisible();
    expect(await v.names()).toEqual(["Suppliers", "Hangar", "Press", "Ideas"]);
    expect(await tints()).toEqual(before);
  } finally { await f.cleanup(); }
});
