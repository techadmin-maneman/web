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

  // Each style's size and line in px, at the browser's own text size: the two apps', then the console's.
  it("is drawn at one size and line in the two apps, and a step smaller on the console", () => {
    const sizes = {
      page: ["28/34", "24/30"],
      section: ["20/26", "18/24"],
      card: ["17/24", "15/20"],
      body: ["16/24", "14/20"],
      secondary: ["15/21", "13/18"],
      caption: ["13/18", "12/16"],
      figure: ["28/34", "24/30"],
    };
    const drawn = (path: string, style: string) => {
      const css = read(path);
      const size = new RegExp(`--type-${style}-size: (?:min\\()?var\\(--fs-(\\d+)\\)`).exec(css)?.[1] ?? "";
      const [, line = "", over = ""] = new RegExp(`--type-${style}-line: calc\\((\\d+) / (\\d+)\\);`).exec(css) ?? [];
      return over === size ? `${size}/${line}` : `${size}, its line over ${over}`;
    };
    const found = Object.keys(sizes).map((style) => [
      style,
      ["packages/ui/base.css", "apps/ops/src/styles/tokens.css"].map((path) => drawn(path, style)),
    ]);
    expect(Object.fromEntries(found)).toEqual(sizes);
    const own = ["apps/app/src", "apps/tech/src"]
      .flatMap(filesUnder)
      .filter((path) => /--type-(?:page|section|card|body|secondary|caption|figure)-(?:size|line):/.test(read(path)));
    expect(own, "the two apps draw the library's sizes").toEqual([]);
  });

  it("gives each style its weight and its colour", () => {
    const rules = [...cssOf("packages/ui/type.module.css").matchAll(/([.\w,\s]+)\{([^{}]*)\}/g)];
    const set = (style: string, property: string) =>
      rules
        .filter(([, names = ""]) => names.split(",").some((name) => name.trim() === `.${style}`))
        .flatMap(([, , block = ""]) => new RegExp(`(?:^|[;\\s])${property}: ([^;]+);`).exec(block)?.[1] ?? [])
        .join();
    const looks = STYLES.map((style) => [style, `${set(style, "font-weight")} ${set(style, "color")}`.trim()]);
    const [title, words] = ["var(--weight-semibold)", "var(--weight-regular)"];
    expect(Object.fromEntries(looks)).toEqual({
      display: title,
      page: `${title} var(--ui-title)`,
      section: `${title} var(--ui-title)`,
      card: `${title} var(--ui-title)`,
      body: words,
      secondary: `${words} var(--ui-text-muted)`,
      caption: `${words} var(--ui-text-muted)`,
      figure: `${title} var(--ui-title)`,
    });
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

/** Each screen of the two apps by its title's style: a tab's own and sign-in's `page`, one under a tab `section`. */
const TITLES: Readonly<Record<string, readonly string[]>> = {
  "apps/app/src/frame/LoadFailed.tsx": ["section"],
  "apps/app/src/home/HomeScreen.tsx": ["page"],
  "apps/app/src/home/RemakeCard.tsx": ["card"], // a card on Home, before anything else is there to head it
  "apps/app/src/issues/IssueScreen.tsx": ["section"],
  "apps/app/src/login/CodeScreen.tsx": ["page"],
  "apps/app/src/login/HelpScreen.tsx": ["page"],
  "apps/app/src/login/MobileScreen.tsx": ["page"],
  "apps/app/src/profile/ProfileScreen.tsx": ["page"],
  "apps/tech/src/camera/CaptureScreen.tsx": ["section"],
  "apps/tech/src/frame/CardFrame.tsx": ["section"],
  "apps/tech/src/kit/KitScreen.tsx": ["page"],
  "apps/tech/src/login/SignIn.tsx": ["page"],
  "apps/tech/src/me/MeScreen.tsx": ["page"],
  "apps/tech/src/schedule/ScheduleScreen.tsx": ["page"],
  "apps/tech/src/steps/CloseOut.tsx": ["page"],
  "apps/tech/src/steps/StepFrame.tsx": ["section"],
  "apps/tech/src/today/TodayScreen.tsx": ["page"],
};

describe("a page's title", () => {
  it("is one size on every tab of the two apps, and one on every screen under a tab", () => {
    const screens = ["apps/app/src", "apps/tech/src"].flatMap((folder) =>
      readdirSync(folder, { recursive: true, encoding: "utf8" })
        .filter((path) => path.endsWith(".tsx"))
        .map((path) => `${folder}/${path.replaceAll("\\", "/")}`),
    );
    const found = screens.flatMap((path) => {
      const titles = [...read(path).matchAll(/<h1\b([^>]*)/g)].map(
        ([, props = ""]) => /typeLook\(\s*"(\w+)"/.exec(props)?.[1] ?? "no style",
      );
      return titles.length === 0 ? [] : [[path, titles] as const];
    });
    expect(Object.fromEntries(found)).toEqual(TITLES);
  });

  it("is the page style on a tab and the section style under one, from the head the apps share", () => {
    expect(read("packages/ui/ScreenHead.tsx")).toMatch(/typeLook\(props\.size === "tab" \? "page" : "section"/);
  });

  it("is the page style on every page of the console, from the one head they share", () => {
    expect(read("packages/ui/PageHeader.tsx")).toMatch(/<h1\s+className=\{typeLook\(\s*"page"/);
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
      const set =
        cssOf(path).match(
          /(?<=[{;]\s*)(?:font-size|line-height|font-weight|letter-spacing|font(?!:\s*inherit))\s*:/g,
        ) ?? [];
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

describe("the site's legal text", () => {
  it("is prose, its figures not lined up as a column's are", () => {
    expect(/\.text-page \{([^}]*)\}/.exec(read("site/src/layouts/TextPage.astro"))?.[1]).toContain(
      "font-variant-numeric: normal;",
    );
  });
});

describe("the one face", () => {
  it("is Plex, but on a printed order and a printed label", () => {
    const others = STYLESHEETS.filter((path) => /var\(--font-(serif|sans)\)/.test(read(path)));
    expect(others.sort()).toEqual(PRINTED);
  });
});
