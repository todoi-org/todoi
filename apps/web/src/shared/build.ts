// Which Todoi is running: its version (package.json), and the commit and the build time, stamped by vite.config.ts into
// the client and the server bundles. `npm run dev:api` runs the server source through tsx, without Vite, so its commit
// reads "dev".
import { version } from "../../package.json";

declare const __TODOI_BUILD__: { sha: string; builtAt: string } | undefined;

export const BUILD: { version: string; sha: string; builtAt: string | null } = {
  version,
  ...(typeof __TODOI_BUILD__ === "undefined" ? { sha: "dev", builtAt: null } : __TODOI_BUILD__),
};

/** The commit as people quote it, its first 7 characters; null when the build knows none (made without the repository's .git) */
export const shortSha = (sha: string) => (/^[0-9a-f]{40}$/.test(sha) ? sha.slice(0, 7) : sha === "unknown" ? null : sha);

/** When this build was made and from which commit, under the version in Settings › Help */
export function buildLine({ sha, builtAt }: Pick<typeof BUILD, "sha" | "builtAt"> = BUILD): string {
  if (!builtAt) return "Development build";
  const commit = shortSha(sha);
  return `Built ${new Date(builtAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}${commit ? ` from commit ${commit}` : ""}`;
}
