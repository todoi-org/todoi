import { expect, test } from "@playwright/test";
import sharp from "sharp";

import { parseFocus } from "../../src/shared/focus";
import { expectScope, freshProject, SCOPES, signIn, useScope } from "./helpers";

// A card's cover is a strip a fraction of its image's height. The server finds where the image's subject is when it
// makes the thumbnail (shared/focus.ts, services/thumbnails.ts) and the card places the strip over it, whatever the
// theme's strip height, instead of over the image's middle or its top (DESIGN.md › PreviewImage).
test("a card's cover strip shows its image's subject", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Cover focus");
  // A helicopter of sorts: a red block low under a grey sky. A strip across the middle, or along the top, misses it.
  const [W, H, block] = [600, 620, { left: 180, top: 430, width: 360, height: 120 }];
  const image = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 128, g: 130, b: 136 } } })
    .composite([{ input: { create: { width: block.width, height: block.height, channels: 3, background: { r: 214, g: 40, b: 30 } } }, left: block.left, top: block.top }])
    .png()
    .toBuffer();
  try {
    const itemId = await f.item("Chopper under a grey sky");
    expect((await page.request.post(`/api/items/${itemId}/attachments`, { multipart: { files: { name: "chopper.png", mimeType: "image/png", buffer: image } } })).status()).toBe(201);
    const fileId = ((await (await page.request.get(`/api/items/${itemId}/details`)).json()) as { attachments: Array<{ id: string }> }).attachments[0]!.id;
    expect((await page.request.patch(`/api/items/${itemId}`, { data: { cover: { attachmentId: fileId } } })).ok()).toBeTruthy();
    // Found in the background just after the upload, and sent with the Item
    const focusOf = async () => parseFocus(((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ id: string; coverPreview?: { focus?: string | null } | null }>).find((it) => it.id === itemId)?.coverPreview?.focus);
    await expect.poll(focusOf).not.toBeNull();
    const focus = (await focusOf())!;
    // The block's middle is at 60%, 79%
    expect(Math.abs(focus.x - 60)).toBeLessThan(10);
    expect(Math.abs(focus.y - 79)).toBeLessThan(10);

    // Minimal's strip is taller and its covers sat at the image's top; the others sat at its middle
    for (const scope of [SCOPES.find((s) => s.startsWith("minimal-"))!, SCOPES.find((s) => !s.startsWith("minimal-"))!]) {
      await useScope(page, scope);
      await page.goto(`/p/${f.projectId}`);
      await expectScope(page, scope);
      await page.locator('.td-subnav-seg[data-tip="Board"]').click();
      const cover = page.locator("[data-drag-id]", { hasText: "Chopper under a grey sky" }).locator("img.td-card-cover");
      await expect(cover).not.toHaveAttribute("data-placeholder");
      await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
      const { data, info } = await sharp(await cover.screenshot()).raw().toBuffer({ resolveWithObject: true });
      let red = 0, sumY = 0;
      for (let y = 0; y < info.height; y++)
        for (let x = 0; x < info.width; x++) {
          const at = (y * info.width + x) * info.channels;
          if (data[at]! > 170 && data[at + 1]! < 90 && data[at + 2]! < 90) {
            red++;
            sumY += y + 0.5;
          }
        }
      // The whole block is in the strip (the image fills the strip's width), about its middle
      const shown = info.width / W;
      expect(red, scope).toBeGreaterThan(block.width * block.height * shown * shown * 0.85);
      expect(Math.abs(sumY / red / info.height - 0.5), scope).toBeLessThan(0.15);
    }
  } finally {
    await f.cleanup();
  }
});

// While its image loads a cover draws the image's ThumbHash (PreviewImage). The placeholder is the element's background
// and the image its content, placed by two different properties: they have to agree, or the picture jumps when it
// arrives. Over the subject when the image has a focus; where the theme puts an image without one (Minimal: its top
// left), which a transparent image never has.
test("a cover's placeholder sits where its image will land", async ({ page }) => {
  await signIn(page);
  const f = await freshProject(page, "Cover placeholder");
  const subject = await sharp({ create: { width: 600, height: 620, channels: 3, background: { r: 128, g: 130, b: 136 } } })
    .composite([{ input: { create: { width: 360, height: 120, channels: 3, background: { r: 214, g: 40, b: 30 } } }, left: 180, top: 430 }])
    .png()
    .toBuffer();
  const logo = await sharp({ create: { width: 640, height: 360, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: { create: { width: 300, height: 90, channels: 4, background: { r: 29, g: 53, b: 87, alpha: 1 } } }, left: 260, top: 205 }])
    .png()
    .toBuffer();
  try {
    for (const [title, name, bytes] of [["Chopper under a grey sky", "chopper.png", subject], ["The dealer's logo", "logo.png", logo]] as const) {
      const itemId = await f.item(title);
      expect((await page.request.post(`/api/items/${itemId}/attachments`, { multipart: { files: { name, mimeType: "image/png", buffer: bytes } } })).status()).toBe(201);
      const fileId = ((await (await page.request.get(`/api/items/${itemId}/details`)).json()) as { attachments: Array<{ id: string }> }).attachments[0]!.id;
      expect((await page.request.patch(`/api/items/${itemId}`, { data: { cover: { attachmentId: fileId } } })).ok()).toBeTruthy();
    }
    const previews = async () => ((await (await page.request.get(`/api/items?projectId=${f.projectId}`)).json()) as Array<{ coverPreview?: { focus?: string | null } | null }>).map((it) => it.coverPreview?.focus ?? null);
    await expect.poll(previews).not.toContain(null);

    // The images never arrive: the placeholders stay
    await page.route("**/api/attachments/*/thumb", () => undefined);
    for (const scope of [SCOPES.find((s) => s.startsWith("minimal-"))!, SCOPES.find((s) => !s.startsWith("minimal-"))!]) {
      await useScope(page, scope);
      await page.goto(`/p/${f.projectId}`);
      await expectScope(page, scope);
      await page.locator('.td-subnav-seg[data-tip="Board"]').click();
      const placed = async (title: string) => {
        const cover = page.locator("[data-drag-id]", { hasText: title }).locator("img.td-card-cover");
        await expect(cover).toHaveAttribute("data-placeholder", "");
        return cover.evaluate((img) => {
          const style = getComputedStyle(img);
          return { image: style.objectPosition, placeholder: style.backgroundPosition };
        });
      };
      const photo = await placed("Chopper under a grey sky");
      expect(photo.placeholder, scope).toBe(photo.image);
      expect(photo.image, scope).toContain("clamp(");
      const transparent = await placed("The dealer's logo");
      expect(transparent.placeholder, scope).toBe(transparent.image);
      expect(transparent.image, scope).toBe(scope.startsWith("minimal-") ? "0% 0%" : "50% 50%");
    }
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await f.cleanup();
  }
});
