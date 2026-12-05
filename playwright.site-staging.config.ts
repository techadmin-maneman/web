// The site's lead against the deployed staging site and mm-api, over real HTTPS, through real Cloudflare Access: /book's
// first step sent from a campaign's landing, and what GA4, the Pixel and the server each recorded of it
// (e2e/site-staging/lead.e2e.ts; ADR 0288). Only Turnstile's script is stood in for, with the dummy token staging
// accepts. Run by hand, never by CI, as the technician app's proof is (playwright.staging.config.ts):
//
//   npm run test:site-staging
//
// The Access service token comes from `.env.staging-access` or the environment, and goes only to maneman.in's hosts,
// never to Google's. The staging database is read with wrangler, signed in as it is for the runbook.

import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const ACCESS_ENV_FILE = ".env.staging-access";
if (process.env.CF_ACCESS_CLIENT_ID === undefined && existsSync(ACCESS_ENV_FILE)) {
  process.loadEnvFile(ACCESS_ENV_FILE);
}
// The code staging knows for a test record, which proves the lead's number on /book's first step (ADR 0362).
const TEST_CODE_ENV_FILE = ".env.staging-test-code";
if (process.env.STAGING_TEST_RECORD_CODE === undefined && existsSync(TEST_CODE_ENV_FILE)) {
  process.loadEnvFile(TEST_CODE_ENV_FILE);
}
if (process.env.STAGING_TEST_RECORD_CODE === undefined) {
  throw new Error(`no STAGING_TEST_RECORD_CODE: put it in ${TEST_CODE_ENV_FILE} or in the environment`);
}
if (process.env.CF_ACCESS_CLIENT_ID === undefined || process.env.CF_ACCESS_CLIENT_SECRET === undefined) {
  throw new Error(
    `no Access service token: put CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET in ${ACCESS_ENV_FILE} or in the environment`,
  );
}

export default defineConfig({
  testDir: "e2e/site-staging",
  testMatch: "**/*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  // A retry would leave a second lead, and prove nothing more.
  retries: 0,
  reporter: "list",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: "https://staging.maneman.in",
    // No trace: it would keep the Access token's headers in test-results. A screenshot says what failed.
    trace: "off",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  },
  projects: [{ name: "site-staging" }],
});
