// End-to-end tests (Feature 13). They run against a real deployment, the live site by default
// for the showcase checklist:
//   E2E_BASE_URL=https://<live-url> npx playwright test
// Signed-in tests skip: the sign-in page has no sample-data button any more; see e2e/README.md.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000, // the real AI step can take a while
  expect: { timeout: 45_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1, // one account, and the demo usage cap: one test at a time
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] }, grep: /@phone/ },
  ],
});
