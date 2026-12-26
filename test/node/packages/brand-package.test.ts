// packages/brand holds the design's values, unaltered: the drawings as the design files draw them, the site's first
// icons frozen, and the apps' colour layer that adds to tokens.css without redefining any of it.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BRAND_MARKS, CLIENT_ICONS, GLYPHS, ICONS, isBrandMark } from "../../../packages/brand/icons.ts";
import { LOCKUP, MARK, WORDMARK, type Drawing } from "../../../packages/brand/marks.ts";

const SPEC_BOARDS = ["Client App", "Referral and Waitlist", "Technician App", "Ops Console"].map((board) =>
  readFileSync(`design/phase2/${board}.dc.html`, "utf8"),
);

function customProperties(path: string): Map<string, string> {
  const css = readFileSync(path, "utf8");
  return new Map([...css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((match) => [match[1] ?? "", match[2] ?? ""]));
}

describe("icons", () => {
  it("GLYPHS, the apps' own, repeats none of the site's", () => {
    const sets = new Set<string>(Object.values(ICONS));
    expect(Object.values(GLYPHS).filter((path) => sets.has(path))).toEqual([]);
  });

  // The technician app re-declared five of the set's glyphs, both apps the chevron and the tick, and each kept a
  // file of its own glyphs beside the brand's.
  it("is the one set: no app or island keeps a glyph of its own", () => {
    const sources = ["apps/app/src", "apps/ops/src", "apps/tech/src", "site/src"].flatMap(filesUnder);
    const glyphs = sources.filter(
      (path) =>
        /\.(tsx?|astro)$/.test(path) && /["'`][Mm]-?[\d.]+[ ,]?-?[\d.]+[ ,a-zA-Z-]/.test(readFileSync(path, "utf8")),
    );
    expect(
      glyphs.filter(
        (path) => !/site\/src\/content\/site\/(home|tryon)\.ts$|Drawings\.tsx$|FramingGuide\.tsx$/.test(path),
      ),
    ).toEqual([]);
  });

  // A drawing's line was written as 1.4, 1.5, 1.6, 1.65, 1.7, 1.8, 2 or 2.6, wherever it was drawn.
  it("is drawn at the set's strokes, never one written out", () => {
    const drawn = ["apps/app/src", "apps/ops/src", "apps/tech/src", "packages/ui", "site/src"]
      .flatMap(filesUnder)
      .filter((path) => /\.(tsx|astro)$/.test(path))
      .filter((path) => /stroke-?[wW]idth=\{?"?\d/.test(readFileSync(path, "utf8")));
    expect(drawn).toEqual([]);
  });

  // WhatsApp drawn in the set's line read as a smudge at a footer's or a button's size.
  it("keeps other companies' marks apart from the set's lines, to be drawn filled", () => {
    expect(isBrandMark(BRAND_MARKS.whatsapp)).toBe(true);
    expect(isBrandMark(GLYPHS.bubble)).toBe(false);
    const lines = new Set<string>([ICONS, GLYPHS, CLIENT_ICONS].flatMap((set) => Object.values<string>(set)));
    expect(Object.values(BRAND_MARKS).filter((mark) => lines.has(mark))).toEqual([]);
  });

  it("ICONS is frozen as the site draws it", () => {
    // A change here changes the site's island bundles: add a glyph to a new set instead.
    expect(createHash("sha256").update(JSON.stringify(ICONS)).digest("hex")).toBe(
      "627d3c5f33ba3b92737ff9454e711179e82494097be7e729bc4f15d16d52ceb2",
    );
  });
});

describe("marks", () => {
  const read = (file: string) => readFileSync(`design/brand/${file}`, "utf8");
  const paths = (svg: string) => [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((match) => match[1]);
  const files = readdirSync("design/brand").filter((file) => file.endsWith(".svg"));

  it.each<[string, Drawing]>([
    ["mark-", MARK],
    ["wordmark-", WORDMARK],
  ])("design/brand/%s* draws exactly this", (prefix, drawing) => {
    const named = files.filter((file) => file.startsWith(prefix));
    expect(named.length).toBeGreaterThan(0);
    for (const file of named) {
      expect(read(file), file).toContain(`viewBox="${drawing.viewBox}"`);
      expect(paths(read(file)), file).toEqual([drawing.d]);
    }
  });

  it("design/brand's logos, lockups and tab icon draw these and nothing else", () => {
    const together = files.filter((file) => /^(logo|lockup)-/.test(file));
    expect(together).toHaveLength(6);
    for (const file of together) expect(paths(read(file)), file).toEqual([MARK.d, WORDMARK.d]);
    const [ground, ...drawn] = paths(read("icon.svg"));
    expect(ground).toBe("M0 0h100v100H0z");
    expect(drawn).toEqual([MARK.d]);
  });

  it("stand side by side on the site and in the apps as the lockup has them", () => {
    const site = readFileSync("site/src/styles/tokens-site.css", "utf8");
    expect(site).toContain(`--site-lockup-word: ${String(LOCKUP.word)};`);
    expect(site).toContain(`--site-lockup-gap: ${String(LOCKUP.gap)};`);
    for (const file of ["packages/ui/mark.module.css", "apps/ops/src/frame/navigation.module.css"]) {
      const css = readFileSync(file, "utf8");
      const mark = /\.mark \{[^}]*?\sheight: (var\(--sp-\d+\));/.exec(css)?.[1] ?? "no height";
      const word = /\.wordmark \{[^}]*?\sheight: ([^;]+);/.exec(css)?.[1];
      expect(word, file).toBe(`calc(${mark} * ${String(LOCKUP.word)})`);
    }
  });
});

describe("every token", () => {
  const files = ["packages/brand/tokens.css", "packages/brand/tokens-apps.css"];
  // A ground's block redefines the colour roles on purpose: each role is counted once, where it is first defined.
  // A finger's block redefines --press on purpose, and nothing else: that too is counted once.
  const names = files.flatMap((file) =>
    [
      ...readFileSync(file, "utf8")
        .replace(/\[data-ground="(?:ink|card)"\] \{[^}]*\}/g, "")
        .replace(/@media \(pointer: coarse\) \{\s*:root \{\s*--press: [^;}]*;\s*\}\s*\}/, "")
        .matchAll(/(--[a-z0-9-]+)\s*:/g),
    ].map((match) => match[1] ?? ""),
  );

  // --fs-30 was once defined twice, which a Map of the names hides.
  it("is defined once across the brand's token files", () => {
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  // Eleven were left behind by the site's first booking form.
  it("is used by a stylesheet, a component or a script, or it is not a token", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = `${dir}/${entry.name}`;
        if (["node_modules", "dist", ".astro"].includes(entry.name)) return [];
        return entry.isDirectory() ? walk(path) : [path];
      });
    const text = ["apps", "site/src", "packages", "scripts"]
      .flatMap(walk)
      .filter((path) => /\.(css|astro|tsx?|html)$/.test(path))
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    const used = new Set([...text.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1]));
    expect(names.filter((name) => !used.has(name))).toEqual([]);
  });
});

describe("the Phase 2 colour layer", () => {
  const core = customProperties("packages/brand/tokens.css");
  const appTokens = customProperties("packages/brand/tokens-apps.css");

  it("adds names and redefines none of tokens.css", () => {
    expect(appTokens.size).toBeGreaterThan(0);
    expect([...appTokens.keys()].filter((name) => core.has(name))).toEqual([]);
  });

  it("adds no colour tokens.css already has", () => {
    const isColour = (value: string) => /^#[0-9a-f]{3,8}$/i.test(value);
    const coreColours = new Set([...core.values()].filter(isColour));
    expect([...appTokens.values()].filter((value) => isColour(value) && coreColours.has(value))).toEqual([]);
  });

  // A role that names another token (--fs-app-title is --fs-34) is checked through the token it names.
  it.each([...appTokens].filter(([, value]) => !value.startsWith("var(")))(
    "%s (%s) is drawn in a Phase 2 spec board",
    (_name, value) => {
      const drawnIn = SPEC_BOARDS.filter((board) => board.toLowerCase().includes(value.toLowerCase()));
      expect(drawnIn.length).toBeGreaterThan(0);
    },
  );
});

// --fs-app-title and --fs-34 both held 34px, so a change to one would leave the other behind. A
// value is written once in its family; a name for what it is for says which token it is.
/** The apps' sizes the boards draw off the scale, each recorded in ADR 0025 ("Sizes off the scale"). */
const OFF_THE_SCALE = [
  "--app-column",
  "--wa-bubble-width",
  "--switch-width",
  "--skeleton-label",
  "--skeleton-card",
  "--tech-reach-ops",
  "--tech-row",
  "--tech-time",
  "--tech-time-today",
  "--tech-column-figure",
  "--tech-column-status",
  "--tech-count-label",
] as const;

describe("the scale", () => {
  const all = new Map([
    ...customProperties("packages/brand/tokens.css"),
    ...customProperties("packages/brand/tokens-apps.css"),
  ]);
  const familyOf = (name: string) => name.replace(/^--/, "").split("-")[0] ?? "";

  it.each(["fs", "sp", "lh", "weight", "duration"])("writes each --%s value once", (family) => {
    const raw = [...all].filter(([name, value]) => familyOf(name) === family && !value.startsWith("var("));
    const values = raw.map(([, value]) => value);
    expect(raw.filter(([, value], index) => values.indexOf(value) !== index)).toEqual([]);
  });

  // A size the scale has is the scale's token, so the apps cannot drift from it; the boards' own few off the scale
  // are listed, each with the board that draws it, in ADR 0025 ("Sizes off the scale").
  it("gives the apps' sizes as scale tokens, but for the few the boards draw off the scale", () => {
    const apps = new Map([
      ...customProperties("packages/brand/tokens-apps.css"),
      ...customProperties("apps/tech/src/styles/tokens.css"),
    ]);
    const raw = [...apps].filter(([name, value]) => /^[0-9.]+(px|em|rem)$/.test(value) && familyOf(name) !== "sp");
    expect(raw.map(([name]) => name).sort()).toEqual([...OFF_THE_SCALE].sort());
    const register = readFileSync("docs/decisions/0025-phase-2-conflicts-register.md", "utf8");
    expect(OFF_THE_SCALE.filter((name) => !register.includes(`\`${name}\``))).toEqual([]);
  });

  it("names only tokens that exist where one token is another", () => {
    const aliases = [...all].filter(([, value]) => value.startsWith("var("));
    expect(aliases.length).toBeGreaterThan(0);
    const missing = aliases.filter(([, value]) => !all.has(/^var\((--[a-z0-9-]+)\)$/.exec(value)?.[1] ?? ""));
    expect(missing).toEqual([]);
  });
});

/** Every file under a directory, past the built and installed ones. */
function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (["node_modules", "dist", ".astro"].includes(entry.name)) return [];
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}
