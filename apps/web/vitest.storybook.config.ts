import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { searchForWorkspaceRoot } from "vite";
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";

import { MODES, THEMES } from "./src/client/design/core/themes.ts";

// The addon assigns one fixed project name in UI mode, so use a single project
// with preview globals there. CLI runs retain the complete theme/mode matrix.
const scopes = process.env.VITEST_STORYBOOK === "true"
  ? [{ name: "storybook", initialGlobals: {} }]
  : THEMES.flatMap((theme) => MODES.map((mode) => ({
    name: `storybook-${theme.id}-${mode.id}`,
    initialGlobals: { theme: theme.id, mode: mode.id },
  })));

// A temporary checkout (a git worktree, say) links node_modules from the main one, so Vite
// must also serve files from where that link points.
const root = fileURLToPath(new URL(".", import.meta.url));
const allow = [searchForWorkspaceRoot(root), realpathSync(`${root}../../node_modules`)];

// Separate from Node unit tests and database integration tests. No API or PostgreSQL needed.
export default defineConfig({
  test: {
    projects: scopes.map(({ name, initialGlobals }) => ({
      // Every package the client imports, bundled up front (add a new one here too): Vite's scan of the whole app finds these late (they come with app code, not stories) and then
      // reloads the browser mid-run, which loads React twice ("Invalid hook call") and fails whatever story was running.
      // In a cold cache (a fresh checkout) that happened on most runs.
      optimizeDeps: {
        include: [
          "@base-ui/react/alert-dialog",
          "@base-ui/react/collapsible",
          "@base-ui/react/combobox",
          "@base-ui/react/dialog",
          "@base-ui/react/menu",
          "@base-ui/react/popover",
          "@base-ui/react/toolbar",
          "@base-ui/react/tooltip",
          "@better-auth/passkey/client",
          "@tanstack/react-query",
          "@tanstack/react-router",
          "@tanstack/react-virtual",
          "@tiptap/extension-list",
          "@tiptap/markdown",
          "@tiptap/react",
          "@tiptap/starter-kit",
          "better-auth/client/plugins",
          "better-auth/react",
          "embridge",
          "embridge-v0.2.2",
          "fflate",
          "hono/client",
          "lucide-react",
          "nanoid",
          "yaml",
          "zod",
          "zustand",
          "zustand/middleware",
          "zustand/react/shallow",
          "zustand/shallow",
        ],
      },
      server: { fs: { allow } },
      plugins: [storybookTest({
        configDir: fileURLToPath(new URL(".storybook", import.meta.url)),
        initialGlobals,
      })],
      test: {
        name,
        browser: {
          enabled: true,
          provider: playwright(),
          headless: true,
          instances: [{ browser: "chromium" as const }],
          viewport: { width: 1280, height: 800 },
        },
      },
    })),
  },
});
