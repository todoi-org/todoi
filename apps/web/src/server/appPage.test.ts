import { describe, expect, it } from "vitest";

import { appDocument, builtFor, isBuildFile } from "./appPage";

it("marks the pages of a server where sign-up isn't open", () => {
  expect(appDocument('<html lang="en">', "invite")).toBe('<html data-sign-up="invite" lang="en">');
  expect(appDocument('<html lang="en">', "closed")).toBe('<html data-sign-up="closed" lang="en">');
  expect(appDocument('<html lang="en">', "open")).toBe('<html lang="en">');
});

it("tells a build for another path apart", () => {
  const page = (base: string) => `<script type="module" crossorigin src="${base}/assets/index-x.js"></script>`;
  expect(builtFor(page(""), "")).toBe(true);
  expect(builtFor(page("/todoi"), "/todoi")).toBe(true);
  expect(builtFor(page(""), "/todoi")).toBe(false);
  expect(builtFor(page("/todoi"), "")).toBe(false);
});

describe("isBuildFile", () => {
  it("names the build's files, which a missing one answers with a 404", () => {
    for (const p of ["/assets/SettingsScreen-BTw2jIzY.js", "/assets/index-x.css", "/sw.js", "/assets/x.js.map", "/assets/font.woff2", "/favicon/old.png", "/icons/icon-1024.PNG", "/nope/missing.svg", "/manifest.webmanifest"]) expect(isBuildFile(p), p).toBe(true);
    // A mistyped Markdown path must not answer the app shell, which a script would read as the file.
    for (const p of ["/docs/api.md", "/typo.md", "/nothing.MD"]) expect(isBuildFile(p), p).toBe(true);
  });
  it("leaves deep links and pages to the app", () => {
    for (const p of ["/", "/inbox", "/epd5vjxy38", "/settings", "/i/abc123"]) expect(isBuildFile(p), p).toBe(false);
  });
});
