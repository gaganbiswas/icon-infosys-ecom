import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    // Integration test files share one database and empty it between tests: run files one at a time.
    fileParallelism: false,
  },
});
