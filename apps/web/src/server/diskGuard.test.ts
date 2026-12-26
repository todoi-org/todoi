import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";

vi.mock("./env", () => ({ env: { DISK_GUARD: true }, DEV: false }));
vi.mock("./db", () => ({ db: {} }));
vi.mock("./email", () => ({}));
vi.mock("./jobs", () => ({}));
const { diskGuard, DISK_STOP, LARGE_WRITE_BYTES } = await import("./diskGuard");

const appWith = (free: number | Error, enabled = true) => {
  let reads = 0;
  const read = async () => {
    reads++;
    if (free instanceof Error) throw free;
    return { free, total: 1 };
  };
  const app = new Hono().use("*", diskGuard({ enabled, read })).all("*", (c) => c.text("ok"));
  return { app, reads: () => reads };
};
const send = async (app: Hono, method: string, path: string, bytes = 0) => (await app.request(path, { method, ...(bytes ? { body: "x".repeat(bytes), headers: { "content-length": String(bytes) } } : {}) })).status;
const large = LARGE_WRITE_BYTES + 1;

describe("the disk guard", () => {
  it("refuses new guests and large writes on a nearly full disk, and nothing else", async () => {
    const { app, reads } = appWith(DISK_STOP - 0.01);
    expect(await send(app, "PATCH", "/api/items/1", large)).toBe(503);
    expect(await send(app, "POST", "/api/auth/sign-in/anonymous", 2)).toBe(503);
    expect(await send(app, "PATCH", "/api/items/1", 500)).toBe(200);
    expect(await send(app, "POST", "/api/auth/sign-in/email", 90)).toBe(200);
    expect(await send(app, "DELETE", "/api/items/1", large)).toBe(200);
    expect(await send(app, "GET", "/api/me")).toBe(200);
    // One look at the disk answers for a while.
    expect(reads()).toBe(1);
  });
  it("counts a body sent without its length as large", async () => {
    const { app } = appWith(0);
    expect((await app.request("/api/items", { method: "POST", body: "{}", headers: { "transfer-encoding": "chunked" } })).status).toBe(503);
  });
  it("lets everything through with room, when off, and when the disk can't be read", async () => {
    for (const { app } of [appWith(DISK_STOP + 0.01), appWith(0, false), appWith(new Error("no disk"))]) expect(await send(app, "PATCH", "/api/items/1", large)).toBe(200);
  });
});
