// A cookie that says whose workspace this browser last opened, an account's or a guest's. The client reads it
// when a session has lapsed: an account's owner is asked to log in, where a new guest workspace would look like
// their work had gone. Every request is still authorized by its session.
//   set:     by the API, whenever a session answers a request (server/auth.ts › authMiddleware)
//   cleared: by the client, when the person leaves the workspace (client/auth.ts › forgetBrowserSession)
//   optional: the server leaves it out for a browser that turned it off (shared/cookiePrefs.ts)
import { cookieValue } from "./cookiePrefs";

export const HOME_COOKIE = "td-home";
/** Whose workspace this browser last opened: an account's, or a guest's */
export type HomeKind = "account" | "guest";
/** Browsers keep a cookie 400 days at most */
export const HOME_COOKIE_MAX_AGE = 400 * 24 * 3600;

/** The hint in a Cookie header (or `document.cookie`), if any */
export function homeKindIn(cookies: string | null | undefined): HomeKind | null {
  const value = cookieValue(cookies, HOME_COOKIE);
  return value === "account" || value === "guest" ? value : null;
}
