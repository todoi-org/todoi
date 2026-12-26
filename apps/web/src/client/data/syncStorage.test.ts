// Device storage that fails: the person is told so in plain words, and a later call tries to open it again.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Storage the browser closed and won't open again: every `open` throws at once, as Firefox and Chrome can. */
const open = vi.fn(() => { throw new DOMException("Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.", "InvalidStateError"); });

beforeEach(() => {
  vi.resetModules();
  open.mockClear();
  vi.stubGlobal("indexedDB", { open });
});
afterEach(() => vi.unstubAllGlobals());

describe("device storage that fails", () => {
  it("names the failure in plain words, and leaves other errors alone", async () => {
    const { deviceStorageMessage, readMeta } = await import("./syncStorage");
    const error = await readMeta("writer").catch((e: unknown) => e);
    expect(deviceStorageMessage(error)).toBe("The browser closed Todoi's storage on this device.");
    // The same kind of error from elsewhere (a canceled request is an AbortError too) isn't storage's to explain.
    expect(deviceStorageMessage(new DOMException("The operation was aborted.", "AbortError"))).toBeUndefined();
    expect(deviceStorageMessage(new DOMException("The database connection is closing.", "InvalidStateError"))).toBeUndefined();
    expect(deviceStorageMessage(new TypeError("Failed to fetch"))).toBeUndefined();
  });

  it("tries to open it again on the next call rather than keeping the failure", async () => {
    const { readMeta } = await import("./syncStorage");
    await expect(readMeta("writer")).rejects.toThrow("closing");
    await expect(readMeta("writer")).rejects.toThrow("closing");
    expect(open).toHaveBeenCalledTimes(2);
  });
});
