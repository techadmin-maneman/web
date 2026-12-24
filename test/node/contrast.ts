// What the contrast tests share: the brand's colour tokens, WCAG's contrast
// ratio, and a stylesheet read as its rules.

import { readFileSync } from "node:fs";

// The brand's colours, and the console's own palette, which its themes draw in (apps/ops/src/styles/tokens.css).
const TOKEN_FILES = ["packages/brand/tokens.css", "packages/brand/tokens-apps.css", "apps/ops/src/styles/tokens.css"];

const TOKENS = new Map(
  TOKEN_FILES.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(
      ([, name = "", hex = ""]) => [name, hex] as const,
    ),
  ),
);

// A colour named for another, as the technician look's --navy-900 is the brand's --ink, holds that one's value. A name
// defined twice, as a role on a ground of its own is, keeps its first.
// Read twice, since a name may stand before the one it is named for.
for (const file of [...TOKEN_FILES, ...TOKEN_FILES]) {
  for (const [, name = "", other = ""] of readFileSync(file, "utf8").matchAll(/(--[\w-]+):\s*var\((--[\w-]+)\)/g)) {
    const hex = TOKENS.get(other);
    if (hex !== undefined && !TOKENS.has(name)) TOKENS.set(name, hex);
  }
}

// White at part strength on the navy, as it reads over the ink.
for (const file of TOKEN_FILES) {
  for (const [, name = "", rgb = "", part = ""] of readFileSync(file, "utf8").matchAll(
    /(--white-[\w-]+):\s*rgba\((\d+, \d+, \d+), ([\d.]+)\)/g,
  )) {
    const ink = TOKENS.get("--ink") ?? "#000000";
    const channels = rgb.split(", ").map((top, at) => {
      const under = Number.parseInt(ink.slice(1 + at * 2, 3 + at * 2), 16);
      return Math.round(Number(top) * Number(part) + under * (1 - Number(part)));
    });
    TOKENS.set(name, `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`);
  }
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  const [red = 0, green = 0, blue = 0] = channels.map((value) =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** A colour token's value as hex, a token named for another read through it. */
export function hexOf(name: string): string {
  const hex = TOKENS.get(name);
  if (hex === undefined) throw new Error(`${name} is no colour token`);
  return hex;
}

/** WCAG's contrast ratio between two colours, given as hex. */
export function ratio(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

/** The colour roles a stylesheet's blocks for one selector set, each as the palette token it aliases. */
export function rolesIn(file: string, selector: string): Map<string, string> {
  const css = readFileSync(file, "utf8");
  const roles = new Map<string, string>();
  for (let start = css.indexOf(`${selector} {`); start !== -1; start = css.indexOf(`${selector} {`, start + 1)) {
    const block = css.slice(start, css.indexOf("}", start));
    for (const [, role = "", token = ""] of block.matchAll(/(--[\w-]+):\s*var\((--[\w-]+)\)/g)) roles.set(role, token);
  }
  return roles;
}

/**
 * The roles on paper (packages/brand/tokens.css), and on the ink: a ground of ink, and the console's dark theme
 * (apps/ops/src/styles/theme.css), which takes the paper looks' roles to the ink's.
 */
const ROLES = {
  paper: rolesIn("packages/brand/tokens.css", ":root"),
  ink: new Map([
    ...rolesIn("packages/brand/tokens.css", '[data-ground="ink"]'),
    ...rolesIn("apps/ops/src/styles/theme.css", ':root[data-theme="dark"]'),
  ]),
};
const INK_GROUNDS = new Set(["--ink", "--ink-deep", "--ink-night"]);

/** WCAG's contrast ratio between two of the brand's tokens, given by name; a role is read as it is on that ground. */
export function tokenRatio(first: string, second: string): number {
  const roles = INK_GROUNDS.has(second) ? ROLES.ink : ROLES.paper;
  // A role may be named for another role of the same ground.
  let named = first;
  for (let next = roles.get(named); next !== undefined; next = roles.get(named)) named = next;
  const firstHex = TOKENS.get(named);
  const secondHex = TOKENS.get(second);
  if (firstHex === undefined || secondHex === undefined) throw new Error(`${first} or ${second} is no token`);
  return ratio(firstHex, secondHex);
}

/** Each rule of a stylesheet, as its selector and its declarations; a rule inside a layer or a query counts too. */
export function rulesOf(file: string): [string, string][] {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector = "", body = ""]) => [selector.trim(), body]);
}

/** A rule's declarations, as [property, value]. */
function declarationsIn(body: string): [string, string][] {
  const declarations: [string, string][] = [];
  for (const declaration of body.split(";")) {
    const [property = "", value = ""] = declaration.split(/:(.*)/s).map((part) => part.trim());
    if (property !== "") declarations.push([property, value]);
  }
  return declarations;
}

/** Whether a rule's selector list, such as ".box,\n.boxDone", names this one selector. */
function names(selectorList: string, selector: string): boolean {
  return selectorList.split(",").some((part) => part.trim() === selector);
}

/** Every declaration the rules naming one selector make, in the stylesheet's order. */
export function declarationsOf(file: string, selector: string): [string, string][] {
  const rules = rulesOf(file).filter(([selectorList]) => names(selectorList, selector));
  if (rules.length === 0) throw new Error(`${file} has no rule for ${selector}`);
  return rules.flatMap(([, body]) => declarationsIn(body));
}

/** The token a selector's border is drawn in. The last one set wins, as it does in the browser. */
export function edgeOf(file: string, selector: string): string {
  let edge: string | null = null;
  for (const [property, value] of declarationsOf(file, selector)) {
    if (property === "border") edge = /solid var\((--[\w-]+)\)/.exec(value)?.[1] ?? edge;
    if (property === "border-color") edge = /^var\((--[\w-]+)\)$/.exec(value)?.[1] ?? edge;
  }
  if (edge === null) throw new Error(`${selector} in ${file} draws no edge`);
  return edge;
}
