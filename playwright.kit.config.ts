// The pictures of the library's page, /_kit, on the four local builds, each compared with the one kept in
// docs/fidelity/kit (docs/fidelity-method.md, "The library's page"). It needs no API and no database.
//
//   npm run kit:check      compares them
//   npm run kit:pictures   writes them again

import { defineConfig } from "@playwright/test";
import { KIT_LOOKS } from "./e2e/kit/looks.ts";

export default defineConfig({
  testDir: "e2e/kit",
  testMatch: "*.kit.ts",
  globalSetup: "./e2e/kit/serve.ts",
  outputDir: "test-results/kit",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  // A picture that differs once differs: a second try would only hide a sample that moves.
  retries: 0,
  workers: process.env.CI === undefined ? 4 : 3,
  timeout: 120_000,
  reporter: [["list"], ["html", { open: "never", outputFolder: "test-results/kit-report" }]],
  snapshotPathTemplate: "docs/fidelity/kit/{projectName}-{arg}{ext}",
  // A picture missing is a failure here, never one written on the way past; `kit:pictures` writes them.
  updateSnapshots: "none",
  expect: {
    toHaveScreenshot: { threshold: 0.2, maxDiffPixels: 10, animations: "disabled", caret: "hide", scale: "css" },
  },
  use: {
    // The builds' policies refuse a style that is added, and the run adds the one that stills the motion.
    bypassCSP: true,
    colorScheme: "light",
    deviceScaleFactor: 1,
    locale: "en-IN",
    serviceWorkers: "block",
    timezoneId: "Asia/Kolkata",
  },
  projects: KIT_LOOKS.map(({ name, width, height, origin }) => ({
    name,
    use: { baseURL: origin, viewport: { width, height } },
  })),
});
