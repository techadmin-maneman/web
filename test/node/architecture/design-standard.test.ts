// The design standard is the one page that says how a screen looks and works: its rules are numbered without a gap, as
// tickets and reviews name them by number, the pages a builder reads first link it, and the pull request template asks
// what a person will see change.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path/posix";
import { describe, expect, it } from "vitest";

const STANDARD = "docs/design-standard.md";
const TEMPLATE = ".github/pull_request_template.md";
const PAGES = [
  "docs/patterns.md",
  "docs/front-ends.md",
  "docs/README.md",
  "packages/ui/README.md",
  ".claude/rules/designs.md",
];
const read = (path: string): string => readFileSync(path, "utf8");

/** The numbers of the rules that have a name and words, in the order the page's tables give them. */
const ruleNumbers = (page: string): number[] =>
  [...page.matchAll(/^\| *(\d+) *\| *[^|\s][^|]*\| *[^|\s][^|]*\|/gm)].map((match) => Number(match[1]));

/** Whether a page links the file, from where the page stands. */
const links = (page: string, text: string, file: string): boolean =>
  [...text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].some((match) => join(dirname(page), match[1] ?? "") === file);

describe("the design standard", () => {
  it("has rules 1 to 25, once each and in order", () => {
    expect(ruleNumbers(read(STANDARD))).toEqual(Array.from({ length: 25 }, (_, index) => index + 1));
  });

  it("knows a page that only names it from one that links it", () => {
    expect(links("docs/a.md", "See [it](design-standard.md#look).", STANDARD)).toBe(true);
    expect(links("packages/ui/README.md", "See [it](../../docs/design-standard.md).", STANDARD)).toBe(true);
    expect(links("packages/ui/README.md", "See [it](design-standard.md), `docs/design-standard.md`.", STANDARD)).toBe(
      false,
    );
  });

  it.each(PAGES)("is linked from %s", (page) => {
    expect(existsSync(STANDARD)).toBe(true);
    expect(links(page, read(page), STANDARD)).toBe(true);
  });
});

describe("the pull request template", () => {
  it("links the standard by its full address, as a description has no folder to start from", () => {
    expect(read(TEMPLATE)).toContain(`](https://github.com/techadmin-maneman/web/blob/main/${STANDARD})`);
  });

  it("asks what a person will see change", () => {
    expect(read(TEMPLATE)).toContain("## What a person will see change");
  });

  it.each([
    ["layout", /^- \[ \] Layout changes only as the approved change numbers/m],
    ["words", /^- \[ \] Words change only as an approved list says/m],
    ["anything else", /^- \[ \] Nothing else a person would notice changed/m],
  ])("has a box to tick on %s", (_, box) => {
    expect(read(TEMPLATE)).toMatch(box);
  });
});
