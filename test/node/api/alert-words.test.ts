// Alerts reach ops, on the Tasks board and on WhatsApp, so each is an instruction in ops' words. An environment
// variable, a script, a repository path or an ADR number belongs in the structured log beside it; the
// runbook is named by its section, as ops find it.

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALERT_WORDS } from "../../../src/config/alert-words.ts";

/** Each `message:` in the Worker's source, as written, with the values it fills in left out. */
function messages(): { where: string; text: string }[] {
  const files = execSync("git ls-files src", { encoding: "utf8" })
    .split("\n")
    .filter((file) => file.endsWith(".ts"));
  return files.flatMap((file) => {
    const lines = readFileSync(file, "utf8").split("\n");
    return lines.flatMap((line, index) => {
      if (!/^\s+message:/.test(line)) return [];
      // Only a message written out here: one a function makes is read where that function writes it.
      const opening = /message:\s*$/.test(line) ? (lines[index + 1] ?? "") : line.replace(/^\s+message:\s*/, "");
      if (!/^\s*["'`]/.test(opening)) return [];
      // The message runs on until a line that closes it with a quote and a comma.
      const end = lines.findIndex((each, at) => at >= index && /["'`],\s*$/.test(each));
      const text = lines
        .slice(index, end === -1 ? index + 1 : end + 1)
        .join(" ")
        .replace(/\$\{[^}]*\}/g, "");
      return [{ where: `${file}:${String(index + 1)}`, text }];
    });
  });
}

/** Each template in the alerts' own words (src/config/alert-words*.ts, one file an area), with the values it fills in left out. */
function templates(): { where: string; text: string }[] {
  const files = execSync("git ls-files src/config/alert-words*.ts", { encoding: "utf8" }).split("\n").filter(Boolean);
  return files.flatMap((file) => {
    const [, source = ""] = readFileSync(file, "utf8").split(/export const [A-Z_]*ALERT_WORDS = /);
    const starts = [...source.matchAll(/^ {2}([a-z_0-9]+): /gm)];
    return starts.map((start, index) => {
      const end = starts[index + 1]?.index ?? source.length;
      const text = source
        .slice(start.index, end)
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/^\s*\.\.\.\w+,$/gm, "")
        .replace(/\$\{[^}]*\}/g, "");
      return { where: `${file}: ${start[1] ?? ""}`, text };
    });
  });
}

describe("what an alert says", () => {
  const found = [...messages(), ...templates()];

  it("reads every alert, in each area's file", () => {
    const read = templates();
    expect(read.length).toBe(Object.keys(ALERT_WORDS).length);
    expect(new Set(read.map((each) => each.where.split(":")[0])).size).toBeGreaterThan(1);
  });

  it.each([
    ["an environment variable", /\b[A-Z][A-Z0-9]*_[A-Z0-9_]{2,}\b/],
    ["a path in the repository", /\b(?:docs|scripts|src|migrations)\/\w/],
    ["an ADR's number", /\bADR \d/],
  ])("names no %s", (_, pattern) => {
    expect(found.filter((each) => pattern.test(each.text)).map((each) => each.where)).toEqual([]);
  });
});

// A launch held for a city not ready told ops to add a technician, where one worked there already.
describe("a launch held", () => {
  it("names what the city lacks", () => {
    const held = (notReady: boolean) => ALERT_WORDS.launch_held({ city: "Pune", day: "2026-10-05", notReady });
    expect(held(true)).toContain("Train a technician to fit or set up a stockroom in Pune");
    expect(held(false)).toContain("Add a technician in Pune");
  });
});

// Marketing's three unread alerts share one sentence: each names its figures, and how long they have not come.
describe("Marketing's figures not read", () => {
  it("name the figures and the six hours", () => {
    const unread = ALERT_WORDS.marketing_unread;
    expect(unread({ figures: "visits", error: "GA4 403" })).toBe(
      "Marketing shows the site's visits from GA4 as last read: they have not come for six hours (GA4 403).",
    );
    expect(unread({ figures: "places", platform: "Meta", error: "e" })).toContain("where Meta's ads ran as last read");
    expect(unread({ figures: "ads", platform: "Google", error: "e" })).toContain("Google's ads as last read");
  });

  it.each(["refused", "too_long"] as const)(
    "says that a kind's calls go by the words before only where there are some: %s",
    (why) => {
      const told = (waits: boolean) => ALERT_WORDS.call_agent_not_updated({ kind: "demo_booking", why, waits });
      expect([told(false), told(true)].map((words) => words.includes("go by the words before"))).toEqual([true, false]);
      expect(told(true)).toContain("Its calls wait");
    },
  );
});
