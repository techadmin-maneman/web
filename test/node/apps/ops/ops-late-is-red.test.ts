// What is late, overdue, not done, expired or below zero is in the error's red on every console screen, and what waits or runs low in amber:
// the two tones are two colours, so the wrong one tells ops the wrong thing.

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const SCREENS = "apps/ops/src";
const lines = readdirSync(SCREENS, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => file.endsWith(".tsx") && !file.startsWith("flows/"))
  .flatMap((file) =>
    readFileSync(`${SCREENS}/${file}`, "utf8")
      .split("\n")
      .map((line) => `${file}: ${line.trim()}`),
  );

it("draws nothing late, overdue, not done, expired or below zero in the tone of what waits", () => {
  expect(
    lines.filter((line) => /\b(is)?(late|overdue|terminated|expired|below)\b(?!.*"error").*"warning"/i.test(line)),
  ).toEqual([]);
});

it("draws the shared parts' late marks in the error's red", () => {
  const css = readFileSync("packages/ui/day-timeline.module.css", "utf8");
  expect(css).toMatch(/\.late\.replacement \{\s*border-left-color: var\(--status-error\)/);
  expect(readFileSync(`${SCREENS}/lib/left.module.css`, "utf8")).toMatch(/\.late \{[^}]*var\(--status-error\)/);
});
