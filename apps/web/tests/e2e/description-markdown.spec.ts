// An Item's description and its Comments show as Markdown in the Item window: the subset DESIGN.md ›
// Description names, with raw HTML left as text and only web, mail and phone addresses or paths opening as links.
import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";

import { freshProject, signIn, useScope } from "./helpers";

const TEXT = [
  "## Plan",
  "",
  "**Bold**, *italic*, ~~gone~~ and `code`",
  "second line",
  "",
  "- one",
  "- [x] done",
  "",
  "1. first",
  "",
  "> quoted",
  "",
  "```",
  "<b>not html</b>",
  "```",
  "",
  "[Docs](https://todoi.org/docs) <https://todoi.org> [run](javascript:window.tdRan=1)",
  "",
  '<img src=x onerror="window.tdRan=2"> <script>window.tdRan=3</script>',
].join("\n");

test("a description and a Comment render Markdown, and nothing in them runs", async ({ page }) => {
  await useScope(page, "rounded-light");
  await signIn(page);
  const p = await freshProject(page, "Markdown");
  const id = await p.item("Read me", { description: TEXT });
  expect((await page.request.post(`/api/items/${id}/comments`, { data: { id: nanoid(), body: TEXT } })).status()).toBe(201);
  await page.goto(`/p/${p.projectId}?item=${id}`);
  const overlay = page.getByRole("dialog", { name: "Read me" });
  for (const text of [overlay.locator(".td-description-view .td-markdown"), overlay.locator(".td-comment-bubble .td-markdown")]) {
    await expect(text.getByRole("heading", { name: "Plan", level: 2 })).toBeVisible();
    await expect(text.locator("strong")).toHaveText("Bold");
    await expect(text.locator("em")).toHaveText("italic");
    await expect(text.locator("del")).toHaveText("gone");
    await expect(text.locator("p code")).toHaveText("code");
    await expect(text.locator("p").first().locator("br")).toHaveCount(1);
    await expect(text.locator("ul li")).toHaveText(["one", "done"]);
    await expect(text.locator(".td-markdown-box")).toHaveAttribute("data-on", "true");
    await expect(text.locator("ol li")).toHaveText(["first"]);
    await expect(text.locator("blockquote")).toHaveText("quoted");
    await expect(text.locator("pre code")).toHaveText("<b>not html</b>");
    // Two links: the named one and the address between < and >, without the >. javascript: stays text.
    await expect(text.getByRole("link")).toHaveText(["Docs", "todoi.org"]);
    expect(await text.getByRole("link").evaluateAll((links) => links.map((a) => a.getAttribute("href")))).toEqual(["https://todoi.org/docs", "https://todoi.org"]);
    await expect(text.getByText("[run](javascript:window.tdRan=1)")).toBeVisible();
    // Raw HTML is shown as written.
    await expect(text.locator("img, script, b")).toHaveCount(0);
    await expect(text.getByText('<img src=x onerror="window.tdRan=2"> <script>window.tdRan=3</script>')).toBeVisible();
  }
  expect(await page.evaluate(() => (window as unknown as { tdRan?: number }).tdRan ?? null)).toBeNull();
  await page.screenshot({ path: ".tmp/shots/description-markdown.png" });
  await p.cleanup();
});
