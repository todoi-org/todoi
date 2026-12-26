import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";

import { checkA11y, freshProject, SCOPES, trackAccounts, useScope } from "./helpers";

trackAccounts(test);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");

for (const scope of SCOPES) test(`avatar upload, propagation, replacement and removal in ${scope}`, async ({ page }) => {
  await useScope(page, scope);
  const signed = await page.request.post("/api/auth/sign-up/email", { data: { name: "Avatar test", email: `avatar-${nanoid()}@example.test`, password: "avatar-test-password" } });
  expect(signed.ok()).toBeTruthy();
  const { user } = await signed.json();
  const groupId = nanoid();
  expect((await page.request.post("/api/groups", { data: { id: groupId, name: "Avatar project", keyPrefix: "AV" } })).status()).toBe(201);
  const f = await freshProject(page, "Avatar", { groupId });
  const item = await f.item("Show my image");
  expect((await page.request.put(`/api/items/${item}/assignees`, { data: { userIds: [user.id] } })).status()).toBe(200);
  expect((await page.request.post(`/api/items/${item}/comments`, { data: { id: nanoid(), body: "Image on comments" } })).status()).toBe(201);
  if (scope === "minimal-light") await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/account?s=profile");
  const file = page.getByLabel("Avatar image file");
  await file.setInputFiles({ name: "profile.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("button", { name: "Change image", exact: true })).toBeEnabled();
  const image = (await (await page.request.get("/api/me")).json()).image as string;
  await expect(page.locator('.td-settings-id img')).toHaveAttribute("src", image);
  await expect(page.locator('.td-nav-avatarbtn img')).toHaveAttribute("src", image);
  await expect.poll(() => page.locator('.td-settings-id img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  const served = await page.request.get(image);
  // An avatar is stored as a small WebP when sharp reads it; this 1-pixel fixture it can't, so it is kept as it came.
  // Either way the browser keeps it and checks each time: an unchanged one is a 304.
  expect(served.headers()["content-type"]).toBe("image/png");
  expect(served.headers()["x-content-type-options"]).toBe("nosniff");
  expect(served.headers()["cache-control"]).toBe("private, no-cache");
  expect((await page.request.get(image, { headers: { "if-none-match": served.headers()["etag"]! } })).status()).toBe(304);
  await checkA11y(page, `${scope} avatar profile`);
  await page.screenshot({ path: `.tmp/avatar/${scope}-profile.png` });
  await page.reload();
  await expect(page.locator('.td-settings-id img')).toHaveAttribute("src", image);
  // The same URL reaches members, row assignees and comments rather than only the settings preview.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/p/${f.projectId}?v=list`);
  await expect(page.locator(`[data-drag-id="${item}"] img`)).toHaveAttribute("src", image);
  await page.locator('button[data-menu="members"]').click();
  await expect(page.getByRole("list", { name: "Members" }).locator("img")).toHaveAttribute("src", image);
  await page.keyboard.press("Escape");
  await page.goto(`/p/${f.projectId}?item=${item}`);
  await expect(page.locator('.td-comment img').first()).toHaveAttribute("src", image);
  await page.goto("/projects");
  const lead = page.getByRole("row", { name: `Open ${f.name}` }).locator(".td-table-lead .td-avatar");
  await expect(lead).toHaveAttribute("src", image);
  await page.goto("/account?s=profile");
  await file.setInputFiles({ name: "replacement.png", mimeType: "image/png", buffer: png });
  await expect.poll(async () => (await (await page.request.get("/api/me")).json()).image).not.toBe(image);
  await expect(page.getByRole("button", { name: "Change image", exact: true })).toBeEnabled();
  expect((await page.request.get(image)).status()).toBe(404);
  await page.getByRole("button", { name: "Remove image", exact: true }).click();
  await expect(page.getByRole("button", { name: "Upload image", exact: true })).toBeEnabled();
  await expect(page.locator('.td-settings-id img')).toHaveCount(0);
  await expect(page.locator('.td-nav-avatarbtn img')).toHaveCount(0);
  expect((await (await page.request.get("/api/me")).json()).image).toBeNull();
  // Without an image, the picked color stands behind the initials there too
  expect((await page.request.patch("/api/me", { data: { avatarColor: "teal" } })).ok()).toBeTruthy();
  await page.goto("/projects");
  await expect(lead).toHaveAttribute("style", /background: var\(--label-teal\)/);
});

test("invalid, oversized and failed image uploads preserve the current avatar", async ({ page }) => {
  expect((await page.request.post("/api/auth/sign-up/email", { data: { name: "Avatar recovery", email: `avatar-${nanoid()}@example.test`, password: "avatar-test-password" } })).ok()).toBeTruthy();
  await page.goto("/account?s=profile");
  const file = page.getByLabel("Avatar image file");
  await file.setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("<svg><script>alert(1)</script></svg>") });
  await expect(page.getByText(/Choose a PNG, JPEG, GIF or WebP image/)).toBeVisible();
  await file.setInputFiles({ name: "large.png", mimeType: "image/png", buffer: Buffer.alloc(2 * 1024 * 1024 + 1) });
  await expect(page.getByText("Choose an image up to 2 MB.")).toBeVisible();
  expect((await page.request.post("/api/me/avatar", { multipart: { file: { name: "large.png", mimeType: "image/png", buffer: Buffer.alloc(2 * 1024 * 1024 + 1) } } })).status()).toBe(413);
  await page.route("**/api/me/avatar", (route) => route.fulfill({ status: 500, json: { error: "Storage unavailable" } }));
  await file.setInputFiles({ name: "retry.png", mimeType: "image/png", buffer: png });
  await expect(page.getByText(/Couldn't save your image.*Storage unavailable/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload image", exact: true })).toBeEnabled();
  await page.unroute("**/api/me/avatar");
  await file.setInputFiles({ name: "retry.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("button", { name: "Change image", exact: true })).toBeEnabled();
});

// The account's first read, still under way when the image is stored, holds no image: its answer must not stand.
test("an image uploaded while the account still loads shows at once", async ({ page }) => {
  const signed = await page.request.post("/api/auth/sign-up/email", { data: { name: "Avatar early", email: `avatar-${nanoid()}@example.test`, password: "avatar-test-password" } });
  expect(signed.ok()).toBeTruthy();
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let uploaded = false;
  const late: Promise<void>[] = [];
  await page.route("**/api/me", async (route) => {
    if (uploaded || route.request().method() !== "GET") return route.continue();
    const before = await route.fetch();
    late.push(held.then(() => route.fulfill({ response: before })).catch(() => {}));
  });
  // Reads the app starts once the image is stored go through
  await page.route("**/api/me/avatar", async (route) => {
    const response = await route.fetch();
    uploaded = true;
    await route.fulfill({ response });
  });
  await page.goto("/account?s=profile");
  const stored = page.waitForResponse((r) => r.url().endsWith("/api/me/avatar") && r.request().method() === "POST");
  await page.getByLabel("Avatar image file").setInputFiles({ name: "profile.png", mimeType: "image/png", buffer: png });
  expect((await stored).ok()).toBeTruthy();
  await page.waitForTimeout(300);
  release();
  expect(late.length).toBeGreaterThan(0);
  await Promise.all(late);
  await page.waitForTimeout(500);
  await expect(page.getByRole("button", { name: "Change image", exact: true })).toBeEnabled();
  await expect(page.locator(".td-settings-id img")).toHaveCount(1);
});
