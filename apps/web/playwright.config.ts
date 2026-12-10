import { defineConfig, devices } from "@playwright/test";

/**
 * Storefront end-to-end tests (§8). They run against a running stack with the seeded catalogue:
 * `npm run dev` and `npm run db:seed`, then `npm run test:e2e`. E2E_BASE_URL points them elsewhere.
 * Phones are emulated in Chromium (viewport, touch, user agent); PLAYWRIGHT_CHANNEL=chrome uses
 * the installed Chrome instead of Playwright's own download.
 */
const channel = process.env.PLAYWRIGHT_CHANNEL;
const chromium = { browserName: "chromium" as const, ...(channel ? { channel } : {}) };

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "iphone-se", use: { ...devices["iPhone SE"], ...chromium } },
    { name: "pixel-7", use: { ...devices["Pixel 7"], ...chromium } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...chromium } },
  ],
});
