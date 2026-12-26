import { afterEach, describe, expect, it, vi } from "vitest";

import { BUILD } from "../shared/build";
import { app } from "./app";
import { maskKeys } from "./requestLog";

describe("the API's response headers", () => {
  it("hardens every response, refusals included", async () => {
    for (const path of ["/api/health", "/api/not-a-route"]) {
      const { headers } = await app.request(path);
      expect(Object.fromEntries(["x-content-type-options", "x-frame-options", "referrer-policy", "cross-origin-resource-policy", "strict-transport-security"].map((name) => [name, headers.get(name)]))).toEqual({
        "x-content-type-options": "nosniff",
        "x-frame-options": "SAMEORIGIN",
        "referrer-policy": "no-referrer",
        "cross-origin-resource-policy": "same-origin",
        "strict-transport-security": "max-age=15552000",
      });
    }
  });
});

describe("/api/health", () => {
  it("names the running build, so a deploy and a bug report can be matched to a commit", async () => {
    const res = await app.request("/api/health");
    // The image's build stamps the commit and time (vite.config.ts); unbundled, as here, it reads "dev".
    expect(await res.json()).toEqual({ ok: true, build: BUILD });
    expect(BUILD.version).toBeTruthy();
    expect(BUILD.sha).toBeTruthy();
  });
});

describe("the request log (requestLog.ts)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes the path alone, the feed's token masked, also when the path is percent-encoded", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    for (const path of ["/api/feeds/calendar/Zq3-x_9TbLmN0pQr.ics?nocache=1", "/api/%66eeds/calendar/Zq3-x_9TbLmN0pQr.ics"]) expect((await app.request(path)).status).toBe(404);
    const lines = log.mock.calls.map(([line]) => String(line));
    expect(lines.filter((line) => /^(<--|-->) GET \/api\/feeds\/calendar\/:token\b/.test(line))).toHaveLength(4);
    expect(lines.join("\n")).not.toMatch(/Zq3|nocache/);
  });

  it("masks the key of every route whose path holds one, so a new keyed route can't slip into the log", () => {
    const keyed = app.routes.map((r) => r.path).filter((path) => /:(code|token|secret)\b/.test(path));
    expect(keyed).toContain("/api/invites/:code/accept");
    for (const path of keyed) expect(maskKeys(path.replace(/:(code|token|secret)\b/g, "Sample-key_123")), path).not.toContain("Sample-key_123");
  });
});
