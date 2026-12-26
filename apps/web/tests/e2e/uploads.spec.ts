import { expect, test, type Locator, type Page } from "@playwright/test";
import { nanoid } from "nanoid";
import { readFile } from "node:fs/promises";

import type { ItemDetails, ProjectDetail } from "../../src/client/data/api";
import { UPLOAD_LIMITS } from "../../src/shared/uploads";
import { expectScope, fontsLoaded, freshProject, SCOPES, seedProjectId, signIn, useScope } from "./helpers";

// Each file is its own upload: a file over the account's limit (10 MB with an account) or an app, installer or script fails
// before sending, a failed request keeps its row with Retry, and Retry sends only that file — once.
test("uploads report per-file outcomes and retry only the failed file", async ({ page }) => {
  await signIn(page);
  const projectId = await seedProjectId(page);
  const project = (await (await page.request.get(`/api/projects/${projectId}`)).json()) as ProjectDetail;
  const listId = project.lists.find((l) => !l.hidden && l.statusRole !== "DONE")!.id;
  const itemId = nanoid();
  expect((await page.request.post("/api/items", { data: { id: itemId, title: `Upload fixture ${itemId}`, listId } })).status()).toBe(201);
  const names = async () => ((await (await page.request.get(`/api/items/${itemId}/details`)).json()) as ItemDetails).attachments.map((a) => a.name).sort();
  try {
    await page.goto(`/p/${projectId}?item=${itemId}`);
    const dialog = page.getByRole("dialog");
    const row = (name: string) => dialog.locator(".td-attachments-row", { hasText: name });
    let posts = 0;
    await page.route("**/api/items/*/attachments", (route) => (route.request().method() === "POST" && ++posts === 2 ? route.abort("connectionreset") : route.continue()));
    await dialog.locator(".td-attachments-input").setInputFiles([
      { name: "kept.txt", mimeType: "text/plain", buffer: Buffer.from("kept") },
      { name: "flaky.txt", mimeType: "text/plain", buffer: Buffer.from("flaky") },
      { name: "huge.bin", mimeType: "application/octet-stream", buffer: Buffer.alloc(UPLOAD_LIMITS.account.maxFileBytes + 1) },
      { name: "setup.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") },
    ]);
    await expect(row("huge.bin")).toContainText("Larger than 10 MB, the most a file can be.");
    await expect(row("huge.bin").getByRole("button", { name: "Retry" })).toHaveCount(0);
    await expect(row("setup.exe")).toContainText("Apps, installers and scripts can't be attached.");
    await expect(row("setup.exe").getByRole("button", { name: "Retry" })).toHaveCount(0);
    await expect(row("flaky.txt")).toContainText("Couldn't reach Todoi");
    await expect(dialog.locator('.td-attachments-row[data-uploading="true"]', { hasText: "kept.txt" })).toHaveCount(0);
    await expect(row("kept.txt")).toHaveCount(1);
    await expect(row("kept.txt")).toContainText("Added");
    expect(await names()).toEqual(["kept.txt"]);
    // The comment composer keeps its own (empty) status region: the toast is the one that says it
    await expect(page.getByRole("status").filter({ hasText: "Couldn't attach 3 files" })).toBeVisible();

    await row("flaky.txt").getByRole("button", { name: "Retry" }).click();
    await expect(dialog.locator('.td-attachments-row[data-uploading="true"]', { hasText: "flaky.txt" })).toHaveCount(0);
    await expect(row("flaky.txt")).toHaveCount(1);
    await expect(row("flaky.txt")).toContainText("Added");
    expect(posts).toBe(3);
    expect(await names()).toEqual(["flaky.txt", "kept.txt"]);
    await row("huge.bin").getByRole("button", { name: "Remove huge.bin" }).click();
    await expect(row("huge.bin")).toHaveCount(0);
    await row("setup.exe").getByRole("button", { name: "Remove setup.exe" }).click();
    await expect(row("setup.exe")).toHaveCount(0);
  } finally {
    expect([204, 404]).toContain((await page.request.delete(`/api/archive/items/${itemId}`)).status());
  }
});

test("a rejected attachment rename leaves the original name and later edits still save", async ({ page }) => {
  await signIn(page);
  const project = await freshProject(page, "Attachment rename");
  try {
    const itemId = await project.item("Review attachments");
    await page.goto(`/p/${project.projectId}?item=${itemId}`);
    const dialog = page.getByRole("dialog");
    const details = async () => (await (await page.request.get(`/api/items/${itemId}/details`)).json()) as ItemDetails;
    await dialog.locator(".td-attachments-input").setInputFiles([
      { name: "original.txt", mimeType: "text/plain", buffer: Buffer.from("original") },
      { name: "other.txt", mimeType: "text/plain", buffer: Buffer.from("other") },
    ]);
    const download = (name: string) => dialog.getByRole("button", { name: `Download ${name}`, exact: true });
    await expect(download("original.txt")).toBeAttached();
    await expect(download("other.txt")).toBeAttached();
    const rename = async (before: string, after: string) => {
      await dialog.getByRole("button", { name: `Actions for ${before}`, exact: true }).click();
      await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
      const field = dialog.getByRole("textbox", { name: "File name" });
      await field.fill(after);
      await field.press("Enter");
    };

    const attachment = (await details()).attachments.find((file) => file.name === "original.txt")!;
    const path = `/api/attachments/${attachment.id}`;
    let attempts = 0;
    // The local rules catch known errors. Also cover a validation refusal only the server knows about.
    await page.route(`**${path}`, async (route) => {
      attempts += 1;
      await route.fulfill({ status: 422, json: { code: "invalid", error: "The server refused this name." } });
    });
    await rename("original.txt", "original.exe");
    await expect(dialog.getByRole("alert").filter({ hasText: "apps, installers and scripts aren't accepted" })).toBeVisible();
    await expect(download("original.txt")).toBeAttached();
    expect(attempts).toBe(0);

    const refused = page.waitForResponse((response) => response.url().endsWith(path) && response.status() === 422);
    await rename("original.txt", "refused.txt");
    await refused;
    await expect(download("original.txt")).toBeAttached();
    await rename("other.txt", "reviewed.txt");
    await expect.poll(async () => (await details()).attachments.map((file) => file.name).sort()).toEqual(["original.txt", "reviewed.txt"]);
    await page.reload();
    await expect(download("original.txt")).toBeAttached();
    await expect(download("reviewed.txt")).toBeAttached();
    expect(attempts).toBe(1);
  } finally {
    await project.cleanup();
  }
});

// A file dropped onto a card attaches to that item, and the one toast names where it went (DESIGN.md › Files onto items).
test("a file dropped on a card names the Item in its toast", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Card drop");
  try {
    const title = `Drop target ${f.projectId.slice(0, 4)}`;
    await f.item(title);
    await page.goto(`/p/${f.projectId}`);
    const card = page.locator("[data-drag-id]", { hasText: title });
    await expect(card).toBeVisible();
    const dataTransfer = await page.evaluateHandle(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(["hello"], "note.txt", { type: "text/plain" }));
      return dt;
    });
    await card.dispatchEvent("dragenter", { dataTransfer });
    await card.dispatchEvent("dragover", { dataTransfer });
    await card.dispatchEvent("drop", { dataTransfer });
    await expect(page.locator(".td-toast")).toContainText(`Attached “note.txt” to “${title}”`);
  } finally {
    await f.cleanup();
  }
});

/** Drop files onto a card or row, as a person dragging them from their desktop does. */
async function dropFiles(page: Page, target: Locator, files: Array<{ name: string; type: string; base64: string }>) {
  const dataTransfer = await page.evaluateHandle((list) => {
    const dt = new DataTransfer();
    for (const f of list) dt.items.add(new File([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    return dt;
  }, files);
  for (const type of ["dragenter", "dragover", "drop"]) await target.dispatchEvent(type, { dataTransfer });
}

// The first image attached to an Item without a cover becomes its cover, so its card shows what was attached
// (DESIGN.md › Attachments): an image by its bytes, not its name, and a cover the Item has stays.
test("the first image attached to an Item without a cover becomes its card's cover", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Auto cover");
  const white = await readFile("src/server/seed-assets/white-helicopter.png");
  const black = await readFile("src/server/seed-assets/black-helicopter.png");
  const coverOf = async (id: string) => ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ id: string; cover: { attachmentId?: string; color?: string } | null }>).find((it) => it.id === id)?.cover ?? null;
  const fileId = async (id: string, name: string) => ((await (await page.request.get(`/api/items/${id}/details`)).json()) as ItemDetails).attachments.find((a) => a.name === name)?.id;
  try {
    const opened = await f.item("Photos for the landing page");
    const dropped = await f.item("Hangar inspection");
    const coloured = await f.item("Pick a paint colour");
    expect((await page.request.patch(`/api/items/${coloured}`, { data: { cover: { color: "blue" } } })).ok()).toBeTruthy();
    await page.goto(`/p/${f.projectId}?item=${opened}`);
    const dialog = page.getByRole("dialog");
    const row = (name: string) => dialog.locator(".td-attachments-row", { hasText: name });
    // A note first, then two images: the first image is the cover, the note and the second image are not.
    await dialog.locator(".td-attachments-input").setInputFiles([
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Shoot from the north side") },
      { name: "white-helicopter.png", mimeType: "image/png", buffer: white },
      { name: "black-helicopter.png", mimeType: "image/png", buffer: black },
    ]);
    await expect(row("white-helicopter.png").locator(".td-attachments-cover")).toHaveText(/Cover/);
    await expect(row("black-helicopter.png")).toContainText("Added");
    await expect(dialog.locator(".td-attachments-cover")).toHaveCount(1);
    await expect.poll(() => coverOf(opened)).toEqual({ attachmentId: await fileId(opened, "white-helicopter.png") });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.locator('.td-subnav-seg[data-tip="Board"]').click();
    const card = (title: string) => page.locator("[data-drag-id]", { hasText: title });
    await expect(card("Photos for the landing page").locator("img.td-card-cover")).toBeVisible();
    // A file named like an image that isn't one gets no cover; the real image dropped after it does.
    await dropFiles(page, card("Hangar inspection"), [{ name: "not-a-photo.png", type: "image/png", base64: Buffer.from("just text").toString("base64") }]);
    await expect(page.locator(".td-toast")).toContainText("Attached “not-a-photo.png” to “Hangar inspection”");
    await dropFiles(page, card("Hangar inspection"), [{ name: "black-helicopter.png", type: "image/png", base64: black.toString("base64") }]);
    await expect(card("Hangar inspection").locator("img.td-card-cover")).toBeVisible();
    await expect.poll(() => coverOf(dropped)).toEqual({ attachmentId: await fileId(dropped, "black-helicopter.png") });
    // A colour someone chose stays.
    await dropFiles(page, card("Pick a paint colour"), [{ name: "white-helicopter.png", type: "image/png", base64: white.toString("base64") }]);
    await expect(page.locator(".td-toast").filter({ hasText: "Pick a paint colour" })).toBeVisible();
    await expect.poll(async () => (await page.request.get(`/api/items/${coloured}/details`).then((r) => r.json()) as ItemDetails).attachments.length).toBe(1);
    await expect(card("Pick a paint colour").locator(".td-card-cover-color")).toBeVisible();
    expect(await coverOf(coloured)).toEqual({ color: "blue" });

    for (const scope of SCOPES) {
      await useScope(page, scope);
      await page.reload();
      await expectScope(page, scope);
      await expect(card("Photos for the landing page").locator("img.td-card-cover")).toBeVisible();
      await fontsLoaded(page);
      await page.locator(".td-toast").evaluateAll((toasts) => toasts.forEach((t) => t.remove()));
      await page.screenshot({ path: `.tmp/auto-cover/board-${scope}.png` });
    }
  } finally {
    await f.cleanup();
  }
});

// A cover draws its image's preview (a ThumbHash, made with the thumbnail) while the image loads, in the photo's colours
// and at the strip's size, and goes once it has; an image that doesn't load shows the preview itself, never the
// browser's broken-image glyph, and takes the image as soon as it does (DESIGN.md › Attachments).
test("a card cover shows its preview while the image loads, and instead of a broken image", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Cover preview");
  try {
    const itemId = await f.item("Photo from the dealer");
    const sent = await page.request.post(`/api/items/${itemId}/attachments`, { multipart: { files: { name: "white-helicopter.png", mimeType: "image/png", buffer: await readFile("src/server/seed-assets/white-helicopter.png") } } });
    expect(sent.status()).toBe(201);
    const fileId = ((await (await page.request.get(`/api/items/${itemId}/details`)).json()) as ItemDetails).attachments[0]!.id;
    expect((await page.request.patch(`/api/items/${itemId}`, { data: { cover: { attachmentId: fileId } } })).ok()).toBeTruthy();
    // Made in the background just after the upload
    const previewOf = async () => ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ id: string; coverPreview?: { thumbhash: string; width: number; height: number } | null }>).find((it) => it.id === itemId)?.coverPreview ?? null;
    await expect.poll(previewOf).toMatchObject({ width: 412, height: 272 });

    // The thumbnail held back: the card draws the preview meanwhile
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/attachments/*/thumb", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/p/${f.projectId}`);
    await page.locator('.td-subnav-seg[data-tip="Board"]').click();
    const cover = page.locator("[data-drag-id]", { hasText: "Photo from the dealer" }).locator("img.td-card-cover");
    await expect(cover).toHaveAttribute("data-placeholder", "");
    expect(await cover.evaluate((img) => img.style.backgroundImage)).toMatch(/^url\("data:image\/png;base64,/);
    const waiting = await cover.boundingBox();
    release();
    await expect(cover).not.toHaveAttribute("data-placeholder");
    expect(await cover.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0 && !img.style.backgroundImage)).toBe(true);
    expect(await cover.boundingBox()).toEqual(waiting);

    // The thumbnail fails: the preview stands in as the image, then the image takes its place when it loads again
    await page.unrouteAll();
    let failing = true;
    await page.route("**/api/attachments/*/thumb", (route) => (failing ? route.abort("connectionfailed") : route.continue()));
    await page.reload();
    await expect(cover).toHaveAttribute("data-failed", "");
    expect(await cover.evaluate((img: HTMLImageElement) => [img.getAttribute("src")!.slice(0, 22), img.complete && img.naturalWidth > 0])).toEqual(["data:image/png;base64,", true]);
    failing = false;
    await expect(cover).not.toHaveAttribute("data-failed", "", { timeout: 10_000 });
    expect(await cover.evaluate((img) => img.getAttribute("src"))).toContain("/thumb");
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await f.cleanup();
  }
});
