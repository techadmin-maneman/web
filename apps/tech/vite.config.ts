// The technician app's build (docs/decisions/0026-hosts-and-surfaces.md), as every front end's is built
// (scripts/build/app-vite-config.ts), with its service worker (apps/tech/sw/sw.ts) and its manifest.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { appViteConfig } from "../../scripts/build/app-vite-config.ts";
import { hindiColumns } from "../../scripts/build/hindi-columns.ts";
import { pwa } from "../../packages/web-kit/pwa.ts";
import { TECH_APP } from "./pwa.ts";

// What every first load has, beside the app's own script, in two: the brand's drawings, and React with the parts the first
// screens draw, the message's few lines and the toggle's among them. Each script more is a request, and compresses worse
// alone: these left as Rolldown splits them come to 480 bytes more of what a phone keeps, which is held to its budget
// (docs/decisions/0284-the-first-screen-and-the-precache.md). `lazyScreen` stays out: with it here, a part of the app's own
// script becomes one more. The drawings import nothing, and neither script waits on the app's own.
const PARTS = [
  ...["Button", "button", "classes", "Icon", "icon-actions", "pill", "Spinner", "spinner", "type", "VisuallyHidden"],
  ...["visually-hidden", "ToggleButton", "say", "arrival", "hold-open", "overlay-leave", "router", "sheetHistory"],
  ...["undo-out", "useAsync", "useLate", "useLoad", "useModal", "useRadioKeys"],
];
const output = {
  codeSplitting: {
    includeDependenciesRecursively: false,
    groups: [
      {
        name: "first-parts",
        test: new RegExp(
          [
            String.raw`node_modules[\\/]react[\\/]`,
            String.raw`packages[\\/]web-kit[\\/](?:mid-act|visit-length|figures)\.`,
            String.raw`packages[\\/]ui[\\/](?:${PARTS.join("|")})\.`,
          ].join("|"),
        ),
      },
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
