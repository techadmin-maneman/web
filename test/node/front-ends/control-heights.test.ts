// How tall a button and a field stand on each surface: the shared heights (packages/ui/base.css), then what a surface
// sets of its own. One place says each, so a surface that drifts from the others fails here.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const HEIGHTS = ["--action-height", "--control-height", "--small-height", "--field-height"] as const;

/** Every custom property a stylesheet sets, the last of each winning; `only` keeps part of the file. */
function setIn(file: string, only: (css: string) => string = (css) => css): Map<string, string> {
  const css = only(readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""));
  return new Map([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name = "", value = ""]) => [name, value]));
}

const beforePhone = (css: string) => css.slice(0, css.indexOf("@media (max-width: 600px)"));

const SHARED = new Map([...setIn("packages/brand/tokens.css"), ...setIn("packages/ui/base.css")]);
const APP = setIn("apps/app/src/styles/look.css");
const SITE = new Map([...setIn("site/src/styles/tokens-site.css"), ...setIn("site/src/styles/global.css")]);
const TECH = new Map(
  ["tokens.css", "global.css", "look.css"].flatMap((file) => [...setIn(`apps/tech/src/styles/${file}`)]),
);
const DESK = setIn("apps/ops/src/styles/global.css", beforePhone);
const PHONE = setIn("apps/ops/src/styles/global.css");

/** A height in px, through the names it points at. */
function px(own: ReadonlyMap<string, string>, name: string): number {
  let value = `var(${name})`;
  for (let step = 0; step < 6; step += 1) {
    const [, other] = /^var\((--[\w-]+)\)$/.exec(value) ?? [];
    if (other === undefined) break;
    value = own.get(other) ?? SHARED.get(other) ?? "";
  }
  return Number(/^(\d+)px$/.exec(value)?.[1]);
}

describe("how tall a control stands", () => {
  it.each([
    ["the site", SITE, [52, 48, 44, 52]],
    ["the client app", APP, [52, 48, 44, 52]],
    ["the technician app", TECH, [56, 48, 48, 56]],
    ["the console at a desk", DESK, [40, 40, 32, 40]],
    ["the console on a phone", PHONE, [48, 48, 44, 48]],
  ] as const)("%s: a main button, any other, a small one and a field", (_surface, own, heights) => {
    expect(HEIGHTS.map((name) => px(own, name))).toEqual(heights);
  });

  it("draws a small icon button a finger's 48 px on a phone, the console's too", () => {
    for (const own of [APP, SITE, TECH, PHONE]) expect(px(own, "--icon-button-small")).toBe(48);
  });

  it("answers a finger across 48 px, however low it is drawn", () => {
    expect(px(new Map(), "--touch")).toBe(48);
    for (const part of [
      "button",
      "date-strip",
      "disclosure",
      "icon-button",
      "pill",
      "popover",
      "stepper",
      "text-link",
      "time-choice",
    ]) {
      expect(readFileSync(`packages/ui/${part}.module.css`, "utf8"), part).toMatch(
        /::after \{[^}]*inset-block: var\(--reach-y\);\s*inset-inline: var\(--reach-x\);/,
      );
    }
    // A tab is drawn that high.
    expect(readFileSync("packages/ui/tabs.module.css", "utf8")).toMatch(/\.tab \{[^}]*min-height: var\(--sp-48\);/);
    // A star is drawn as large as it answers.
    expect(readFileSync("packages/ui/star-rating.module.css", "utf8")).toMatch(
      /\.star \{[^}]*width: var\(--touch\);\s*height: var\(--touch\);/,
    );
  });

  it("gives a mouse 44 px and a finger 48, from one place", () => {
    const css = readFileSync("packages/brand/tokens.css", "utf8");
    expect(css).toContain("--reach: min(0%, calc((100% - var(--press)) / 2));");
    expect(css).toContain("--press: var(--tap);");
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*:root \{\s*--press: var\(--touch\);/);
  });

  it("keeps a day's and a time's own box over that reach, so the box is what is pressed", () => {
    for (const part of ["date-strip", "time-choice"]) {
      expect(readFileSync(`packages/ui/${part}.module.css`, "utf8"), part).toMatch(
        /\.radio \{[^}]*z-index: var\(--z-raised\)/,
      );
    }
  });
});
