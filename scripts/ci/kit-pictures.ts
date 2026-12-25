// The library page's pictures (playwright.kit.config.ts), compared with those kept in docs/fidelity/kit or written again.
// Both run in the image CI's browser tests run in, so the letters are drawn alike on every machine: straight away where
// this is that image, else in Docker with this folder mounted. The four local builds are made first, outside it.
//
//   npm run kit:check
//   npm run kit:pictures

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const [what = "check", ...rest] = process.argv.slice(2);
if (what !== "check" && what !== "write") {
  console.error("usage: node scripts/ci/kit-pictures.ts <check|write> [playwright's own options]");
  process.exit(2);
}

const run = ["playwright", "test", "-c", "playwright.kit.config.ts", ...rest];
if (what === "write") run.push("--update-snapshots=all");

/** Where Playwright's image keeps its browsers. */
const inTheImage = existsSync("/ms-playwright");

function inDocker(): readonly string[] {
  const image = /image: (mcr\.microsoft\.com\/playwright:\S+)/.exec(
    readFileSync(".github/workflows/ci.yml", "utf8"),
  )?.[1];
  if (image === undefined) throw new Error(".github/workflows/ci.yml names no Playwright image");
  return ["run", "--rm", "--ipc=host", "--volume", `${resolve(".")}:/work`, "--workdir", "/work", image, "npx", ...run];
}

const { status, error } = inTheImage
  ? spawnSync("npx", run, { stdio: "inherit" })
  : spawnSync("docker", inDocker(), { stdio: "inherit" });
if (error !== undefined) {
  console.error(`kit pictures: ${inTheImage ? "npx" : "Docker"} did not start: ${error.message}`);
}
process.exit(status ?? 1);
