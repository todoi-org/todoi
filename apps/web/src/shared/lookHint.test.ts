import { describe, expect, it } from "vitest";

import { lookHintIn, lookHintValue } from "./lookHint";

describe("the look a log-in carries", () => {
  it("holds the theme and the mode, and nothing else", () => {
    expect(lookHintValue({ theme: "rounded", mode: "dark", slots: { "rounded-dark": { background: "#000000" } } } as never)).toBe("rounded.dark");
    expect(lookHintIn("a=1; td-look=rounded.dark; td-home=account")).toEqual({ theme: "rounded", mode: "dark" });
  });
  it("is left out for an account without a look", () => {
    expect(lookHintValue(null)).toBeNull();
    expect(lookHintValue({ theme: "minimal" })).toBeNull();
  });
  it("never carries anything but two plain names", () => {
    expect(lookHintValue({ theme: "rounded; Path=/x", mode: "dark" })).toBeNull();
    expect(lookHintIn("td-look=rounded.dark.extra")).toBeNull();
    expect(lookHintIn("td-look=Rounded.dark")).toBeNull();
    expect(lookHintIn("td-look=")).toBeNull();
    expect(lookHintIn("xtd-look=rounded.dark")).toBeNull();
    expect(lookHintIn(undefined)).toBeNull();
  });
});
