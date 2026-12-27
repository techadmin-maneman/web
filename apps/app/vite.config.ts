// The client app's build (docs/decisions/0043-client-app.md), as every front end's is built
// (scripts/build/app-vite-config.ts), with its service worker and its manifest.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { appViteConfig } from "../../scripts/build/app-vite-config.ts";
import { pwa } from "../../packages/web-kit/pwa.ts";
import { CLIENT_APP } from "./pwa.ts";

// Everything the page loads before it draws, in one file. Split by which later screens share it, it is several small ones,
// and a slow phone waits longer for each more request than for what is in it. The service worker keeps its own code.
const output = {
  codeSplitting: {
    groups: [
      {
        name: "first",
        tags: ["$initial" as const],
        test: /[\\/]src[\\/]main\.tsx$|preload-helper|rolldown[\\/]runtime/,
      },
    ],
  },
};

export default defineConfig(
  appViteConfig({
    react: react(),
    root: import.meta.dirname,
    worker: "mm-app",
    port: 5173,
    serviceWorker: true,
    sheets: true,
    plugins: [pwa(CLIENT_APP)],
    output,
  }),
);
