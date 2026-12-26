import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.integration.test.ts"],
    environment: "node",
    setupFiles: ["tests/integration/setup.ts"],
    hookTimeout: 30_000,
    // On a busy machine a test can take more than the default 5 s.
    testTimeout: 30_000,
    // Each file holds up to 11 connections (the app's pool of 10 and setup.ts's own), and PostgreSQL allows 100 by
    // default: a worker per core ran out of them (53300, "Todoi can't reach its database"). Four leave room for a second run.
    maxWorkers: 4,
  },
});
