// The technician app's build (docs/decisions/0026-hosts-and-surfaces.md), as every front end's is built
// (scripts/build/app-vite-config.ts), with its service worker (apps/tech/sw/sw.ts) and its manifest.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { appViteConfig } from "../../scripts/build/app-vite-config.ts";
import { pwa } from "../../packages/web-kit/pwa.ts";
import { TECH_APP } from "./pwa.ts";

// The shared parts more than one screen draws, in one file rather than several: they compress together, and the phone keeps
// every file.
const output = {
  advancedChunks: {
    groups: [
      {
        name: "kit",
        test: /[\\/]packages[\\/](?:ui[\\/](?:CodeField|ConfirmSheet|Field|ListRow|Notice|Sheet|PanelHead|ToggleButton|useWaysOut|useDragShut|useModal|useLoad|States|figure-box|lazyScreen|say|text-area|text-box|ticks)|brand[\\/](?:action-)?icons)\.tsx?$/,
      },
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
    plugins: [pwa(TECH_APP)],
    output,
  }),
);
