// A list's row (packages/ui/ListRow.tsx) stands on five grounds: a card, the tint, a step darker than the tint under the
// pointer, and the pressed ground, held down or chosen. Its words read at 4.5:1 on each (WCAG 1.4.3) in every scheme a
// row is drawn in, each ground is seen from the one before it, and the look of a state is the row's own, on no screen.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hexOf, ratio, rolesIn, rulesOf } from "../contrast.ts";

const BRAND = "packages/brand/tokens.css";
const THEME = "apps/ops/src/styles/theme.css";
const PAPER = rolesIn(BRAND, ":root");
const over = (file: string, selector: string) => new Map([...PAPER, ...rolesIn(file, selector)]);
const SCHEMES = [
  ["on paper", PAPER],
  ["on the ink", over(BRAND, '[data-ground="ink"]')],
  ["in the console's dark", over(THEME, ':root[data-theme="dark"]')],
  ["in the console's dark, by the computer's choice", over(THEME, ':root:not([data-theme="light"])')],
] as const;

/** A role's colour in a scheme, through as many names as it takes. */
function colour(roles: ReadonlyMap<string, string>, role: string): string {
  let name = role;
  for (let next = roles.get(name); next !== undefined; next = roles.get(name)) name = next;
  return hexOf(name);
}

/** Halfway between two colours, as `color-mix(in srgb, …)` draws a tinted row under the pointer. */
const halfway = (first: string, second: string): string =>
  `#${[1, 3, 5]
    .map((at) => Math.round((parseInt(first.slice(at, at + 2), 16) + parseInt(second.slice(at, at + 2), 16)) / 2))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;

const STATES = ["--status-error", "--status-warning", "--status-attention"];

describe.each(SCHEMES)("a list's row %s", (_name, roles) => {
  const [raised, tint, pressed] = ["--ui-raised", "--ui-tint", "--ui-pressed"].map((role) => colour(roles, role));
  if (raised === undefined || tint === undefined || pressed === undefined) throw new Error("a ground has no colour");
  const lit = halfway(tint, pressed);

  it("reads at 4.5:1 on every ground it stands on", () => {
    const weak = [
      ...[raised, tint, lit].flatMap((ground) =>
        ["--ui-text", "--ui-text-muted", ...STATES].map((word) => [word, ground]),
      ),
      ...["--ui-text", "--ui-text-pressed", ...STATES].map((word) => [word, pressed]),
    ].flatMap(([word = "", ground = ""]) => {
      const read = ratio(colour(roles, word), ground);
      return read < 4.5 ? [`${word} on ${ground}: ${read.toFixed(2)}`] : [];
    });
    expect(weak).toEqual([]);
  });

  it("lights from each ground to another", () => {
    expect(new Set([raised, tint, lit, pressed]).size).toBe(4);
  });
});

it("takes the pressed ground's ink wherever a row, a fold or a table's row is on it", () => {
  const without = ["list-row", "expand-rows", "disclosure"].flatMap((sheet) => {
    const rules = rulesOf(`packages/ui/${sheet}.module.css`);
    return rules.some(([, body]) => body.includes("--ui-text-muted: var(--ui-text-pressed)")) ? [] : [sheet];
  });
  expect(without).toEqual([]);
});

/** Parts of a screen's own that have a state: the app's tabs, and the flows' add button. */
const OWN = ["apps/app/src/frame/shell.module.css", "apps/ops/src/flows/add-menu.module.css"];

it("leaves a row's chosen, open and pressed looks to the shared parts", () => {
  const redrawn = ["apps/app/src", "apps/ops/src", "apps/tech/src", "site/src"]
    .flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: "utf8" }).map((file) => `${root}/${file.replaceAll("\\", "/")}`),
    )
    .filter((file) => file.endsWith(".module.css") && !OWN.includes(file))
    .filter((file) =>
      /\[aria-(?:current|expanded)|:active/.test(readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")),
    );
  expect(redrawn).toEqual([]);
});
