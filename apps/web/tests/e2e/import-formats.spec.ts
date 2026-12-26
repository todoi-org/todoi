// Import reads spec-conformant Embridge (the format's own demo file) and todoi project files (JSON and
// YAML, each once it is switched on in comingSoon.ts): the Review step shows the lists, counts and what is
// kept for export — or why a file was refused — and Create lands items, subitems, dates, Status and comment
// threads; attachment links, other fields and other people's names stay with their Items.
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

import { TODOI_FILE_FORMATS } from "../../src/shared/projectDoc/comingSoon";
import { trackAccounts, useScope, type Scope, projectIdOnPage } from "./helpers";

trackAccounts(test);

const DEMO = new URL("../fixtures/embridge/fixtures/full-output-demo.md", import.meta.url);

for (const scope of ["rounded-light", "minimal-dark"] as Scope[]) {
  test(`imports the Embridge demo file in ${scope}`, async ({ page }) => {
    await useScope(page, scope);
    await page.goto("/import");
    const markdown = (await readFile(DEMO, "utf8")).replace('"subtask description text ....", id: 3b2k1op', '"subtask description text ....", on: 2025-01-17, due: 2025-01-18, id: 3b2k1op');
    await page.getByRole("textbox", { name: "Markdown contents" }).fill(markdown);
    await page.getByRole("button", { name: "Review import" }).click();
    // The review renders below the paste field: focus moves to its heading and it scrolls into view
    await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeFocused();
    await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeInViewport();

    const review = page.locator(".td-import-body");
    await expect(page.getByRole("textbox", { name: "Project name" })).toHaveValue("Project title");
    await expect(review.locator(".td-import-list li")).toHaveText(["In progress · 1 item · linked to Doing", "To-do · 2 items · linked to To-do", "Backlog · 2 items · linked to Backlog", "Done · 1 item · linked to Done"]);
    await expect(page.getByText("4 lists · 6 items · 2 subitems · 2 labels · 10 comments", { exact: false })).toBeVisible();
    // Each warning shows as a sentence, with its full stop
    await expect(review.locator(".td-import-warn")).toHaveText([
      "Fields Todoi doesn't show yet are kept with their Items for export: created, updated.",
      "3 attachment links come along as links. The files themselves aren't copied.",
      "1 item assigned to someone else arrives without them; the names are kept for export. Invite them to the new Project, then assign them.",
    ]);
    await page.screenshot({ path: `.tmp/shots/import-embridge-review-${scope}.png` });
    await review.locator(".td-import-table").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `.tmp/shots/import-embridge-mapping-${scope}.png` });

    const paste = page.getByRole("textbox", { name: "Markdown contents" });
    await paste.fill(markdown + "\n");
    await expect(page.getByRole("button", { name: "Create Project" })).toHaveCount(0);
    await page.getByRole("button", { name: "Review import" }).click();
    await page.getByRole("button", { name: "Create Project" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Imported" })).toHaveText(/Imported “Project title”: 4 lists, 6 items, 2 subitems/);
    const projectId = await projectIdOnPage(page);
    const items = (await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Array<{ id: string; title: string; parentItemId: string | null; status: string | null; priority: string | null; startDate: string | null; dueDate: string | null; done: boolean; description: string | null }>;
    const by = (t: string) => items.find((i) => i.title === t)!;
    expect(by("Research caching strategies")).toMatchObject({ status: "NEW", priority: "HIGH", dueDate: "2025-01-20", description: "lorem ipsum" });
    expect(by("Write API documentation")).toMatchObject({ done: true, status: "DONE" });
    const subitems = items.filter((i) => i.parentItemId === by("Research caching strategies").id);
    expect(subitems).toHaveLength(2);
    expect(subitems).toContainEqual(expect.objectContaining({ startDate: "2025-01-17", dueDate: "2025-01-18" }));
    // Attachment links stay with their Item, not in its description, and the Project's download gives them back.
    expect(by("Fix pagination bug").description).not.toContain("Attachments:");
    const { doc } = (await (await page.request.get(`/api/projects/${projectId}/document`)).json()) as { doc: { lists: Array<{ items: Array<{ title: string; assignees: string[]; attachments: Array<{ label: string; url: string; cover?: boolean; caption?: string }> }> }> } };
    const kept = doc.lists.flatMap((l) => l.items);
    expect(kept.find((i) => i.title === "Fix pagination bug")!.attachments.map((a) => [a.label, a.url])).toEqual([["Bug screenshot", "assets/pagination-page2.png"], ["Repro video", "media/pagination-bug.mp4"], ["Offset calculation notes", "assets/pagination-offset.png"]]);
    // What the file says after a link (Embridge v0.3.0) stays with it too.
    expect(kept.find((i) => i.title === "Fix pagination bug")!.attachments[0]).toMatchObject({ cover: true, caption: "Page 2, before the fix" });
    expect(kept.find((i) => i.title === "Research caching strategies")!.assignees).toEqual(["alice"]);
    const thread = ((await (await page.request.get(`/api/items/${by("Fix pagination bug").id}/details`)).json()) as { comments: Array<{ body: string; replyToId: string | null }> }).comments;
    expect(thread.map((c) => c.body)).toEqual(["**alice** · 2025-01-16\n\nFound the issue in paginate.js line 42", "**bob** · 2025-01-16\n\nCan you push a fix today?", "**alice** · 2025-01-17\n\nDone, see commit abc123", "verified fix works"]);
    expect(thread[1]!.replyToId).not.toBeNull();
    await page.screenshot({ path: `.tmp/shots/import-embridge-project-${scope}.png` });
    // The Item window lists the file's links with its attachments; a path into its folder is only shown
    await page.goto(`/p/${projectId}?item=${by("Fix pagination bug").id}`);
    const links = page.getByRole("dialog").locator(".td-attachments");
    await expect(links.getByRole("listitem")).toHaveCount(3);
    await expect(links.getByRole("listitem").first()).toHaveText("Bug screenshotassets/pagination-page2.png");
    await links.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `.tmp/shots/import-embridge-links-${scope}.png` });
  });
}

// Embridge reads `*` and `+` bullets as free text. Review keeps leaving them out, and offers to import them
// as Items.
for (const scope of ["rounded-light", "minimal-dark"] as Scope[]) {
  test(`plain * bullets are left out with a warning, and "Import these lines as Items" keeps them, in ${scope}`, async ({ page }) => {
    await useScope(page, scope);
    await page.goto("/import");
    await page.getByRole("textbox", { name: "Markdown contents" }).fill("<!--\ntitle: Trip plan\n-->\n# Packing\n- [ ] Passport\n* Charger\n* Adapter\n  * Plug type C\n");
    await page.getByRole("button", { name: "Review import" }).click();
    const review = page.locator(".td-import-body");
    await expect(review.locator(".td-import-list li")).toHaveText(["Packing · 1 item"]);
    await expect(review.locator(".td-import-warn").filter({ hasText: "left out" })).toHaveCount(3);
    const keep = page.getByRole("button", { name: "Import these lines as Items" });
    await expect(keep).toBeVisible();
    await keep.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `.tmp/shots/import-bullets-offer-${scope}.png` });
    await keep.click();
    await expect(review.locator(".td-import-list li")).toHaveText(["Packing · 3 items"]);
    await expect(review.locator(".td-import-warn").filter({ hasText: "left out" })).toHaveCount(0);
    await expect(keep).toHaveCount(0);
    await page.getByRole("button", { name: "Create Project" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Imported" })).toHaveText(/Imported “Trip plan”: 1 list, 3 items, 1 subitem/);
    const projectId = await projectIdOnPage(page);
    const items = (await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Array<{ id: string; title: string; parentItemId: string | null }>;
    const adapter = items.find((i) => i.title === "Adapter")!;
    expect(items.filter((i) => !i.parentItemId).map((i) => i.title).sort()).toEqual(["Adapter", "Charger", "Passport"]);
    expect(items.find((i) => i.title === "Plug type C")!.parentItemId).toBe(adapter.id);
  });
}

const YAML_FILE = `format: todoi.project
version: 1
title: "Launch plan"
lists:
  - name: "To-do"
    items:
      - title: "Write the announcement"
        priority: high
        due: "2026-12-01"
        labels:
          - "marketing"
        comments:
          - author: "sam"
            text: "Draft is in the doc"
        subitems:
          - title: "Pick a hero image"
  - name: "Done"
    items:
      - title: "Book the venue"
        done: true
`;
// The same file as JSON, for when JSON is switched on alone.
const JSON_FILE = JSON.stringify({
  format: "todoi.project",
  version: 1,
  title: "Launch plan",
  lists: [
    { name: "To-do", items: [{ title: "Write the announcement", priority: "high", due: "2026-12-01", labels: ["marketing"], comments: [{ author: "sam", text: "Draft is in the doc" }], subitems: [{ title: "Pick a hero image" }] }] },
    { name: "Done", items: [{ title: "Book the venue", done: true }] },
  ],
});

test("imports an empty JSON selection with a warning and safely retries a lost reply", async ({ page }) => {
  test.skip(!TODOI_FILE_FORMATS.includes("json"), "JSON is disabled");
  await useScope(page, "rounded-dark");
  await page.goto("/import");
  await page.getByRole("button", { name: "Todoi file" }).click();
  await page.locator("input[type=file]").setInputFiles({
    name: "my-empty-selection.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "todoi.project", version: 1, minor: 2, scope: "selection", future: true, lists: [{ name: "Empty list" }] })),
  });
  const create = page.getByRole("button", { name: "Create Project" });
  await expect(page.getByRole("textbox", { name: "Project name" })).toHaveValue("my-empty-selection");
  await expect(page.locator(".td-import-warn")).toContainText([/Left out: “future”/]);
  const operations: Array<string | undefined> = [];
  await page.route("**/api/projects/import", async (route) => {
    operations.push(route.request().headers()["x-todoi-operation-id"]);
    if (operations.length > 1) return route.continue();
    expect((await route.fetch()).ok()).toBe(true);
    await route.abort("connectionreset");
  });
  await create.click();
  await expect.poll(() => operations.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole("status").filter({ hasText: "Imported" })).toHaveText(/Imported “my-empty-selection”/);
  const id = await projectIdOnPage(page);
  expect(operations).toEqual([id, id]);
  const { doc } = await (await page.request.get(`/api/projects/${id}/document`)).json();
  expect(doc.lists).toMatchObject([{ name: "Empty list", items: [] }]);
});

for (const scope of ["rounded-dark", "minimal-light"] as Scope[]) {
  test(`imports a Todoi file in each format switched on, and explains a refused one, in ${scope}`, async ({ page }) => {
    await useScope(page, scope);
    await page.goto("/import");
    const formats = page.getByRole("group", { name: "Format", exact: true }).getByRole("button");
    if (!TODOI_FILE_FORMATS.length) {
      await expect(formats).toHaveText(["Markdown", "Trello", "CSV"]);
      await expect(page.getByRole("button", { name: "Markdown" })).toHaveAttribute("aria-pressed", "true");
      await page.screenshot({ path: `.tmp/shots/import-file-soon-${scope}.png` });
      return;
    }
    await expect(formats).toHaveText(["Markdown", "Trello", "CSV", "Todoi file"]);
    await page.getByRole("button", { name: "Todoi file" }).click();
    await expect(page.locator("input[type=file]")).toHaveAttribute("accept", TODOI_FILE_FORMATS.includes("yaml") ? (TODOI_FILE_FORMATS.includes("json") ? ".json,.yaml,.yml" : ".yaml,.yml") : ".json");
    const contents = page.getByRole("textbox", { name: "Todoi file contents" });
    // Refused: a reason with its place, whichever format reads it.
    await contents.fill(TODOI_FILE_FORMATS.includes("json") ? '{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","subitems":[{"title":"B","subitems":[{"title":"C"}]}]}]}]}' : 'format: todoi.project\nversion: 1\nlists:\n  - name: "L"\n    items:\n      - title: "A"\n        subitems:\n          - title: "B"\n            subitems:\n              - title: "C"\n');
    await page.getByRole("button", { name: "Review import" }).click();
    await expect(page.locator(".td-import-warn")).toHaveText(["lists[0].items[0].subitems[0] “B”: a subitem can't have its own subitems. Make them subitems of “A” or items in the list."]);
    await expect(page.getByRole("textbox", { name: "Project name" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create Project" })).toBeDisabled();
    await page.locator(".td-import-warn").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `.tmp/shots/import-file-refused-${scope}.png` });

    await contents.fill(TODOI_FILE_FORMATS.includes("yaml") ? YAML_FILE : JSON_FILE);
    await page.getByRole("button", { name: "Review import" }).click();
    await expect(page.getByRole("textbox", { name: "Project name" })).toHaveValue("Launch plan");
    await expect(page.locator(".td-import-list li")).toHaveText(["To-do · 1 item · linked to To-do", "Done · 1 item · linked to Done"]);
    await expect(page.locator(".td-import-warn")).toHaveCount(0);
    await page.screenshot({ path: `.tmp/shots/import-file-review-${scope}.png` });
    await page.getByRole("button", { name: "Create Project" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Imported" })).toHaveText(/Imported “Launch plan”: 2 lists, 2 items, 1 subitem/);
    const projectId = await projectIdOnPage(page);
    const items = (await (await page.request.get(`/api/items?projectId=${projectId}`)).json()) as Array<{ title: string; priority: string | null; dueDate: string | null; done: boolean }>;
    expect(items.find((i) => i.title === "Write the announcement")).toMatchObject({ priority: "HIGH", dueDate: "2026-12-01", done: false });
    expect(items.find((i) => i.title === "Book the venue")).toMatchObject({ done: true });
  });
}

for (const scope of ["rounded-light", "minimal-dark"] as Scope[]) {
  test(`on a phone the four formats fit their row, each word whole, in ${scope}`, async ({ page }) => {
    await useScope(page, scope);
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 780 });
      await page.goto("/import");
      const format = page.locator(".td-import-format");
      await expect(format).toBeVisible();
      const m = await format.evaluate((el) => {
        const row = el.closest(".td-settings-row")!;
        const inner = row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight);
        // The room between each word and its segment's edges: negative where the word runs out of it
        const room = [...el.querySelectorAll("button")].map((b) => {
          const words = document.createRange();
          words.selectNode([...b.childNodes].at(-1)!);
          const [t, box] = [words.getBoundingClientRect(), b.getBoundingClientRect()];
          return Math.min(t.left - box.left, box.right - t.right);
        });
        return { past: el.getBoundingClientRect().right - inner, room };
      });
      expect(m.past, `${scope} ${width}: past the row's edge`).toBeLessThanOrEqual(0.5);
      expect(m.room, `${scope} ${width}`).toHaveLength(4);
      expect(Math.min(...m.room), `${scope} ${width}: room beside a word`).toBeGreaterThan(3);
    }
  });
}

test("in Minimal the paste box, its button and the review sit on their section's edges, under one line", async ({ page }) => {
  await useScope(page, "minimal-light");
  await page.goto("/import");
  await page.getByRole("textbox", { name: "Markdown contents" }).fill("# To-do\n- [ ] First item\n");
  const [section, field, button] = await Promise.all([page.locator(".td-settings-group").first(), page.locator(".td-import-paste .td-field"), page.getByRole("button", { name: "Review import" })].map(async (l) => (await l.boundingBox())!));
  expect(Math.abs(field!.x - section!.x)).toBeLessThan(1);
  expect(Math.abs(field!.x + field!.width - (section!.x + section!.width))).toBeLessThan(1);
  expect(Math.abs(button!.x + button!.width - (section!.x + section!.width))).toBeLessThan(1);
  await page.getByRole("button", { name: "Review import" }).click();
  await expect(page.locator(".td-import-table")).toBeVisible();
  const table = (await page.locator(".td-import-table").boundingBox())!;
  expect(Math.abs(table.x - section!.x)).toBeLessThan(1);
  // The row above each block draws the line between them: a second one under it read as one 2px line
  for (const block of [".td-import-paste", ".td-import-body"]) {
    const lines = await page.locator(block).evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth) + parseFloat(getComputedStyle(el.previousElementSibling!).borderBottomWidth));
    expect(lines, block).toBe(1);
  }
});
