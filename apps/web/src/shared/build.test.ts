import { describe, expect, it } from "vitest";

import { BUILD, buildLine, shortSha } from "./build";

const SHA = "1ea8b9291f12028e87671e079f206c035a64da00";
const builtAt = "2026-12-26T12:00:00.000Z";

describe("the running build", () => {
  it("has the version of package.json, also without a build", () => {
    expect(BUILD.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(BUILD).toMatchObject({ sha: "dev", builtAt: null });
  });

  it("names the commit in short, and leaves out one it doesn't know", () => {
    expect(shortSha(SHA)).toBe("1ea8b92");
    expect(shortSha("unknown")).toBeNull();
    expect(buildLine({ sha: SHA, builtAt })).toMatch(/^Built .*2026.* from commit 1ea8b92$/);
    expect(buildLine({ sha: "unknown", builtAt })).toMatch(/^Built .*2026/);
    expect(buildLine({ sha: "unknown", builtAt })).not.toMatch(/commit|unknown/);
    expect(buildLine({ sha: "dev", builtAt: null })).toBe("Development build");
  });
});
