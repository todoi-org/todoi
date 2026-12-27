// Settings › Cookies: this browser's choice of optional cookies (shared/cookiePrefs.ts). The choice is kept
// in a cookie, so the server sees it too. Turning a cookie off removes it at once; turning it on lets its
// owner set it again: the device name here, the returning-visit hint by the server on the next request.
import { nanoid } from "nanoid";
import { useCallback, useState } from "react";

import { ROOT_PATH } from "../basePath";
import { COOKIE_PREFS_COOKIE, cookiePrefsIn, cookieValue, cookiePrefsValue, type CookiePrefs, type OptionalCookie } from "../../shared/cookiePrefs";
import { DEVICE_COOKIE } from "../../shared/device";
import { HOME_COOKIE, HOME_COOKIE_MAX_AGE } from "../../shared/homeHint";

const COOKIE_OF: Record<OptionalCookie, string> = { home: HOME_COOKIE, device: DEVICE_COOKIE };

/** Set a cookie for as long as browsers keep one (400 days), or remove it (`null`). */
export function writeCookie(name: string, value: string | null) {
  document.cookie = `${name}=${value ?? ""}; path=${ROOT_PATH}; max-age=${value == null ? 0 : HOME_COOKIE_MAX_AGE}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
}

/** Name this browser once (unless it turned that off), so the server's nudges skip the browser a write came from (shared/device.ts). */
export function nameDevice() {
  if (cookieValue(document.cookie, DEVICE_COOKIE) || !cookiePrefsIn(document.cookie).device) return;
  writeCookie(DEVICE_COOKIE, nanoid());
}

export function useCookiePrefs(): [CookiePrefs, (name: OptionalCookie, on: boolean) => void] {
  const [prefs, setPrefs] = useState(() => cookiePrefsIn(document.cookie));
  const set = useCallback((name: OptionalCookie, on: boolean) => {
    const next = { ...cookiePrefsIn(document.cookie), [name]: on };
    writeCookie(COOKIE_PREFS_COOKIE, cookiePrefsValue(next));
    if (!on) writeCookie(COOKIE_OF[name], null);
    else if (name === "device") nameDevice();
    setPrefs(next);
  }, []);
  return [prefs, set];
}
