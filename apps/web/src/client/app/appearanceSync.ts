// Appearance per account (DESIGN.md › Appearance preferences). The look is kept with the account's
// preferences (shared/prefs.ts › appearance), so it follows the person to every device; this browser's copy
// (`td-appearance`, design/core/appearance.ts) is only the cache the first paint comes from. Once the account's
// preferences load, its look replaces the cached one. An account without a look yet takes this browser's, once, so
// nobody loses theirs, unless the cached look is another account's (a shared computer): then it starts from the
// defaults. Every edit is cached at once and queued for the account like the other preferences (the sync outbox,
// so offline too); the last edit wins.
import { useEffect } from "react";

import type { StoredAppearance } from "../../shared/prefs";
import { api, unwrap } from "../data/api";
import { adoptAppearance, appearanceSnapshot, cacheAppearance, isDefaultAppearance, onAppearanceEdit } from "../design/core/appearance";
import { notifyFailure } from "./feedback";

/** Which account the cached look belongs to; absent until this browser has synced a look with one. */
export const APPEARANCE_ACCOUNT_KEY = "td-appearance-account";
/**
 * Dev only: the browser tests pin the look they preload (tests/e2e/helpers.ts › useScope, signIn). Parallel tests
 * share the seeded accounts, so without it one test's look would reach another through the account.
 */
const PINNED_KEY = "td-appearance-pinned";

export type AppearanceStep = "adopt" | "defaults" | "upload" | "keep";

/**
 * What the account's look means for this browser, once its preferences load: the account's look is adopted; without
 * one, a look cached for another account gives way to the defaults, and this browser's own (or an unclaimed) look is
 * saved to the account unless it is the defaults (nothing to keep).
 */
export function appearanceStep(stored: StoredAppearance | null, cachedFor: string | null, userId: string, cachedIsDefault: boolean): AppearanceStep {
  if (stored) return "adopt";
  if (cachedFor && cachedFor !== userId) return "defaults";
  return cachedIsDefault ? "keep" : "upload";
}

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const claim = (userId: string) => {
  try {
    localStorage.setItem(APPEARANCE_ACCOUNT_KEY, userId);
  } catch {
    // No storage: the look lasts for this visit, and the account still has it.
  }
};
const pinned = () => import.meta.env.DEV && read(PINNED_KEY) === "1";

/** The signed-in account once its look has synced: edits go there. Before that they stay here, as the account's look is on its way. */
let account: string | null = null;
let saving = 0;
let queued = false;

function save() {
  saving++;
  api.api.me.prefs
    .$patch({ json: { appearance: appearanceSnapshot() } })
    .then((r) => unwrap(r))
    .catch((err: unknown) => notifyFailure(err, "Couldn't save your Appearance to your account: "))
    .finally(() => saving--);
}
/** One save for the edits of one task (a reset, a theme with its slot), with the look as it is then. */
function queueSave() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    save();
  });
}

/** The account's preferences loaded (or changed on another device): bring the look in step. */
export function syncAppearance(userId: string, stored: StoredAppearance | null) {
  if (pinned()) return;
  const step = appearanceStep(stored, read(APPEARANCE_ACCOUNT_KEY), userId, isDefaultAppearance(appearanceSnapshot()));
  // An edit on its way to the account is newer than the copy that just loaded.
  if (step === "adopt" && !saving && !queued) adoptAppearance(stored);
  else if (step === "defaults") adoptAppearance(null);
  else if (step === "upload" && account !== userId) queueSave();
  claim(userId);
  account = userId;
}

/**
 * The account's look for a page about to load (a log-in continuing: app/auth/AuthScreens.tsx), cached for that load's
 * first paint while this page keeps its own, so the look changes once, with the page. Only where the load would
 * replace the cached look anyway (adopt, defaults); an upload waits for the load.
 */
export function cacheAppearanceForLoad(userId: string, stored: StoredAppearance | null) {
  if (pinned()) return;
  const step = appearanceStep(stored, read(APPEARANCE_ACCOUNT_KEY), userId, isDefaultAppearance(appearanceSnapshot()));
  if (step !== "adopt" && step !== "defaults") return;
  cacheAppearance(step === "adopt" ? stored : null);
  claim(userId);
}

onAppearanceEdit(() => {
  if (!account || pinned()) return;
  claim(account);
  queueSave();
});

/** Keep the look in step with the signed-in account (guests are accounts too); `stored` is its preferences' look. */
export function useAppearanceSync(userId: string | undefined, stored: StoredAppearance | null | undefined) {
  useEffect(() => {
    // Another account, or none: edits wait for that account's look.
    if (account !== userId) account = null;
  }, [userId]);
  useEffect(() => {
    if (userId && stored !== undefined) syncAppearance(userId, stored);
  }, [userId, stored]);
}
