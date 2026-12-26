import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, expect, it, vi, type TestContext } from "vitest";

import { fakeR2 } from "../../../tests/integration/fakeR2";
import { SNIFF_BYTES } from "../../shared/uploads";
import { localUploads } from "./localUploads";
import { r2Uploads } from "./r2Uploads";
import { thumbKeyOf, uploads, viewKeyOf } from "./uploadStore";

// The spending guard has its own tests (r2Guard.integration.test.ts); here it only counts what it was asked.
function openGuard() {
  const asked: string[] = [];
  return { asked, guard: { reserve: async (cls: "A" | "B") => void asked.push(cls), released: async () => {} } };
}

// Exercise SDK request construction, errors, ranges and streaming on loopback only.
async function bucket({ onTestFinished }: TestContext) {
  const r2 = await fakeR2();
  onTestFinished(r2.close);
  return r2Uploads(r2.settings, openGuard().guard);
}

async function disk({ onTestFinished }: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "todoi-test-uploads-"));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  return localUploads(directory);
}

for (const setup of [disk, bucket]) describe(setup.name, () => {
  it("serves the original from byte zero, replaces derived files and cleans up all three", async (ctx) => {
    const store = await setup(ctx), api = uploads(store);
    await api.checkUploadStore();
    const bytes = randomBytes(200000);
    const key = await api.saveUpload(bytes);
    await expect(api.saveUpload(Buffer.from("collision"), key)).rejects.toThrow();
    expect(Buffer.from((await api.uploadHead(key))!)).toEqual(bytes.subarray(0, 16));
    const opened = (await api.openUpload(key))!;
    expect(opened.size).toBe(bytes.length);
    expect(Buffer.from(opened.head)).toEqual(bytes.subarray(0, SNIFF_BYTES));
    expect(Buffer.from(await new Response(opened.stream).arrayBuffer()).equals(bytes)).toBe(true);
    const input = (await api.uploadImageInput(key))!;
    expect(bytes.equals(typeof input === "string" ? await readFile(input) : input)).toBe(true);
    expect(await api.derivedBytesOf(key)).toBe(0);
    await api.saveDerived(bytes, thumbKeyOf(key));
    await api.saveDerived(bytes.subarray(0, 10), thumbKeyOf(key));
    await api.saveDerived(bytes.subarray(0, 20), viewKeyOf(key));
    expect(await api.derivedBytesOf(key)).toBe(30);
    const listed = [];
    for await (const file of store.list()) listed.push(file);
    expect(listed.sort((a, b) => a.size - b.size)).toEqual([{ key: thumbKeyOf(key), size: 10 }, { key: viewKeyOf(key), size: 20 }, { key, size: 200000 }]);
    await api.removeUpload(key);
    await api.removeUpload(key);
    expect(await api.derivedBytesOf(key)).toBe(0);
    expect(await api.uploadExists(key)).toBe(false);
    expect(await api.readUpload(key)).toBeNull();
    expect(await api.openUpload(key)).toBeNull();
    expect(await api.uploadHead(key)).toBeNull();
    await expect(api.saveUpload(bytes, "../outside")).rejects.toThrow("Invalid upload key");
  });

  it("distinguishes empty files from missing files", async (ctx) => {
    const api = uploads(await setup(ctx));
    const key = await api.saveUpload(new Uint8Array());
    expect(await api.uploadExists(key)).toBe(true);
    expect(await api.uploadHead(key)).toHaveLength(0);
    const opened = (await api.openUpload(key))!;
    expect(opened.size).toBe(0);
    await opened.stream.cancel();
  });
});

it("propagates R2 access failures to readers and cleanup", async (ctx) => {
  const api = uploads(await bucket(ctx));
  for (const operation of [api.readUpload, api.uploadExists, api.removeUpload]) await expect(operation("denied")).rejects.toThrow();
});

describe("requests to R2", () => {
  async function setup({ onTestFinished }: TestContext) {
    const r2 = await fakeR2(), { asked, guard } = openGuard();
    onTestFinished(r2.close);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    return { r2, asked, warn, store: r2Uploads(r2.settings, guard) };
  }

  it("ask the guard before every attempt, retries included, and give up after three", async (ctx) => {
    const { r2, asked, store, warn } = await setup(ctx);
    r2.files.set("key", Buffer.from("bytes"));
    r2.faults.push({ method: "GET", status: 500 }, { method: "GET", status: 503 });
    expect((await store.read("key"))?.toString()).toBe("bytes");
    expect([asked.length, r2.requests.length]).toEqual([3, 3]);
    // Named by operation and request, never by key or credential
    expect(warn.mock.calls.flat().join()).not.toMatch(/"key"|test/);
    r2.faults.push(...Array.from({ length: 4 }, () => ({ method: "GET", status: 500 })));
    await expect(store.read("key")).rejects.toThrow();
    expect([asked.length, r2.requests.length]).toEqual([6, 6]);
  });

  it("don't leave when the guard refuses", async (ctx) => {
    const { r2 } = await setup(ctx);
    const store = r2Uploads(r2.settings, { reserve: async () => { throw new Error("refused"); }, released: async () => {} });
    for (const run of [() => store.read("key"), () => store.size("key"), () => store.put("key", Buffer.from("x"), false), () => store.open("key")]) await expect(run()).rejects.toThrow("refused");
    expect(r2.requests).toEqual([]);
    // Free at Cloudflare, so a paused server still cleans up
    await store.remove("key");
    expect(r2.requests).toEqual(["DELETE key"]);
  });

  it("know their own upload again when its answer was lost, and never take another's for it", async (ctx) => {
    const { r2, store } = await setup(ctx);
    r2.faults.push({ method: "PUT", after: true });
    await store.put("key", Buffer.from("mine"), false);
    expect(r2.requests).toEqual(["PUT key", "PUT key", "HEAD key"]);
    r2.files.set("taken", Buffer.from("theirs"));
    r2.faults.push({ method: "PUT", status: 500 });
    await expect(store.put("taken", Buffer.from("mine"), false)).rejects.toMatchObject({ $metadata: { httpStatusCode: 412 } });
    expect(r2.files.get("taken")!.toString()).toBe("theirs");
  });
});
