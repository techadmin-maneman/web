// The technician app's build (docs/decisions/0026-hosts-and-surfaces.md), as every front end's is built
// (scripts/build/app-vite-config.ts), with its service worker (apps/tech/sw/sw.ts) and its manifest.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { appViteConfig, firstInOneFile } from "../../scripts/build/app-vite-config.ts";
import { pwa } from "../../packages/web-kit/pwa.ts";
import { TECH_APP } from "./pwa.ts";

// The phone keeps every file, and a small one hardly compresses. What Today shares with the later screens comes with Today,
// and those screens are fetched together (src/SignedIn.tsx), so they are one file.
const LATER = [
  { name: "SignedIn", test: /[\\/]src[\\/]SignedIn\.tsx$/, priority: 8 },
  { name: "screens", test: /[\\/]src[\\/](?:job|tab)-screens\.ts$/, priority: 1 },
];

export default defineConfig(
  appViteConfig({
    react: react(),
    root: import.meta.dirname,
    worker: "mm-tech",
    port: 5175,
    serviceWorker: true,
    plugins: [pwa(TECH_APP)],
    output: firstInOneFile(...LATER),
  }),
);
