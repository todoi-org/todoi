// The look a log-in carries to its first page: on a device with nothing stored,
// the account's theme and mode would otherwise arrive with its preferences, after the page has painted the default look (Rounded light).
// A short-lived cookie with the two names and nothing else ("rounded.dark"), so index.html's pre-paint script and
// the Appearance store (client/design/core/appearance.ts) start in the account's look.
//   set:      by the API as it starts an account's session, when the account has a look (server/auth.ts › hooks.after)
//   read:     by the first page that loads, which removes it. Only a device with no look stored (`td-appearance`) takes
//             it: a stored one may be another account's, but so may the stored workspace that answers before the
//             session is confirmed (client/auth.ts › ensureBrowserSession), and that would bring its look straight
//             back; the account's preferences replace it a moment later. From then on the device's
//             cache and the account's preferences carry the look, and the cookie is never saved to an account as a pick
//   cleared:  by the API on log out and when a guest's session starts; it expires after LOOK_COOKIE_MAX_AGE anyway
import { cookieValue } from "./cookiePrefs";

export const LOOK_COOKIE = "td-look";
/** Long enough for any log-in to reach its first page (a provider's round trip included), short enough to never go stale */
export const LOOK_COOKIE_MAX_AGE = 600;

export interface LookHint {
  theme: string;
  mode: string;
}

const NAME = /^[a-z][a-z0-9]{0,31}$/;

/** The cookie's value for a look (the account's preferences' `appearance`); null without a theme and a mode */
export function lookHintValue(look: { theme?: string | null; mode?: string | null } | null | undefined): string | null {
  return look?.theme && look.mode && NAME.test(look.theme) && NAME.test(look.mode) ? `${look.theme}.${look.mode}` : null;
}

/** The look in a Cookie header (or `document.cookie`), if any. The app still checks both names against its themes. */
export function lookHintIn(cookies: string | null | undefined): LookHint | null {
  const [theme, mode, ...rest] = (cookieValue(cookies, LOOK_COOKIE) ?? "").split(".");
  return theme && mode && !rest.length && NAME.test(theme) && NAME.test(mode) ? { theme, mode } : null;
}
