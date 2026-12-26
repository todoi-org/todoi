import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loggedPath, maskKeys, requestLog } from "./requestLog";

const ORIGIN = "https://staging.example.com";

const logged = (url: string) => loggedPath(new Request(url));

describe("what the request log shows of an address", () => {
  it("leaves out the query string and the fragment, which carry emailed tokens, log-in codes and search terms", () => {
    expect(logged(`${ORIGIN}/api/search?q=salary%20review`)).toBe("/api/search");
    expect(logged(`${ORIGIN}/reset?token=t0k3n#top`)).toBe("/reset");
    expect(logged(`${ORIGIN}/api/auth/callback/github?code=abc&state=xyz`)).toBe("/api/auth/callback/github");
    expect(logged(`${ORIGIN}/inbox#item`)).toBe("/inbox");
    expect(logged(ORIGIN)).toBe("/");
    expect(logged("http://localhost:3000/api/health")).toBe("/api/health");
  });

  it("masks the key of a link that is its own key, wherever the path goes on", () => {
    expect(logged(`${ORIGIN}/api/feeds/calendar/Zq3-x_9TbLmN0pQr.ics`)).toBe("/api/feeds/calendar/:token");
    expect(logged(`${ORIGIN}/api/auth/reset-password/t0k3n?callbackURL=%2Freset`)).toBe("/api/auth/reset-password/:token");
    expect(logged(`${ORIGIN}/i/V1StGXR8_Z5jdHi6B-myT`)).toBe("/i/:code");
    expect(maskKeys("/api/invites/V1StGXR8_Z5jdHi6B-myT")).toBe("/api/invites/:code");
    expect(maskKeys("/api/invites/V1StGXR8_Z5jdHi6B-myT/accept")).toBe("/api/invites/:code/accept");
    // Refused under /api/v1 (apiV1.ts), but logged before the refusal.
    expect(maskKeys("/api/v1/invites/V1StGXR8_Z5jdHi6B-myT/request")).toBe("/api/v1/invites/:code/request");
  });

  it("masks by the path Hono routes on, so percent-encoding can't carry a key past the mask, and keeps a line one line", () => {
    expect(logged(`${ORIGIN}/api/%66eeds/calendar/Zq3-x_9TbLmN0pQr.ics`)).toBe("/api/feeds/calendar/:token");
    expect(logged(`${ORIGIN}/%69/V1StGXR8_Z5jdHi6B-myT`)).toBe("/i/:code");
    expect(logged(`${ORIGIN}/api/items/a%0A--%3E%20GET%20/forged`)).toBe("/api/items/a%0A--%3E%20GET%20/forged");
  });

  it("keeps every other path as it is", () => {
    for (const path of ["/api/invites", "/api/items/epd5vjxy38", "/api/projects/7SpNP1vU6eJE33e-_VnC0/invites", "/api/auth/reset-password", "/xwk9err5ms", "/api/feeds"]) expect(maskKeys(path)).toBe(path);
  });
});

describe("the request log", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("writes a line as a request comes in and one as it leaves, with its status, never the key or query", async () => {
    vi.stubEnv("NO_COLOR", "1");
    const lines: string[] = [];
    const app = new Hono().use(requestLog((line) => lines.push(line))).get("/api/feeds/calendar/:file", (c) => c.text("BEGIN:VCALENDAR"));
    await app.request("/api/feeds/calendar/Zq3-x_9TbLmN0pQr.ics?nocache=1");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe("<-- GET /api/feeds/calendar/:token");
    expect(lines[1]).toMatch(/^--> GET \/api\/feeds\/calendar\/:token 200 \d+m?s$/);
    expect(lines.join("\n")).not.toMatch(/Zq3|nocache/);
  });

  it("colours the status as Hono's logger did, unless NO_COLOR is set", async () => {
    vi.stubEnv("NO_COLOR", undefined);
    const lines: string[] = [];
    const app = new Hono().use(requestLog((line) => lines.push(line))).get("/gone", (c) => c.text("Not found", 404));
    await app.request("/gone");
    expect(lines[1]).toContain(" \x1b[33m404\x1b[0m ");
  });
});
