import { expect, test, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { nanoid } from "nanoid";

import { checkA11y, SCOPES, trackAccounts, useScope } from "./helpers";
import { apiOffline, guestItem, itemCheckbox, serverItems } from "./sync-helpers";

trackAccounts(test);

/** Another Item in the fixture's List, on screen */
async function secondItem(page: Page, fixture: { listId: string }, title = "Second sync fixture") {
  const id = nanoid();
  expect((await page.request.post("/api/items", { data: { id, title, listId: fixture.listId } })).status()).toBe(201);
  await page.reload();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  return id;
}

const done = async (page: Page, projectId: string, id: string) => (await serverItems(page, projectId)).find((item) => item.id === id)?.done;

/** Device storage refuses every save in this page (reads still work) until the returned function is called. */
async function refuseDeviceSaves(page: Page) {
  await page.evaluate(() => {
    const kept = window as unknown as { realPut?: IDBObjectStore["put"] };
    kept.realPut ??= IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => { throw new DOMException("The operation failed for reasons unrelated to the database itself.", "UnknownError"); };
  });
  return () => page.evaluate(() => { IDBObjectStore.prototype.put = (window as unknown as { realPut: IDBObjectStore["put"] }).realPut; });
}

/** What device storage holds for the account this page has open: its reply paths, answered operations and versions */
function deviceCopy(page: Page) {
  return page.evaluate(async () => {
    const ownerId = localStorage.getItem("td-sync-owner")!;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("todoi-sync");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = <T>(store: string, query: IDBValidKey | IDBKeyRange, all = false) => new Promise<T>((resolve, reject) => {
      const objects = db.transaction(store).objectStore(store);
      const request = all ? objects.getAll(query) : objects.get(query);
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error);
    });
    const account = IDBKeyRange.bound([ownerId], [ownerId, []]);
    const meta = await read<{ versions?: Record<string, number> } | undefined>("meta", ownerId);
    const replies = await read<Array<{ path: string }>>("replies", account, true);
    const results = await read<Array<{ id: string }>>("results", account, true);
    db.close();
    return { versions: meta?.versions ?? {}, replies: replies.map((row) => row.path), results: results.map((row) => row.id) };
  });
}

/** Discard the one saved change from Storage & sync, opened from the page header's status */
async function discardSavedChange(page: Page, status: RegExp) {
  await page.getByRole("banner").getByRole("button", { name: status }).click();
  await page.getByRole("menuitem", { name: "Storage & sync settings" }).click();
  await page.getByRole("button", { name: "Review saved change", exact: true }).click();
  await page.getByRole("button", { name: "Discard change", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard change", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
}

test("a queued edit survives an actual reload and saves once on reconnect", async ({ page, context }) => {
  const fixture = await guestItem(page);
  const reconnect = await apiOffline(context);
  await itemCheckbox(page, fixture.id).click();
  await expect(itemCheckbox(page, fixture.id, true)).toBeChecked();
  await expect(page.getByRole("banner").getByRole("button", { name: /1 edit/ })).toBeVisible();
  await page.reload();
  await expect(itemCheckbox(page, fixture.id, true)).toBeChecked();
  await expect(page.getByRole("banner").getByRole("button", { name: /1 edit/ })).toBeVisible();
  expect((await serverItems(page, fixture.projectId)).find((item) => item.id === fixture.id)?.done).toBe(false);
  await page.screenshot({ path: ".tmp/shots/offline-reloaded.png", animations: "disabled" });
  await reconnect();
  await expect.poll(async () => (await serverItems(page, fixture.projectId)).find((item) => item.id === fixture.id)?.done).toBe(true);
  await expect(page.getByRole("banner").getByRole("button", { name: /saved on this device|couldn't be saved/ })).toHaveCount(0);
});

// Chrome cleared device storage under an
// open tab, the dead connection failed every read and write, and the queued edit was never sent.
test("a queued edit is still sent after the browser clears device storage under the open tab", async ({ page, context }) => {
  const fixture = await guestItem(page);
  // Opening the workspace asked the browser to keep todoi's storage rather than evict it.
  expect(await page.evaluate(() => localStorage.getItem("td-storage-persist-asked"))).not.toBeNull();
  const reconnect = await apiOffline(context);
  await itemCheckbox(page, fixture.id).click();
  await expect(page.getByRole("banner").getByRole("button", { name: /1 edit/ })).toBeVisible();
  // A connection of the test's own to the same database: the browser closes it, as it does the app's, when it clears
  // the storage. That close is the proof the storage went. Not "the database is gone": the app makes it again at its
  // next save, which under load came before the test looked (6 of 40 runs with four workers, 2026-12-21).
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("todoi-sync");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      (window as unknown as { storageCleared: Promise<void> }).storageCleared = new Promise<void>((cleared) => { request.result.onclose = () => cleared(); });
      resolve();
    };
  }));
  const cdp = await context.newCDPSession(page);
  await cdp.send("Storage.clearDataForOrigin", { origin: new URL(page.url()).origin, storageTypes: "indexeddb" });
  await page.evaluate(() => (window as unknown as { storageCleared: Promise<void> }).storageCleared);
  await reconnect();
  await expect.poll(async () => (await serverItems(page, fixture.projectId)).find((item) => item.id === fixture.id)?.done).toBe(true);
  await expect(page.getByRole("banner").getByRole("button", { name: /saved on this device|couldn.t be saved|Device save failed/ })).toHaveCount(0);
  await expect(page.getByText("We could not load", { exact: false })).toHaveCount(0);
  // The tab wrote back everything it held, not only its outbox: the Project still opens from the device offline.
  await apiOffline(context);
  await page.reload();
  await expect(itemCheckbox(page, fixture.id, true)).toBeChecked();
});

test("an edit is kept in the tab and still sent while device storage refuses to save", async ({ page, context }) => {
  const fixture = await guestItem(page);
  const reconnect = await apiOffline(context);
  // The browser closes and deletes todoi's storage, and it can't be opened again (a full or failing disk).
  await page.evaluate(() => { indexedDB.open = () => { throw new DOMException("The database connection is closing.", "InvalidStateError"); }; });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Storage.clearDataForOrigin", { origin: new URL(page.url()).origin, storageTypes: "indexeddb" });
  await itemCheckbox(page, fixture.id).click();
  await expect(itemCheckbox(page, fixture.id, true)).toBeChecked();
  const warning = page.getByRole("banner").getByRole("button", { name: /Device save failed/ });
  await warning.click();
  await expect(page.getByText("your changes are kept in it and still go to Todoi", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape");
  await reconnect();
  await expect.poll(async () => (await serverItems(page, fixture.projectId)).find((item) => item.id === fixture.id)?.done).toBe(true);
  // Storage works again: the next save writes the tab's copy back whole, and the warning goes.
  await page.evaluate(() => { delete (indexedDB as unknown as { open?: unknown }).open; });
  await itemCheckbox(page, fixture.id, true).click();
  await expect.poll(async () => (await serverItems(page, fixture.projectId)).find((item) => item.id === fixture.id)?.done).toBe(false);
  await expect(warning).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).toContain("todoi-sync");
});

test("a change discarded while device storage refuses to save stays discarded once it saves again", async ({ page, context }) => {
  const fixture = await guestItem(page);
  const other = await secondItem(page, fixture);
  const reconnect = await apiOffline(context);
  await itemCheckbox(page, fixture.id).click();
  await expect(page.getByRole("banner").getByRole("button", { name: /1 edit/ })).toBeVisible();
  // The edit is on the device; discarding it only reaches the tab.
  const allowSaves = await refuseDeviceSaves(page);
  await discardSavedChange(page, /1 edit/);
  const warning = page.getByRole("banner").getByRole("button", { name: /Device save failed/ });
  await expect(warning).toBeVisible();
  await allowSaves();
  await reconnect();
  await page.goBack();
  await itemCheckbox(page, other).click();
  await expect.poll(() => done(page, fixture.projectId, other)).toBe(true);
  await expect(warning).toHaveCount(0);
  // Replayed in order, the discarded edit would have gone first.
  expect(await done(page, fixture.projectId, fixture.id)).toBe(false);
});

test("a change another tab discards isn't brought back by a tab that couldn't save", async ({ page, context }) => {
  const fixture = await guestItem(page);
  const other = await secondItem(page, fixture);
  const second = await context.newPage();
  await second.goto(`/p/${fixture.projectId}?v=list`);
  await expect(itemCheckbox(second, fixture.id)).toBeVisible();
  const reconnect = await apiOffline(context);
  await itemCheckbox(page, fixture.id).click();
  await expect(second.getByRole("banner").getByRole("button", { name: /1 edit/ })).toBeVisible();
  // This tab's next edit stays in it, along with the first.
  const allowSaves = await refuseDeviceSaves(page);
  await itemCheckbox(page, other).click();
  const warning = page.getByRole("banner").getByRole("button", { name: /Device save failed/ });
  await expect(warning).toBeVisible();
  await allowSaves();
  // The other tab discards the first edit; this one, hearing of it, writes its copy back.
  await discardSavedChange(second, /1 edit/);
  await expect(warning).toHaveCount(0);
  await expect(itemCheckbox(page, fixture.id)).toBeVisible();
  await reconnect();
  await expect.poll(() => done(page, fixture.projectId, other)).toBe(true);
  expect(await done(page, fixture.projectId, fixture.id)).toBe(false);
});

test("an edit whose save fails while another save is under way is still sent", async ({ page, context }) => {
  const fixture = await guestItem(page);
  const other = await secondItem(page, fixture);
  const reconnect = await apiOffline(context);
  // Two edits at once: the first one's save runs out of space; the second's, already under way, works.
  await page.evaluate((ids) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
      if (!(args[0] as { operations?: Array<{ path: string }> }).operations?.some((op) => op.path.endsWith(ids[0]!))) return put.apply(this, args);
      IDBObjectStore.prototype.put = put;
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    };
    for (const id of ids) document.querySelector<HTMLElement>(`[data-drag-id="${id}"] [role="checkbox"][aria-label="Mark done"]`)!.click();
  }, [fixture.id, other]);
  await expect(page.getByRole("banner").getByRole("button", { name: /Device save failed/ })).toBeVisible();
  await expect(itemCheckbox(page, fixture.id, true)).toBeChecked();
  await expect(itemCheckbox(page, other, true)).toBeChecked();
  await reconnect();
  await expect.poll(() => done(page, fixture.projectId, other), { message: "the second edit is sent" }).toBe(true);
  await expect.poll(() => done(page, fixture.projectId, fixture.id), { message: "the first edit is sent" }).toBe(true);
});

test("a tab that couldn't save keeps what another tab stored meanwhile when it writes its copy back", async ({ page, context }) => {
  const fixture = await guestItem(page);
  const other = await secondItem(page, fixture);
  const allowSaves = await refuseDeviceSaves(page);
  await itemCheckbox(page, fixture.id).click();
  const warning = page.getByRole("banner").getByRole("button", { name: /Device save failed/ });
  await expect(warning).toBeVisible();
  await expect.poll(() => done(page, fixture.projectId, fixture.id)).toBe(true);
  // Another tab, whose saves work, sends an edit and opens a screen this one never did.
  const second = await context.newPage();
  await second.goto(`/p/${fixture.projectId}?v=list&item=${other}`);
  await expect.poll(async () => (await deviceCopy(second)).replies).toContain(`/api/items/${other}/details`);
  await second.keyboard.press("Escape");
  await itemCheckbox(second, other).click();
  await expect.poll(() => done(second, fixture.projectId, other)).toBe(true);
  await expect.poll(async () => Object.keys((await deviceCopy(second)).versions)).toContain(`items/${other}`);
  const before = await deviceCopy(second);
  // This tab's next save works and writes its copy back.
  await allowSaves();
  await itemCheckbox(page, fixture.id, true).click();
  await expect.poll(() => done(page, fixture.projectId, fixture.id)).toBe(false);
  await expect(warning).toHaveCount(0);
  const after = await deviceCopy(second);
  expect(after.replies).toEqual(expect.arrayContaining(before.replies));
  expect(after.results).toEqual(expect.arrayContaining(before.results));
  for (const [resource, version] of Object.entries(before.versions)) expect(after.versions[resource], resource).toBeGreaterThanOrEqual(version);
});

test("while the device is out of space, an edit doesn't try to save it again each time", async ({ page, context }) => {
  const fixture = await guestItem(page);
  const other = await secondItem(page, fixture);
  const reconnect = await apiOffline(context);
  await page.evaluate(() => {
    const counted = window as unknown as { saveTries: number };
    counted.saveTries = 0;
    IDBObjectStore.prototype.put = () => {
      counted.saveTries += 1;
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    };
  });
  await itemCheckbox(page, fixture.id).click();
  await expect(page.getByRole("banner").getByRole("button", { name: /Device save failed/ })).toBeVisible();
  const tries = await page.evaluate(() => (window as unknown as { saveTries: number }).saveTries);
  await itemCheckbox(page, other).click();
  await expect(itemCheckbox(page, other, true)).toBeChecked();
  expect(await page.evaluate(() => (window as unknown as { saveTries: number }).saveTries)).toBe(tries);
  // Both edits are still sent from the tab.
  await reconnect();
  await expect.poll(() => done(page, fixture.projectId, fixture.id)).toBe(true);
  await expect.poll(() => done(page, fixture.projectId, other)).toBe(true);
});

test("closing and reopening a tab retains its queue and local change", async ({ page, context }) => {
  const fixture = await guestItem(page);
  const reconnect = await apiOffline(context);
  await itemCheckbox(page, fixture.id).click();
  await expect(page.getByRole("banner").getByRole("button", { name: /1 edit/ })).toBeVisible();
  await page.close();
  const next = await context.newPage();
  await next.goto(`/p/${fixture.projectId}?v=list`);
  await expect(itemCheckbox(next, fixture.id, true)).toBeChecked();
  expect((await serverItems(next, fixture.projectId)).find((item) => item.id === fixture.id)?.done).toBe(false);
  await next.screenshot({ path: ".tmp/shots/offline-reopened.png", animations: "disabled" });
  await reconnect();
  await expect.poll(async () => (await serverItems(next, fixture.projectId)).find((item) => item.id === fixture.id)?.done).toBe(true);
});

for (const scope of SCOPES) test(`durable offline recovery is readable and accessible in ${scope}`, async ({ page, context }) => {
  await useScope(page, scope);
  const fixture = await guestItem(page);
  const reconnect = await apiOffline(context);
  await itemCheckbox(page, fixture.id).click();
  const status = page.getByRole("banner").getByRole("button", { name: /1 edit/ });
  await expect(status).toBeVisible();
  await status.click();
  await expect(page.getByRole("menu")).toContainText(/saved on this device/i);
  await page.screenshot({ path: `.tmp/shots/offline-${scope}-menu.png`, animations: "disabled" });
  // Base UI's invisible focus sentinels are intentional keyboard infrastructure, not menu content.
  const menuA11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).disableRules(["color-contrast"]).exclude("[data-base-ui-focus-guard]").analyze();
  expect(menuA11y.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical").map((violation) => violation.id)).toEqual([]);
  await page.getByRole("menuitem", { name: "Storage & sync settings" }).click();
  await expect(page.getByText(/1 edit is waiting to be sent to the server/)).toBeVisible();
  await page.getByRole("button", { name: "Review saved change", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Saved change", exact: true })).toBeVisible();
  await checkA11y(page, `${scope} durable offline settings`);
  await page.screenshot({ path: `.tmp/shots/offline-${scope}-settings.png`, animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("html")).toHaveAttribute("data-device", "phone");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect.poll(async () => (await page.locator(".td-settings-main").boundingBox())?.width ?? 0).toBeGreaterThan(300);
  await checkA11y(page, `${scope} durable offline mobile`);
  await page.screenshot({ path: `.tmp/shots/offline-${scope}-mobile.png`, animations: "disabled" });
  await page.getByRole("textbox", { name: "Saved change", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `.tmp/shots/offline-${scope}-mobile-recovery.png`, animations: "disabled" });
  await reconnect();
});

// Back online after a minute or more, one toast says what the Outbox sent.
test("after a minute offline, reconnecting says how many edits were sent", async ({ page, context }) => {
  await page.clock.install();
  const fixture = await guestItem(page);
  const second = await secondItem(page, fixture);
  const reconnect = await apiOffline(context);
  await itemCheckbox(page, fixture.id).click();
  await itemCheckbox(page, second).click();
  await expect(page.getByRole("banner").getByRole("button", { name: /2 edits/ })).toBeVisible();
  await page.clock.fastForward(61_000);
  await reconnect();
  await expect(page.locator(".td-toast")).toHaveText(/^Sent 2 edits\./);
  expect(await done(page, fixture.projectId, second)).toBe(true);
  await page.screenshot({ path: ".tmp/shots/reconnect-sent.png", animations: "disabled" });
});

test("a short drop or nothing waiting gets no reconnect toast", async ({ page, context }) => {
  await page.clock.install();
  const fixture = await guestItem(page);
  let reconnect = await apiOffline(context);
  await itemCheckbox(page, fixture.id).click();
  await expect(page.getByRole("banner").getByRole("button", { name: /1 edit/ })).toBeVisible();
  await reconnect();
  await expect.poll(() => done(page, fixture.projectId, fixture.id)).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.locator(".td-toast", { hasText: /^Sent/ })).toHaveCount(0);
  // A long drop with an empty Outbox says nothing either
  reconnect = await apiOffline(context);
  await page.clock.fastForward(61_000);
  await reconnect();
  await page.waitForTimeout(500);
  await expect(page.locator(".td-toast", { hasText: /^Sent/ })).toHaveCount(0);
});
