// The technician app's build (docs/decisions/0026-hosts-and-surfaces.md), as every front end's is built
// (scripts/build/app-vite-config.ts), with its service worker (apps/tech/sw/sw.ts) and its manifest.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { appViteConfig } from "../../scripts/build/app-vite-config.ts";
import { hindiColumns } from "../../scripts/build/hindi-columns.ts";
import { pwa } from "../../packages/web-kit/pwa.ts";
import { TECH_APP } from "./pwa.ts";

// The parts of the app the phone keeps, in the order it waits for them. A module goes in one file with the rest of the
// first part to import it: split wherever two parts share something, as Rolldown does, the same code is 5 KB more of what a
// phone keeps, which is held to its budget (docs/decisions/0284-the-first-screen-and-the-precache.md).
const PARTS = [
  { name: "first", file: "main.tsx" },
  { name: "SignedIn", file: "SignedIn.tsx" },
  { name: "screens", file: "screens.ts" },
];

/** The parts that show nothing without signal, which the phone does not keep (./src/lib/parts.ts). */
const ONLINE = ["KitPart"];

interface Modules {
  readonly getModuleInfo: (id: string) => { readonly importedIds: readonly string[] } | null;
}

/** Everything `file` imports as it loads, itself among it, followed through. */
function importsOf(file: string, modules: Modules): Set<string> {
  const seen = new Set<string>();
  const waiting = [`${import.meta.dirname.replaceAll("\\", "/")}/src/${file}`];
  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    if (seen.has(id)) continue;
    seen.add(id);
    waiting.push(...(modules.getModuleInfo(id)?.importedIds ?? []));
  }
  return seen;
}

const known = new Map<string, Set<string>>();

/** The kept part a module goes in, or null for one that only a part not kept imports. */
function partOf(id: string, modules: Modules): string | null {
  const isIn = (file: string): boolean => {
    const imports = known.get(file) ?? importsOf(file, modules);
    known.set(file, imports);
    return imports.has(id);
  };
  return PARTS.find(({ file }) => isIn(file))?.name ?? null;
}

const output = {
  codeSplitting: {
    includeDependenciesRecursively: false,
    groups: [
      { name: "drawings", test: /[\\/]packages[\\/]brand[\\/]|mm-action-icons/ },
      { name: partOf, debugName: "kept parts" },
    ],
  },
};

/**
 * Vite's stand-in for a browser that cannot preload a script, as Safari before 17, is not among what the phone keeps:
 * without it the same files come, those a script imports after it.
 */
const noPreloadStandIn = {
  name: "mm-no-preload-stand-in",
  config: () => ({ build: { modulePreload: { polyfill: false } } }),
};

export default defineConfig(
  appViteConfig({
    react: react(),
    root: import.meta.dirname,
    worker: "mm-tech",
    port: 5175,
    serviceWorker: true,
    sheets: true,
    plugins: [noPreloadStandIn, hindiColumns, pwa(TECH_APP, { online: ONLINE })],
    output,
  }),
);
