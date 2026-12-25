// The library page's pictures (playwright.kit.config.ts), compared with those kept in docs/fidelity/kit or written again.
// Both run in the image CI's browser tests run in, so the letters are drawn alike on every machine: straight away where
// this is that image, else in Docker with the folders below mounted. The four local builds are made first, outside it.
// Only a picture that differs is written again, so a pull request shows the parts it changed and no others.
//
//   npm run kit:check
//   npm run kit:pictures

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [what = "check", ...rest] = process.argv.slice(2);
if (what !== "check" && what !== "write") {
  console.error("usage: node scripts/ci/kit-pictures.ts <check|write> [playwright's own options]");
  process.exit(2);
}

const run = ["playwright", "test", "-c", "playwright.kit.config.ts", ...rest];
if (what === "write") run.push("--update-snapshots=changed");
/** Tells the run to write a picture that differs at all (playwright.kit.config.ts). */
const WRITES = what === "write" ? { KIT_WRITE: "1" } : {};

/** Where Playwright's image keeps its browsers. */
const inTheImage = existsSync("/ms-playwright");

/** What the run reads, and beneath it what it writes: never the whole folder, which holds a developer's own secrets. */
const READ = ["package.json", "playwright.kit.config.ts", "e2e", "scripts", "node_modules"];
const BUILDS = ["site", "apps/app", "apps/tech", "apps/ops"].map((root) => `${root}/dist/local`);
const KEPT = "docs/fidelity/kit";
const WRITTEN = [KEPT, "test-results"];
/** The builds are copied to the image's own disk first: a page's many small files are slow to read from Windows. */
const COPIED = `for build in ${BUILDS.join(" ")}; do mkdir -p "$build" && cp -r "/built/$build/." "$build"; done; exec npx "$@"`;

function inDocker(): readonly string[] {
  const image = /image: (mcr\.microsoft\.com\/playwright:\S+)/.exec(
    readFileSync(".github/workflows/ci.yml", "utf8"),
  )?.[1];
  if (image === undefined) throw new Error(".github/workflows/ci.yml names no Playwright image");
  for (const folder of WRITTEN) mkdirSync(folder, { recursive: true });
  const mounts = [
    ...READ.map((path) => `${resolve(path)}:/work/${path}:ro`),
    ...BUILDS.map((path) => `${resolve(path)}:/built/${path}:ro`),
    ...WRITTEN.map((path) => `${resolve(path)}:/work/${path}`),
  ].flatMap((mount) => ["--volume", mount]);
  const started = ["sh", "-c", COPIED, "sh", ...run];
  const told = Object.entries(WRITES).flatMap(([name, value]) => ["--env", `${name}=${value}`]);
  return ["run", "--rm", "--name", "mm-kit", "--ipc=host", ...told, ...mounts, "--workdir", "/work", image, ...started];
}

/** Packs each picture tighter, every pixel as it was: they are kept in git for good. */
async function pack(): Promise<void> {
  const { default: sharp } = await import("sharp");
  const packed = readdirSync(KEPT).map(async (name) => {
    const file = join(KEPT, name);
    const before = readFileSync(file);
    const after = await sharp(before).png({ compressionLevel: 9, adaptiveFiltering: false }).toBuffer();
    if (after.length < before.length) writeFileSync(file, after);
  });
  await Promise.all(packed);
}

const { status, error } = inTheImage
  ? spawnSync("npx", run, { stdio: "inherit", env: { ...process.env, ...WRITES } })
  : spawnSync("docker", inDocker(), { stdio: "inherit" });
if (error !== undefined) {
  console.error(`kit pictures: ${inTheImage ? "npx" : "Docker"} did not start: ${error.message}`);
}
if (what === "write") await pack();
process.exit(status ?? 1);
