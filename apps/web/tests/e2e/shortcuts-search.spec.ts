// The ? dialog's search: focus starts in it, typing filters the rows without
// firing the app's single keys, and Esc empties it before it closes the dialog.
import { expect, test } from "@playwright/test";

import { seedProjectId, signIn, useScope } from "./helpers";

test("the ? dialog filters its shortcuts live; Esc clears the search, then closes", async ({ page }) => {
  await useScope(page, "rounded-light");
  await signIn(page);
  const pid = await seedProjectId(page);
  await page.goto(`/p/${pid}?v=list`);
  await expect(page.locator("[data-drag-id]").first()).toBeVisible();
  const url = page.url();

  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  const search = dialog.getByRole("textbox", { name: "Search shortcuts" });
  await expect(dialog).toBeVisible();
  // Typing starts at once, and the ? that opened the dialog is not left in the field
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  const sections = await dialog.getByRole("heading", { level: 3 }).count();

  // Letters are only letters here: N would open the New Item window, G starts a chord, B toggles the sidebar
  await page.keyboard.type("ngb");
  await expect(search).toHaveValue("ngb");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page).toHaveURL(url);
  await expect(dialog.getByText("No shortcuts match")).toBeVisible();
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveCount(0);

  // By action and by key text, any case; sections without a match disappear
  await search.fill("JUMP");
  await expect(dialog.getByText(/Command palette/)).toBeVisible();
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["Go to"]);
  await search.fill("shift l");
  await expect(dialog.getByText("Switch between light and dark mode")).toBeVisible();
  await expect(dialog.getByText("Command palette")).toHaveCount(0);
  await expect(dialog.getByText("No shortcuts match")).toHaveCount(0);

  // Esc empties the search and keeps the dialog; the second Esc closes it
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(search).toHaveValue("");
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveCount(sections);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Reopened, the search is empty again
  await page.keyboard.press("?");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
});
