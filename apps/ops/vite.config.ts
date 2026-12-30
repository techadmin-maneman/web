// The ops console's build (docs/decisions/0026-hosts-and-surfaces.md), as every front end's is built
// (scripts/build/app-vite-config.ts). The console is a desk tool behind Cloudflare Access, and nothing about a client
// belongs on a laptop's disk: its service worker only shows that a message waits on us, keeping nothing
// (docs/decisions/0388-every-message-in-the-chat.md), with the manifest an iPhone needs to show one.

import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { appViteConfig } from "../../scripts/build/app-vite-config.ts";
import { pwa } from "../../packages/web-kit/pwa.ts";
import { OPS_APP } from "./pwa.ts";

// The copy every page loads, in one chunk: its words compress best together, and scattered over the shared chunks
// they cost the first load more than a kilobyte. Those are the files src/content.ts exports, but the sections' own
// below, and the ones Today, the landing page, reads besides; the rest stay with the page that loads them. With them is the few lines a mobile is shown
// by and a name is known by, which are needed from the start and most pages share: a file of their own would cost more
// than they do.
// Neither the frame nor Today reads a word of these. What they need of a section, its tabs' names or a figure's
// label, is in shell.ts or common.ts, and the section's file takes it from there.
const sectionWords = ["clients", "no-shows", "referrals", "technicians"];
const firstLoad = [
  "today",
  "ledger",
  "care-first",
  ...Array.from(
    readFileSync(`${import.meta.dirname}/src/content.ts`, "utf8").matchAll(/from "\.\/content\/([a-z-]+)\.ts"/g),
    (match) => match[1] ?? "",
  ).filter((file) => !sectionWords.includes(file)),
];
const firstParts = [
  "Badge",
  "Button",
  "Field",
  "Icon",
  "IconButton",
  "InlineMessage",
  "Matched",
  "PageHeader",
  "Popover",
  "SearchMenu",
  "Spinner",
  "TextLink",
  "ToggleButton",
  "VisuallyHidden",
  "WholeWords",
  "hold-open",
  "media",
  "overlay-leave",
  "sheetHistory",
  "target",
  "useBeside",
  "useDismissed",
  "useMenuKeys",
  "useOneAtATime",
];
const output = {
  advancedChunks: {
    groups: [
      {
        name: "content",
        test: new RegExp(
          `[\\\\/]src[\\\\/](?:content[\\\\/](?:${firstLoad.join("|")})|lib[\\\\/](?:phone|has-number|person-name))\\.ts$`,
        ),
      },
      // The shared parts the first page draws, one file rather than twenty: they compress together. A drawer and a sheet,
      // with what they alone need, are not among them, and load as one opens. A part with styles, added here, moves them
      // in the console's one stylesheet, and the last of two equal rules wins.
      {
        name: "kit",
        test: new RegExp(`[\\\\/]packages[\\\\/]ui[\\\\/](?:${firstParts.join("|")})\\.(?:tsx?|module\\.css)$`),
      },
    ],
  },
};

// The word files only declare words. Said here, a page that reads one name from src/content.ts loads the file that has
// it, and none of the others src/content.ts passes on.
const wordsOnly: Plugin = {
  name: "words-only",
  transform: {
    filter: { id: /[\\/]ops[\\/]src[\\/]content(?:[\\/][a-z-]+)?\.ts$/ },
    handler: () => ({ moduleSideEffects: false }),
  },
};

export default defineConfig(
  appViteConfig({
    react: react(),
    root: import.meta.dirname,
    worker: "mm-ops",
    port: 5174,
    serviceWorker: true,
    plugins: [wordsOnly, pwa(OPS_APP, { precache: false })],
    output,
  }),
);
