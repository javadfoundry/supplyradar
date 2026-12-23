import { defineConfig, devices } from "@playwright/test";

// Runs a production build against the throwaway `db-test` database.
// Prerequisite: docker compose --profile test up -d --wait db-test
const PORT = 3100;
// E2E_BASE_URL runs the specs against an already-running stack (e.g. docker compose).
const external = process.env.E2E_BASE_URL;
const baseURL = external ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  reporter: "list",
  use: { baseURL, trace: "retain-on-failure" },
  // Uses the installed Edge by default; set E2E_CHANNEL=chrome (or chromium) elsewhere.
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], channel: process.env.E2E_CHANNEL ?? "msedge" },
    },
  ],
  webServer: external
    ? undefined
    : {
        command: `pnpm db:migrate && pnpm build && pnpm exec next start -p ${PORT}`,
        url: `${baseURL}/api/ready`,
        timeout: 240_000,
        reuseExistingServer: false,
        env: {
          NODE_ENV: "production",
          APP_URL: baseURL,
          DATABASE_URL: "postgres://wf_app:app-local@localhost:5433/supplyradar_test",
          DATABASE_OWNER_URL: "postgres://wf_owner:owner-local@localhost:5433/supplyradar_test",
          APP_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
        },
      },
});
