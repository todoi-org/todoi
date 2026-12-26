import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { SCHEMA_PATHS, schemaAccess, schemaMissing } from "./schemaFiles";

describe("the published schemas", () => {
  // As src/server/index.ts wires them: around the static files, before the app's deep-link fallback.
  const server = new Hono();
  server.use(SCHEMA_PATHS, schemaAccess);
  server.use("*", async (c, next) => (c.req.path === "/schema/project-v1.json" ? c.json({ $id: "x" }, 200, { "Cache-Control": "no-cache" }) : next()));
  server.get(SCHEMA_PATHS, schemaMissing);
  server.get("*", (c) => c.html("<!DOCTYPE html><title>todoi</title>"));
  const headers = (res: Response) => Object.fromEntries(["access-control-allow-origin", "cache-control", "content-type"].map((h) => [h, res.headers.get(h)]));

  it("answers any site, cached for five minutes, as a JSON Schema", async () => {
    const res = await server.request("/schema/project-v1.json", { headers: { Origin: "https://example.com" } });
    expect(res.status).toBe(200);
    expect(headers(res)).toEqual({ "access-control-allow-origin": "*", "cache-control": "public, max-age=300", "content-type": "application/schema+json" });
  });
  it("answers a schema that isn't there with a 404, not the app's page", async () => {
    for (const path of ["/schema/project-v9.json", "/schema/", "/schema/project-v1.json/"]) {
      const res = await server.request(path);
      expect([path, res.status, headers(res)]).toEqual([path, 404, { "access-control-allow-origin": null, "cache-control": "no-store", "content-type": "text/plain; charset=UTF-8" }]);
    }
    expect((await server.request("/elsewhere")).status).toBe(200);
  });
});
