// The technician app's build (docs/decisions/0026-hosts-and-surfaces.md), as every front end's is built
// (scripts/build/app-vite-config.ts), with its service worker (apps/tech/sw/sw.ts) and its manifest.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { appViteConfig } from "../../scripts/build/app-vite-config.ts";
import { hindiColumns } from "../../scripts/build/hindi-columns.ts";
import { pwa } from "../../packages/web-kit/pwa.ts";
import { TECH_APP } from "./pwa.ts";

// What the signed-in screens share beside the first load's own scripts, in one script. Apart, the message's few lines and
// the toggle's are a request each, and 170 bytes more of what a phone keeps, which is held to its budget
// (docs/decisions/0284-the-first-screen-and-the-precache.md). The brand's drawings, which every first load has, are one
// script as well: spread over three they come to 800 bytes more. They import nothing, so no two scripts wait on each other.
const output = {
  codeSplitting: {
    includeDependenciesRecursively: false,
    groups: [
      { name: "signed-in-parts", test: /[\\/]packages[\\/]ui[\\/](say|ToggleButton|pill|useRadioKeys|lazyScreen)\./ },
      { name: "drawings", test: /[\\/]packages[\\/]brand[\\/]|mm-action-icons/ },
    ],
  },
};

export default defineConfig(
  appViteConfig({
    react: react(),
    root: import.meta.dirname,
    worker: "mm-tech",
    port: 5175,
    serviceWorker: true,
    sheets: true,
    plugins: [hindiColumns, pwa(TECH_APP)],
    output,
  }),
);
