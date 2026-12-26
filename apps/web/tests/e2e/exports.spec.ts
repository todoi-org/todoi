import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { nanoid } from "nanoid";

import { isComingSoon } from "../../src/shared/projectDoc/comingSoon";
import { fromJson } from "../../src/shared/projectDoc/json";
import { fromYaml } from "../../src/shared/projectDoc/yaml";
import { freshProject, SCOPES, trackAccounts, useScope, PROJECT_URL } from "./helpers";

/** The todoi file formats not offered yet (comingSoon.ts), as Export names them. */
const SOON = (["YAML", "JSON"] as const).filter((name) => isComingSoon(name.toLowerCase()));

trackAccounts(test);

async function download(page: Page, format: "CSV" | "Markdown" | "YAML" | "JSON", count: number, what: "view" | "project" = "view") {
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("menuitem", { name: what === "view" ? "Export view…" : "Export Project…" }).click();
  const note = what === "view" ? `This ${page.url().includes("v=board") ? "board" : "list"} view · ${count} items · filters applied` : `The whole Project · ${count} items · hidden Lists and done Items included`;
  await expect(page.getByText(note, { exact: true })).toBeVisible();
  const saved = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: format, exact: false }).click();
  const file = await saved;
  const path = await file.path();
  expect(path).not.toBeNull();
  return readFile(path!, "utf8");
}

for (const scope of SCOPES) test(`exports preserve visible items, sorting and counts in ${scope}`, async ({ page }) => {
  await useScope(page, scope);
  await page.goto("/");
  await expect(page).toHaveURL(PROJECT_URL);
  const groups = await (await page.request.get("/api/groups")).json();
  const project = await freshProject(page, "Export accuracy", { groupId: groups[0].id, lists: [["Zulu", "TODO"], ["Alpha", "DOING"], ["Hidden", "TODO"]] });
  try {
    const [zulu, alpha, hidden] = project.lists;
    const parent = await project.item("Zulu zebra", { priority: "HIGH" });
    await project.item("Zulu amber", { priority: "HIGH" });
    await project.item("Alpha item", { listId: alpha!.id, priority: "HIGH" });
    const completed = await project.item("Completed item", { priority: "HIGH" });
    expect((await page.request.patch(`/api/items/${completed}`, { data: { done: true } })).ok()).toBeTruthy();
    await project.item("Hidden item", { listId: hidden!.id, priority: "HIGH" });
    const filteredParent = await project.item("Low priority", { priority: "LOW" });
    await project.item("Exported subitem", { parentItemId: parent, priority: "HIGH" });
    await project.item("Filtered-out subitem", { parentItemId: filteredParent, priority: "HIGH" });
    expect((await page.request.patch(`/api/lists/${hidden!.id}`, { data: { hidden: true } })).ok()).toBeTruthy();
    await page.goto("/settings");
    const showCompleted = page.getByRole("switch", { name: "Show closed Items" });
    await expect(showCompleted).toHaveAttribute("aria-checked", "true");
    await showCompleted.click();
    await expect.poll(async () => (await (await page.request.get("/api/me")).json()).prefs.showCompleted).toBe(false);

    const titles = ["Alpha item", "Zulu amber", "Zulu zebra"];
    for (const view of ["list", "board"] as const) {
      await page.goto(`/p/${project.projectId}?v=${view}&f=priority:High&s=lists.name.asc,items.title.asc`);
      const roots = page.locator(view === "list" ? '.td-list-row[data-drag-id]:not(.td-list-row-sub)' : '.td-card[data-drag-id]');
      await expect(page.getByText("Zulu amber", { exact: true }).first()).toBeVisible();
      // Top-level rows and the downloaded rows follow the same list and item order.
      const rootTitles = await roots.locator(view === "list" ? ".td-list-row-title" : ".td-card-title").allTextContents();
      expect(rootTitles).toEqual(titles);
      const csv = await download(page, "CSV", 3);
      expect(csv.startsWith("\uFEFF")).toBe(true);
      expect(csv.trim().split("\n").slice(1).map((row) => row.split(",")[0])).toEqual(titles);
      await expect(page.getByRole("status").filter({ hasText: "Exported" })).toContainText("3 items");
      const md = await download(page, "Markdown", 3);
      // Embridge: one "# " heading per list.
      expect(md.indexOf("\n# Alpha\n") >= 0 || md.startsWith("# Alpha\n")).toBe(true);
      expect(md.indexOf("# Alpha")).toBeLessThan(md.indexOf("# Zulu"));
      expect(md.indexOf("Zulu amber")).toBeLessThan(md.indexOf("Zulu zebra"));
      expect(md).toMatch(/- \[ \] Zulu zebra\n[^\n]*\n  - \[ \] Exported subitem/);
      for (const excluded of ["Completed item", "Hidden item", "Low priority", "Filtered-out subitem"]) expect(md).not.toContain(excluded);
      // A format that isn't ready (comingSoon.ts) has no row; each switches on alone, so JSON may be on while YAML isn't.
      if (SOON.length) {
        await page.getByRole("button", { name: "Share", exact: true }).click();
        await page.getByRole("menuitem", { name: "Export view…" }).click();
        for (const name of ["YAML", "JSON"] as const) {
          await expect(page.getByRole("menuitem", { name: "Markdown", exact: false })).toBeEnabled();
          if (SOON.includes(name)) await expect(page.getByRole("menuitem", { name, exact: false })).toHaveCount(0);
          else await expect(page.getByRole("menuitem", { name, exact: false })).toBeEnabled();
        }
        await page.keyboard.press("Escape"); // Back from formats to Share.
        await page.keyboard.press("Escape");
        await expect(page.getByRole("button", { name: "Share", exact: true })).toHaveAttribute("aria-expanded", "false");
      }
      // YAML and JSON are the todoi project file: the same lists and items, and Import's reader accepts them.
      const shown = [["Alpha", ["Alpha item"]], ["Zulu", ["Zulu amber", "Zulu zebra"]]];
      if (!SOON.includes("YAML")) {
        const yaml = await download(page, "YAML", 3);
        expect(yaml).toContain('format: "todoi.project"\nversion: 1\nminor: 0\nscope: "selection"\ntitle: "Export accuracy');
        expect(fromYaml(yaml).doc.lists.map((l) => [l.name, l.items.map((it) => it.title)])).toEqual(shown);
        await expect(page.getByRole("status").filter({ hasText: "as YAML" })).toContainText("3 items");
      }
      if (!SOON.includes("JSON")) {
        const text = await download(page, "JSON", 3);
        const json = JSON.parse(text) as { format: string; scope: string; lists: Array<{ name: string; items: Array<{ title: string; priority: string }> }> };
        expect(json).toMatchObject({ format: "todoi.project", scope: "selection" });
        expect(json.lists.map((l) => [l.name, l.items.map((it) => it.title)])).toEqual(shown);
        expect(json.lists.every((l) => l.items.every((it) => it.priority === "high"))).toBe(true);
        expect(fromJson(text).warnings).toEqual([]);
        await expect(page.getByRole("status").filter({ hasText: "as JSON" })).toContainText("3 items");
      }
      await page.screenshot({ path: `.tmp/quick-wins/shots/${scope}-export-${view}.png` });
    }

    // A saved view resolves the same definition for both rendering and export.
    const savedId = nanoid();
    expect((await page.request.post("/api/saved-views", { data: { id: savedId, projectId: project.projectId, name: "High priority", shared: false, definition: { view: "list", filters: [{ type: "priority", value: "High" }], sort: { lists: { key: "count", dir: "desc" }, items: { key: "title", dir: "desc" } } } } })).ok()).toBeTruthy();
    await page.goto(`/p/${project.projectId}?view=${savedId}`);
    await expect(page.locator(`.td-list-section[data-list-id="${zulu!.id}"]`)).toBeVisible();
    expect((await download(page, "CSV", 3)).trim().split("\n").slice(1).map((row) => row.split(",")[0])).toEqual(["Zulu zebra", "Zulu amber", "Alpha item"]);

    // Export Project: the whole Project whatever the view shows, done Items and hidden Lists too, in the Project's order.
    const whole = await download(page, "Markdown", 6, "project");
    for (const title of ["Zulu zebra", "Zulu amber", "Alpha item", "Completed item", "Hidden item", "Low priority", "Exported subitem", "Filtered-out subitem"]) expect(whole).toContain(title);
    expect(whole.indexOf("# Zulu")).toBeLessThan(whole.indexOf("# Alpha"));
    expect(whole.indexOf("# Alpha")).toBeLessThan(whole.indexOf("# Hidden"));
    expect(whole).toMatch(/- \[x\] Completed item\n/);
    expect(whole).toContain(`uuid: ${project.projectId}`);
    await expect(page.getByRole("status").filter({ hasText: "as MD" })).toContainText("6 items");
    if (!SOON.includes("JSON")) {
      const { doc } = fromJson(await download(page, "JSON", 6, "project"));
      expect(doc).toMatchObject({ scope: "project", uuid: project.projectId });
      expect(doc.lists.map((l) => l.name)).toEqual(["Zulu", "Alpha", "Hidden"]);
      expect(doc.lists[0]!.items.find((item) => item.title === "Completed item")).toMatchObject({ done: true });
      expect(doc.lists[2]!.items.map((item) => item.title)).toEqual(["Hidden item"]);
    }
    expect((await download(page, "CSV", 6, "project")).trim().split("\n")).toHaveLength(7);
  } finally {
    await project.cleanup();
  }
});

test("an item exports as a todoi project file with its subitems and comment thread", async ({ page }) => {
  await useScope(page, "rounded-dark");
  await page.goto("/");
  await expect(page).toHaveURL(PROJECT_URL);
  const groups = await (await page.request.get("/api/groups")).json();
  const project = await freshProject(page, "Item export", { groupId: groups[0].id, lists: [["Doing", "DOING"]] });
  try {
    const parent = await project.item("Launch page", { priority: "HIGH", description: "Hero **first**" });
    const sub = await project.item("Crop hero", { parentItemId: parent });
    const first = nanoid();
    expect((await page.request.post(`/api/items/${parent}/comments`, { data: { id: first, body: "Looks good" } })).ok()).toBeTruthy();
    expect((await page.request.post(`/api/items/${parent}/comments`, { data: { id: nanoid(), body: "Agreed", replyToId: first } })).ok()).toBeTruthy();
    expect((await page.request.post(`/api/items/${sub}/comments`, { data: { id: nanoid(), body: "Use the wide photo" } })).ok()).toBeTruthy();
    await page.goto(`/p/${project.projectId}?v=list&item=${parent}`);
    await expect(page.getByText("Agreed", { exact: true })).toBeVisible();
    // The Item's Export… has no row for a format that isn't ready either.
    if (SOON.length) {
      await page.getByRole("button", { name: "Item options" }).click();
      await page.getByRole("menuitem", { name: "Export…" }).click();
      await expect(page.getByRole("menuitem", { name: "Markdown", exact: false })).toBeEnabled();
      for (const name of SOON) await expect(page.getByRole("menuitem", { name, exact: false })).toHaveCount(0);
      await page.keyboard.press("Escape"); // Back from formats to Item options.
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Item options" })).toHaveAttribute("aria-expanded", "false");
    }
    if (!SOON.includes("JSON")) {
      await page.route(`**/api/projects/${project.projectId}/document`, (route) => route.fulfill({ status: 503 }), { times: 1 });
      await page.getByRole("button", { name: "Item options" }).click();
      await page.getByRole("menuitem", { name: "Export…" }).click();
      await page.getByRole("menuitem", { name: "JSON", exact: false }).click();
      const failed = page.getByRole("status").filter({ hasText: "Couldn't export as JSON" });
      await expect(failed).toBeVisible();
      // Retry reads the Project's document again: it answers this time, and the file downloads.
      const retried = page.waitForEvent("download");
      await failed.getByRole("button", { name: "Retry" }).click();
      expect((await retried).suggestedFilename()).toMatch(/launch-page\.json$/);
      await expect(page.getByRole("status").filter({ hasText: "Exported" })).toContainText("as JSON");
    }
    for (const format of (["YAML", "JSON"] as const).filter((f) => !SOON.includes(f))) {
      await page.getByRole("button", { name: "Item options" }).click();
      await page.getByRole("menuitem", { name: "Export…" }).click();
      const saved = page.waitForEvent("download");
      await page.getByRole("menuitem", { name: format, exact: false }).click();
      const file = await saved;
      expect(file.suggestedFilename()).toMatch(new RegExp(`launch-page\\.${format.toLowerCase()}$`));
      const text = await readFile((await file.path())!, "utf8");
      const { doc, warnings } = format === "YAML" ? fromYaml(text) : fromJson(text);
      expect(warnings).toEqual([]);
      expect(doc.scope).toBe("selection");
      expect(doc.lists.map((l) => l.name)).toEqual(["Doing"]);
      expect(doc.lists[0]!.items).toHaveLength(1);
      const item = doc.lists[0]!.items[0]!;
      expect(item).toMatchObject({ title: "Launch page", priority: "HIGH", description: "Hero **first**" });
      expect(item.subitems.map((s) => s.title)).toEqual(["Crop hero"]);
      expect(item.subitems[0]?.comments.map((c) => c.text)).toEqual(["Use the wide photo"]);
      expect(item.comments.map((c) => [c.text, c.depth])).toEqual([["Looks good", 1], ["Agreed", 2]]);
      await expect(page.getByRole("status").filter({ hasText: `as ${format}` })).toBeVisible();
    }
  } finally {
    await project.cleanup();
  }
});
