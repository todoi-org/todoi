// Throwaway addresses (services/disposableEmail.ts) get no account and no address change, whatever SIGN_UP says.
import { nanoid } from "nanoid";
import { afterAll, describe, expect, it } from "vitest";

import { call, confirmIt, PASSWORD, signUp } from "../../../tests/integration/accounts";
import { env } from "../env";

const signUpAs = (email: string) => call("/api/auth/sign-up/email", { json: { name: "Tester", email, password: PASSWORD } });

afterAll(() => {
  env.DISPOSABLE_EMAIL_DOMAINS = [];
  env.DISPOSABLE_EMAIL_ALLOW = [];
});

describe("disposable email addresses", () => {
  it("refuses a sign-up on a throwaway provider, and says why", async () => {
    const res = await signUpAs(`${nanoid(8).toLowerCase()}@guerrillamail.com`);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "DISPOSABLE_EMAIL", message: expect.stringContaining("Temporary email addresses") });
  });

  it("refuses a change of address to one", async () => {
    const person = await signUp("Mover");
    await confirmIt(person.cookie);
    const res = await call("/api/me/email-change", { cookie: person.cookie, json: { email: `${nanoid(8).toLowerCase()}@sharklasers.com` } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: expect.stringContaining("Temporary email addresses") });
  });

  it("follows DISPOSABLE_EMAIL_DOMAINS and DISPOSABLE_EMAIL_ALLOW", async () => {
    env.DISPOSABLE_EMAIL_DOMAINS = ["spammy.test"];
    env.DISPOSABLE_EMAIL_ALLOW = ["mailinator.com"];
    expect((await signUpAs(`${nanoid(8).toLowerCase()}@spammy.test`)).status).toBe(403);
    expect((await signUpAs(`${nanoid(8).toLowerCase()}@mailinator.com`)).status).toBe(200);
  });
});
