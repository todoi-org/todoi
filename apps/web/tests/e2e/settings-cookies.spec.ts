import { expect, test, type BrowserContext } from "@playwright/test";

import { projectIdOnPage, trackAccounts } from "./helpers";

// Settings › Cookies: a browser's own choice of optional cookies (shared/cookiePrefs.ts). Each test runs in a
// fresh guest workspace, removed afterwards.
trackAccounts(test);

const names = async (context: BrowserContext) => (await context.cookies()).map((c) => c.name).filter((name) => name.startsWith("td-")).sort();

test("turning an optional cookie off removes it and keeps it away; turning it on brings it back", async ({ page, context }) => {
  await page.goto("/");
  await projectIdOnPage(page);
  await expect.poll(() => names(context)).toEqual(["td-device", "td-home"]);

  await page.goto("/settings?s=cookies");
  const home = page.getByRole("switch", { name: "Returning visit cookie" });
  const device = page.getByRole("switch", { name: "Browser id cookie" });
  await expect(home).toHaveAttribute("aria-checked", "true");
  await expect(device).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Needed")).toHaveCount(3);

  await home.click();
  await expect(home).toHaveAttribute("aria-checked", "false");
  expect(await names(context)).toEqual(["td-cookies", "td-device"]);
  await device.click();
  expect(await names(context)).toEqual(["td-cookies"]);
  expect((await context.cookies()).find((c) => c.name === "td-cookies")?.value).toBe("home.device");

  // The choice holds across a reload, with the API answering requests meanwhile: neither side sets them again
  await page.reload();
  await expect(home).toHaveAttribute("aria-checked", "false");
  await expect(device).toHaveAttribute("aria-checked", "false");
  expect((await page.request.get("/api/me")).ok()).toBeTruthy();
  expect(await names(context)).toEqual(["td-cookies"]);
  // The workspace still opens: the session is what todoi needs
  await page.goto("/");
  await projectIdOnPage(page);
  expect(await names(context)).toEqual(["td-cookies"]);

  // Back on: the browser id at once, the returning visit with the next request, and the choice needs no cookie
  await page.goto("/settings?s=cookies");
  await device.click();
  expect(await names(context)).toEqual(["td-cookies", "td-device"]);
  await home.click();
  await expect(home).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await expect.poll(() => names(context)).toEqual(["td-device", "td-home"]);
});
