// The public site, built once per environment into site/dist/<environment>
// and served as static assets by the mm-site Worker (site/wrangler.jsonc).
//
//   MM_ENV=staging npx astro build --root site
//
// A production build first runs the publish gate: it stops the build while any
// published block still holds the design's placeholder material, or while any
// consent notice is unapproved (docs/site.md). Afterwards it removes every
// built asset no page names, so the placeholders staging shows never ship.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import preact from "@astrojs/preact";
import { defineConfig } from "astro/config";
import { LIBRARY_BUILD, libraryApart } from "../scripts/build/library-build.ts";
import { RULES_ALIAS } from "../scripts/build/rules-alias.ts";
import { CARE_HOURS } from "../src/policy/care-hours.ts";
import { ANALYTICS_IDS } from "./src/lib/analytics-ids.ts";
import { areasPage, guides } from "./src/content/guides.ts";
import { business } from "./src/content/site/contact.ts";
import { shownIn, siteEnvironment } from "./src/lib/environment.ts";
import { llmsText } from "./src/lib/llms.ts";
import { pageDates } from "./src/lib/page-dates.ts";
import { assertPublishable } from "./src/lib/publish-gate.ts";
import { publishedWordsPlugin, readPublishedWords } from "./src/lib/published-words.ts";
import { CONTENT_FILES, contentProblems } from "../scripts/lib/content-gate.ts";
import {
  contentSecurityPolicy,
  headersFile,
  inlineCode,
  linkedStylesheets,
  pagePath,
  robotsFile,
  securityTxt,
  sitemapFile,
  unreferencedAssets,
  withOneStylesheet,
} from "./src/lib/static-files.ts";

const environment = siteEnvironment(process.env.MM_ENV);
/** The library's page alone, added to the site already built (scripts/build/build-site.ts). */
const library = process.env[LIBRARY_BUILD] === "1";

/** Care's times, as the build read them for this environment (scripts/build/build-site.ts), or the policy's own. */
function careTimes(): { opens: number; closes: number } {
  try {
    const read: unknown = JSON.parse(readFileSync(new URL(".care-times.json", import.meta.url), "utf8"));
    if (typeof read === "object" && read !== null && "opens" in read && "closes" in read) {
      const { opens, closes } = read;
      if (typeof opens === "number" && typeof closes === "number") return { opens, closes };
    }
  } catch {
    // None read: a build for tests, or one before the API gave them.
  }
  return { opens: CARE_HOURS.opens, closes: CARE_HOURS.closes };
}

/** The cities ops serve, as the build read them (scripts/build/build-site.ts), or a local build's own. */
function servedCities(): readonly string[] {
  try {
    const read: unknown = JSON.parse(readFileSync(new URL(".served-cities.json", import.meta.url), "utf8"));
    if (Array.isArray(read) && read.every((city) => typeof city === "string")) return read;
  } catch {
    // None read: a build for tests.
  }
  return business.areaServed;
}
// Here, so a direct `astro build` is gated too: one refusal for the site's blocks and notices, and for any copy still
// marked for a person's decision or counsel's (scripts/lib/content-gate.ts).
if (environment === "production") assertPublishable(contentProblems(CONTENT_FILES.site));

/** Every page the build wrote, by its path under dist with forward slashes, a guide's under guides/ among them. */
async function builtPages(dir: URL): Promise<string[]> {
  const files = await readdir(dir, { recursive: true });
  return files.map((file) => file.replaceAll("\\", "/")).filter((file) => file.endsWith(".html"));
}

/**
 * Joins each page's stylesheets into one, in the order they apply. Astro splits a stylesheet wherever pages share a
 * section, and a page shows nothing until it has fetched every piece.
 */
async function joinStylesheets(dir: URL): Promise<void> {
  const assets = new URL("_astro/", dir);
  for (const file of await builtPages(dir)) {
    const page = new URL(file, dir);
    const html = await readFile(page, "utf8");
    const sheets = linkedStylesheets(html);
    if (sheets.length < 2) continue;
    const css = (await Promise.all(sheets.map((sheet) => readFile(new URL(sheet, assets), "utf8")))).join("\n");
    const joined = `page.${createHash("sha256").update(css).digest("hex").slice(0, 8)}.css`;
    await writeFile(new URL(joined, assets), css);
    await writeFile(page, withOneStylesheet(html, joined));
  }
}

/** Deletes every file in _astro that no page, script or stylesheet names (unreferencedAssets). */
async function removeUnreferencedAssets(dir: URL): Promise<void> {
  const assets = new URL("_astro/", dir);
  const files = await readdir(assets);
  const readable = [
    ...(await builtPages(dir)).map((file) => new URL(file, dir)),
    ...files.filter((file) => /\.(js|css)$/.test(file)).map((file) => new URL(file, assets)),
  ];
  const texts = await Promise.all(readable.map((file) => readFile(file, "utf8")));
  for (const file of unreferencedAssets(files, texts)) await rm(new URL(file, assets));
}

export default defineConfig({
  output: "static",
  outDir: `./dist/${environment}`,
  // A folder with no pages of its own: the library's page is the one route the build adds.
  srcDir: library ? "./src/routes" : "./src",
  // /try is served from try.html, so no page URL ends in a slash.
  build: { format: "file", assets: library ? "_kit" : "_astro" },
  trailingSlash: "never",
  integrations: [
    preact({ compat: true }),
    {
      // The guides' list and the cities' page are built only while there is something to show on them, and the
      // library's page (packages/ui/shown/LibraryPage.tsx) in a build of its own, or on the local development server.
      name: "mm-shown-pages",
      hooks: {
        "astro:config:setup": ({ command, injectRoute }) => {
          if (library || (command === "dev" && environment === "local")) {
            injectRoute({ pattern: "/_kit", entrypoint: "./src/routes/library.astro" });
          }
          if (library) return;
          const shown = (block: { readonly publish: boolean }) => shownIn(environment, block);
          if (guides.some(shown)) injectRoute({ pattern: "/guides", entrypoint: "./src/routes/guides.astro" });
          if (shown(areasPage)) injectRoute({ pattern: "/areas", entrypoint: "./src/routes/areas.astro" });
        },
      },
    },
    {
      name: "mm-client-drawn",
      hooks: {
        "astro:config:setup": ({ addClientDirective }) => {
          addClientDirective({ name: "drawn", entrypoint: "./src/lib/client-drawn.ts" });
        },
      },
    },
    {
      name: "mm-environment-files",
      hooks: {
        "astro:build:done": async ({ dir }) => {
          await joinStylesheets(dir);
          const pages = await builtPages(dir);
          const inline = { scripts: [] as string[], styles: [] as string[] };
          for (const page of pages) {
            const code = inlineCode(await readFile(new URL(page, dir), "utf8"));
            inline.scripts.push(...code.scripts);
            inline.styles.push(...code.styles);
          }
          const csp = contentSecurityPolicy(inline, ANALYTICS_IDS[environment]);
          const paths = pages.map(pagePath).filter((path) => path !== null);
          const indexed = environment === "production";
          await writeFile(new URL("_headers", dir), headersFile(indexed, csp));
          await writeFile(new URL("robots.txt", dir), robotsFile(indexed));
          await mkdir(new URL(".well-known/", dir), { recursive: true });
          await writeFile(new URL(".well-known/security.txt", dir), securityTxt(new Date()));
          await writeFile(
            new URL("sitemap.xml", dir),
            sitemapFile(paths.sort(), pageDates(environment, servedCities())),
          );
          await writeFile(new URL("llms.txt", dir), llmsText(environment));
          if (environment === "production") await removeUnreferencedAssets(dir);
        },
      },
    },
  ],
  vite: {
    // The words the Words page published for this environment, which the build fetched (site/src/lib/published-words.ts).
    plugins: [
      publishedWordsPlugin(
        fileURLToPath(new URL(".", import.meta.url)),
        readPublishedWords(fileURLToPath(new URL(".words.json", import.meta.url))),
      ),
      ...(library ? [] : [libraryApart]),
    ],
    define: {
      __MM_ENV__: JSON.stringify(environment),
      __MM_CARE_TIMES__: JSON.stringify(careTimes()),
      __MM_SERVED_CITIES__: JSON.stringify(servedCities()),
    },
    resolve: { alias: RULES_ALIAS },
    // Every asset is a file of its own: the content security policy allows no data: URLs.
    build: { assetsInlineLimit: 0, emptyOutDir: !library },
    // The design export and the backend's config live outside site/.
    server: { fs: { allow: [".."] } },
  },
});
