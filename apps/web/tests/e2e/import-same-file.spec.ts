// One file, imported by two accounts. The file carries a Project uuid and an id for every List and Item.
// Each account gets a Project of its own from it: the same Lists and Items, under its own address, and nothing one
// of them does shows up for the other.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { TODOI_FILE_FORMATS } from "../../src/shared/projectDoc/comingSoon";
import { pinAppearance, projectIdOnPage, trackAccounts } from "./helpers";

const accounts = trackAccounts(test);

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const FILE = JSON.stringify({
  format: "todoi.project",
  version: 1,
  scope: "project",
  title: "Shared plan",
  uuid: UUID,
  lists: [
    { id: "w7q2e1b", name: "To-do", items: [{ id: "a1b2c3d", title: "Write the announcement", priority: "high", subitems: [{ id: "s9x8y7z", title: "Pick a hero image" }] }] },
    { id: "k3m4n5p", name: "Done", items: [{ id: "d4e5f6g", title: "Book the venue", done: true }] },
  ],
});

/** A new account in a browser of its own, with the file imported through the Import screen. */
async function importAs(browser: Browser, name: string): Promise<{ page: Page; projectId: string; slug: string; close: () => Promise<void> }> {
  const context = await browser.newContext();
  accounts.watch(context);
  const page = await context.newPage();
  await pinAppearance(page);
  expect((await page.request.post("/api/auth/sign-up/email", { data: { name, email: `same-file-${nanoid(8).toLowerCase()}@example.test`, password: "same-file-test-password" } })).ok()).toBeTruthy();
  // An account made through the API has no Project group yet; Import creates the Project in one.
  expect((await page.request.post("/api/groups", { data: { id: nanoid(), name: `${name.split(" ")[0]}'s work`, keyPrefix: "SF" } })).status()).toBe(201);
  await page.goto("/import");
  await page.getByRole("button", { name: "Todoi file" }).click();
  await page.locator("input[type=file]").setInputFiles({ name: "shared-plan.json", mimeType: "application/json", buffer: Buffer.from(FILE) });
  await expect(page.getByRole("textbox", { name: "Project name" })).toHaveValue("Shared plan");
  await expect(page.locator(".td-import-list li")).toHaveText(["To-do · 1 item · linked to To-do", "Done · 1 item · linked to Done"]);
  await page.getByRole("button", { name: "Create Project" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Imported" })).toHaveText(/Imported “Shared plan”: 2 lists, 2 items, 1 subitem/);
  const projectId = await projectIdOnPage(page);
  return { page, projectId, slug: new URL(page.url()).pathname.slice(1), close: () => context.close() };
}

const fileOf = async (page: Page, projectId: string) =>
  ((await (await page.request.get(`/api/projects/${projectId}/document`)).json()) as { doc: { uuid: string; lists: Array<{ id: string; items: Array<{ id: string; title: string; subitems: Array<{ id: string }> }> }> } }).doc;

test("two accounts import the same file and each gets a Project of its own", async ({ browser }) => {
  test.skip(!TODOI_FILE_FORMATS.includes("json"), "JSON is disabled");
  const ann = await importAs(browser, "Ann Archer");
  const ben = await importAs(browser, "Ben Baker");

  // Two Projects, two addresses, neither the file's uuid; both hold the file's Lists and Items under the file's ids.
  expect(new Set([ann.projectId, ben.projectId, UUID]).size).toBe(3);
  expect(ann.slug).not.toBe(ben.slug);
  for (const who of [ann, ben]) {
    await expect(who.page.getByText("Write the announcement")).toBeVisible();
    const doc = await fileOf(who.page, who.projectId);
    expect(doc.uuid).toBe(who.projectId);
    expect(doc.lists.map((l) => l.id)).toEqual(["w7q2e1b", "k3m4n5p"]);
    expect(doc.lists.flatMap((l) => l.items.flatMap((i) => [i.id, ...i.subitems.map((s) => s.id)]))).toEqual(["a1b2c3d", "s9x8y7z", "d4e5f6g"]);
  }

  // Ben can't open Ann's Project: not by its address, not through the API.
  expect((await ben.page.request.get(`/api/projects/${ann.projectId}`)).status()).toBeGreaterThanOrEqual(403);
  expect((await ben.page.request.get(`/api/items?projectId=${ann.projectId}`)).status()).toBeGreaterThanOrEqual(403);
  const mine = (await (await ann.page.request.get(`/api/items?projectId=${ann.projectId}`)).json()) as Array<{ id: string; title: string }>;
  const announcement = mine.find((i) => i.title === "Write the announcement")!;
  expect((await ben.page.request.patch(`/api/items/${announcement.id}`, { data: { title: "Taken over" } })).status()).toBeGreaterThanOrEqual(403);

  // Ann renames her Item on screen; Ben's copy keeps the file's title.
  await ann.page.getByText("Write the announcement").click();
  const overlay = ann.page.getByRole("dialog", { name: "Write the announcement" });
  await overlay.getByRole("heading", { name: "Write the announcement" }).click();
  const title = overlay.getByRole("textbox", { name: "Item title" });
  await title.fill("Write Ann's announcement");
  await title.press("Enter");
  await expect.poll(async () => (await fileOf(ann.page, ann.projectId)).lists[0]!.items[0]!.title).toBe("Write Ann's announcement");
  await ann.page.keyboard.press("Escape");
  await ben.page.reload();
  await expect(ben.page.getByText("Write the announcement")).toBeVisible();
  await expect(ben.page.getByText("Write Ann's announcement")).toHaveCount(0);
  expect((await fileOf(ben.page, ben.projectId)).lists[0]!.items[0]!.title).toBe("Write the announcement");

  await ann.page.screenshot({ path: ".tmp/shots/import-same-file-ann.png" });
  await ben.page.screenshot({ path: ".tmp/shots/import-same-file-ben.png" });

  // Ben at Ann's address sees no Project of hers.
  await ben.page.goto(`/${ann.slug}`);
  await expect(ben.page.getByText("You can't open this Project")).toBeVisible();
  await expect(ben.page.getByText("Write Ann's announcement")).toHaveCount(0);
  await expect(ben.page.getByRole("button", { name: "Rename Project: Shared plan" })).toHaveCount(0);
  await ben.page.screenshot({ path: ".tmp/shots/import-same-file-ben-at-anns-address.png" });

  await ann.close();
  await ben.close();
});
