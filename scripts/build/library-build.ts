// The library's page (packages/ui/shown/LibraryPage.tsx) is a build of its own, made after a local build of a surface and
// put beside it: _kit.html, with all it loads in _kit/. Built with the surface, it would add its styles to what the first
// screen loads, and cut anew the scripts they share.

import type { Plugin } from "vite";

/** The setting that, at 1, builds the library's page and nothing else of a surface. */
export const LIBRARY_BUILD = "MM_LIBRARY";

/** Stops a surface's own build that reaches for the library's page, whatever the environment. */
export const libraryApart: Plugin = {
  name: "mm-library-apart",
  apply: "build",
  load(id) {
    if (/[\\/]packages[\\/]ui[\\/]shown[\\/]/.test(id)) {
      this.error(`${id} is the library's, whose page is a build of its own (scripts/build/library-build.ts)`);
    }
  },
};
