// One look on every surface: a screen draws its colours by role and its corners from the shared set, and leaves type,
// colour, borders, heights and padding to the shared parts (packages/ui). What a screen still sets for itself is
// counted by folder in ./one-look-baseline.ts, and a count may only fall.

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { LOOK_DECLARATIONS } from "./one-look-baseline.ts";

const SURFACES = ["site/src", "apps/app/src", "apps/tech/src", "apps/ops/src"];
/** A surface's own settings, the flows' screens, and the printed label, which keeps its own ink. */
const APART = [/\/src\/styles\//, /^apps\/ops\/src\/flows\//, /\/label-sheet\.module\.css$/];

const LOOK =
  /^(?:font(?:-[a-z-]+)?|line-height|letter-spacing|color|background(?:-[a-z-]+)?|border(?:-[a-z-]+)?|box-shadow|height|min-height|padding(?:-[a-z-]+)?)$/;
const CORNER = /^border-(?:[a-z-]+-)?radius$/;
/** The set's six, a circle, none, and a list's own, which each app sets (packages/ui/base.css). */
const CORNERS = /^(?:var\(--radius-(?:control|card|sheet|pill|inner|tick)\)|var\(--list-corner\)|50%|0|inherit)$/;

interface Screen {
  readonly path: string;
  /** Its surface and the first folder within it. */
  readonly folder: string;
  readonly css: string;
  readonly declarations: readonly (readonly [property: string, value: string])[];
}

const plain = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** A stylesheet whole, and of a page's own file its style blocks. */
function cssOf(path: string): string {
  const text = readFileSync(path, "utf8");
  if (path.endsWith(".css")) return plain(text);
  return plain([...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(([, block = ""]) => block).join("\n"));
}

const screens: readonly Screen[] = SURFACES.flatMap((surface) =>
  readdirSync(surface, { recursive: true, encoding: "utf8" })
    .map((file) => `${surface}/${file.replaceAll("\\", "/")}`)
    .filter((path) => /\.(?:css|astro)$/.test(path) && !APART.some((apart) => apart.test(path)))
    .map((path) => {
      const css = cssOf(path);
      const [first = "", ...rest] = path.slice(surface.length + 1).split("/");
      return {
        path,
        folder: rest.length === 0 ? surface : `${surface}/${first}`,
        css,
        declarations: [...css.matchAll(/(?<=[{;]\s*)([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].map(
          ([, property = "", value = ""]) => [property, value.trim()] as const,
        ),
      };
    }),
);

/** The palette: each name of the brand's file written as a colour, above the roles that point at it. A scrim, what a tap
 *  tints and the camera's dark are drawn by name. The console's own names (--console-) are a palette too: they stay as
 *  they are in its dark theme. */
function palette(): string[] {
  const [colours = ""] = readFileSync("packages/brand/tokens.css", "utf8").split("* Roles: what a colour is for");
  return [...plain(`${colours}*/`).matchAll(/(--[\w-]+):\s*(?:#|rgba?\(|var\(--ink\))/g)]
    .map(([, name = ""]) => name)
    .filter((name) => !/scrim|^--tap-|^--camera-/.test(name));
}

it("draws no screen in a colour of the palette, only in roles", () => {
  const names = new RegExp(`var\\((${palette().join("|")}|--console-[\\w-]+)[,)]`, "g");
  expect(
    screens.flatMap(({ path, css }) => [...css.matchAll(names)].map(([, name = ""]) => `${path}: ${name}`)),
    "A palette's name says a colour, not what it is for: use the role that does (--ui-text, --ui-raised, --status-error and the rest, under Roles in packages/brand/tokens.css).",
  ).toEqual([]);
});

/** Looks a part's own class wears beside another that has its corner, and the drive's swatch, too small for one. */
const WORN_WITH_A_CORNER = new Set([
  "button.module.css .dangerOnInk",
  "mobile-input.module.css .onPaper",
  "mobile-input.module.css .onInk",
  "toggle-button.module.css .onPaper",
  "toggle-button.module.css .onInk",
  "day-timeline.module.css .swatch.drive",
]);

it("rounds every shared part with an edge all round it", () => {
  const classes = (selector: string) => selector.match(/\.[\w-]+/g) ?? [];
  const square = readdirSync("packages/ui")
    .filter((file) => file.endsWith(".css"))
    .flatMap((file) => {
      const rules = [...plain(readFileSync(`packages/ui/${file}`, "utf8")).matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(
        ([, selector = "", body = ""]) => ({ selector: selector.trim(), body }),
      );
      const rounded = new Set(
        rules
          .filter(({ body }) => /border-(?:[a-z-]+-)?radius:/.test(body))
          .flatMap(({ selector }) => classes(selector)),
      );
      return rules
        .filter(({ selector, body }) => /\bborder:[^;]*(?:solid|dashed)/.test(body) && !selector.includes("["))
        .filter(({ selector }) => !classes(selector).some((name) => rounded.has(name)))
        .map(({ selector }) => `${file} ${selector}`);
    });
  expect(square.filter((each) => !WORN_WITH_A_CORNER.has(each))).toEqual([]);
});

it("cuts what a ticked card holds to its corner, a picture filling it edge to edge", () => {
  const ticked = /\.ticked \{([^}]*)\}/.exec(plain(readFileSync("packages/ui/choice-card.module.css", "utf8")))?.[1];
  expect(ticked).toMatch(/overflow: hidden/);
});

it("takes every corner from the shared set", () => {
  expect(
    screens.flatMap(({ path, declarations }) =>
      declarations
        .filter(([property, value]) => CORNER.test(property) && !value.split(/\s+/).every((each) => CORNERS.test(each)))
        .map(([property, value]) => `${path}: ${property}: ${value}`),
    ),
    "A corner typed by hand: use --radius-control (a button, a field), --radius-card, --radius-sheet, --radius-pill, --radius-inner or --radius-tick, or 50% for a circle.",
  ).toEqual([]);
});

it("takes a button's and a box's height from its surface", () => {
  const own = /--(?:action|control|small|field)-height:/;
  expect(
    screens.filter(({ css }) => own.test(css)).map(({ path }) => path),
    "Each surface sets these four once, in its styles folder: leave them there.",
  ).toEqual([]);
});

it("sets no more of a screen's look by hand than its folder's count", () => {
  const found: Record<string, number> = {};
  for (const { folder, declarations } of screens) {
    const looks = declarations.filter(([property]) => LOOK.test(property)).length;
    if (looks > 0) found[folder] = (found[folder] ?? 0) + looks;
  }
  const folders = [...new Set([...Object.keys(found), ...Object.keys(LOOK_DECLARATIONS)])].sort();
  const moved = folders
    .filter((folder) => (found[folder] ?? 0) !== (LOOK_DECLARATIONS[folder] ?? 0))
    .map((folder) => `${folder}: kept ${String(LOOK_DECLARATIONS[folder] ?? 0)}, found ${String(found[folder] ?? 0)}`);
  expect(
    moved,
    "More than its count: draw it with a part from packages/ui. Fewer, or a new screen's folder: write the number found in test/node/architecture/one-look-baseline.ts.",
  ).toEqual([]);
});
