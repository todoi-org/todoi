import { expect, test, type Page } from "@playwright/test";

import type { Item } from "../../src/client/data/api";
import { GUESTS_FULL, UPLOAD_LIMITS } from "../../src/shared/uploads";
import { expectScope, freshProject, SCOPES, signIn, useScope } from "./helpers";

// Attachment links (DESIGN.md › Attachments): Add opens one panel to paste a link or upload, links are rows beside the
// files, and a file that is too large offers a link instead.
const DRIVE = "https://drive.google.com/file/d/1sampleA7/view";
const linksOf = async (page: Page, projectId: string, id: string) => ((await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Item[]).find((it) => it.id === id)!.syncExtra?.attachments?.map((l) => [l.label, l.url]) ?? [];

test("a link is attached, renamed, removed and brought back, and survives a reload", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Attachment links");
  try {
    const id = await f.item("Inspect the rotor");
    await page.goto(`/p/${f.projectId}?item=${id}`);
    const dialog = page.getByRole("dialog", { name: "Inspect the rotor" });
    const panel = page.getByRole("dialog", { name: "Add an attachment" });
    const aside = dialog.getByRole("button", { name: "Attachment", exact: true });
    await aside.click();
    await expect(panel.getByRole("textbox", { name: "Link" })).toBeFocused();
    await expect(panel).toContainText("Up to 10 MB each");
    await page.keyboard.insertText(DRIVE);
    await expect(panel).toContainText("Google Drive file");
    await panel.getByRole("textbox", { name: "Name" }).fill("Rotor video.mp4");
    await page.keyboard.press("Enter");
    await expect(panel).toHaveCount(0);
    await expect(aside).toBeFocused();
    const link = dialog.getByRole("link", { name: "Rotor video.mp4" });
    await expect(link).toHaveAttribute("href", DRIVE);
    await expect(dialog).toContainText("attached the link “Rotor video.mp4”");

    // The same address again is refused, in the panel
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await page.keyboard.insertText(DRIVE);
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("alert")).toHaveText("This link is already on the Item.");
    // Esc closes the panel, not the Item
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(dialog).toBeVisible();

    await dialog.getByRole("button", { name: "Actions for Rotor video.mp4" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await dialog.getByRole("textbox", { name: "Link name" }).fill("Rotor film");
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("link", { name: "Rotor film" })).toBeVisible();
    await expect.poll(() => linksOf(page, f.projectId, id)).toEqual([["Rotor film", DRIVE]]);

    await dialog.getByRole("button", { name: "Actions for Rotor film" }).click();
    await page.getByRole("menuitem", { name: "Remove link" }).click();
    await expect(dialog.getByRole("link", { name: "Rotor film" })).toHaveCount(0);
    // The last one gone, its section went too: focus is on the way to add another
    await expect(aside).toBeFocused();
    await page.locator(".td-toast", { hasText: "Removed the link “Rotor film”" }).getByRole("button", { name: "Undo" }).click();
    await expect(dialog.getByRole("link", { name: "Rotor film" })).toBeVisible();
    await expect.poll(() => linksOf(page, f.projectId, id)).toEqual([["Rotor film", DRIVE]]);
    await page.reload();
    await expect(dialog.getByRole("link", { name: "Rotor film" })).toBeVisible();
    // Its card counts it
    await page.goto(`/p/${f.projectId}`);
    await expect(page.locator("[data-drag-id]", { hasText: "Inspect the rotor" }).getByTitle("Attachments")).toHaveText("1");
  } finally {
    await f.cleanup();
  }
});

test("a file that is too large offers a link, named after it; uploading is one click in the panel", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Too large");
  try {
    const id = await f.item("Share the video");
    await page.goto(`/p/${f.projectId}?item=${id}`);
    const dialog = page.getByRole("dialog", { name: "Share the video" });
    await dialog.getByRole("button", { name: "Attachment", exact: true }).click();
    const choosing = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload files" }).click();
    await (await choosing).setFiles([
      { name: "Rotor.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(UPLOAD_LIMITS.account.maxFileBytes + 1) },
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") },
    ]);
    const failed = dialog.locator(".td-attachments-row[data-failed]");
    await expect(failed).toContainText("Larger than 10 MB");
    await expect(dialog.locator(".td-attachments-row", { hasText: "notes.txt" })).toContainText("Added");
    await failed.getByRole("button", { name: "Attach a link to Rotor.mp4" }).click();
    const panel = page.getByRole("dialog", { name: "Attach a link" });
    await expect(panel.getByRole("textbox", { name: "Name" })).toHaveValue("Rotor.mp4");
    // The toast that said why would cover the panel on a phone
    await expect(page.locator(".td-toast", { hasText: "Couldn't attach" })).toHaveCount(0);
    await expect(panel.getByRole("textbox", { name: "Link" })).toBeFocused();
    await page.keyboard.insertText(DRIVE);
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("link", { name: "Rotor.mp4" })).toHaveAttribute("href", DRIVE);
    await expect(failed).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Add", exact: true })).toBeFocused();
  } finally {
    await f.cleanup();
  }
});

test("a file refused because the guests' share of the room is used up says so and offers a link", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Guests full");
  try {
    const id = await f.item("Share the plan");
    await page.route(`**/api/items/${id}/attachments`, (route) => (route.request().method() === "POST" ? route.fulfill({ status: 403, json: { error: GUESTS_FULL.guest } }) : route.fallback()));
    await page.goto(`/p/${f.projectId}?item=${id}`);
    const dialog = page.getByRole("dialog", { name: "Share the plan" });
    await dialog.locator(".td-attachments-input").setInputFiles({ name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("plan") });
    await expect(dialog.locator(".td-attachments-row[data-failed]")).toContainText("Uploads without an account are paused right now");
    await dialog.getByRole("button", { name: "Attach a link to plan.txt" }).click();
    await page.keyboard.insertText(DRIVE);
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("link", { name: "plan.txt" })).toBeVisible();
  } finally {
    await f.cleanup();
  }
});

test("a too-large file that was the only attachment gives way to its link, and focus stays on Add", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Only large");
  try {
    const id = await f.item("One large file");
    await page.goto(`/p/${f.projectId}?item=${id}`);
    const dialog = page.getByRole("dialog", { name: "One large file" });
    await dialog.locator(".td-attachments-input").setInputFiles({ name: "Rotor.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(UPLOAD_LIMITS.account.maxFileBytes + 1) });
    // Add, too, takes the toast away that would cover the panel on a phone
    await expect(page.locator(".td-toast", { hasText: "Couldn't attach" })).toBeVisible();
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator(".td-toast", { hasText: "Couldn't attach" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Attach a link to Rotor.mp4" }).click();
    await page.keyboard.insertText(DRIVE);
    await page.keyboard.press("Enter");
    await expect(page.locator(".td-toast")).toContainText("Attached the link “Rotor.mp4”");
    await expect(dialog.getByRole("link", { name: "Rotor.mp4" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Add", exact: true })).toBeFocused();
  } finally {
    await f.cleanup();
  }
});

test("of two links to one address, only the one acted on is renamed, removed and brought back", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Twice");
  try {
    const id = await f.item("Linked twice");
    const twice = [["Draft", DRIVE], ["Final", DRIVE], ["Notes", "https://example.com/notes"]];
    expect((await page.request.patch(`/api/items/${id}`, { data: { links: twice.map(([label, url]) => ({ label, url })) } })).ok()).toBeTruthy();
    await page.goto(`/p/${f.projectId}?item=${id}`);
    const dialog = page.getByRole("dialog", { name: "Linked twice" });
    await dialog.getByRole("button", { name: "Actions for Draft" }).click();
    await page.getByRole("menuitem", { name: "Remove link" }).click();
    await expect.poll(() => linksOf(page, f.projectId, id)).toEqual(twice.slice(1));
    // The next row's actions have the focus
    await expect(dialog.getByRole("button", { name: "Actions for Final" })).toBeFocused();
    await page.locator(".td-toast").getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => linksOf(page, f.projectId, id)).toEqual(twice);
    await dialog.getByRole("button", { name: "Actions for Final" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await dialog.getByRole("textbox", { name: "Link name" }).fill("Signed");
    await page.keyboard.press("Enter");
    await expect.poll(() => linksOf(page, f.projectId, id)).toEqual([twice[0], ["Signed", DRIVE], twice[2]]);
  } finally {
    await f.cleanup();
  }
});

for (const scope of SCOPES) {
  test(`links, the panel and the offer look right in ${scope}, on a desktop and a phone`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const f = await freshProject(page, `Links ${scope}`);
    try {
      const id = await f.item("Prepare the inspection");
      const links = [["Rotor inspection video.mp4", DRIVE], ["Parts budget 2027.xlsx", "https://1drv.ms/x/s!sampleB2"], ["", "https://www.dropbox.com/scl/fi/sample/Cabin-drawings.pdf?rlkey=s"], ["Flight test photos from the second and the third day at the airfield", "https://cloud.example.com/s/sampleC9"]].map(([label, url]) => ({ label, url }));
      expect((await page.request.patch(`/api/items/${id}`, { data: { links } })).ok()).toBeTruthy();
      for (const [size, width, height] of [["desktop", 1280, 900], ["phone", 390, 844]] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(`/p/${f.projectId}?item=${id}`);
        const dialog = page.getByRole("dialog", { name: "Prepare the inspection" });
        await expect(dialog.getByRole("link", { name: "Cabin-drawings.pdf" })).toBeVisible();
        await expectScope(page, scope);
        await dialog.locator(".td-attachments-input").setInputFiles({ name: "Hangar walk-through.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(UPLOAD_LIMITS.account.maxFileBytes + 1) });
        const failed = dialog.locator(".td-attachments-row[data-failed]");
        await expect(failed).toBeVisible();
        const section = dialog.locator(".td-item-section", { hasText: "Attachments" });
        await section.scrollIntoViewIfNeeded();
        // Every row stays inside the section, and nothing of the too-large row is cut off
        for (const row of await section.locator(".td-attachments-row").all()) expect(await row.evaluate((el) => Math.max(...[...el.querySelectorAll("*")].map((x) => x.getBoundingClientRect().right)) - el.getBoundingClientRect().right)).toBeLessThanOrEqual(0.5);
        expect(await failed.locator(".td-attachments-error span").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        await page.screenshot({ path: `.tmp/shots/links-${scope}-${size}.png` });
        await dialog.getByRole("button", { name: "Add", exact: true }).click();
        await page.keyboard.insertText("https://docs.google.com/spreadsheets/d/1sampleS3/edit");
        const panel = page.getByRole("dialog", { name: "Add an attachment" });
        await expect(panel).toContainText("Google Sheets file");
        await panel.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
        await page.screenshot({ path: `.tmp/shots/links-panel-${scope}-${size}.png` });
      }
    } finally {
      await f.cleanup();
    }
  });
}
