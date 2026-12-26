// Which optional cookies this browser accepts (Settings › Cookies; DESIGN.md › Secondary pages › Cookies).
// The choice belongs to the browser, not the account, so it rides in a cookie of its own that both sides
// read: the server before it sets the returning-visit hint (server/auth.ts), the client before it names the
// device (client/app/freshness.ts). The cookie lists what was turned off; a browser that accepts everything
// carries none. The session is not a choice: todoi can't work without it.
export const COOKIE_PREFS_COOKIE = "td-cookies";

/** The cookies a person may turn off, by the name of their setting: `home` is shared/homeHint.ts, `device` is shared/device.ts */
export const OPTIONAL_COOKIES = ["home", "device"] as const;
export type OptionalCookie = (typeof OPTIONAL_COOKIES)[number];
export type CookiePrefs = Record<OptionalCookie, boolean>;

/** One cookie's value in a Cookie header (or `document.cookie`), if it is there */
export function cookieValue(cookies: string | null | undefined, name: string): string | null {
  for (const part of (cookies ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

/** What the browser accepts: everything, except what its choice names */
export function cookiePrefsIn(cookies: string | null | undefined): CookiePrefs {
  const off = (cookieValue(cookies, COOKIE_PREFS_COOKIE) ?? "").split(".");
  return { home: !off.includes("home"), device: !off.includes("device") };
}

/** The choice as its cookie keeps it; null when everything is accepted and no cookie is needed */
export function cookiePrefsValue(prefs: CookiePrefs): string | null {
  return OPTIONAL_COOKIES.filter((name) => !prefs[name]).join(".") || null;
}
