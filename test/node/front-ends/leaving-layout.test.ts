// What is seen of a panel closing is a copy of it, shown as a popover (packages/ui/overlay-leave.ts). A style for what
// stands in a popover must leave that copy out, or a drawer's boxes and tables move as it goes.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const SHEETS = execFileSync("git", ["ls-files", "--", "apps/*.css", "packages/*.css", "site/src/*.css"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file !== "");

/** The lines of a stylesheet that ask whether something is in a popover, the copy of a panel closing not left out. */
const caught = (css: string) =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => /(?:\[popover\b[^\]]*\]|:popover-open)\s+[^\s{,]/.test(line));

it("no style for a popover's own takes in the copy of a panel closing", () => {
  expect(SHEETS.length).toBeGreaterThan(50);
  expect(SHEETS.flatMap((file) => caught(readFileSync(file, "utf8")).map((line) => `${file}: ${line.trim()}`))).toEqual(
    [],
  );
});

it("finds one that does", () => {
  expect(caught(".bar input:not([popover] *) {")).toHaveLength(1);
  expect(caught(".menu:popover-open {")).toEqual([]);
  expect(caught(".bar input:not([popover]:not([data-leaving]) *) {")).toEqual([]);
});
