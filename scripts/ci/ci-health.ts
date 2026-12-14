// Prints CI's health over the last days as Markdown (scripts/lib/ci-health.ts). ci-health.yml keeps it in one issue.
//
//   GITHUB_TOKEN=… node scripts/ci/ci-health.ts --repository owner/repo [--days 7]

import { parseArgs } from "node:util";
import { ciHealth } from "../lib/ci-health.ts";

const { values } = parseArgs({ options: { repository: { type: "string" }, days: { type: "string", default: "7" } } });
const { repository = "", days } = values;
const token = process.env.GITHUB_TOKEN ?? "";
if (repository === "" || token === "" || !/^[1-9]\d?$/.test(days)) {
  console.error("usage: GITHUB_TOKEN=… node scripts/ci/ci-health.ts --repository <owner/repo> [--days <1 to 99>]");
  process.exit(2);
}

async function get(path: string): Promise<unknown> {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)} for ${path}`);
  return response.json();
}

const DAY = 24 * 60 * 60_000;
const ago = (count: number) => new Date(Date.now() - count * DAY).toISOString().slice(0, 10);
// Today too, as far as it has gone.
const dates = Array.from({ length: Number(days) + 1 }, (_, place) => ago(Number(days) - place));
console.log(await ciHealth(repository, dates, get));
