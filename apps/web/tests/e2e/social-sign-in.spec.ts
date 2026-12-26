// Social sign-in: both providers are switched off (shared/socialSignIn.ts), so the log-in and sign-up pages offer
// no button for them and the server refuses them.
import { expect, test } from "@playwright/test";

test("offers no social sign-in while the providers are switched off", async ({ page }) => {
  for (const path of ["/login", "/signup"]) {
    await page.goto(path);
    await expect(page.getByRole("textbox", { name: "Email" })).toBeVisible();
    for (const name of ["GitHub", "Google"]) await expect(page.getByRole("button", { name: `Continue with ${name}` })).toHaveCount(0);
  }
});

test("the server registers no social provider while they are switched off", async ({ request }) => {
  const r = await request.post("/api/auth/sign-in/social", { data: { provider: "github", callbackURL: "/" } });
  expect(r.status()).toBe(404);
  expect(((await r.json()) as { code: string }).code).toBe("PROVIDER_NOT_FOUND");
});
