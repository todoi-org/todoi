import { expect, it } from "vitest";

import { basePathOf, withoutBase } from "./basePath";

it("reads the path from an address", () => {
  expect(basePathOf("https://example.com")).toBe("");
  expect(basePathOf("https://example.com/")).toBe("");
  expect(basePathOf("https://example.com/todoi")).toBe("/todoi");
  expect(basePathOf("https://example.com/tools/todoi/")).toBe("/tools/todoi");
});

it("takes the path off, and leaves other paths alone", () => {
  expect(withoutBase("/inbox?item=1", "")).toBe("/inbox?item=1");
  expect(withoutBase("/todoi", "/todoi")).toBe("/");
  expect(withoutBase("/todoi?v=board", "/todoi")).toBe("/?v=board");
  expect(withoutBase("/todoi/", "/todoi")).toBe("/");
  expect(withoutBase("/todoi/api/items", "/todoi")).toBe("/api/items");
  expect(withoutBase("/todoist/inbox", "/todoi")).toBe("/todoist/inbox");
  expect(withoutBase("/api/health", "/todoi")).toBe("/api/health");
});
