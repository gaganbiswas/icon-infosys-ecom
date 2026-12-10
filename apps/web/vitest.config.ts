import { defineConfig } from "vitest/config";

// Unit tests for the storefront's pure helpers; pages are covered by Playwright (e2e/).
export default defineConfig({
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
