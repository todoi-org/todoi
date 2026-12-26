// Comments on an Item: the keys and the focus around writing, editing, deleting and reacting, and two people
// commenting on one Item.
import { expect, test as base, type Browser, type BrowserContext, type Page, type Route } from "@playwright/test";
import { nanoid } from "nanoid";

import type { ItemDetails } from "../../src/client/data/api";
import { freshProject, signIn, trackAccounts } from "./helpers";
import { apiOffline } from "./sync-helpers";

type Fixture = { projectId: string; itemId: string; commentId: string; cleanup: () => Promise<void> };
const test = base.extend<{ fixture: Fixture }>({
  fixture: async ({ page }, use) => {
    await signIn(page);
    const project = await freshProject(page, "Comments");
    const itemId = await project.item("Plan the demo flight");
    const commentId = nanoid();
    try {
      expect((await page.request.post(`/api/items/${itemId}/comments`, { data: { id: commentId, body: "The briefing starts at nine." } })).status()).toBe(201);
      await use({ projectId: project.projectId, itemId, commentId, cleanup: project.cleanup });
    } finally {
      await project.cleanup();
    }
  },
});

const accounts = trackAccounts(test);

const comments = async (page: Page, id: string) => ((await (await page.request.get(`/api/items/${id}/details`)).json()) as ItemDetails).comments.map((comment) => comment.body);
const open = async (page: Page, f: Fixture) => {
  await page.goto(`/p/${f.projectId}?v=list&item=${f.itemId}`);
  await expect(page.getByRole("textbox", { name: "Comment", exact: true })).toBeVisible();
};

test("ctrl+↵ in a Comment's edit field saves the edit before the Item closes", async ({ page, fixture: f }) => {
  await open(page, f);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  const field = dialog.getByRole("textbox", { name: "Edit Comment" });
  await field.fill("The briefing starts at ten, not nine.");
  await field.press("ControlOrMeta+Enter");
  await expect(dialog).toBeHidden();
  await expect.poll(() => comments(page, f.itemId)).toEqual(["The briefing starts at ten, not nine."]);
});

test("ctrl+↵ keeps the Item open with the text when the edit can't be saved", async ({ page, fixture: f }) => {
  await open(page, f);
  const dialog = page.getByRole("dialog");
  await page.route(/\/api\/comments\/[^/]+$/, (route) => (route.request().method() === "PATCH" ? route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: "The Comment couldn't be accepted" }) }) : route.continue()));
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  const field = dialog.getByRole("textbox", { name: "Edit Comment" });
  await field.fill("An edit the server refuses");
  await field.press("ControlOrMeta+Enter");
  await expect(dialog.getByRole("alert")).toContainText("Couldn't save");
  await expect(field).toHaveValue("An edit the server refuses");
  expect(await comments(page, f.itemId)).toEqual(["The briefing starts at nine."]);
});

test("Send by its button leaves the focus in the Comment field", async ({ page, fixture: f }) => {
  await open(page, f);
  const dialog = page.getByRole("dialog");
  const field = dialog.getByRole("textbox", { name: "Comment", exact: true });
  await field.fill("Sent with the button");
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Send" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  // The next Comment can be typed at once.
  await page.keyboard.type("And the next one");
  await expect(field).toHaveValue("And the next one");
});

test("the two-step Delete keeps the focus: asking moves it to Cancel, Cancel hands it back", async ({ page, fixture: f }) => {
  await open(page, f);
  const row = page.getByRole("dialog").locator(".td-comment", { hasText: "The briefing starts at nine." });
  await row.getByRole("button", { name: "Delete" }).focus();
  await page.keyboard.press("Enter");
  await expect(row.getByText("Delete this Comment?")).toBeVisible();
  await expect(row.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row.getByText("Delete this Comment?")).toBeHidden();
  await expect(row.getByRole("button", { name: "Delete" })).toBeFocused();
  // Confirming from the keyboard: back to the question, one step to Delete.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await expect(row.getByRole("button", { name: "Delete" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => comments(page, f.itemId)).toEqual([]);
});

test("the reaction picker hands the focus back to Add reaction, after a pick and after Escape", async ({ page, fixture: f }) => {
  await open(page, f);
  const dialog = page.getByRole("dialog", { name: "Plan the demo flight" });
  const add = dialog.getByRole("button", { name: "Add reaction" });
  await add.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "React 👍" }).press("Enter");
  await expect(dialog.getByRole("button", { name: /^👍 1/ })).toBeVisible();
  await expect(add).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "React 👍" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "React 👍" })).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(add).toBeFocused();
});

test("↵ that confirms an input method's candidate doesn't send the Comment", async ({ page, fixture: f }) => {
  await open(page, f);
  const field = page.getByRole("dialog").getByRole("textbox", { name: "Comment", exact: true });
  await field.fill("にほんご");
  // What a browser sends for the ↵ that accepts a candidate: a keydown still inside the composition.
  await field.evaluate((el) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 229, isComposing: true, bubbles: true, cancelable: true })));
  await page.waitForTimeout(500);
  await expect(field).toHaveValue("にほんご");
  expect(await comments(page, f.itemId)).toEqual(["The briefing starts at nine."]);
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await expect.poll(async () => (await comments(page, f.itemId)).sort()).toEqual(["The briefing starts at nine.", "にほんご"].sort());
});

/** A teammate with edit rights on the Project, in a browser of their own, with the Item open */
async function teammate(browser: Browser, page: Page, f: Fixture) {
  const context = await browser.newContext();
  accounts.watch(context);
  const mate = await context.newPage();
  const signedUp = await mate.request.post("/api/auth/sign-up/email", { data: { name: "Tessa Teammate", email: `teammate-${nanoid()}@example.test`, password: "comments-teammate-password" } });
  expect(signedUp.ok()).toBeTruthy();
  const { user } = (await signedUp.json()) as { user: { id: string } };
  accounts.own(user.id);
  expect((await page.request.put(`/api/projects/${f.projectId}/members/${user.id}`, { data: { role: "editor" } })).status()).toBe(200);
  await open(mate, f);
  return { context, mate };
}

/** Holds each new Comment a browser sends until `release`, so two people's go out knowing the same Item */
async function holdComments(context: BrowserContext) {
  const held: Route[] = [];
  let holding = true;
  let seen!: () => void;
  const first = new Promise<void>((resolve) => (seen = resolve));
  await context.route(/\/api\/items\/[^/]+\/comments$/, (route) => {
    if (!holding || route.request().method() !== "POST") return route.continue();
    held.push(route);
    seen();
  });
  return { first, release: async () => { holding = false; await Promise.all(held.map((route) => route.continue())); } };
}

const field = (page: Page) => page.getByRole("dialog").getByRole("textbox", { name: "Comment", exact: true });
/** Nothing kept back for review: no refusal under the field, none in the header */
async function expectNothingRefused(page: Page) {
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
  await expect(page.getByText(/needs review|couldn't be saved/)).toHaveCount(0);
}

// one of the two was refused ("Someone else changed this content"), shown in the feed all the same, and that
// person's next Comments on the Item weren't sent at all.
test("two people's Comments sent at the same moment both land, and so does each one's next", async ({ page, browser, fixture: f }) => {
  await open(page, f);
  const { context, mate } = await teammate(browser, page, f);
  try {
    const mine = await holdComments(page.context()), theirs = await holdComments(context);
    await field(page).fill("From the owner, at the same moment");
    await field(mate).fill("From the teammate, at the same moment");
    await Promise.all([field(page).press("Enter"), field(mate).press("Enter")]);
    await Promise.all([mine.first, theirs.first]);
    await Promise.all([mine.release(), theirs.release()]);
    const both = ["From the owner, at the same moment", "From the teammate, at the same moment", "The briefing starts at nine."];
    await expect.poll(async () => (await comments(page, f.itemId)).sort()).toEqual(both);
    for (const who of [page, mate]) {
      for (const text of both) await expect(who.getByRole("dialog").getByText(text, { exact: true })).toHaveCount(1);
      await expect(field(who)).toHaveValue("");
      await expectNothingRefused(who);
    }
    // The next Comment of each goes out too, one after the other this time.
    await field(mate).fill("The teammate's next");
    await field(mate).press("Enter");
    await field(page).fill("The owner's next");
    await field(page).press("Enter");
    await expect.poll(async () => (await comments(page, f.itemId)).sort()).toEqual([...both, "The owner's next", "The teammate's next"].sort());
    for (const who of [page, mate]) await expectNothingRefused(who);
  } finally {
    await context.close();
    await f.cleanup();
  }
});

test("a Comment written offline lands when a teammate commented meanwhile, and shows once", async ({ page, browser, fixture: f }) => {
  await open(page, f);
  const { context, mate } = await teammate(browser, page, f);
  try {
    const online = await apiOffline(page.context());
    await field(page).fill("Written offline");
    await field(page).press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator(".td-comment").getByText("Written offline", { exact: true })).toHaveCount(1);
    expect((await mate.request.post(`/api/items/${f.itemId}/comments`, { data: { id: nanoid(), body: "The teammate's, meanwhile" } })).status()).toBe(201);
    expect(await comments(mate, f.itemId)).not.toContain("Written offline");
    await online();
    await expect.poll(async () => (await comments(mate, f.itemId)).sort()).toEqual(["The briefing starts at nine.", "The teammate's, meanwhile", "Written offline"]);
    await expect(dialog.getByText("The teammate's, meanwhile", { exact: true })).toHaveCount(1);
    await expect(dialog.locator(".td-comment").getByText("Written offline", { exact: true })).toHaveCount(1);
    await expect(field(page)).toHaveValue("");
    await expectNothingRefused(page);
    // The teammate's open Item gets it through the change feed.
    await expect(mate.getByRole("dialog").getByText("Written offline", { exact: true })).toHaveCount(1);
    await field(page).fill("And the next one");
    await field(page).press("Enter");
    await expect.poll(async () => await comments(mate, f.itemId)).toContain("And the next one");
    await expectNothingRefused(page);
  } finally {
    await context.close();
    await f.cleanup();
  }
});
