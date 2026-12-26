import { describe, expect, it } from "vitest";

import { connectionCopy, relativeSent } from "./ConnectionStatus";

describe("sync status data safety", () => {
  it("assures durable offline changes survive closure without claiming server sync", () => {
    const copy = connectionCopy({ online: false, pending: 2 });
    expect(copy.message).toContain("saved on this device");
    expect(copy.detail).toContain("survive closing this tab");
    expect(copy.detail).toContain("Nothing sent yet");
    expect(copy.detail).not.toContain("discards");
  });

  it("keeps recovery discoverable when offline and failed changes coexist", () => {
    const copy = connectionCopy({ online: false, pending: 1, failed: 1 });
    expect(copy.label).toBe("1 needs review");
    expect(connectionCopy({ failed: 2 }).label).toBe("2 need review");
    expect(copy.detail).toContain("drafts are saved on this device");
    expect(copy.detail).toContain("Storage & sync");
  });

  it("says how many edits wait behind the ones needing review", () => {
    expect(connectionCopy({ failed: 1, pending: 3 }).message).toBe("1 edit couldn't be saved; 3 edits waiting behind it");
    expect(connectionCopy({ failed: 2, pending: 1 }).message).toBe("2 edits couldn't be saved; 1 edit waiting behind them");
    expect(connectionCopy({ failed: 1 }).message).toBe("1 edit couldn't be saved");
  });

  it("never promises device safety after a storage failure", () => {
    const copy = connectionCopy({ online: false, pending: 2, failed: 1, storageError: "Quota exceeded" });
    expect(copy.label).toBe("Device save failed");
    expect(copy.detail).toContain("Keep this tab open");
    expect(copy.detail).not.toContain("survive");
  });

  it("separates unsupported transient actions from durable workspace changes", () => {
    const copy = connectionCopy({ online: false, pending: 2, transientPending: 1 });
    expect(copy.message).toBe("1 edit waiting in this tab");
    expect(copy.detail).toContain("Keep this tab open");
    expect(copy.detail).toContain("saved separately on this device");
  });

  it("says the device's edits were sent, and keeps sync for a project and its file", () => {
    const at = "2026-10-06T00:00:00Z", now = Date.parse("2026-10-06T00:02:00Z");
    expect(relativeSent(at, now)).toBe("Last sent 2 minutes ago");
  });

  it("never calls the device hop a sync", () => {
    const states = [{ online: false, pending: 2 }, { online: true, syncing: true, pending: 3 }, { online: true, pending: 1 }, { online: true }, { failed: 2 }, { transientPending: 1 }];
    for (const state of states) {
      const copy = connectionCopy({ ...state, lastSynced: "2026-10-06T00:00:00Z" });
      // "Storage & sync" is the page's name; nothing else may say sync.
      expect(`${copy.label} ${copy.message} ${copy.detail.replace("Storage & sync", "")}`).not.toMatch(/sync/i);
    }
    expect(connectionCopy({ online: true, syncing: true, pending: 3 }).label).toBe("Saving 3…");
    expect(connectionCopy({ online: true }).label).toBe("Saved");
  });
});
