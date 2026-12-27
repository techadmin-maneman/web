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

/** What is wrong, taken back or beyond mending: nothing about it waits, and nothing runs low. */
const WRONG = {
  "clients/consents.module.css": ["withdrawn"],
  "payments/distance.module.css": ["unmeasured", "over"],
  "payments/no-shows.module.css": ["closedEarly"],
};

it("draws what is wrong, taken back or beyond mending in the error's red", () => {
  for (const [file, names] of Object.entries(WRONG)) {
    const css = readFileSync(`${SCREENS}/${file}`, "utf8");
    for (const name of names) {
      const body = new RegExp(`\\.${name} \\{([^}]*)`).exec(css)?.[1];
      expect(body, `${file} .${name}`).toContain("var(--status-error)");
    }
  }
});

it("asks before an erasure with the act in the error's red", () => {
  expect(readFileSync(`${SCREENS}/deletion-requests/EraseQuestion.tsx`, "utf8")).toContain('tone="danger"');
  const button = readFileSync("packages/ui/button.module.css", "utf8");
  expect(/\.destructive \{([^}]*)/.exec(button)?.[1]).toContain("--button-fill: var(--red-700)");
});

it("names no style late, overdue, expired, failed or withdrawn in the tone of what waits", () => {
  const styles = readdirSync(SCREENS, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".css") && !file.startsWith("flows/"));
  const wrong = styles.flatMap((file) =>
    [
      ...readFileSync(`${SCREENS}/${file}`, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .matchAll(/([^{};]+)\{([^{}]*)\}/g),
    ]
      .filter(([, selector = ""]) => /\.\w*(late|overdue|expired|failed|withdrawn)\b/i.test(selector))
      .filter(([, , body = ""]) => body.includes("--status-warning"))
      .map(([, selector = ""]) => `${file}: ${selector.trim()}`),
  );
  expect(wrong).toEqual([]);
});
