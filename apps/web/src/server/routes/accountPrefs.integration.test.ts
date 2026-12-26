// The account's look is one more preference: PATCH /api/me/prefs saves it whole, /api/me reads it back,
// and it is the account's own, not the browser's. Its shape is checked; values a version can't read are dropped,
// because a refused save would hold up the person's other queued edits.
/* oxlint-disable design/no-raw-hex -- Fixtures exercise persisted palette values, not component styling. */
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { call, cookiesFrom, PASSWORD, signUp, type Person } from "../../../tests/integration/accounts";
import { db } from "../db";
import { users } from "../db/schema";

const BUTTER = { theme: "rounded", mode: "light", slots: { "rounded-light": { background: "#f6d653", foreground: null } }, themePrefs: { rounded: { sidebarLeft: true } }, showItemIds: true, showLabels: false, statusDisplay: "always" };

let robin: Person, ada: Person;
beforeAll(async () => {
  [robin, ada] = await Promise.all([signUp("Robin"), signUp("Ada")]);
});

const prefs = async (person: Person) => {
  const res = await call("/api/me", { cookie: person.cookie });
  expect(res.status).toBe(200);
  return ((await res.json()) as { prefs: { appearance: unknown; timeFormat: string } }).prefs;
};
const save = (person: Person, json: unknown) => call("/api/me/prefs", { method: "PATCH", cookie: person.cookie, json });

describe("the account's look", () => {
  it("is null until the account has one", async () => {
    expect((await prefs(robin)).appearance).toBeNull();
  });

  it("is saved whole and read back, for that account only, beside the other preferences", async () => {
    expect((await save(robin, { timeFormat: "12h" })).status).toBe(200);
    const res = await save(robin, { appearance: BUTTER });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { appearance: unknown }).appearance).toEqual(BUTTER);
    expect(await prefs(robin)).toMatchObject({ appearance: BUTTER, timeFormat: "12h" });
    expect((await prefs(ada)).appearance).toBeNull();
    // The next save replaces it (the last edit wins), and keeps the other preferences.
    const dark = { theme: "minimal", mode: "dark" };
    expect((await save(robin, { appearance: dark })).status).toBe(200);
    expect(await prefs(robin)).toMatchObject({ appearance: dark, timeFormat: "12h" });
  });

  it("refuses something that isn't a look, and drops values it can't read", async () => {
    for (const appearance of ["dark", 3, [BUTTER]]) expect((await save(ada, { appearance })).status).toBe(400);
    const res = await save(ada, {
      appearance: { theme: "Rounded!", mode: "light", slots: { "rounded-light": { background: "url(evil)", foreground: "graphite" } }, themePrefs: { rounded: { sidebarLeft: "yes", rowDividers: false } }, showLabels: "no", statusDisplay: "always", script: "<b>" },
    });
    expect(res.status).toBe(200);
    expect(await prefs(ada)).toMatchObject({ appearance: { mode: "light", slots: { "rounded-light": { foreground: "graphite" } }, themePrefs: { rounded: { rowDividers: false } }, statusDisplay: "always" } });
    const stored = (await prefs(ada)).appearance as Record<string, unknown>;
    for (const key of ["theme", "showLabels", "script"]) expect(stored).not.toHaveProperty(key);
    expect((await save(ada, { appearance: { slots: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`t${i}-light`, {}])) } })).status).toBe(200);
    expect((await prefs(ada)).appearance).toEqual({});
  });

  it("can be cleared, and a stored copy that no longer reads is null rather than an error", async () => {
    expect((await save(ada, { appearance: null })).status).toBe(200);
    expect((await prefs(ada)).appearance).toBeNull();
    await db.update(users).set({ prefs: { appearance: "not a look" } as never }).where(eq(users.id, ada.id));
    expect((await prefs(ada)).appearance).toBeNull();
  });

  it("needs a session", async () => {
    expect((await call("/api/me/prefs", { method: "PATCH", json: { appearance: BUTTER } })).status).toBe(401);
  });
});

describe("the look a log-in carries to its first page (shared/lookHint.ts)", () => {
  const lookCookie = (res: Response) => res.headers.getSetCookie().find((line) => line.startsWith("td-look="));
  const logIn = (email: string, cookie?: string) => call("/api/auth/sign-in/email", { json: { email, password: PASSWORD }, cookie });

  it("is set as an account's session starts: its theme and mode only, readable by the page, for a few minutes", async () => {
    const cy = await signUp("Cy");
    expect((await save(cy, { appearance: BUTTER })).status).toBe(200);
    const line = lookCookie(await logIn(cy.email));
    expect(line).toMatch(/^td-look=rounded\.light;/);
    expect(line).toMatch(/Max-Age=600/i);
    expect(line).toMatch(/Path=\//i);
    expect(line).not.toMatch(/HttpOnly/i);
  });

  it("is left out for an account without a look, and for a guest, and taken back from a guest's session", async () => {
    const dee = await signUp("Dee");
    expect(lookCookie(await logIn(dee.email))).toBeUndefined();
    const guest = await call("/api/auth/sign-in/anonymous", { json: {}, cookie: "td-look=rounded.dark" });
    expect(guest.status).toBe(200);
    expect(lookCookie(guest)).toMatch(/^td-look=;.*Max-Age=0/i);
  });

  it("is taken back on log out", async () => {
    const eve = await signUp("Eve");
    expect((await save(eve, { appearance: { theme: "minimal", mode: "dark" } })).status).toBe(200);
    const session = await logIn(eve.email);
    const cookie = cookiesFrom(session);
    expect(cookie).toContain("td-look=minimal.dark");
    const out = await call("/api/auth/sign-out", { json: {}, cookie });
    expect(out.status).toBe(200);
    expect(lookCookie(out)).toMatch(/^td-look=;.*Max-Age=0/i);
  });

  it("is not set again when a running session is re-issued for an account edit", async () => {
    const fay = await signUp("Fay");
    expect((await save(fay, { appearance: BUTTER })).status).toBe(200);
    const res = await call("/api/auth/update-user", { json: { name: "Fay B" }, cookie: fay.cookie });
    expect(res.status).toBe(200);
    expect(lookCookie(res)).toBeUndefined();
  });
});
