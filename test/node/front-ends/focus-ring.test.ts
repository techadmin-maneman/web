// The keyboard's ring (packages/ui/base.css) is a shadow, so a rule that takes the outline away or draws it inside has
// to take the shadow away too, or a title rings as a control does and a row is ringed twice.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sheets = execFileSync("git", ["ls-files", "packages/ui/*.css", "apps/*.css"], { encoding: "utf8" })
  .split("\n")
  .filter((path) => path !== "" && !path.startsWith("apps/ops/src/flows/"));

/** Every rule of a stylesheet that says something of an element with the focus on it. */
const focusRules = sheets.flatMap((path) => {
  const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .map(([, selector = "", body = ""]) => ({ path, selector: selector.trim(), body }))
    .filter(({ selector }) => selector.includes(":focus"));
});

/** A rule for a box around the control, or for a mark drawn over it: the shared ring is not on either. */
const AROUND = /:has\(|:focus-within|::after/;

describe("the keyboard's ring", () => {
  it("is a line of the card's white, then two pixels of the ground's focus colour, with an outline for forced colours", () => {
    const shared = focusRules.find(
      ({ path, selector }) => path === "packages/ui/base.css" && selector === ":focus-visible",
    );
    const body = shared?.body.replace(/\s+/g, " ");
    expect(body).toContain(
      "0 0 0 var(--focus-offset) var(--focus-gap, var(--ui-raised)), 0 0 0 var(--focus-reach) var(--focus-colour);",
    );
    expect(body).toContain("outline: var(--focus-width) solid transparent;");
    expect(body).toContain("box-shadow: var(--focus-ring);");
  });

  it("is taken away wherever the outline is, or is drawn inside", () => {
    const own = focusRules.filter(
      ({ selector, body }) =>
        !AROUND.test(selector) && /outline: (none|0);|outline-offset: (?!var\(--focus-offset\))/.test(body),
    );
    expect(own.length).toBeGreaterThan(40);
    for (const { path, selector, body } of own)
      expect(body, `${path} ${selector}`).toContain("--focus-ring: var(--no-ring);");
  });
});
