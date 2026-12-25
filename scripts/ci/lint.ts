// The lint, in six runs (`npm run lint`). ESLint checks each file through its TypeScript project, loading those
// eslint.config.ts lists before it too, and keeps what it has worked out of each file's types: one run over the whole
// repository would hold every part's at once. Each part keeps within the 6 GB CI gives it (ci.yml, "Lint"); the console's
// alone is past 4. Together they lint every file `eslint .` would.
//
//   node scripts/ci/lint.ts [--fix]
//
// Every run goes ahead whatever the one before found, so one pass reports every part; arguments go to each run.

import { spawnSync } from "node:child_process";
import { FRONT_PINNED } from "../../eslint.front-pinned.ts";

const WORKER = ["src", "test/worker"];
const CONSOLE = ["apps/ops"];
const APPS = ["apps/app", "apps/tech", "packages/ui"];
const FRONT_TESTS = ["e2e", "test/dom"];
const SITE = ["site"];
const PARTS: readonly (readonly string[])[] = [WORKER, CONSOLE, APPS, FRONT_TESTS, SITE];
const ELSEWHERE = PARTS.flat().flatMap((dir) => ["--ignore-pattern", `${dir}/**`]);

const RUNS: readonly (readonly string[])[] = [...PARTS, [".", ...ELSEWHERE]];

const given = process.argv.slice(2);
const failed = RUNS.filter((paths) => {
  const run = spawnSync(process.execPath, ["node_modules/eslint/bin/eslint.js", ...paths, ...given], {
    stdio: "inherit",
  });
  return run.status !== 0;
});
// The files held past the size rules, which only fall (test/node/tooling/front-pinned.test.ts).
console.log(`${String(Object.keys(FRONT_PINNED).length)} front-end files are held past the size rules`);
process.exitCode = failed.length === 0 ? 0 : 1;
