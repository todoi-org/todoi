// Who made an Item, in the browser (ADR 0013): the examples of tests/fixtures/credits go in through Import,
// show in the Item's window, and come out of Export as they were; correcting the person keeps the agent, its AI and
// whoever answers for it; and where a file says two things, Import shows both and waits for a choice.
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { fromEmbridge } from "../../src/shared/projectDoc/embridge";
import { checkA11y, expectScope, fontsLoaded, keyOf, projectBar, projectIdOnPage, signIn, useScope, type Scope } from "./helpers";

const fixture = (name: string) => readFile(new URL(`../fixtures/credits/${name}`, import.meta.url), "utf8");
const LOOKS: Scope[] = ["rounded-light", "minimal-dark"];

interface FileItem {
  id: string;
  title: string;
  fields?: Record<string, string>;
  creator?: Record<string, unknown>;
}
/** The credit of each Item in a JSON file */
const credits = (text: string) => (JSON.parse(text) as { lists: Array<{ items: FileItem[] }> }).lists.flatMap((l) => l.items.map(({ id, title, fields, creator }) => ({ id, title, fields, creator })));
const bylines = (text: string) => fromEmbridge(text).doc.lists.flatMap((l) => l.items.map((it) => [it.title, it.fields.author, it.fields["author-agent"]]));

async function review(page: Page, source: "Todoi file" | "Markdown", text: string): Promise<Locator> {
  await page.goto("/import");
  await page.getByRole("radio", { name: source }).or(page.getByRole("button", { name: source, exact: true })).first().click();
  await page.getByRole("textbox", { name: `${source} contents` }).fill(text);
  await page.getByRole("button", { name: "Review import" }).click();
  await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeFocused();
  return page.locator(".td-import-body");
}
async function create(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create Project" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Imported" })).toBeVisible();
  return projectIdOnPage(page);
}
const remove = async (page: Page, projectId: string | null) => void (projectId && (await page.request.delete(`/api/archive/projects/${projectId}`)));
async function exported(page: Page, format: "Markdown" | "JSON", what: "Project" | "view" = "Project"): Promise<string> {
  await projectBar(page).getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("menuitem", { name: `Export ${what}…` }).click();
  const saved = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: format, exact: false }).click();
  return readFile((await (await saved).path())!, "utf8");
}
const itemsOf = async (page: Page, projectId: string) => (await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Array<{ id: string; title: string; creator: Record<string, unknown> | null; syncExtra: { fields?: Record<string, string> } | null }>;
/** The Item's window and its "added" row, which says who made it */
async function creation(page: Page, projectId: string, title: string) {
  const it = (await itemsOf(page, projectId)).find((x) => x.title === title)!;
  await page.goto(`/p/${projectId}?item=${await keyOf(page, it.id)}&v=list`);
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return { id: it.id, dialog, row: dialog.locator(".td-activity-creation") };
}

test("the seven examples go in, show who made each, and come out the same in both formats", async ({ page }) => {
  await signIn(page);
  let projectId: string | null = null;
  try {
    const source = await fixture("examples.json");
    const body = await review(page, "Todoi file", source);
    // Who made an Item is shown by Todoi now, so it isn't among what is only kept for export.
    await expect(body.getByText("Fields Todoi doesn't show yet")).toHaveCount(0);
    await expect(body.locator(".td-import-table")).toContainText("creator · fields.author");
    projectId = await create(page);

    expect(credits(await exported(page, "JSON"))).toEqual(credits(source));
    expect(bylines(await exported(page, "Markdown"))).toEqual(bylines(await fixture("examples.md")));
    // A view says the same, and so does one Item from its own window (below).
    expect(credits(await exported(page, "JSON", "view"))).toEqual(credits(source));
    expect(bylines(await exported(page, "Markdown", "view"))).toEqual(bylines(await fixture("examples.md")));

    // Robin made it, with Scout, on Claude Opus 5.6; Martin answers for Scout and made nothing.
    const billing = await creation(page, projectId, "Investigate the billing issue");
    await expect(billing.row).toContainText(/Robin.* with .*Scout \(Claude Opus 5\.6\), for martin/);
    await expect(billing.dialog.getByRole("button", { name: /Assignees/ }).first()).not.toContainText("Scout");
    await billing.row.scrollIntoViewIfNeeded();
    await page.screenshot({ path: ".tmp/shots/credits-billing.png" });
    const saved = page.waitForEvent("download");
    await page.getByRole("button", { name: "Item options" }).click();
    await page.getByRole("menuitem", { name: "Export…" }).click();
    await page.getByRole("menuitem", { name: "JSON", exact: false }).click();
    expect(credits(await readFile((await (await saved).path())!, "utf8"))).toEqual(credits(source).filter((it) => it.id === "billing"));
    const chain = await creation(page, projectId, "Review the infrastructure");
    await expect(chain.row).toContainText(/Scout \(Claude Opus 5\.6\), for .*Hermes.*, for martin/);
    const night = await creation(page, projectId, "Check the nightly backup");
    await expect(night.row).toContainText(/^.*Scout \(Claude Opus 5\.6\), for .*Robin/i);
  } finally {
    await remove(page, projectId);
  }
});

test("correcting the person keeps the agent, its AI and who answers for it", async ({ page }) => {
  await signIn(page);
  let projectId: string | null = null;
  try {
    await review(page, "Todoi file", await fixture("examples.json"));
    projectId = await create(page);
    const { id, row } = await creation(page, projectId, "Investigate the billing issue");
    const me = ((await (await page.request.get("/api/me")).json()) as { name: string }).name;
    const saved = () => itemsOf(page, projectId!).then((all) => all.find((it) => it.id === id)!);
    const before = (await saved()).creator!;
    const change = row.getByRole("button", { name: "Change who created this Item" });
    const panel = page.getByRole("dialog", { name: "Created by" });
    // Unticked by mistake and ticked again before it closes: nothing changed, so nothing is saved.
    await change.click();
    await panel.getByRole("checkbox", { name: "Scout" }).click();
    await expect(panel.getByRole("checkbox", { name: "Scout" })).not.toBeChecked();
    await panel.getByRole("checkbox", { name: "Scout" }).click();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(row).not.toContainText("edited");
    expect((await saved()).creator).toEqual(before);
    // Off, then on again: the agent alone, then beside the person. What is known of Scout stays with Scout both times.
    await change.click();
    await panel.getByRole("checkbox", { checked: true }).first().click();
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await saved()).syncExtra?.fields).toEqual({ author: "agent Scout using Claude Opus 5.6 for @martin" });
    await expect(row).toContainText(/^.*Scout \(Claude Opus 5\.6\), for martin/);
    await change.click();
    await panel.getByRole("checkbox", { name: me }).click();
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await saved()).syncExtra?.fields).toMatchObject({ author: expect.stringMatching(/ with Claude Opus 5\.6$/), "author-agent": "Scout for @martin" });
    expect((await saved()).creator).toMatchObject({ agent: "Scout", model: before.model, for: before.for, ai: before.ai });
    await expect(row).toContainText(/with .*Scout \(Claude Opus 5\.6\), for martin/);
    await expect(row).toContainText("edited");
  } finally {
    await remove(page, projectId);
  }
});

for (const scope of LOOKS)
  test(`a file that names two creators is asked about before anything is made, in ${scope}`, async ({ page }) => {
    await signIn(page);
    await useScope(page, scope);
    let projectId: string | null = null;
    try {
      const body = await review(page, "Todoi file", await fixture("conflict.json"));
      await expectScope(page, scope);
      await fontsLoaded(page);
      const createButton = page.getByRole("button", { name: "Create Project" });
      await expect(createButton).toBeDisabled();
      await expect(page.getByText("Choose who made 1 item first")).toBeVisible();
      const choice = body.getByRole("group", { name: "Who made Draft the release notes" });
      const line = choice.getByRole("radio", { name: "Keep the author line" }), details = choice.getByRole("radio", { name: "Keep the details" });
      await expect(line).toHaveAccessibleDescription("Robin with Claude Opus 5.6, agent Scout");
      await expect(details).toHaveAccessibleDescription("Robin with Claude Opus 5.5, agent Scout AI details: Claude, Opus, 5.5");
      await expect(line).not.toBeChecked();
      await expect(details).not.toBeChecked();
      await expect(body.locator(".td-import-warn")).toHaveCount(0);
      for (const [name, width, height] of [["desktop", 1280, 800], ["phone", 390, 844]] as const) {
        await page.setViewportSize({ width, height });
        await choice.scrollIntoViewIfNeeded();
        await page.waitForTimeout(350);
        expect(await choice.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        await checkA11y(page, `two creators ${name}`);
        await page.screenshot({ path: `.tmp/shots/credits-import-choice-${scope}-${name}.png` });
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      // From the keyboard: Space picks the first, an arrow key the other.
      await line.press("Space");
      await expect(line).toBeChecked();
      await page.keyboard.press("ArrowRight");
      await expect(details).toBeChecked();
      await expect(createButton).toBeEnabled();
      projectId = await create(page);
      const [made] = await itemsOf(page, projectId);
      expect(made).toMatchObject({ creator: { agent: "Scout", model: "Claude Opus 5.5", ai: { provider: "Claude", model: "Opus", version: "5.5" } }, syncExtra: { fields: { author: "Robin with Claude Opus 5.5", "author-agent": "Scout" } } });
    } finally {
      await remove(page, projectId);
    }
  });

test("a Project goes out as JSON 1.0 too, whole, from the command menu", async ({ page }) => {
  await signIn(page);
  let projectId: string | null = null;
  try {
    await review(page, "Todoi file", await fixture("examples.json"));
    projectId = await create(page);
    // The new Project is on screen, so its commands are there.
    await expect(page.getByText("Buy coffee", { exact: true })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("dialog").getByRole("combobox").fill("JSON 1.0");
    const saved = page.waitForEvent("download");
    await page.getByRole("option", { name: /Export Project as JSON 1\.0/ }).click();
    const text = await readFile((await (await saved).path())!, "utf8");
    expect(JSON.parse(text)).toMatchObject({ version: 1, minor: 0 });
    expect(text).not.toContain('"creator"');
    // Read back, it is the same credit.
    await review(page, "Todoi file", text);
    const again = await create(page);
    try {
      expect(credits(await exported(page, "JSON"))).toEqual(credits(await fixture("examples.json")));
    } finally {
      await remove(page, again);
    }
  } finally {
    await remove(page, projectId);
  }
});
