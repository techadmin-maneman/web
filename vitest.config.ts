import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { schemaSnapshot } from "./test/node/database/worker-schema.ts";
import { defineConfig } from "vitest/config";
import { RULES_ALIAS } from "./scripts/build/rules-alias.ts";
import { StalledFiles } from "./test/stalled-files.ts";

const migrations = await readD1Migrations("./migrations");
const schema = schemaSnapshot();

/** The tests that run in Node: mm-api's pure code, the scripts' libraries, and the apps' logic. */
export const NODE_PROJECT = {
  resolve: { alias: RULES_ALIAS },
  test: {
    name: "node",
    environment: "node",
    include: ["test/node/**/*.test.ts"],
    // A test that applies every migration is doing work, not hanging, and outruns vitest's five seconds on a busy
    // machine, as the worker project's below do.
    testTimeout: 30_000,
  },
};

/** The apps' components and packages/ui's, on the one React 19 the repository installs. */
export const DOM_PROJECT = {
  // The apps' and the site's code under test is built for the local environment, as the browser tests' builds are.
  define: { "import.meta.env.MM_ENV": JSON.stringify("local"), __MM_ENV__: JSON.stringify("local") },
  resolve: {
    alias: {
      ...RULES_ALIAS,
    },
  },
  test: {
    name: "dom",
    environment: "jsdom",
    include: ["test/dom/**/*.test.ts"],
    setupFiles: ["test/dom/quick-timers.ts", "test/dom/nothing-left.ts"],
  },
};

export default defineConfig({
  test: {
    restoreMocks: true,
    /*
     * GitHub's runner for a public repository has four cores (docs/runbook/ci-runner.md, "The CI runner"), and vitest's
     * default takes a worker a core; past four, hooks and wrangler's dev proxy time out for want of a CPU, not a
     * defect. Playwright is held to three beside the local mm-api and the four servers (playwright.config.ts).
     */
    maxWorkers: process.env.CI === undefined ? undefined : 4,
    // Vitest's own, and a watchdog that ends a run whose files have stopped reporting (test/stalled-files.ts).
    // A part of CI's suite also keeps its results, coverage and all, for the merge (.github/workflows/ci.yml).
    reporters: [
      "default",
      ...(process.env.GITHUB_ACTIONS === "true" ? ["github-actions"] : []),
      ...(process.env.COVERAGE_SHARD === undefined ? [] : ["blob"]),
      new StalledFiles(),
    ],
    coverage: {
      provider: "istanbul",
      // mm-api's code and the scripts' shared modules, and the front ends', each held to floors of their own below,
      // so one run of the suite measures them all.
      include: [
        "src/**/*.ts",
        "scripts/lib/**/*.ts",
        "apps/*/src/**/*.{ts,tsx}",
        "packages/*/**/*.{ts,tsx}",
        "site/src/**/*.{ts,tsx}",
      ],
      exclude: ["**/*.d.ts", "**/api-schema.ts", "**/node_modules/**", "**/dist/**"],
      reporter: ["text", "json-summary"],
      /*
       * Branches as well as lines: the integrations were where branches went untested behind a line figure
       * that looked well. The files that speak to a vendor, or keep what it says was paid, have floors
       * of their own, so a weak one cannot hide in the whole; each was below 70% on branches before its
       * recorded-reply tests.
       */
      // CI runs the suite in parts and merges their coverage; a part alone falls short, so only the merge is held
      // to these (.github/workflows/ci.yml, "unit tests").
      thresholds:
        process.env.COVERAGE_SHARD === undefined
          ? {
              // mm-api's code and the scripts' shared modules, together: just under what the suite reaches, so a fall
              // shows. No global floor: vitest counts every file into it, the front ends' too, which have their own.
              "{src,scripts/lib}/**": { lines: 97, branches: 87 },
              "src/providers/**": { lines: 90, branches: 85 },
              "src/providers/payments/razorpay.ts": { lines: 95, branches: 95 },
              "src/domain/money/payments.ts": { lines: 90, branches: 90 },
              // Where money is taken, held, owed back or given as credit: a branch untested there is money lost unseen.
              "src/domain/money/{payment-links,discount-code-holds,discount-code-uses,credits,refunds}.ts": {
                lines: 90,
                branches: 90,
              },
              "src/domain/booking/{holds,bookings}.ts": { lines: 90, branches: 90 },
              "src/domain/no-shows/no-shows.ts": { lines: 90, branches: 90 },
              // Its one branch untaken is a hold with no client, which every hold has.
              "src/http/book-hold.ts": { lines: 90, branches: 85 },
              "src/routes/hooks/razorpay.ts": { lines: 90, branches: 90 },
              // What the deploy and check scripts share. A release's recovery from a lost reply first runs in an incident.
              "scripts/lib/**": { lines: 85, branches: 70 },
              "scripts/lib/release.ts": { lines: 95, branches: 90 },
              // The front ends: the node tests of the apps' logic and the DOM tests of their components and hooks.
              // Just under the 32% of lines and 23% of branches they reached when the report began, rising as screens'
              // logic moves into node-tested modules; the console has a floor of its own, so its share keeps up.
              "{apps,packages,site}/**": { lines: 31, branches: 22 },
              "apps/ops/src/**": { lines: 31, branches: 24 },
              // Where the client books and pays: the folders as a whole, and the files the payment itself goes through.
              "apps/app/src/booking/**": { lines: 35, branches: 28 },
              "apps/app/src/payments/**": { lines: 45, branches: 35 },
              "apps/app/src/booking/{usePay,pay,checkout}.ts": { lines: 95, branches: 80 },
              "apps/app/src/booking/steps/PayStep.tsx": { lines: 85, branches: 65 },
              "apps/app/src/payments/entry.ts": { lines: 80, branches: 65 },
            }
          : {},
    },
    projects: [
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
            miniflare: {
              /*
               * Each queue a route sends to here is one nobody consumes. wrangler.jsonc's consumers would
               * otherwise run the real queue() handler seconds after a test's request, often once its file
               * had ended, and its logs, sent from outside the file's context, broke the pool's channel:
               * the file never reported finished and the run waited for it forever. Tests that need a
               * message pass a fakeQueue() or call the handler (test/worker/helpers.ts).
               */
              queueProducers: {
                RENDER_QUEUE: { queueName: "mm-render-unconsumed" },
                CRM_QUEUE: { queueName: "mm-crm-sync-unconsumed" },
                MESSAGE_QUEUE: { queueName: "mm-messaging-unconsumed" },
              },
              // The local secrets the Worker needs to start; the same values as .dev.vars.example.
              bindings: {
                TEST_MIGRATIONS: migrations,
                TEST_SCHEMA: schema,
                TURNSTILE_SECRET: "1x0000000000000000000000000000000AA",
                IP_HASH_SALT: "local-development-salt-not-a-real-secret",
                RESULT_SIGNING_KEY: "local-link-signing-key-not-a-real-secret",
                OTP_PEPPER: "local-login-code-pepper-not-a-real-secret",
              },
            },
          }),
        ],
        // Some tests read the site's own modules, which reach the backend's shared rules as the front ends do.
        resolve: { alias: RULES_ALIAS },
        test: {
          name: "worker",
          include: ["test/worker/**/*.test.ts"],
          setupFiles: ["./test/worker/setup.ts"],
          /*
           * These tests run inside workerd and write to a real D1, so a slow one is
           * doing work, not hanging. Vitest's five seconds is enough on an idle
           * machine and not on a busy one, which failed CI repeatedly while proving
           * nothing about the code. Their setup gets the same: on a busy machine a
           * file's first hook, which builds the migrated database, outruns vitest's ten
           * seconds.
           */
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
      NODE_PROJECT,
      DOM_PROJECT,
    ],
  },
});
