import { expect, test } from "@playwright/test";

import { freshProject, signIn, useScope } from "./helpers";

// A card dragged while another device moves it: sync re-renders it in its new List, the element the drag started from
// leaves the page, and Chrome never delivers dragend to it. The drag must not live on after that: a later drag from
// elsewhere (text or a link from another app) over the Board moved the old card to where it was dropped.
test("a drag whose card was moved away by sync leaves nothing behind for the next drag", async ({ page, browser }) => {
  test.slow();
  await useScope(page, "rounded-light");
  await signIn(page);
  const f = await freshProject(page, "Stale drag", { lists: [["To-do", "TODO"], ["Doing", "DOING"]] });
  const other = await browser.newContext();
  try {
    // Another device of the same account: its changes reach this page through the change feed.
    const elsewhere = await other.newPage();
    await signIn(elsewhere);
    const moved = await f.item("Moved elsewhere");
    await f.item("Stays put");
    await f.item("Drop target");
    const [todo, doing] = f.lists.map((l) => page.locator(`.td-list-column[data-list-id="${l.id}"]`)) as [ReturnType<typeof page.locator>, ReturnType<typeof page.locator>];
    await page.goto(`/p/${f.projectId}?v=board`);
    const card = todo.locator(".td-card[data-drag-id]").filter({ hasText: "Moved elsewhere" });
    await expect(card).toBeVisible();
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + i * 12);
      await page.waitForTimeout(40);
    }
    // Another device moves it to Doing; this page's sync re-renders it there while the drag is still on.
    expect((await elsewhere.request.post(`/api/items/${moved}/move`, { data: { listId: f.lists[1]!.id, position: 0 } })).status()).toBe(200);
    await expect(doing.locator(".td-card[data-drag-id]").filter({ hasText: "Moved elsewhere" })).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press("Escape");
    await page.mouse.up();

    // Text dragged in from another app and dropped on a To-do card: no card drag is on, so nothing moves.
    const target = todo.locator(".td-card[data-drag-id]").filter({ hasText: "Drop target" });
    const t = (await target.boundingBox())!;
    const accepted = await target.evaluate((el, [x, y]) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "a line from another app");
      const fire = (type: string) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
      fire("dragenter");
      const over = !fire("dragover");
      fire("drop");
      return over;
    }, [t.x + t.width / 2, t.y + 4]);
    // The Board doesn't take it as a card drop (dragover not cancelled), and it draws no slot line for it.
    expect(accepted).toBe(false);
    await expect(page.locator(".td-drop-before, .td-drop-after, .td-drop-end")).toHaveCount(0);
    await page.waitForTimeout(1500);
    const item = (await (await page.request.get(`/api/items/${moved}`)).json()) as { listId: string };
    expect(item.listId).toBe(f.lists[1]!.id);
    await expect(doing.locator(".td-card[data-drag-id]").filter({ hasText: "Moved elsewhere" })).toBeVisible();
  } finally { await f.cleanup(); await other.close(); }
});
