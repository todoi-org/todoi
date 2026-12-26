// A tab still running the build from before a deploy asks for that build's chunks (SettingsScreen-<old hash>.js),
// which the new deploy no longer has: the server answers 404 and the import fails. A reload brings the new build;
// once per half minute, so a chunk that is missing for another reason can't reload the tab in a loop. Offline, a
// chunk fails for want of a connection, not a deploy, and a reload would trade the app for the browser's offline
// page: the tab stays, and the screen that needed the chunk says so (RouteError.tsx) and reloads on reconnect.
const KEY = "td-stale-build-reload";
const GUARD_MS = 30_000;

/** The browsers' words for a module that couldn't be loaded (Chrome, Safari, Firefox) and Vite's for its CSS. */
export const isStaleBuildError = (e: unknown) => e instanceof Error && /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(e.message);

interface ReloadDeps {
  storage: Pick<Storage, "getItem" | "setItem">;
  reload: () => void;
  now: number;
  online: boolean;
}

/** Reload to the new build, unless this tab already did within the guard; true when it reloads. */
export function reloadForNewBuild({ storage, reload, now, online }: ReloadDeps = { storage: sessionStorage, reload: () => location.reload(), now: Date.now(), online: navigator.onLine }): boolean {
  if (!online) return false;
  let last = 0;
  try {
    last = Number(storage.getItem(KEY) ?? 0) || 0;
  } catch {
    return false;
  }
  if (now - last < GUARD_MS) return false;
  try {
    storage.setItem(KEY, String(now));
  } catch {
    return false;
  }
  reload();
  return true;
}

/** Vite's signal that a dynamic import or its preload failed: reload once instead of showing an error. Not
 * reloading lets the error through, to the screen's error state. */
export function installStaleBuildRecovery() {
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadForNewBuild()) event.preventDefault();
  });
}

/** How long a part waits for the page to go before it takes the reload as canceled. */
const RELOAD_WAIT_MS = 10_000;

/**
 * A lazy part's loader that waits while the tab reloads: once the preloadError handler above has started a reload
 * (and so prevented the error), Vite's import answers `undefined`; the part then doesn't show, instead of failing on
 * the missing module for the moment before the page goes. A tab still here after that wait stayed (the leave guard's
 * prompt was answered Stay): the part fails as a stale build, so its screen or boundary offers Reload instead of
 * loading forever (reloadForNewBuild's guard keeps it from reloading again by itself).
 */
export const whileReloading =
  <T,>(load: () => Promise<T | undefined>, waitMs = RELOAD_WAIT_MS) =>
  () =>
    load().then(
      (m) =>
        m ??
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new TypeError("Failed to fetch dynamically imported module: the reload to the new build was canceled")), waitMs),
        ),
    );
