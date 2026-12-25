// Builds the public site for one environment into site/dist/<environment>.
//
//   npm run build:site -- --env staging --words   (as a deploy builds: with the words published for staging)
//   npm run build:site -- --env production --live (the site, as production builds it once it goes live)
//   npm run dev:site              (the Astro dev server, as local)
//   npm run check:site            (astro check: the templates' types)
//
// Until the site goes live in production (PRODUCTION_LIVE, site/src/lib/flags.ts),
// a production build is the coming-soon page (./coming-soon.ts). Once live, it is
// refused by the publish gate until the content is ready (docs/site.md). The
// gate runs in site/astro.config.ts, so it holds however the site is built, and
// refuses copy still marked PLACEHOLDER too (scripts/lib/content-gate.ts).

import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { PRODUCTION_LIVE } from "../../site/src/lib/flags.ts";
import { fetchSiteBuild } from "../lib/site-words.ts";
import { buildComingSoon } from "./coming-soon.ts";
import { LIBRARY_BUILD } from "./library-build.ts";

const { values } = parseArgs({
  options: {
    env: { type: "string", default: "local" },
    dev: { type: "boolean", default: false },
    check: { type: "boolean", default: false },
    words: { type: "boolean", default: false },
    live: { type: "boolean", default: false },
  },
});
const environment = values.env;
/** What the run does: check the templates' types, serve the site, or build it. */
function verbOf(): [string, string[]] {
  if (values.check) return ["check", ["check", "--minimumSeverity", "warning"]];
  return values.dev ? ["serve", ["dev", "--port", "4321"]] : ["build", ["build", "--silent"]];
}
const [verb, command] = verbOf();

console.log(`${verb} site (${environment})`);
if (verb === "build" && environment === "production" && !PRODUCTION_LIVE && !values.live) {
  buildComingSoon();
  console.log("production is not live yet, so this is its coming-soon page (PRODUCTION_LIVE, site/src/lib/flags.ts)");
  process.exit(0);
}
// With --words, as a deploy builds, the words published for this environment, which the build lays over the copy
// (site/src/lib/published-words.ts), Care's times, its opening hours (site/src/lib/care-times.ts), and the cities ops
// serve (site/src/lib/served-cities.ts); without, none, so a test's build reads nothing over the network.
if (verb === "build") {
  const read = values.words
    ? await fetchSiteBuild(environment, process.env, fetch)
    : { words: {}, careTimes: null, cities: null };
  writeFileSync("site/.words.json", JSON.stringify(read.words));
  writeFileSync("site/.care-times.json", JSON.stringify(read.careTimes));
  writeFileSync("site/.served-cities.json", JSON.stringify(read.cities));
}
/** Runs Astro, with the library's page alone or without it, and gives how it ended. */
function astro(library: "0" | "1"): number {
  const run = spawnSync(process.execPath, ["node_modules/astro/bin/astro.mjs", ...command, "--root", "site"], {
    env: { ...process.env, MM_ENV: environment, [LIBRARY_BUILD]: library },
    stdio: "inherit",
  });
  return run.status ?? 1;
}
const ended = astro("0");
process.exit(ended === 0 && verb === "build" && environment === "local" ? astro("1") : ended);
