// Lighthouse on the built site and the client app, with the front-end
// prompts' budgets. It starts the local mm-api (stub providers) and serves the
// local builds the way the browser tests do, then audits each page on
// Lighthouse's mobile profile, its processor slowed four times: the site's home, try-on and booking pages, an
// invite's landing, a guide, the cities, the privacy notice and the 404, and the client and technician apps' first
// screens.
//
//   npm run build:site -- --env local && npm run build:app -- --env local && npm run build:tech -- --env local
//   node scripts/ci/lighthouse.ts
//
// Each page is audited three times and judged by the median of each score and metric, since one run on a shared
// machine varies by half a second. Reports go to lighthouse/ (git-ignored), the median run's; every figure is
// printed, and the run fails on any the page's budget names.
//
// Lighthouse measures a page load, so it cannot measure INP, which needs real
// interactions; Total Blocking Time is its stand-in, held to the same 200 ms.
// The local build is noindex, like staging, so the "page is crawlable" audit
// is skipped; production's pages are indexable.

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import lighthouse from "lighthouse";
import { serveDirectory } from "../lib/static-server.ts";

const SITE_PORT = 4331;
const APP_PORT = 4332;
const TECH_PORT = 4333;
const API_PORT = 8797;
const DEBUG_PORT = 9333;

const SITE = `http://127.0.0.1:${String(SITE_PORT)}`;
// As the browser tests reach it: mm-api chooses the client surface by this host (docs/decisions/0026).
const APP = `http://app.localhost:${String(APP_PORT)}`;
const TECH = `http://tech.localhost:${String(TECH_PORT)}`;

const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"] as const;
const METRICS = ["largest-contentful-paint", "cumulative-layout-shift", "total-blocking-time"] as const;

interface Budget {
  readonly scores: Partial<Record<(typeof CATEGORIES)[number], number>>;
  readonly metrics: Partial<Record<(typeof METRICS)[number], number>>;
}

/** The public site's (docs/prompts/phase1-frontend.md), which the referral landing meets too (phase2-frontend.md). */
const SITE_BUDGET: Budget = {
  scores: { performance: 0.9, accessibility: 0.95, "best-practices": 0.95, seo: 0.95 },
  metrics: { "largest-contentful-paint": 2500, "cumulative-layout-shift": 0.1, "total-blocking-time": 200 },
};

/** The 404's: the site's, but for search, which is told not to index it, so it gives no description to find it by. */
const NOT_FOUND_BUDGET: Budget = {
  scores: { performance: 0.9, accessibility: 0.95, "best-practices": 0.95 },
  metrics: SITE_BUDGET.metrics,
};

/**
 * The apps' (docs/prompts/phase2-frontend.md): LCP under 2.5 s, the main thread blocked under 200 ms on the slowed
 * processor, and WCAG 2.2 AA, for which Lighthouse's accessibility audits are the floor. Each app's 150 KB of
 * JavaScript is checked by its build (scripts/lib/spa-build.ts).
 */
const APP_BUDGET: Budget = {
  scores: { accessibility: 0.95, "best-practices": 0.95 },
  metrics: { "largest-contentful-paint": 2500, "total-blocking-time": 200 },
};

/**
 * The client app's: the apps', its largest paint under 2.75 s (owner, ADR 0252 decision 8), since the redesign's IBM
 * Plex comes in three weights the sign-in screen draws, about 300 ms on the slowed profile's first visit.
 */
const CLIENT_APP_BUDGET: Budget = {
  scores: APP_BUDGET.scores,
  metrics: { ...APP_BUDGET.metrics, "largest-contentful-paint": 2750 },
};

/** Each page audited: its report's name, its address, and its budget. */
const PAGES: readonly { name: string; url: string; budget: Budget }[] = [
  { name: "home", url: `${SITE}/`, budget: SITE_BUDGET },
  // A city's page, where its search and its paid ads land: a 4G phone's largest paint within the site's budget
  // (docs/decisions/0326-one-page-per-city.md).
  { name: "gurgaon", url: `${SITE}/areas/gurgaon`, budget: SITE_BUDGET },
  { name: "hair-systems", url: `${SITE}/hair-systems`, budget: SITE_BUDGET },
  { name: "hair-system", url: `${SITE}/hair-systems/natural`, budget: SITE_BUDGET },
  { name: "try", url: `${SITE}/try`, budget: SITE_BUDGET },
  { name: "book", url: `${SITE}/book`, budget: SITE_BUDGET },
  // Every invite is the same page (docs/decisions/0027-referral-landing.md); the local API does not know this
  // code, so the page shows its unknown-invite state.
  { name: "invite", url: `${SITE}/r/PREVIEW1`, budget: SITE_BUDGET },
  // The pages search engines are meant to find, and the one they are not.
  { name: "guide", url: `${SITE}/guides/what-is-a-hair-system`, budget: SITE_BUDGET },
  { name: "areas", url: `${SITE}/areas`, budget: SITE_BUDGET },
  { name: "privacy", url: `${SITE}/privacy`, budget: SITE_BUDGET },
  // Lighthouse audits no page that answers 404, so the 404's own file, which answers 200.
  { name: "404", url: `${SITE}/404`, budget: NOT_FOUND_BUDGET },
  { name: "app", url: `${APP}/`, budget: CLIENT_APP_BUDGET },
  { name: "tech", url: `${TECH}/`, budget: APP_BUDGET },
];

/** How many times each page is audited; the median of them is what is judged. */
const RUNS = 3;

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Infinity;

const answers = (url: string) =>
  fetch(url).then(
    (response) => response,
    () => null,
  );

/** Waits for the local mm-api, and makes sure it is the local one and not another server on the port. */
async function waitForLocalApi(url: string): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt++) {
    const response = await answers(url);
    if (response !== null) {
      const health = (await response.json().catch(() => null)) as { environment?: string } | null;
      if (health?.environment === "local") return;
      throw new Error(`${url} is not the local mm-api: is another server using the port?`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${url} did not answer`);
}

/** Stops wrangler and the workerd it started, which a plain kill leaves running on Windows. */
function stop(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else process.kill(-child.pid);
}

for (const port of [SITE_PORT, APP_PORT, TECH_PORT, API_PORT]) {
  if ((await answers(`http://127.0.0.1:${String(port)}/`)) !== null) throw new Error(`port ${String(port)} is in use`);
}

const api = spawn(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "dev",
    "--port",
    String(API_PORT),
    "--inspector-port",
    String(API_PORT + 1),
  ],
  // Its own process group, so stop() can end workerd with it.
  { stdio: "ignore", detached: process.platform !== "win32" },
);
const site = await serveDirectory("site/dist/local", SITE_PORT, `http://127.0.0.1:${String(API_PORT)}`);
const app = await serveDirectory("apps/app/dist/local", APP_PORT, `http://127.0.0.1:${String(API_PORT)}`, {
  spa: true,
  keepHost: true,
});
const tech = await serveDirectory("apps/tech/dist/local", TECH_PORT, `http://127.0.0.1:${String(API_PORT)}`, {
  spa: true,
  keepHost: true,
});
const browser = await chromium.launch({ args: [`--remote-debugging-port=${String(DEBUG_PORT)}`] });

const failures: string[] = [];
try {
  await waitForLocalApi(`http://127.0.0.1:${String(API_PORT)}/api/health`);
  mkdirSync("lighthouse", { recursive: true });
  for (const page of PAGES) {
    const runs: NonNullable<Awaited<ReturnType<typeof lighthouse>>>[] = [];
    for (let run = 0; run < RUNS; run += 1) {
      const result = await lighthouse(page.url, {
        port: DEBUG_PORT,
        output: "html",
        logLevel: "error",
        onlyCategories: [...CATEGORIES],
        skipAudits: ["is-crawlable"],
      });
      if (result === undefined) throw new Error(`Lighthouse returned nothing for ${page.url}`);
      runs.push(result);
    }
    const lcpOf = (run: (typeof runs)[number]) => run.lhr.audits["largest-contentful-paint"]?.numericValue ?? Infinity;
    // The report kept is the run whose largest paint is the median.
    const kept = [...runs].sort((a, b) => lcpOf(a) - lcpOf(b))[Math.floor(RUNS / 2)];
    if (kept !== undefined) {
      writeFileSync(`lighthouse/${page.name}.html`, Array.isArray(kept.report) ? kept.report.join("") : kept.report);
    }

    const line: string[] = [];
    for (const category of CATEGORIES) {
      const score = median(runs.map((run) => run.lhr.categories[category]?.score ?? 0));
      const minimum = page.budget.scores[category];
      line.push(`${category} ${String(Math.round(score * 100))}`);
      if (minimum !== undefined && score < minimum) {
        failures.push(`${page.name}: ${category} ${String(score)} < ${String(minimum)}`);
      }
    }
    for (const audit of METRICS) {
      const value = median(runs.map((run) => run.lhr.audits[audit]?.numericValue ?? Infinity));
      const maximum = page.budget.metrics[audit];
      line.push(`${audit} ${value.toFixed(audit === "cumulative-layout-shift" ? 3 : 0)}`);
      if (maximum !== undefined && value >= maximum) {
        failures.push(`${page.name}: ${audit} ${String(value)} ≥ ${String(maximum)}`);
      }
    }
    console.log(`${page.name.padEnd(7)} ${line.join(" · ")}`);
  }
} finally {
  await browser.close();
  site.close();
  app.close();
  tech.close();
  stop(api);
}

if (failures.length > 0) {
  console.error(`\nOver budget:\n${failures.map((failure) => `  ${failure}`).join("\n")}`);
  process.exit(1);
}
console.log("\nEvery page is within budget. Reports: lighthouse/");
