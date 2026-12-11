import "dotenv/config";
import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3200);

/**
 * Browser end-to-end tests against a production build (`next build && next start`).
 * Uses the locally installed Microsoft Edge (channel "msedge"), so no browser download is needed
 * on Windows. Requires the database to be running, migrated and seeded, and ADMIN_PIN plus the
 * SEED_SUPERADMIN_* variables in .env.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.E2E_CHANNEL ?? "msedge",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 120_000,
    // Local-only allowances so the production build can run against dev email/storage.
    env: { ALLOW_DEV_OUTBOX: "1", ALLOW_LOCAL_STORAGE: "1" },
  },
});
