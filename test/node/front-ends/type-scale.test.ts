// One type scale, in the file every surface loads (packages/brand/tokens.css), and eight text styles made of it
// (packages/ui/type.module.css). A step written anywhere else, or a size typed in pixels, is how the ramp grew a step
// at every pixel before.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OWN_SIZES, TYPE_DECLARATIONS } from "../architecture/one-look-baseline.ts";

const read = (path: string) => readFileSync(path, "utf8");

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return ["node_modules", "dist"].includes(entry.name) ? [] : filesUnder(path);
    return /\.(css|astro)$/.test(entry.name) ? [path] : [];
  });
}

const STYLESHEETS = ["apps/app/src", "apps/ops/src", "apps/tech/src", "packages/ui", "site/src"].flatMap(filesUnder);
const scale = new Set([...read("packages/brand/tokens.css").matchAll(/(--fs-\d+):/g)].map((match) => match[1]));

const STYLES = ["display", "page", "section", "card", "body", "secondary", "caption", "figure"];

/** The printed sheets, which keep the brand's own faces, and the flow's screen, which the console draws in Plex. */
const PRINTED = [
  "apps/ops/src/flows/flow-screen.module.css",
  "apps/ops/src/purchasing/order-sheet.module.css",
  "apps/ops/src/stock/label-sheet.module.css",
];

describe("the type scale", () => {
  it("is each step's px over 16, in rem, so words grow with a browser's text size", () => {
    const steps = [...read("packages/brand/tokens.css").matchAll(/--fs-(\d+): ([\d.]+)rem;/g)];
    expect(steps.length).toBe(scale.size);
    for (const [, px, rem] of steps) expect(Number(rem) * 16, `--fs-${px ?? ""}`).toBe(Number(px));
  });

  it("is written in tokens.css alone", () => {
    const elsewhere = ["packages/brand/tokens-apps.css", "site/src/styles/tokens-site.css"].filter((path) =>
      /--fs-\d+:/.test(read(path)),
    );
    expect(elsewhere).toEqual([]);
  });

  it("is what every size reads: a step on it, or a name pointing at one, never pixels", () => {
    const raw = STYLESHEETS.filter((path) => /font-size:\s*[\d.]+(px|rem|em)\b/.test(read(path)));
    expect(raw).toEqual([]);
    const offScale = STYLESHEETS.flatMap((path) =>
      [...read(path).matchAll(/var\((--fs-\d+)\)/g)].map((match) => match[1] ?? "").filter((step) => !scale.has(step)),
    );
    expect(offScale).toEqual([]);
  });

  it("names eight text styles and no other, each a size and a line that every surface may set", () => {
    const css = read("packages/ui/type.module.css");
    const named = new Set([...css.matchAll(/\.([a-z]\w*)/gi)].map((match) => match[1] ?? ""));
    expect([...named].filter((name) => !["module", "css", "ts", "type"].includes(name)).sort()).toEqual(
      [...STYLES, "strong"].sort(),
    );
    const listed = /const STYLES = \{([^}]*)\}/.exec(read("packages/ui/type.ts"))?.[1] ?? "";
    expect([...listed.matchAll(/(\w+):/g)].map((match) => match[1])).toEqual(STYLES);
    const base = read("packages/ui/base.css");
    for (const style of STYLES) {
      expect(css, style).toContain(
        `font-size: var(--type-${style}-size);\n    line-height: var(--type-${style}-line);`,
      );
      // A step of the scale, a title's or a figure's with a phone's ceiling on how far larger text takes it.
      expect(
        scale.has(new RegExp(`--type-${style}-size: (?:min\\()?var\\((--fs-\\d+)\\)`).exec(base)?.[1] ?? ""),
        style,
      ).toBe(true);
    }
  });

  // Beneath the parts, or a part's own colour or size would win or lose by the order its stylesheet loads in.
  it("stands in a layer beneath the parts that take its styles", () => {
    expect(read("packages/ui/type.module.css")).toMatch(/^@layer ui\.type \{/m);
  });

  it("sets the page in the body style, its figures lined up, and bold at a weight the fonts load", () => {
    const body = /\*\/\n {2}body \{([^}]*)\}/.exec(read("packages/ui/base.css"))?.[1] ?? "";
    expect(body).toContain("font-family: var(--font-plex);");
    expect(body).toContain("font-size: var(--type-body-size);");
    expect(body).toContain("line-height: var(--type-body-line);");
    expect(body).toContain("font-variant-numeric: tabular-nums;");
    expect(read("packages/ui/base.css")).toMatch(/strong,\s*b \{\s*font-weight: var\(--weight-semibold\)/);
  });
});

/** A stylesheet whole, and of a page's own file its style blocks, with no comments. */
function cssOf(path: string): string {
  const text = read(path);
  const css = path.endsWith(".css")
    ? text
    : [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(([, block = ""]) => block).join("\n");
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

describe("type set by hand", () => {
  it("is no more than its folder's count, the library's included", () => {
    const found: Record<string, number> = {};
    for (const path of STYLESHEETS.filter((each) => each !== "packages/ui/type.module.css")) {
      const [folder = ""] = /^(?:packages\/ui|site\/src|apps\/\w+\/src)(?:\/[^/]+(?=\/))?/.exec(path) ?? [];
      const set = cssOf(path).match(/(?<=[{;]\s*)(?:font-size|line-height|font-weight|letter-spacing)\s*:/g) ?? [];
      if (set.length > 0) found[folder] = (found[folder] ?? 0) + set.length;
    }
    expect(
      found,
      "More than its count: take a text style (typeLook, packages/ui/type.ts). Fewer: write the number found in test/node/architecture/one-look-baseline.ts.",
    ).toEqual(TYPE_DECLARATIONS);
  });

  it("has a size no text style has only where it is listed", () => {
    const own = STYLESHEETS.filter((path) => !path.startsWith("site/") && !path.includes("/styles/")).flatMap(
      (path) => {
        const sizes = [...cssOf(path).matchAll(/font-size:\s*[^;]*?(--fs-(\d+))/g)];
        const beyond = sizes.filter(([, , px]) => Number(px) < 12 || Number(px) > 17).map(([, step = ""]) => step);
        return beyond.length === 0 ? [] : [[path, beyond] as const];
      },
    );
    expect(Object.fromEntries(own)).toEqual(OWN_SIZES);
  });
});

describe("the one face", () => {
  it("is Plex, but on a printed order and a printed label", () => {
    const others = STYLESHEETS.filter((path) => /var\(--font-(serif|sans)\)/.test(read(path)));
    expect(others.sort()).toEqual(PRINTED);
  });
});
