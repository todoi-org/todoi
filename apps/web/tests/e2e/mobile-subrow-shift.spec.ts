import { expect, test } from "@playwright/test";

import { seedProjectId, signIn, useScope, type Scope } from "./helpers";

// Phones: the Project's bar (List / Board / Calendar, Filter, Sort) is a row of its own in the page header,
// under the title row. It shows with the Project, but holds its height from the first paint, so the content doesn't
// move down 49 px when it comes.
test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

const SHOTS = process.env.SUBROW_SHOTS;

for (const [view, scope] of [["list", "rounded-light"], ["board", "minimal-dark"], ["calendar", "rounded-dark"]] as Array<[string, Scope]>) {
  test(`a cold ${view} load at 375 px keeps the page still while the Project's bar arrives (${scope})`, async ({ page }) => {
    await useScope(page, scope);
    await signIn(page);
    const projectId = await seedProjectId(page);
    await page.addInitScript(() => {
      const w = window as unknown as { shiftScore: number; shiftMoves: string[] };
      w.shiftScore = 0;
      w.shiftMoves = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: Array<{ node?: Node; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }> }>) {
          if (e.hadRecentInput) continue;
          w.shiftScore += e.value;
          for (const s of e.sources ?? []) w.shiftMoves.push(`${(s.node as Element | undefined)?.className} dy${Math.round(s.currentRect.y - s.previousRect.y)}`);
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    // The Project's data comes late, as on a slow network
    await page.route(/\/api\/projects\//, async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      await route.continue().catch(() => undefined);
    });
    await page.goto(`/p/${projectId}?v=${view}`);
    const row = page.locator(".td-app-subrow");
    // Before the Project: the row is there, unseen and out of reach
    await expect(row).toHaveAttribute("data-pending", "true");
    await expect(row).toBeHidden();
    await expect(page.getByRole("button", { name: "Filter" })).toHaveCount(0);
    const before = (await page.locator("main#content").boundingBox())!.y;
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/subrow-pending-${view}-${scope}.png` });
    // With the Project: the bar shows where its place was kept
    await expect(row).not.toHaveAttribute("data-pending", "true");
    await expect(row.locator(".td-subnav")).toBeVisible();
    expect((await page.locator("main#content").boundingBox())!.y).toBe(before);
    await page.waitForTimeout(500);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/subrow-shown-${view}-${scope}.png` });
    const { cls, moved } = await page.evaluate(() => {
      const w = window as unknown as { shiftScore: number; shiftMoves: string[] };
      return { cls: w.shiftScore, moved: w.shiftMoves };
    });
    expect(moved.filter((m) => m.includes("td-app-content"))).toEqual([]);
    // The Board's cards still settle a few px as the columns fill (desktop too): within the score
    expect(cls).toBeLessThan(0.01);
  });
}

// A log-in from a guest's workspace lands on the guest's starter, gone by then, and passes on through home (/) to the
// account's first Project. Through each step the row keeps its place: it used to drop out for those steps, so the
// placeholder rose 49 px and fell back when the Project's bar came.
test("a gone Project the app sent the tab to passes on to home's Project with the page kept still", async ({ page }) => {
  await useScope(page, "rounded-light");
  await signIn(page);
  const gone = "zz2zzzzzzz";
  // The app sent the tab there by itself (projectNav.ts › markLanding), as a log-in's `next` does
  await page.addInitScript((path) => sessionStorage.setItem("td-landing", path), `/${gone}`);
  // Where the content starts, on every painted frame
  await page.addInitScript(() => {
    const w = window as unknown as { bodyTops: number[] };
    w.bodyTops = [];
    const tick = () => {
      const body = document.querySelector("main#content");
      const y = body ? Math.round(body.getBoundingClientRect().top) : null;
      if (y !== null && w.bodyTops.at(-1) !== y) w.bodyTops.push(y);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // A slow network, where the sidebar's Projects come after the gone Project's answer: home waits for them
  const late = (pattern: RegExp, ms: number) =>
    page.route(pattern, async (route) => {
      await new Promise((r) => setTimeout(r, ms));
      await route.continue().catch(() => undefined);
    });
  await late(/\/api\/projects\?slug=/, 300);
  await late(/\/api\/groups$/, 1200);
  await late(/\/api\/projects\//, 600);
  await page.goto(`/${gone}`);
  await expect(page).not.toHaveURL(new RegExp(gone));
  await expect(page.locator(".td-app-subrow .td-subnav")).toBeVisible();
  await expect(page.locator(".td-app-subrow")).not.toHaveAttribute("data-pending", "true");
  await page.waitForTimeout(300);
  // One place from the first frame to the Project's bar
  expect(await page.evaluate(() => (window as unknown as { bodyTops: number[] }).bodyTops)).toHaveLength(1);
});
