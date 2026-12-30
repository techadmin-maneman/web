// A row (packages/ui/ListRow.tsx, ExpandRows.tsx, Disclosure.tsx) stands on four grounds: a card, the tint, a step on
// from the tint under the pointer, and the pressed ground, held down or chosen. Its words read at 4.5:1 on each (WCAG
// 1.4.3) in every scheme a row is drawn in, each ground is told from the one before it, one name on the row sets it, and
// no screen sets it again. What is drawn on a page is measured there (e2e/ops/row-grounds.e2e.ts).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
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

const PRESSED = "packages/ui/pressed.module.css";

it("sets every one of the pressed ground's inks in the one rule its parts compose", () => {
  const rules = rulesOf(PRESSED).filter(([, body]) => body.includes("--ui-text-pressed"));
  expect(rules).toHaveLength(1);
  for (const ink of INKS) expect(rules[0]?.[1]).toContain(ink);
});

const STYLES = ["packages/ui", "apps/app/src", "apps/ops/src", "apps/tech/src", "site/src"].flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((file) => `${root}/${file.replaceAll("\\", "/")}`)
    .filter((file) => file.endsWith(".css") && !file.includes("node_modules")),
);

/** What rests on the pressed ground in words of --ui-text or in none, its quiet words nowhere on it. */
const AT_REST = new Set([
  "packages/ui/document-link.module.css --document-hover",
  "packages/ui/segmented.module.css --segmented-lit",
  "packages/ui/calendar.module.css background",
  "packages/ui/date-range-panel.module.css background",
  "packages/ui/list-row.module.css --row-mark-ground",
  "apps/app/src/home/home.module.css background",
  "apps/ops/src/styles/tokens.css --initials-ground",
  "apps/ops/src/styles/tokens.css --loading-ground",
  "apps/ops/src/styles/tokens.css --segmented-lit",
  "apps/ops/src/styles/tokens.css --segmented-track",
  "site/src/styles/global.css --segmented-track",
]);

/** The shared inks each class of a stylesheet composes, by the class. */
function composedIn(sheet: string): ReadonlyMap<string, ReadonlySet<string>> {
  const composed = new Map<string, Set<string>>();
  for (const [selectors, body] of rulesOf(sheet))
    for (const [, name = ""] of body.matchAll(/composes: (\w+) from "\.\/pressed\.module\.css"/g))
      for (const [, each = ""] of selectors.matchAll(/\.([\w-]+)/g))
        composed.set(each, (composed.get(each) ?? new Set()).add(name));
  return composed;
}

/** What puts a part on the ground, by its selector: the name of the shared inks it needs, or any where it says none. */
const inksFor = (selector: string): RegExp => {
  // A table's row lights by its own press, wherever on it that falls (packages/ui/row-press.ts).
  if (selector.includes("tr[data-opens]:active")) return /^presses$/;
  if (selector.includes(":has(")) return /^holds$/;
  if (selector.includes(":active")) return /^held$/;
  return selector.includes("[aria-expanded") ? /^opened$/ : /./;
};

it("gives its inks to every part that takes the pressed ground, in every stylesheet", () => {
  const without = STYLES.flatMap((sheet) => {
    const composed = composedIn(sheet);
    return rulesOf(sheet).flatMap(([selectors, body]) =>
      [...body.matchAll(/(?:^|[;\s])([\w-]+):\s*var\(--ui-pressed\)/g)]
        .filter(([, property = ""]) => !AT_REST.has(`${sheet} ${property}`))
        .flatMap(() => selectors.split(/,(?![^(]*\))/).map((selector) => selector.trim()))
        .filter((selector) => {
          const names = [...selector.matchAll(/\.([\w-]+)/g)].flatMap(([, each = ""]) => [
            ...(composed.get(each) ?? []),
          ]);
          return !names.some((name) => inksFor(selector).test(name));
        })
        .map((selector) => `${sheet} ${selector}`),
    );
  });
  expect(without).toEqual([]);
});

it("stands a person's initials on the pressed ground in a row at rest, where the app's look sets none", () => {
  const bodyOf = (sheet: string, name: string) =>
    rulesOf(`packages/ui/${sheet}.module.css`)
      .filter(([selector]) => selector === name)
      .map(([, body]) => body)
      .join(" ");
  expect(bodyOf("list-row", ".row")).toContain("--row-mark-ground: var(--ui-pressed)");
  expect(bodyOf("initials", ".initials")).toContain(
    "background: var(--initials-ground, var(--row-mark-ground, var(--ui-shade)))",
  );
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

const partsOf = (selectors: string) => selectors.split(/,(?![^(]*\))/).map((selector) => selector.trim());
/** What a selector is of, without what it stands in. */
const lastOf = (selector: string) => selector.split(/[\s>+~]+(?![^(]*\))/).at(-1) ?? "";

it("leaves a table's heads the ground the shared table gives them, on every screen", () => {
  const own = STYLES.filter((sheet) => !sheet.startsWith("packages/ui/")).flatMap((sheet) =>
    rulesOf(sheet)
      .filter(([, body]) => /(?:^|[;\s])background(?:-color)?\s*:/.test(body))
      .flatMap(([selectors]) => partsOf(selectors))
      .filter((selector) => /\bthead\b/.test(selector) && /^(?:\*|t(?:head|r|h)\b|:is\()/.test(lastOf(selector)))
      .map((selector) => `${sheet} ${selector}`),
  );
  expect(own).toEqual([]);
});

const SCREENS = ["apps/app/src", "apps/ops/src", "apps/tech/src", "site/src"].flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: "utf8" }).map((file) => `${root}/${file.replaceAll("\\", "/")}`),
);

/** The classes a screen gives a table's rows and cells, by the stylesheet each comes from. */
function cellClasses(): ReadonlyMap<string, ReadonlySet<string>> {
  const given = new Map<string, Set<string>>();
  for (const file of SCREENS.filter((each) => each.endsWith(".tsx"))) {
    const source = readFileSync(file, "utf8");
    for (const [, name = "", path = ""] of source.matchAll(/import (\w+) from "([^"]+\.module\.css)"/g)) {
      const sheet = join(dirname(file), path).replaceAll("\\", "/");
      if (!existsSync(sheet)) continue;
      const classes = given.get(sheet) ?? new Set();
      for (const [cell] of source.matchAll(/<(?:tr|td|th)\b(?:=>|[^>])*>/g))
        for (const [, each = ""] of cell.matchAll(new RegExp(`\\b${name}\\.(\\w+)`, "g"))) classes.add(each);
      given.set(sheet, classes);
    }
  }
  return given;
}

/**
 * Tables that paint their own: Dispatch's week, a calendar with a place for each day and no row to open, and Marketing's
 * ads beneath a campaign, whose row is tinted under cells that are clear (each state is read in e2e/ops/row-grounds.e2e.ts).
 */
const PAINTED =
  /^apps\/ops\/src\/(?:dispatch\/grid\.module\.css |marketing\/marketing\.module\.css \.row\[data-level="2"\]$)/;

it("has no other screen paint a table's row or cell itself, a head's apart", () => {
  const given = cellClasses();
  const own = SCREENS.filter((file) => file.endsWith(".module.css")).flatMap((sheet) =>
    rulesOf(sheet)
      .filter(([, body]) => /(?:^|[;\s])background(?:-color)?\s*:(?!\s*var\(--row-ground\))/.test(body))
      .flatMap(([selectors]) => partsOf(selectors))
      .filter((selector) => {
        const last = lastOf(selector);
        const named = [...last.matchAll(/\.([\w-]+)/g)].some(([, each = ""]) => given.get(sheet)?.has(each) === true);
        return !selector.includes("thead") && (named || /^(?:\*|t[rdh]\b|:is\([^)]*\bt[rdh]\b)/.test(last));
      })
      .map((selector) => `${sheet} ${selector}`),
  );
  expect(own.filter((each) => !PAINTED.test(each))).toEqual([]);
});

/**
 * Parts of a screen's own that have a state, none of them a shared row or fold: the app's tabs, the flows' add button and
 * cards, cards of a client, of a job to place and of a technician's week, and the camera's own page, which is a dialog;
 * and the tasks and the supplier's items ticked, which name the shade their row stands on.
 */
const OWN = [
  "apps/app/src/frame/shell.module.css",
  "apps/ops/src/clients/clients.module.css",
  "apps/ops/src/dispatch/tray.module.css",
  "apps/ops/src/flows/add-menu.module.css",
  "apps/ops/src/flows/flow-canvas.module.css",
  "apps/ops/src/suppliers/suppliers.module.css",
  "apps/ops/src/tasks/tasks-screen.module.css",
  "apps/ops/src/technicians/technicians.module.css",
  "apps/tech/src/camera/one-photo.module.css",
];

it("leaves a row's look under the pointer, chosen, open and pressed to the shared parts", () => {
  const redrawn = SCREENS.filter((file) => file.endsWith(".module.css") && !OWN.includes(file)).filter((file) =>
    /\[aria-(?:current|expanded)|:active|:hover|\[open\]|--row-(?:ground|over)\s*:/.test(
      readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
    ),
  );
  expect(redrawn).toEqual([]);
});
