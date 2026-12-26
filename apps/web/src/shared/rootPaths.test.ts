// A Project lives at the root under its slug (/epd5vjxy38), so nothing else at the root may look like one
// (docs/links.md › Rule for new routes). This walks every top-level name the app and the server answer, from
// their sources, and fails on any that isProjectSlug would take for a Project.
import { readdirSync, readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { isProjectSlug } from "./projectLinks";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const list = (path: string) => readdirSync(new URL(path, root));
const firstSegment = (path: string) => path.split("/").filter(Boolean)[0];

/** The app's routes (src/client/router.tsx): every `path: "/…"`, its first segment, params left out. */
const appRoutes = [...read("src/client/router.tsx").matchAll(/\bpath: "(\/[^"]*)"/g)]
  .map((m) => firstSegment(m[1]!))
  .filter((s): s is string => !!s && !s.startsWith("$"));

/** What the server answers at the root besides the app: static files from public/, the API, build assets. */
const serverPaths = [...list("public"), "api", "assets", "index.html"];

const all = [...new Set([...appRoutes, ...serverPaths])];

it("finds the root paths it guards, so a change in how they are declared can't empty the check", () => {
  for (const name of ["inbox", "settings", "archive", "p", "i", "login", "account-deleted"]) expect(appRoutes).toContain(name);
  for (const name of ["manifest.webmanifest", "llms.txt", "api"]) expect(serverPaths).toContain(name);
});

it("has no root path that reads as a Project slug", () => {
  // A file name counts as itself and as its stem: /abcdefgh23 and /abcdefgh23.txt are both at the root.
  const clashes = all.filter((name) => isProjectSlug(name) || isProjectSlug(name.replace(/\..*$/, "")));
  expect(clashes).toEqual([]);
});

it("would catch a root path shaped like a slug", () => {
  expect(isProjectSlug("update2345")).toBe(true);
  expect(isProjectSlug("abcdefgh23.txt".replace(/\..*$/, ""))).toBe(true);
});
