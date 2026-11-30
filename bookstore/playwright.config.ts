import "dotenv/config";
import { defineConfig } from "@playwright/test";

// E2E for the critical revenue flows (storefront catalog, staff auth).
// `npx playwright test` boots an isolated dev server on a random high port; staff-login
// specs read SEED_USER_PASSWORD from the environment (seeded accounts:
// owner@melio.vn, manager.nh@melio.vn, ... — see prisma/seed.ts).
// Fixed high port by default: developer machines often already occupy 3000/3100
// with unrelated apps, and reusing one makes E2E test the wrong product. It must
// be constant across worker processes; override PLAYWRIGHT_PORT when occupied.
const E2E_PORT = process.env.PLAYWRIGHT_PORT ?? "34673";
const E2E_ORIGIN = `http://localhost:${E2E_PORT}`;

export default defineConfig({
  testDir: "e2e",
  globalSetup: "e2e/global-setup.ts",
  globalTeardown: "e2e/global-teardown.ts",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: E2E_ORIGIN,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: {
    command: `npm run dev -- --port ${E2E_PORT}`,
    url: E2E_ORIGIN,
    // The auth routes validate the Origin header against APP_ORIGIN (CSRF
    // guard). The local .env points APP_ORIGIN at the dev server's port
    // (often :3002); e2e runs on E2E_PORT, so it must match here.
    env: { ...process.env, APP_ORIGIN: E2E_ORIGIN },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
