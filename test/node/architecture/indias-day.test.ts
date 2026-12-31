// The day is India's (src/lib/india-time.ts, packages/web-kit/dates.ts). A machine on UTC is a day behind from midnight to
// 5:30 am in India, and a year behind on 1 January: nothing takes its year, month or day from the machine's own clock.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const FOLDERS = ["apps", "packages", "site/src", "src", "test", "e2e"];
/** The footer's year, written once as the site is built. */
const LET_STAND = ["site/src/components/Footer.astro"];
const THIS_FILE = "test/node/architecture/indias-day.test.ts";

const NOW = String.raw`new Date\((?:Date\.now\(\))?\)`;
const READS = String.raw`\s*\.(?:get(?:UTC)?(?:FullYear|Month|Date|Day)\(|to(?:Locale)?DateString\(|toISOString\(\)\s*\.(?:slice|substring|split)\()`;
const NAMED = new RegExp(String.raw`\b(\w+)(?:: Date)? = ${NOW}(?=[;,)\s])`, "g");

/** The days `text` reads off the machine's clock, straight from it or through a name it is held in. */
function machineDays(text: string): string[] {
  const names = [...text.matchAll(NAMED)].map(([, name = ""]) => String.raw`\b${name}`);
  const read = new RegExp(`(?:${[NOW, ...names].join("|")})${READS}`, "g");
  return [...text.matchAll(read)].map(([found]) => found);
}

const FILES = execFileSync("git", ["ls-files", "--", ...FOLDERS], { encoding: "utf8" })
  .split("\n")
  .filter((path) => /\.(?:tsx?|astro)$/.test(path) && path !== THIS_FILE);

it("is read off the machine's clock nowhere", () => {
  expect(FILES.filter((path) => machineDays(readFileSync(path, "utf8")).length > 0)).toEqual(LET_STAND);
});

it("is known by each way of reading it, and an instant is not one", () => {
  expect(machineDays("new Date().getFullYear()")).toHaveLength(1);
  expect(machineDays("new Date(Date.now()).getUTCDate()")).toHaveLength(1);
  expect(machineDays("new Date().toISOString().slice(0, 10)")).toHaveLength(1);
  expect(machineDays("const at = new Date();\nconst month = at.getMonth();")).toHaveLength(1);
  expect(machineDays("const at = new Date();\nconst sent = at.toISOString();")).toEqual([]);
  expect(machineDays("new Date(`${date}T00:00:00Z`).getUTCDay()")).toEqual([]);
});
