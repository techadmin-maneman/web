// The three React apps share one component layer, packages/ui:
// what they have in common is written there once, and no app keeps a
// copy of its own. A copy is how the apps drifted apart before, a fix reaching
// one app and not the others.

import { readdirSync, readFileSync } from "node:fs";
import * as preact from "preact/compat";
import { describe, expect, it } from "vitest";

const APPS = ["apps/app", "apps/ops", "apps/tech"] as const;

const read = (path: string) => readFileSync(path, "utf8");

describe("the shared stylesheets", () => {
  // The recipe for hiding words must win over any screen's rule, so it stays out of the layers.
  const layered = readdirSync("packages/ui").filter(
    (name) => name.endsWith(".css") && name !== "visually-hidden.module.css",
  );

  it.each(layered)("%s names the layers in their order before anything else", (name) => {
    const css = read(`packages/ui/${name}`)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .trim();
    expect(css.startsWith("@layer base, ui;")).toBe(true);
  });

  it.each(layered)("%s puts every rule in a layer, so an app’s own rule wins over it", (name) => {
    const css = read(`packages/ui/${name}`)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .trim();
    const outside = css.replace("@layer base, ui;", "").trim();
    expect(outside).toMatch(/^@layer (base|ui|ui\.type) \{[\s\S]*\}$/);
  });
});

describe.each(APPS)("%s", (app) => {
  it("takes the shared layer as a dependency", () => {
    const manifest = JSON.parse(read(`${app}/package.json`)) as { dependencies: Record<string, string> };
    expect(manifest.dependencies["@maneman/ui"]).toBe("0.0.0");
  });

  it("bundles one React, its own, for the shared components as for its own", () => {
    // packages/ui would otherwise find the repository root's React 18, kept there for the fidelity runs.
    expect(read(`${app}/vite.config.ts`)).toContain("appViteConfig(");
    expect(read("scripts/build/app-vite-config.ts")).toMatch(/dedupe:\s*\["react",\s*"react-dom"\]/);
  });

  it("starts its stylesheet from the shared base, and repeats none of it", () => {
    const global = read(`${app}/src/styles/global.css`);
    expect(global).toContain('@import "@maneman/ui/base.css";');
    expect(global).not.toMatch(/box-sizing|prefers-reduced-motion|font-smoothing/);
  });

  const sources = filesUnder(`${app}/src`);
  const code = sources.filter((path) => /\.tsx?$/.test(path) && !path.endsWith("api-schema.ts"));
  const styles = sources.filter((path) => path.endsWith(".css"));

  // An app's ErrorBoundary only chooses what the shared one shows; a class component would be a copy of it.
  it("keeps no icon, mark, router, loader, tap guard or error boundary of its own", () => {
    const copies = code.filter((path) =>
      /\bfunction (Icon|Mark|usePath|useLoad|useOneAtATime)\b|\bclass \w+ extends (React\.)?Component\b/.test(
        read(path),
      ),
    );
    expect(copies).toEqual([]);
  });

  // A refusal is said through @maneman/web-kit/refusal, and a panel that opens takes the keyboard
  // through useFocusOnMount.
  it("keeps no refusal lookup or focus-on-open effect of its own", () => {
    const copies = code.filter((path) =>
      /\b(function|const) (refusalOf|errorText)\b|useEffect\(\(\) => \{\s*panel\.current\?\.focus\(\);\s*\}, \[\]\)/.test(
        read(path),
      ),
    );
    expect(copies).toEqual([]);
  });

  // The boards' small-caps label is Caps's look; a screen's class sets its size and colour alone.
  it("keeps no small-caps label recipe of its own", () => {
    const recipes = styles.filter((path) => /font-variant-caps:\s*all-small-caps/.test(read(path)));
    expect(recipes).toEqual([]);
  });

  // An icon from the set is drawn by the shared Icon, at its size's stroke.
  it("draws no icon from the set by hand", () => {
    const own = code.filter((path) => read(path).includes("<path d={ICONS."));
    expect(own).toEqual([]);
  });

  // A box's label, hint and error are tied together by the shared Field alone.
  it("keeps no field wrapper of its own", () => {
    const copies = code.filter((path) => /\bfunction (Field|Box)\b/.test(read(path)));
    expect(copies).toEqual([]);
  });

  // The code's boxes, a countdown, and focus given back to a new screen's heading.
  it("keeps no code field, countdown or focus hand-back of its own", () => {
    const copies = code.filter((path) =>
      /\bfunction (CodeField|CodeBoxes|useSecondsLeft|useCountdown|focusIfLost)\b|\.replace\(\/\\D\/g, ""\)\.slice\(0, ONE_TIME_CODE/.test(
        read(path),
      ),
    );
    expect(copies).toEqual([]);
  });

  it("hides words for a screen reader with the shared VisuallyHidden alone", () => {
    const recipes = styles.filter((path) => /clip:\s*rect\(0|clip-path:\s*inset\(50%\)/.test(read(path)));
    expect(recipes).toEqual([]);
  });

  it("calls the API through the shared client alone", () => {
    const own = code.filter((path) => /\bfetch\(\s*["'`]\/api\//.test(read(path)));
    expect(own).toEqual([]);
  });

  // Quantities were grouped, and dates written, four ways in the console's stock screens.
  it("writes figures and dates through @maneman/web-kit alone", () => {
    const own = code.filter((path) =>
      /\.toLocale(Date|Time)?String\(|\bIntl\.(NumberFormat|DateTimeFormat)\b/.test(read(path)),
    );
    expect(own).toEqual([]);
  });
});

// The site's islands render the shared package's parts through Preact, so they keep no copy of them either.
describe("site/src", () => {
  const sources = filesUnder("site/src");
  const code = sources.filter((path) => /\.(tsx?|astro)$/.test(path));
  const styles = sources.filter((path) => path.endsWith(".css"));

  it("keeps no icon, mark, field wrapper, code field, empty state or error line of its own", () => {
    const copies = code.filter((path) =>
      /\bfunction (Icon|Mark|Field|Box|CodeField|CodeBoxes|EmptyState|InlineMessage|Drawer|useCountdown)\b/.test(
        read(path),
      ),
    );
    expect(copies).toEqual([]);
  });

  it("keeps no small-caps or hidden-words recipe of its own", () => {
    const recipes = styles.filter((path) =>
      /font-variant-caps:\s*all-small-caps|clip:\s*rect\(0|clip-path:\s*inset\(50%\)/.test(read(path)),
    );
    expect(recipes).toEqual([]);
  });

  it("draws no icon from the set by hand", () => {
    expect(code.filter((path) => read(path).includes("<path d={ICONS."))).toEqual([]);
  });
});

// A service worker is registered as a classic script, which cannot import: built with a module the app's own pages
// import too, it would load the app's chunk with an import statement and fail to install. So it takes nothing from the
// packages but the workers' own kit, which imports nothing and which nothing but a worker imports, so it is bundled into
// each sw.js whole.
const WORKER_KIT = ["packages/web-kit/sw-shell.ts", "packages/web-kit/sw-requests.ts", "packages/web-kit/sw-open.ts"];
const importsOf = (path: string) =>
  [...read(path).matchAll(/^import [^;]*? from "([^"]+)";/gms)].map((match) => match[1] ?? "");

describe.each(["apps/app", "apps/tech", "apps/ops"])("%s’s service worker", (app) => {
  it("imports only its own files and the workers' kit", () => {
    const imports = filesUnder(`${app}/sw`)
      .filter((path) => path.endsWith(".ts"))
      .flatMap(importsOf);
    const kit = WORKER_KIT.map((file) => `../../../${file}`);
    expect(imports.filter((from) => !from.startsWith("./") && !kit.includes(from))).toEqual([]);
  });
});

describe("the workers' kit", () => {
  it("imports nothing", () => {
    for (const file of WORKER_KIT) expect(importsOf(file), file).toEqual([]);
  });

  it("is imported by a service worker alone", () => {
    const source = ["apps", "packages", "site/src"]
      .flatMap(filesUnder)
      .filter((path) => /\.(ts|tsx)$/.test(path) && !/\/(node_modules|dist)\//.test(path));
    const importers = source.filter((path) =>
      importsOf(path).some((from) => /\/sw-(shell|requests|open)\.ts$/.test(from)),
    );
    expect(importers.filter((path) => !/^apps\/(app|tech|ops)\/sw\//.test(path))).toEqual([]);
  });
});

/** Every file under a directory. */
function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

// The client and technician apps draw every box inside the shared Field, which ties its label, hint and error to it;
// a box named or described by hand is how the two apps' boxes came to read differently to a screen reader. The console
// labels a box in a table row by its column instead. A list drawn as a card holds its own name (packages/ui/select-box.tsx).
describe.each(["apps/app", "apps/tech"] as const)("%s’s boxes", (app) => {
  const screens = filesUnder(`${app}/src`).filter((path) => path.endsWith(".tsx"));

  it("are each drawn inside the shared Field", () => {
    const bare = screens.flatMap((path) => {
      const text = read(path);
      return [...text.matchAll(/<(TextInput|TextArea|MobileInput|NumberInput|DatePicker|Select)\b/g)]
        .filter(
          (match) =>
            !/\{\.\.\.control\}|^<Select\s+look="card"\s+label=/.test(text.slice(match.index, match.index + 160)),
        )
        .map((match) => `${path}:${String(text.slice(0, match.index).split("\n").length)}`);
    });
    expect(bare).toEqual([]);
  });
});

// The site draws these parts with Preact, whose build stops at a name it does not have.
it("takes from React only what the site's Preact has too", () => {
  const missing = readdirSync("packages/ui")
    .filter((name) => /\.tsx?$/.test(name))
    .flatMap((name) =>
      [...read(`packages/ui/${name}`).matchAll(/^import \{([^}]*)\} from "react";/gm)]
        .flatMap(([, names = ""]) => names.split(",").map((each) => each.trim()))
        .filter((each) => each !== "" && !each.startsWith("type ") && !(each in preact))
        .map((each) => `${name}: ${each}`),
    );
  expect(missing).toEqual([]);
});
