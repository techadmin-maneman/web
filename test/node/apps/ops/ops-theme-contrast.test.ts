// The console's two themes read alike: each colour words are drawn in reads at 4.5:1 on each ground the paper looks
// stand on (WCAG 1.4.3), in the light theme (packages/brand/tokens.css) and the dark (apps/ops/src/styles/theme.css),
// and the navigation's words on its ink.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ratio } from "../../contrast.ts";

const HEX = new Map(
  // The console's own palette is in its own tokens (the November redesign's), beside the brand's.
  ["packages/brand/tokens.css", "packages/brand/tokens-apps.css", "apps/ops/src/styles/tokens.css"].flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(
      ([, name = "", hex = ""]) => [name, hex] as const,
    ),
  ),
);

/** The aliases a stylesheet's blocks for one selector set, the last of each winning. */
function aliases(file: string, selector: string): Map<string, string> {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const found = new Map<string, string>();
  for (let start = css.indexOf(`${selector} {`); start !== -1; start = css.indexOf(`${selector} {`, start + 1)) {
    const block = css.slice(start, css.indexOf("}", start));
    for (const [, name = "", token = ""] of block.matchAll(/(--[\w-]+):\s*var\((--[\w-]+)\)/g)) found.set(name, token);
  }
  return found;
}

const LIGHT = new Map([
  ...aliases("packages/brand/tokens.css", ":root"),
  ...aliases("packages/brand/tokens-apps.css", ":root"),
  ...aliases("packages/ui/base.css", ":root"),
  // The console's own, last: its panels on white.
  ...aliases("apps/ops/src/styles/tokens.css", ":root"),
]);
const DARK = new Map([...LIGHT, ...aliases("apps/ops/src/styles/theme.css", ':root[data-theme="dark"]')]);

/** A token's colour in a theme, through as many aliases as it takes. */
function hexOf(theme: ReadonlyMap<string, string>, token: string): string {
  let name = token;
  for (let step = 0; step < 6 && !HEX.has(name); step += 1) name = theme.get(name) ?? name;
  const hex = HEX.get(name);
  if (hex === undefined) throw new Error(`${token} has no colour`);
  return hex;
}

/** What a block of theme.css sets, each name with its value. */
function setBy(selector: string): string[] {
  const css = readFileSync("apps/ops/src/styles/theme.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const start = css.indexOf(`${selector} {`);
  return [...css.slice(start, css.indexOf("}", start)).matchAll(/--[\w-]+:[^;]+/g)]
    .map(([set]) => set.replace(/\s+/g, " "))
    .sort();
}

const stylesheets = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".css"))
    .map((file) => `${folder}/${file.replaceAll("\\", "/")}`);

const WORDS = ["--ui-text", "--ui-text-soft", "--ui-text-muted", "--ui-error", "--ui-attention"];
const GROUNDS = ["--ui-ground", "--ui-raised", "--ui-box"];
const PAIRS = [
  ...WORDS.flatMap((words) => GROUNDS.map((ground) => [words, ground] as const)),
  ["--ui-hint", "--ui-box"] as const,
  // A badge's words on its own ground, the page's (packages/ui/badge.module.css).
  ...["--on-surface-muted", "--status-done", "--status-attention", "--status-warning", "--status-error"].map(
    (words) => [words, "--ui-ground"] as const,
  ),
  // The words a draft adds to a kind of call (apps/ops/src/call-kinds/kind-screen.module.css).
  ["--ui-text", "--kind-new-ground"] as const,
  // A state's words on its own wash.
  ...["--status-error", "--status-warning", "--status-done", "--status-note"].map(
    (words) => [words, `${words}-wash`] as const,
  ),
  ["--ui-on-strong", "--ui-strong"] as const,
  // A first fit's time on the dispatch day, and a late one's (packages/ui/day-timeline.module.css).
  ["--visit-fit-text", "--visit-fit-ground"] as const,
  ["--ui-on-strong-soft", "--visit-fit-ground"] as const,
  ["--ui-on-strong-warning", "--visit-fit-ground"] as const,
  // A first fit on the week's board, and the line beneath its name (apps/ops/src/dispatch/grid.module.css).
  ["--week-fit-text", "--week-fit-ground"] as const,
  ["--week-fit-soft", "--week-fit-ground"] as const,
  ["--nav-text", "--nav-ground"] as const,
  ["--nav-label", "--nav-ground"] as const,
  ["--nav-text-current", "--nav-current"] as const,
  // A count on its pill in the frame, and the signed-in person's address on the open menu's ground.
  ["--nav-count-text", "--nav-count-ground"] as const,
  ["--nav-count-text", "--nav-current"] as const,
  // The product's name beside the lockup, and a count with some overdue on its pill, in the frame and on the tab bar.
  ["--nav-product", "--nav-ground"] as const,
  ["--nav-urgent-text", "--nav-urgent-ground"] as const,
  // A visit's words on its kind's fill on the board (packages/ui/day-timeline.module.css, dispatch/grid.module.css).
  ...["--visit-consultation-ground", "--visit-replacement-ground", "--visit-service-ground"].flatMap((ground) => [
    ["--ui-text", ground] as const,
    ["--ui-text-muted", ground] as const,
    ["--status-warning", ground] as const,
  ]),
  // A chosen day, and a time's name beside its slot (packages/ui/date-strip.module.css, time-choice.module.css).
  ["--pick-on-text", "--pick-on"] as const,
  ["--pick-on-muted", "--pick-on"] as const,
  // A day or a time to choose, and one that cannot be.
  ["--pick-text", "--pick-ground"] as const,
  ["--pick-muted", "--pick-ground"] as const,
  ["--strip-off-text", "--strip-off-ground"] as const,
  ["--ui-text-soft", "--strip-off-ground"] as const,
  ["--time-taken-text", "--time-taken-ground"] as const,
  ["--time-name-colour", "--ui-raised"] as const,
  // A pill chosen (packages/ui/pill.module.css), a card under a press and one not to be had (choice-card.module.css).
  ["--ui-on-strong", "--ui-strong"] as const,
  ["--ui-text", "--ui-tint"] as const,
  ["--ui-text-muted", "--ui-tint"] as const,
  ["--ui-text-muted", "--ui-shade"] as const,
  // A person's initials on their circle (packages/ui/initials.module.css).
  ["--initials-text", "--initials-ground"] as const,
  // The words a kind of call loses, marked (apps/ops/src/call-kinds/kind-changes.module.css).
  ["--ui-error", "--status-error-wash"] as const,
  // A view to choose, and the chosen one (packages/ui/segmented.module.css).
  ["--ui-text", "--segmented-track"] as const,
  ["--ui-title", "--ui-raised"] as const,
];
const EDGES = ["--ui-line-control", "--pick-edge"];

describe.each([
  ["light", LIGHT],
  ["dark", DARK],
] as const)("the console's %s theme", (_name, theme) => {
  it.each(PAIRS)("%s on %s reads at 4.5:1", (words, ground) => {
    expect(ratio(hexOf(theme, words), hexOf(theme, ground))).toBeGreaterThanOrEqual(4.5);
  });

  // A page is headed by one, straight on its ground: of that ground's colour it is not seen (packages/ui/initials.module.css).
  it.each(["initials", "lead"])("a page's mark, .%s, is not the page's own colour", (mark) => {
    const css = readFileSync("packages/ui/initials.module.css", "utf8");
    const [, ground = ""] = new RegExp(`\\.${mark} \\{[^}]*background: var\\((--[\\w-]+)`).exec(css) ?? [];
    expect(hexOf(theme, ground)).not.toBe(hexOf(theme, "--ui-ground"));
  });

  // A box's edge is what shows it is there (WCAG 1.4.11).
  it.each(EDGES.flatMap((edge) => GROUNDS.map((ground) => [edge, ground] as const)))(
    "%s, a control's edge, on %s clears 3:1",
    (edge, ground) => {
      expect(ratio(hexOf(theme, edge), hexOf(theme, ground))).toBeGreaterThanOrEqual(3);
    },
  );

  // The keyboard's ring, on a panel that sets its own too (packages/ui/sheet.module.css).
  it.each([
    ["--focus-colour", "--ui-ground"],
    ["--focus-colour", "--ui-raised"],
    ["--sheet-ring", "--sheet-ground"],
  ])("%s, the ring, on %s clears 3:1", (ring, ground) => {
    expect(ratio(hexOf(theme, ring), hexOf(theme, ground))).toBeGreaterThanOrEqual(3);
  });

  // Something overdue, with the menu folded (packages/ui/side-nav.module.css).
  it.each(["--nav-ground", "--nav-current"])("the menu's dot is seen on %s", (ground) => {
    expect(ratio(hexOf(theme, "--nav-dot"), hexOf(theme, ground))).toBeGreaterThanOrEqual(3);
  });

  // They have no edge: on the page's own grey a screen still loading would look empty.
  it.each(["--loading-ground", "--segmented-track"])("%s is seen on the page and on a card", (fill) => {
    for (const ground of ["--ui-ground", "--ui-raised"]) {
      expect(ratio(hexOf(theme, fill), hexOf(theme, ground))).toBeGreaterThanOrEqual(1.1);
    }
  });

  // Both stand in one form, Book a visit, and go grey together as it is sent.
  it("greys a day and a choice that cannot be picked on one ground", () => {
    expect(hexOf(theme, "--strip-off-ground")).toBe(hexOf(theme, "--ui-shade"));
  });
});

describe("the dark theme", () => {
  it("sets the same roles for a choice of dark and for the computer's", () => {
    const css = readFileSync("apps/ops/src/styles/theme.css", "utf8");
    const chosen = aliases("apps/ops/src/styles/theme.css", ':root[data-theme="dark"]');
    const computer = aliases("apps/ops/src/styles/theme.css", ':root:not([data-theme="light"])');
    expect(css).toContain("@media (prefers-color-scheme: dark)");
    expect([...computer]).toEqual([...chosen]);
    expect(setBy(':root:not([data-theme="light"])')).toEqual(setBy(':root[data-theme="dark"]'));
  });

  // A rule of its own for the theme chosen would miss everyone whose console follows their computer.
  it("is set in theme.css alone, as roles the other stylesheets draw", () => {
    const naming = ["apps/ops/src", "packages/ui"]
      .flatMap(stylesheets)
      .filter((file) => !file.includes("node_modules"))
      .filter((file) =>
        /data-theme|prefers-color-scheme/.test(readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")),
      );
    expect(naming).toEqual(["apps/ops/src/styles/theme.css"]);
  });

  // A wash by its light name stays light in the dark, under words that have turned light too.
  it("reaches every wash: only the tokens name a light one", () => {
    const naming = stylesheets("apps/ops/src").filter((file) =>
      /var\(--console-(blue|red|amber|green)-wash/.test(readFileSync(file, "utf8")),
    );
    expect(naming).toEqual(["apps/ops/src/styles/tokens.css"]);
  });

  // White blocks would be the brightest thing on the dark week; the day's board and its key draw them light.
  it("keeps a first fit navy on the week's board, and light on the day's", () => {
    const grid = readFileSync("apps/ops/src/dispatch/grid.module.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const fill = (rule: RegExp) => rule.exec(grid)?.[1] ?? "";
    const week = fill(/\n\.fit,\n\.oneVisit \{[^}]*background: var\((--[\w-]+)\)/);
    const day = fill(/\n\.dayLegend \.fit,\n\.dayLegend \.oneVisit \{[^}]*background: var\((--[\w-]+)\)/);
    expect(hexOf(DARK, week)).toBe(hexOf(LIGHT, week));
    expect(hexOf(DARK, week)).toBe(hexOf(LIGHT, "--ink"));
    expect(hexOf(DARK, day)).toBe(hexOf(DARK, "--visit-fit-ground"));
    expect(hexOf(DARK, day)).toBe(hexOf(DARK, "--ui-text"));
  });

  it("turns every paper look's role to the ink's", () => {
    const paperLooks = [...readFileSync("packages/brand/tokens.css", "utf8").matchAll(/(--ui-[\w-]+):/g)].map(
      ([, name = ""]) => name,
    );
    const dark = aliases("apps/ops/src/styles/theme.css", ':root[data-theme="dark"]');
    expect(paperLooks.filter((name) => !dark.has(name))).toEqual([]);
  });
});

// A pill's count and its second line are its own words let through in part: they read on every ground it takes.
describe("a pill's quieter words (packages/ui/pill.module.css)", () => {
  const read = (file: string) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const pill = read("packages/ui/pill.module.css");
  const tokens = read("packages/brand/tokens.css");

  /** What a sheet's rules for one selector set a name to, the last winning. */
  const setTo = (css: string, selector: string, name: string): string => {
    const value = css
      .split(`${selector} {`)
      .slice(1)
      .flatMap((rest) => new RegExp(`${name}:\\s*([^;]+);`).exec(rest.slice(0, rest.indexOf("}")))?.[1] ?? [])
      .at(-1);
    if (value === undefined) throw new Error(`${selector} sets no ${name}`);
    return value;
  };
  /** A share of the ink, by the palette's name for it. */
  const part = (named: string) =>
    Number.parseFloat(setTo(tokens, ":root", /var\((--[\w-]+)\)/.exec(named)?.[1] ?? named)) / 100;
  const mixed = (over: string, under: string, share: number) =>
    `#${[1, 3, 5]
      .map((at) => {
        const [top, below] = [over, under].map((hex) => Number.parseInt(hex.slice(at, at + 2), 16));
        return Math.round((top ?? 0) * share + (below ?? 0) * (1 - share))
          .toString(16)
          .padStart(2, "0");
      })
      .join("")}`;

  const dark = read("apps/ops/src/styles/theme.css");
  const NAVY = new Map([...LIGHT, ...aliases("packages/brand/tokens.css", '[data-ground="ink"]')]);
  const look = read("apps/tech/src/styles/look.css");
  const LOOK = '[data-look="light"]';
  const CAMERA = `${LOOK} [data-chrome="camera"]`;
  const camera = new Map(
    [LOOK, CAMERA].reduce((all, each) => [...all, ...aliases("apps/tech/src/styles/look.css", each)], [...LIGHT]),
  );
  const GROUNDED = [
    ["light", LIGHT, setTo(tokens, ":root", "--strong-quiet")],
    ["dark", DARK, setTo(dark, ':root[data-theme="dark"]', "--strong-quiet")],
    ["navy", NAVY, setTo(tokens, '[data-ground="ink"]', "--strong-quiet")],
    ["the camera", camera, setTo(look, CAMERA, "--strong-quiet")],
  ] as const;

  it.each([".sub", ".count"])("%s is drawn at the pill's own share", (rule) => {
    expect(setTo(pill, rule, "color")).toBe("color-mix(in srgb, currentcolor var(--pill-quiet), transparent)");
  });

  it("takes the theme's share once chosen", () => {
    const chosen = '.pill:is(.on, [aria-pressed="true"], [aria-checked="true"])';
    expect(setTo(pill, chosen, "--pill-quiet")).toBe("var(--strong-quiet)");
  });

  it.each(
    GROUNDED.flatMap(([name, theme, chosen]) => {
      const off = setTo(pill, ".pill", "--pill-quiet");
      return [
        [name, "off", theme, "--ui-text", "--ui-raised", off],
        [name, "held", theme, "--ui-text", "--ui-pressed", off],
        [name, "chosen", theme, "--ui-on-strong", "--ui-strong", chosen],
        [name, "chosen and held", theme, "--ui-on-strong", "--ui-strong-pressed", chosen],
      ] as const;
    }),
  )("%s, %s: 4.5:1", (_name, _state, theme, words, ground, share) => {
    const under = hexOf(theme, ground);
    expect(ratio(mixed(hexOf(theme, words), under, part(share)), under)).toBeGreaterThanOrEqual(4.5);
  });

  // The look for a navy ground: edged at rest, paper once chosen, and under a press some of the paper's white.
  it("reads on the ink's own look, off, held, chosen and both", () => {
    const ink = hexOf(LIGHT, "--ink");
    const white = hexOf(LIGHT, "--on-ink");
    const whiteOf = (name: string) => {
      const share = /^color-mix\(in srgb, var\(--on-ink\) (\d+%), transparent\)$/.exec(setTo(pill, ".onInk", name));
      return mixed(white, ink, Number.parseFloat(share?.[1] ?? "") / 100);
    };
    const words = (rule: string) => hexOf(LIGHT, /var\((--[\w-]+)\)/.exec(setTo(pill, rule, "--pill-off"))?.[1] ?? "");
    const off = part(setTo(pill, ".onInk", "--pill-quiet"));
    const chosen = part(setTo(tokens, ":root", "--strong-quiet"));
    const drawn = [
      ["off", words(".onInk"), ink, off],
      ["held", words(".onInk:active:not(:disabled)"), whiteOf("--pill-pressed"), off],
      ["chosen", ink, white, chosen],
      ["chosen and held", ink, whiteOf("--pill-on-pressed"), chosen],
    ] as const;
    const under = drawn.filter(([, over, ground, share]) => ratio(mixed(over, ground, share), ground) < 4.5);
    expect(under.map(([state]) => state)).toEqual([]);
  });
});

it("draws a box's example words in the hint's colour, not the browser's own grey", () => {
  const field = readFileSync("packages/ui/field.module.css", "utf8");
  expect(field).toMatch(/\.box::placeholder \{\s*color: var\(--ui-hint\);\s*opacity: 1;/);
});
