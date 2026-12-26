import { expect, test, type Locator, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { fontsLoaded, signIn, trackAccounts, useScope, PROJECT_URL, PROJECT_PATH } from "./helpers";

// The Inbox end to end in a fresh guest workspace (an empty Inbox and one project to file into):
// capture, open and edit, file into a chosen list, undo, delete and restore — by keyboard and pointer.
trackAccounts(test);

const inboxRow = (page: Page, title: string) => page.locator(".td-list-row", { hasText: title });
const toast = (page: Page) => page.getByRole("status").filter({ hasText: /./ }).last();
const shot = (page: Page, name: string) => page.screenshot({ path: `.tmp/shots/inbox-${name}.png` });

async function freshInbox(page: Page) {
  await page.goto("/");
  await expect(page).toHaveURL(PROJECT_URL);
  await page.goto("/inbox");
  await expect(page.getByText("Your Inbox is empty")).toBeVisible();
}

test("capture, edit, file into a chosen list, undo, and delete/restore without dragging", async ({ page }) => {
  await freshInbox(page);
  await shot(page, "empty");

  // Create › Item lands in the Inbox with the quick-add field focused when no project is current in this tab
  // (Default destination "Current Project" otherwise uses the last project open in the tab).
  await page.goto("/projects");
  await page.evaluate(() => sessionStorage.removeItem("td-last-project"));
  await page.reload();
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("menuitem", { name: "New Item" }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  const capture = page.getByRole("textbox", { name: /New Item in Inbox/ });
  await expect(capture).toBeFocused();
  await capture.fill("Call the hangar");
  await capture.press("Enter");
  await capture.press("Escape");
  await expect(inboxRow(page, "Call the hangar")).toBeVisible();

  // Open by keyboard, rename, set a priority.
  await inboxRow(page, "Call the hangar").focus();
  await page.keyboard.press("Enter");
  const overlay = page.getByRole("dialog", { name: "Call the hangar" });
  await expect(overlay).toBeVisible();
  await expect(page).toHaveURL(/\/inbox\?item=/);
  // Project-only pickers are not offered; filing is.
  await expect(overlay.getByRole("button", { name: "Move to List" })).toHaveCount(0);
  await expect(overlay.getByRole("button", { name: "Move to Project…" })).toBeVisible();
  await overlay.getByRole("heading").click();
  await overlay.getByRole("textbox", { name: "Item title" }).fill("Call the hangar about the rotor");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Call the hangar about the rotor" })).toBeVisible();
  await shot(page, "overlay");

  // File into a chosen list with the explicit action.
  const dialog = page.getByRole("dialog", { name: "Call the hangar about the rotor" });
  await dialog.getByRole("button", { name: "Move to Project…" }).click();
  const picker = page.getByRole("dialog", { name: "Move to Project" });
  await expect(picker).toBeVisible();
  await shot(page, "picker");
  await picker.getByRole("option").first().click();
  const list = picker.getByRole("listbox", { name: /^Lists in/ }).getByRole("option").last();
  await expect(list).toBeVisible();
  const listName = (await list.innerText()).trim();
  await list.click();
  await expect(toast(page)).toContainText(`Moved “Call the hangar about the rotor” to`);
  await expect(toast(page)).toContainText(listName);
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(inboxRow(page, "Call the hangar about the rotor")).toHaveCount(0);
  await shot(page, "filed");

  // Undo brings it back to the Inbox.
  await toast(page).getByRole("button", { name: /^Undo/ }).click();
  await expect(inboxRow(page, "Call the hangar about the rotor")).toBeVisible();

  // Delete with ⌫ on the focused row; Undo restores it.
  await inboxRow(page, "Call the hangar about the rotor").focus();
  await page.keyboard.press("Backspace");
  await expect(toast(page)).toContainText("Deleted “Call the hangar about the rotor”");
  await expect(inboxRow(page, "Call the hangar about the rotor")).toHaveCount(0);
  await toast(page).getByRole("button", { name: /^Undo/ }).click();
  await expect(inboxRow(page, "Call the hangar about the rotor")).toBeVisible();
  // Reload: the restore is real.
  await page.reload();
  await expect(inboxRow(page, "Call the hangar about the rotor")).toBeVisible();
});

test("filing a row by keyboard hands focus to the next row; L and Shift+D say to file first and type nothing", async ({ page }) => {
  await freshInbox(page);
  await page.getByRole("button", { name: "Add Item" }).first().click();
  const capture = page.getByRole("textbox", { name: /New Item in Inbox/ });
  for (const title of ["Row one", "Row two", "Row three"]) {
    await capture.fill(title);
    await capture.press("Enter");
  }
  await capture.press("Escape");
  await expect(inboxRow(page, "Row three")).toBeVisible();
  const target = inboxRow(page, "Row three");
  await target.focus();

  // Labels and Dates belong to a Project: a toast, and the letters typed after change no title
  await page.keyboard.press("l");
  await expect(toast(page)).toContainText("File this Item first");
  await page.keyboard.press("Shift+D");
  await expect(toast(page)).toContainText("File this Item first");
  await expect(target).toContainText("Row three");
  await expect(page.locator(".td-list-row[data-drag-id]")).toHaveCount(3);

  // M files the focused row; focus lands on a row that took its place, so J carries on from there
  await page.keyboard.press("m");
  const picker = page.getByRole("dialog", { name: "Move to Project" });
  await picker.getByRole("option").first().click();
  await picker.getByRole("listbox", { name: /^Lists in/ }).getByRole("option").last().click();
  await expect(page.locator(".td-list-row[data-drag-id]")).toHaveCount(2);
  const focusedId = () => page.evaluate(() => document.activeElement?.getAttribute("data-drag-id") ?? null);
  await expect.poll(focusedId).not.toBeNull();
  const landed = await focusedId();
  await page.keyboard.press("j");
  await expect.poll(focusedId).not.toBe(landed);
  await expect.poll(focusedId).not.toBeNull();
});

test("a focused row keeps keyboard focus while the Items added before it are saved one by one", async ({ page }) => {
  await freshInbox(page);
  // Each save takes a while, so the three wait in line and are answered one after the other
  const answered: string[] = [];
  await page.route("**/api/items", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const response = await route.fetch();
    await route.fulfill({ response });
    answered.push(route.request().postDataJSON().title);
  });
  await page.getByRole("button", { name: "Add Item" }).first().click();
  const capture = page.getByRole("textbox", { name: /New Item in Inbox/ });
  for (const title of ["Row one", "Row two", "Row three"]) {
    await capture.fill(title);
    await capture.press("Enter");
  }
  await capture.press("Escape");
  const target = inboxRow(page, "Row three");
  await target.focus();
  expect(answered).toEqual([]);
  // The rows stay where they are from here on: none leaves the page or changes place, and focus stays put
  await page.evaluate(() => {
    const seen = ((window as unknown as { rowChanges: string[] }).rowChanges = [] as string[]);
    document.addEventListener("focusout", () => seen.push("focus left the row"), true);
    new MutationObserver((changes) => {
      for (const change of changes) for (const node of change.removedNodes) if (node instanceof HTMLElement && (node.matches(".td-list-row") || node.querySelector(".td-list-row"))) seen.push("a row left the page");
    }).observe(document.body, { childList: true, subtree: true });
  });
  await expect.poll(() => answered).toEqual(["Row one", "Row two", "Row three"]);
  await expect(page.locator(".td-list-row[data-drag-id]")).toHaveText([/Row three/, /Row two/, /Row one/]);
  await expect(target).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { rowChanges: string[] }).rowChanges)).toEqual([]);
});

test("a row dropped on a sidebar project while its own save is answered is filed, not refused", async ({ page }) => {
  await freshInbox(page);
  const project = (await (await page.request.get("/api/groups")).json())[0].projects[0] as { id: string; name: string };
  // The Item's save is answered while the drop is still reading the Project's Lists
  let saved = () => {};
  const itemSaved = new Promise<void>((resolve) => { saved = resolve; });
  let reads = 0;
  await page.route("**/api/items", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  page.on("response", (response) => { if (response.request().method() === "POST" && new URL(response.url()).pathname === "/api/items") saved(); });
  await page.route(`**/api/projects/${project.id}`, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    if (++reads === 1) await itemSaved;
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue().catch(() => undefined);
  });
  await page.getByRole("button", { name: "Add Item" }).first().click();
  const capture = page.getByRole("textbox", { name: /New Item in Inbox/ });
  await capture.fill("Order spare blades");
  await capture.press("Enter");
  await capture.press("Escape");
  await inboxRow(page, "Order spare blades").dragTo(page.locator(".td-sidebar").getByText(project.name, { exact: true }));
  await expect(toast(page)).toContainText(`Moved “Order spare blades” to ${project.name} ›`);
  expect(reads).toBeGreaterThan(0);
  await expect(page.getByText("Your Inbox is empty")).toBeVisible();
});

for (const [by, part] of [["", ""], [" by its grip", ".td-list-row-grip"]] as const) test(`dragging an Inbox row${by} onto a sidebar project files it there`, async ({ page }) => {
  await freshInbox(page);
  const projectName = (await (await page.request.get("/api/groups")).json())[0].projects[0].name as string;
  await page.getByRole("button", { name: "Add Item" }).first().click();
  const capture = page.getByRole("textbox", { name: /New Item in Inbox/ });
  await capture.fill("Order spare blades");
  await capture.press("Enter");
  await capture.press("Escape");
  await expect(inboxRow(page, "Order spare blades")).toBeVisible();
  const row = inboxRow(page, "Order spare blades");
  await (part ? row.locator(part) : row).dragTo(page.locator(".td-sidebar").getByText(projectName, { exact: true }));
  await expect(toast(page)).toContainText(`Moved “Order spare blades” to ${projectName} ›`);
  await expect(inboxRow(page, "Order spare blades")).toHaveCount(0);
  await expect(page.getByText("Your Inbox is empty")).toBeVisible();
});

// These two read and change which rows of the seeded account's one Inbox are unread, and each puts them back when it
// ends. Side by side (the suite runs a file's tests in parallel) one's putting back undid the other's click: the
// notification the first had just read was unread again (1 failure and 8 skips in 30 runs with two workers,
// 2026-12-21). So they run one after the other.
test.describe("the seeded Inbox's unread marks", () => {
  test.describe.configure({ mode: "default" });

  test("a notification's key opens the Item it is about and reads it", async ({ page }) => {
    await signIn(page);
    const inbox = (await (await page.request.get("/api/items")).json()) as Array<{ id: string; unread: boolean; notification: { aboutKey?: string } | null }>;
    const note = inbox.find((it) => it.unread && it.notification?.aboutKey);
    test.skip(!note, "no unread notification about an item in the seed");
    try {
      await page.goto("/inbox");
      const about = page.locator(`[data-drag-id="${note!.id}"] .td-list-row-about`);
      await expect(about).toHaveText(note!.notification!.aboutKey!);
      await about.click();
      await expect(page).toHaveURL(new RegExp(`${PROJECT_PATH}\\?item=`));
      await expect(page.getByRole("dialog")).toContainText(note!.notification!.aboutKey!);
      await expect.poll(async () => ((await (await page.request.get("/api/items")).json()) as typeof inbox).find((it) => it.id === note!.id)?.unread).toBe(false);
    } finally {
      // Leave the seeded notification as it was.
      await page.request.patch(`/api/items/${note!.id}`, { data: { unread: true } });
    }
  });

  test("Inbox rows show no Status: a dot marks one unread, Mark all read clears the dots and says All read", async ({ page }) => {
    await signIn(page);
    const inbox = (await (await page.request.get("/api/items")).json()) as Array<{ id: string; unread: boolean; done: boolean; parentItemId: string | null }>;
    const wasUnread = inbox.filter((it) => it.unread).map((it) => it.id);
    // Two rows the Inbox shows at the top level: open, not a subitem
    const [first, second] = inbox.filter((it) => !it.done && !it.parentItemId);
    test.skip(!second, "the seed's Inbox has fewer than two open Items");
    try {
      for (const it of [first!, second!]) await page.request.patch(`/api/items/${it.id}`, { data: { unread: true } });
      await page.goto("/inbox");
      const list = page.locator(".td-inbox");
      await expect(list.locator(".td-list-row").first()).toBeVisible();
      await expect(list.getByRole("checkbox")).toHaveCount(0);
      const dot = page.locator(`.td-list-row[data-drag-id="${first!.id}"] > .td-list-row-read`);
      await expect(dot).toHaveAttribute("data-unread", "true");

      await page.getByRole("button", { name: "Mark all read" }).click();
      await expect(list.locator('.td-list-row-read[data-unread="true"]')).toHaveCount(0);
      await expect(list.locator(".td-inbox-allread")).toHaveText("All read");
      await expect(page.getByRole("button", { name: "Mark all read" })).toHaveCount(0);

      // The dot marks one row unread again without opening it
      await dot.click();
      await expect(dot).toHaveAttribute("data-unread", "true");
      await expect(page).toHaveURL(/\/inbox$/);
      await expect(page.getByRole("button", { name: "Mark all read" })).toBeVisible();
      await expect.poll(async () => ((await (await page.request.get("/api/items")).json()) as typeof inbox).find((it) => it.id === first!.id)?.unread).toBe(true);
    } finally {
      // Mark all read reached every row: put each back as it was
      for (const it of inbox) await page.request.patch(`/api/items/${it.id}`, { data: { unread: wasUnread.includes(it.id) } });
    }
  });
});

test("Item titles take their own direction: an Arabic title is right-aligned in the row and the overlay", async ({ page }) => {
  await freshInbox(page);
  await page.getByRole("button", { name: "Add Item" }).first().click();
  const capture = page.getByRole("textbox", { name: /New Item in Inbox/ });
  await capture.fill("مرحبا بالعالم: قائمة (2026)");
  await capture.press("Enter");
  await capture.press("Escape");
  const title = inboxRow(page, "مرحبا").locator("[dir=auto]").first();
  await expect(title).toBeVisible();
  expect(await title.evaluate((el) => getComputedStyle(el).direction)).toBe("rtl");
  await shot(page, "rtl-row");
  await inboxRow(page, "مرحبا").click();
  const heading = page.getByRole("dialog").getByRole("heading").first();
  expect(await heading.evaluate((el) => getComputedStyle(el).direction)).toBe("rtl");
  await page.screenshot({ path: ".tmp/shots/inbox-rtl-overlay.png" });
});

for (const scope of ["rounded-light", "minimal-light"] as const) {
  // Side by side, the date and the key were wider than a phone row's half, and the date's icon was drawn over the title
  test(`${scope}: on a phone a title keeps clear of its Created date, and the dates hold one column`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    await page.goto("/inbox");
    const rows = page.locator(".td-inbox .td-list-row:not(.td-list-row-sub)");
    await expect(rows.first()).toBeVisible();
    await fontsLoaded(page);
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.locator("html")).toHaveAttribute("data-device", "phone");
      const measured = await rows.evaluateAll((els) =>
        els.map((row) => {
          const words = document.createRange();
          words.selectNodeContents(row.querySelector(".td-list-row-title")!);
          const title = Math.max(...[...words.getClientRects()].map((r) => r.right));
          const date = row.querySelector('[title^="Created"]')!;
          const drawn = [...row.querySelector(".td-list-row-end")!.querySelectorAll("*")].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
          return { title: row.querySelector(".td-list-row-title")!.textContent, gap: Math.min(...drawn.map((r) => r.left)) - title, dateRight: date.getBoundingClientRect().right, key: !!row.querySelector(".td-list-row-about") };
        }),
      );
      // The seed's Inbox has both kinds of row: with the key of an Item, and without one
      expect(new Set(measured.map((m) => m.key)).size, "rows with and without a key").toBe(2);
      for (const m of measured) expect(m.gap, `${width}px, "${m.title}": room between the title and the date`).toBeGreaterThanOrEqual(8);
      const right = measured.map((m) => m.dateRight);
      expect(Math.max(...right) - Math.min(...right), `${width}px: the dates' right edges`).toBeLessThan(1);
    }
  });
}

/** The colour a row is drawn in, every fill under it composed, and the contrast its quietest text (--ink-400) has there */
const rowFill = (row: Locator) =>
  row.evaluate((el) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const paint = (...fills: string[]) => {
      canvas.clearRect(0, 0, 1, 1);
      for (const fill of fills) {
        canvas.fillStyle = fill;
        canvas.fillRect(0, 0, 1, 1);
      }
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const probe = document.createElement("span");
    probe.style.color = "var(--ink-400)";
    el.append(probe);
    const ink = paint(getComputedStyle(probe).color);
    probe.remove();
    const under: string[] = [];
    for (let at: Element | null = el; at; at = at.parentElement) under.unshift(getComputedStyle(at).backgroundColor);
    const fill = paint(...under);
    const [hi, lo] = [luminance(ink), luminance(fill)].sort((a, b) => b - a);
    return { fill: fill.join(" "), contrast: (hi! + 0.05) / (lo! + 0.05) };
  });

for (const scope of ["rounded-light", "rounded-dark", "minimal-light"] as const) {
  // In Rounded light the tint was the Board's white New card: white on white, and it held off the hover fill too
  test(`${scope}: an unread row ${scope === "minimal-light" ? "has its dot and no tint" : "is tinted, apart from a read row"}`, async ({ page }) => {
    await useScope(page, scope);
    await freshInbox(page);
    for (const [title, unread] of [["Seen already", false], ["Just arrived", true]] as const) {
      const id = nanoid();
      expect((await page.request.post("/api/items", { data: { id, title } })).status()).toBe(201);
      expect((await page.request.patch(`/api/items/${id}`, { data: { unread } })).ok()).toBe(true);
    }
    await page.reload();
    const [read, unread] = [inboxRow(page, "Seen already"), inboxRow(page, "Just arrived")];
    await expect(unread).toHaveClass(/\bis-unread\b/);
    await expect(read).not.toHaveClass(/\bis-unread\b/);
    await page.mouse.move(0, 0);
    const [plain, tint] = [await rowFill(read), await rowFill(unread)];
    if (scope === "minimal-light") {
      expect(tint.fill).toBe(plain.fill);
      return;
    }
    expect(tint.fill, "the unread row's fill").not.toBe(plain.fill);
    expect(tint.contrast, `--ink-400 on ${tint.fill}`).toBeGreaterThanOrEqual(4.5);
    // Under the pointer it takes the fill every row takes
    await read.hover();
    await expect.poll(async () => (await rowFill(read)).fill).not.toBe(plain.fill);
    await page.waitForTimeout(200);
    const hovered = await rowFill(read);
    // (Rounded dark's tint is the same grey as its hover)
    if (scope === "rounded-light") expect(hovered.fill, "the hover fill is another colour than the tint").not.toBe(tint.fill);
    await unread.hover();
    await expect.poll(async () => (await rowFill(unread)).fill).toBe(hovered.fill);
    expect(hovered.contrast, `--ink-400 on ${hovered.fill}`).toBeGreaterThanOrEqual(4.5);
  });
}
