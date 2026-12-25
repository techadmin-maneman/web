// What a part does for someone who has asked for less motion (packages/ui/base.css) plays wherever it is named. A fade
// ends; a dimming never does, so it is named only in the rule whose own movement it stands in for, a spinner turning.
// Named in a part's resting rule, it would pulse for ever with nothing under way.

import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { rulesOf } from "../contrast.ts";

const SHEETS = execFileSync("git", ["ls-files", "--", "packages/*.css", "apps/*.css", "site/src/*.css"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file !== "" && file !== "packages/ui/base.css");

/** Every rule that names what it does with less motion, the space in its values closed up. */
const NAMED = SHEETS.flatMap((file) =>
  rulesOf(file)
    .filter(([, body]) => body.includes("--less-motion:"))
    .map(([selector, body]) => [`${file} ${selector}`, body.replace(/\s+/g, " ")] as const),
);

describe("what a part does with less motion", () => {
  it("is found in the shared parts, so the check below checks something", () => {
    expect(NAMED.length).toBeGreaterThanOrEqual(5);
  });

  it.each(NAMED)("%s dims only in place of a movement that goes on", (_rule, body) => {
    const goesOn = /(?<![\w-])animation: [^;]*infinite/.test(body);
    expect(/--less-motion: [^;]*var\(--dim\)/.test(body)).toBe(goesOn);
  });
});
