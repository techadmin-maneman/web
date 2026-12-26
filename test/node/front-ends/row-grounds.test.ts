// A row (packages/ui/ListRow.tsx, ExpandRows.tsx, Disclosure.tsx) stands on four grounds: a card, the tint, a step on
// from the tint under the pointer, and the pressed ground, held down or chosen. Its words read at 4.5:1 on each (WCAG
// 1.4.3) in every scheme a row is drawn in, each ground is told from the one before it, one name on the row sets it, and
// no screen sets it again. What is drawn on a page is measured there (e2e/ops/row-grounds.e2e.ts).

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hexOf, ratio, rolesIn, rulesOf } from "../contrast.ts";

const BRAND = "packages/brand/tokens.css";
const THEME = "apps/ops/src/styles/theme.css";
const PAPER = rolesIn(BRAND, ":root");
const over = (file: string, selector: string) => new Map([...PAPER, ...rolesIn(file, selector)]);
const SCHEMES = [
  ["on paper", PAPER, 1.07],
  ["on the ink", over(BRAND, '[data-ground="ink"]'), 1.1],
  ["in the console's dark", over(THEME, ':root[data-theme="dark"]'), 1.2],
  ["in the console's dark, by the computer's choice", over(THEME, ':root:not([data-theme="light"])'), 1.2],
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

describe.each(SCHEMES)("a row %s", (_name, roles, least) => {
  const [raised, tint, pressed] = ["--ui-raised", "--ui-tint", "--ui-pressed"].map((role) => colour(roles, role));
  if (raised === undefined || tint === undefined || pressed === undefined) throw new Error("a ground has no colour");
  const lit = halfway(tint, pressed);

  it("reads at 4.5:1 on every ground it stands on", () => {
    const weak = [
      ...[raised, tint, lit].flatMap((ground) =>
        ["--ui-text", "--ui-text-muted", ...STATES].map((word) => [word, ground]),
      ),
      ...["--ui-text", "--ui-text-pressed", "--status-error-pressed", "--status-warning", "--status-attention"].map(
        (word) => [word, pressed],
      ),
    ].flatMap(([word = "", ground = ""]) => {
      const read = ratio(colour(roles, word), ground);
      return read < 4.5 ? [`${word} on ${ground}: ${read.toFixed(2)}`] : [];
    });
    expect(weak).toEqual([]);
  });

  it("is told apart at rest on the tint, under the pointer, and held down or chosen", () => {
    expect(ratio(tint, lit)).toBeGreaterThanOrEqual(least);
    expect(ratio(lit, pressed)).toBeGreaterThanOrEqual(least);
    expect(ratio(raised, tint)).toBeGreaterThanOrEqual(1.05);
  });
});

const SHEETS = ["list-row", "expand-rows", "disclosure"].map((sheet) => `packages/ui/${sheet}.module.css`);

/** The quiet words' names and the late ones', each set to the ink that reads on the pressed ground. */
const INKS = [
  "--ui-text-muted: var(--ui-text-pressed)",
  "--ui-text-soft: var(--ui-text-pressed)",
  "--status-note: var(--ui-text-pressed)",
  "--status-error: var(--status-error-pressed)",
  "--ui-error: var(--status-error-pressed)",
];

it("takes the pressed ground's inks wherever a row, a fold or a table's row is on it", () => {
  const without = SHEETS.flatMap((sheet) =>
    rulesOf(sheet)
      .filter(([, body]) => body.includes("--row-ground: var(--ui-pressed)"))
      .filter(([, body]) => !INKS.every((ink) => body.includes(ink)))
      .map(([selector]) => `${sheet} ${selector}`),
  );
  expect(without).toEqual([]);
});

it("paints a row in a state from --row-ground alone, its last column in view too", () => {
  const STATE = /:hover|:active|\[open\]|\.(?:open|over|current|unfolded|tint|beneath)\b/;
  const own = [...SHEETS, "packages/ui/table.module.css"].flatMap((sheet) =>
    rulesOf(sheet)
      .filter(
        ([selector]) => STATE.test(selector) && (!sheet.includes("/table.") || /\btr:|:last-child$/.test(selector)),
      )
      .filter(([, body]) => /(?:^|[;\s])background(?:-color)?\s*:(?!\s*var\(--row-ground\))/.test(body))
      .map(([selector]) => `${sheet} ${selector}`),
  );
  expect(own).toEqual([]);
});

/**
 * Parts of a screen's own that have a state, none of them a shared row or fold: the app's tabs, the flows' add button and
 * cards, cards of a client, of a job to place and of a technician's week, and the camera's own page, which is a dialog;
 * and the tasks ticked, which name the shade their row stands on.
 */
const OWN = [
  "apps/app/src/frame/shell.module.css",
  "apps/ops/src/clients/clients.module.css",
  "apps/ops/src/dispatch/tray.module.css",
  "apps/ops/src/flows/add-menu.module.css",
  "apps/ops/src/flows/flow-canvas.module.css",
  "apps/ops/src/tasks/tasks-screen.module.css",
  "apps/ops/src/technicians/technicians.module.css",
  "apps/tech/src/camera/one-photo.module.css",
];

it("leaves a row's look under the pointer, chosen, open and pressed to the shared parts", () => {
  const redrawn = ["apps/app/src", "apps/ops/src", "apps/tech/src", "site/src"]
    .flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: "utf8" }).map((file) => `${root}/${file.replaceAll("\\", "/")}`),
    )
    .filter((file) => file.endsWith(".module.css") && !OWN.includes(file))
    .filter((file) =>
      /\[aria-(?:current|expanded)|:active|:hover|\[open\]|--row-(?:ground|over)\s*:/.test(
        readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
      ),
    );
  expect(redrawn).toEqual([]);
});
