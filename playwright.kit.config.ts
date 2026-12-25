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
  // The pictures of a planted change differ as they should, and are not kept beside those of one that should not.
  preserveOutput: "failures-only",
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
    // Two alike are taken before one is compared, and a group may be 15,000 px tall.
    timeout: 30_000,
    toHaveScreenshot: {
      // Two pale grounds may be 0.0055 apart: a looser look passes one drawn as the other.
      threshold: 0.005,
      // `kit:pictures` keeps no picture that is a few pixels old: those would be spent out of the next one's ten.
      maxDiffPixels: process.env.KIT_WRITE === undefined ? 10 : 0,
      animations: "disabled",
      caret: "hide",
      scale: "css",
    },
  },
  use: {
    // The builds' policies refuse a style that is added, and the run adds the one that stills the motion.
    bypassCSP: true,
    colorScheme: "light",
    // The before and after's divider leans as it is first seen, unless motion is asked to stay still.
    contextOptions: { reducedMotion: "reduce" },
    deviceScaleFactor: 1,
    // Letters with grey edges, not coloured ones: those change with the layer a word is drawn on, and weigh far more.
    launchOptions: { args: ["--disable-lcd-text"] },
    locale: "en-IN",
    serviceWorkers: "block",
    timezoneId: "Asia/Kolkata",
  },
  projects: KIT_LOOKS.map(({ name, width, height, origin }) => ({
    name,
    use: { baseURL: origin, viewport: { width, height } },
  })),
});
