// playwright.layout.config.ts
// Dev-only Playwright layout verification. Not run in CI.
// Starts the Next.js dev server, signs up/creates an org, then checks each
// dashboard page at several viewports for:
//   - no horizontal page overflow (scrollWidth <= innerWidth)
//   - content left edge matches the sidebar strategy (single offset, no double)
//   - no card overflows the viewport
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : 1,
  reporter: "list",
  timeout: 180000,
  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    // Always start a fresh dev server so the in-memory rate limiter resets
    // between runs (it is keyed by email and lives in the server process).
    reuseExistingServer: false,
    timeout: 120000,
  },
  projects: [
    {
      name: "chromium",
      use: devices["Desktop Chrome"],
    },
  ],
});
