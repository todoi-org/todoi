import { describe, expect, it } from "vitest";

import { deploymentOf } from "./deployment";

describe("which deployment an address is", () => {
  it("goes by the host", () => {
    expect(deploymentOf("http://localhost:5173")).toBe("local");
    expect(deploymentOf("http://tasks.local")).toBe("local");
    expect(deploymentOf("https://staging.example.com")).toBe("staging");
    expect(deploymentOf("https://tasks.example.com")).toBe("live");
    expect(deploymentOf("not a url")).toBe("live");
  });
});
