import { describe, expect, it } from "vitest";

import { cookiePrefsIn, cookiePrefsValue, cookieValue } from "./cookiePrefs";

describe("cookieValue", () => {
  it("reads one cookie by its exact name", () => {
    expect(cookieValue("a=1; td-home=guest; b=2", "td-home")).toBe("guest");
    expect(cookieValue("xtd-home=guest; td-home-2=x", "td-home")).toBeNull();
    expect(cookieValue(undefined, "td-home")).toBeNull();
  });
});

describe("cookie choices", () => {
  it("accept everything until the browser says otherwise", () => {
    expect(cookiePrefsIn(undefined)).toEqual({ home: true, device: true });
    expect(cookiePrefsIn("td-home=guest")).toEqual({ home: true, device: true });
    expect(cookiePrefsValue({ home: true, device: true })).toBeNull();
  });
  it("round-trip what was turned off", () => {
    for (const prefs of [{ home: false, device: true }, { home: true, device: false }, { home: false, device: false }]) {
      expect(cookiePrefsIn(`a=1; td-cookies=${cookiePrefsValue(prefs)}`)).toEqual(prefs);
    }
  });
  it("ignore names they don't know", () => {
    expect(cookiePrefsIn("td-cookies=later.device")).toEqual({ home: true, device: false });
  });
});
