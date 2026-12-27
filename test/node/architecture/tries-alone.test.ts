// No client is ever rung on a version not live (docs/decisions/0467-a-change-is-tried-first.md): one file alone rings by a
// version it names, and that file never says what calls go by.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const RINGS = "src/domain/calls/ringing-tries.ts";
const PROVIDERS = "src/providers/calling/";

const SOURCES = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((path) => `src/${path.replaceAll("\\", "/")}`)
  .filter((path) => path.endsWith(".ts"))
  .map((path) => ({ path, text: readFileSync(path, "utf8") }));
const holding = (words: RegExp) => SOURCES.filter(({ text }) => words.test(text)).map(({ path }) => path);

describe("a version not live", () => {
  it("is rung by one file alone", () => {
    expect(holding(/\bplaceTry\b/).filter((path) => !path.startsWith(PROVIDERS))).toEqual([RINGS]);
  });

  it("is never made live by it, nor written down as what calls go by", () => {
    const [ring] = SOURCES.filter(({ path }) => path === RINGS);
    expect(ring?.text).not.toMatch(/goLive|live_version|live_hash|kind_version|synced_at|next_version|next_hash/);
  });
});

it("is no call of a client's: theirs take their agent from what is live", () => {
  expect(holding(/\bagentsInUse\b/)).toEqual(["src/dependencies.ts", "src/domain/calls/call-agents.ts"]);
  const [inUse] = SOURCES.filter(({ path }) => path === "src/domain/calls/call-agents.ts");
  expect(inUse?.text).toMatch(/a\.live_version AS version[\s\S]*a\.live_version IS NOT NULL/);
});
