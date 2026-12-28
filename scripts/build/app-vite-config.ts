// What each front end's Vite build shares (apps/app, apps/ops, apps/tech): one build per environment, into
// dist/<environment>, which scripts/build/build-*.ts give their _headers; the Worker, the environment and the commit
// named in the page; the app's own React; no data: URLs; and, in development, /api/* sent to mm-api as Cloudflare
// routes it. An app with a service worker builds it as a second entry, served as /sw.js so its scope is the whole app.
// A local build is followed by one more, of the library's page alone (./library-build.ts).

import { createHash } from "node:crypto";
import type { Plugin, PluginOption, UserConfig } from "vite";
import { ENVIRONMENTS, isEnvironmentName } from "../../src/config/environments.ts";
import { themeColor } from "../../packages/web-kit/pwa.ts";
import { iconsApart } from "./icons-apart.ts";
import { LIBRARY_BUILD, libraryApart } from "./library-build.ts";
import { RULES_ALIAS } from "./rules-alias.ts";

interface AppBuild {
  /** The app's folder, its vite.config.ts's `import.meta.dirname`. */
  readonly root: string;
  /** The Worker that serves it, as the smoke tests read it from the page. */
  readonly worker: string;
  /** Its development server's port. */
  readonly port: number;
  /** Whether it has a service worker, at sw/sw.ts. */
  readonly serviceWorker: boolean;
  /** A phone app, whose every picker opens in a sheet: what would stand beside a box is left out of its build. */
  readonly sheets?: true;
  /** Its React plugin, which each app installs for itself. */
  readonly react: PluginOption;
  readonly plugins?: readonly PluginOption[];
  /** How its chunks are drawn, where it says. */
  readonly output?: NonNullable<NonNullable<UserConfig["build"]>["rolldownOptions"]>["output"];
}

/** The page, and the service worker beside it where the app has one; and the chunks as the app draws them. */
function entriesOf(app: AppBuild) {
  if (app.serviceWorker) {
    return {
      input: { index: `${app.root}/index.html`, sw: `${app.root}/sw/sw.ts` },
      output: {
        // One set of output options, as every app gives, never a list of them.
        ...(Array.isArray(app.output) ? {} : app.output),
        entryFileNames: (chunk: { name: string }) => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js"),
      },
    };
  }
  return app.output === undefined ? {} : { output: app.output };
}

/** The stylesheet each mark was given to, by what the sheet holds. */
const markedSheets = new Map<string, string>();

/**
 * A class as the build names it, "k3x9-row": its stylesheet's mark, by what that holds, and its own name. Vite's own ends
 * in the class's line too, which tells no two apart and is 2 KB more of the one stylesheet, gzipped, and 4 KB of what a
 * phone keeps. The mark is short and comes first, as one sheet's classes then start alike: 300 bytes less again. Two
 * sheets of one mark would share their looks, so they stop the build.
 */
export function scopedName(name: string, _file: string, css: string): string {
  const held = createHash("sha256").update(css).digest("hex");
  // Letters before figures: no class begins with a figure.
  const mark = `${(10 + (parseInt(held.slice(0, 4), 16) % 26)).toString(36)}${parseInt(held.slice(4, 16), 16).toString(36).slice(-3)}`;
  const other = markedSheets.get(mark);
  if (other !== undefined && other !== held)
    throw new Error(`two stylesheets are marked ${mark}: change either by a rule`);
  markedSheets.set(mark, held);
  return `${mark}-${name}`;
}

export function appViteConfig(app: AppBuild): UserConfig {
  const environment = process.env.MM_ENV ?? "local";
  // A misnamed environment would build an app that links to production; it builds nothing instead.
  if (!isEnvironmentName(environment)) {
    throw new Error(`MM_ENV is "${environment}", not one of ${ENVIRONMENTS.join(", ")}`);
  }
  /** The commit built, which scripts/lib/spa-build.ts passes in and the smoke tests compare with the deploy's. */
  const version = process.env.MM_VERSION ?? "unversioned";
  const library = process.env[LIBRARY_BUILD] === "1";

  /**
   * Names the Worker, the environment and the commit in the page, for the smoke tests (scripts/lib/smoke.ts), and the
   * commit in build.json, which an open page reads to learn of a release (packages/web-kit/new-build.ts).
   */
  const identify: Plugin = {
    name: "mm-identify",
    transformIndexHtml: (html) =>
      html.replace(
        "</head>",
        `<meta name="mm-worker" content="${app.worker}" />
<meta name="mm-environment" content="${environment}" />
<meta name="mm-version" content="${version}" />
</head>`,
      ),
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "build.json", source: JSON.stringify({ version }) });
    },
  };

  return {
    root: app.root,
    plugins: [
      app.react,
      identify,
      themeColor(),
      ...(library ? [] : [libraryApart, iconsApart, ...(app.plugins ?? [])]),
    ],
    // packages/ui imports React too, as a peer: one copy of it in each bundle, the app's.
    resolve: { dedupe: ["react", "react-dom"], alias: RULES_ALIAS },
    define: {
      "import.meta.env.MM_ENV": JSON.stringify(environment),
      "import.meta.env.MM_SHEETS": JSON.stringify(app.sheets === true && !library),
    },
    css: { modules: { generateScopedName: scopedName } },
    build: {
      outDir: `dist/${environment}`,
      emptyOutDir: !library,
      assetsDir: library ? "_kit" : "assets",
      // No data: URLs: the content security policy allows none.
      assetsInlineLimit: 0,
      // One stylesheet, read before the first screen paints. Split by chunk, six of them queued with the scripts and
      // fonts on a phone's few connections, and the first screen often waited a round trip more for them.
      cssCodeSplit: false,
      // Maps only where a deploy asks, and hidden, so no page names one: Sentry reads them, and the deploy deletes them
      // before the app ships, so none is served (scripts/release/sentry-maps.ts).
      sourcemap: process.env.MM_SOURCE_MAPS === "1" ? "hidden" : false,
      rolldownOptions: library ? { input: `${app.root}/_kit.html` } : entriesOf(app),
    },
    server: {
      port: app.port,
      // MM_API_PORT moves mm-api (scripts/lib/local-stack.ts).
      proxy: { "/api": { target: `http://127.0.0.1:${process.env.MM_API_PORT ?? "8787"}`, changeOrigin: false } },
    },
  };
}
