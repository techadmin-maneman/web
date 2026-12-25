// The library's page, /_kit (packages/ui/shown/LibraryPage.tsx): every shared part that draws has a sample on it, and no
// build but a local one carries it.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { KIT_LOOKS } from "../../../e2e/kit/looks.ts";
import { LIBRARY_GROUPS, LIBRARY_SAMPLES } from "../../../packages/ui/shown/LibraryPage.tsx";
import { LISTS } from "../../../packages/ui/shown/page-words.ts";
import config from "../../../playwright.kit.config.ts";

const UI = "packages/ui";
const { exports: exported } = JSON.parse(readFileSync(`${UI}/package.json`, "utf8")) as {
  exports: Readonly<Record<string, string>>;
};
const modules = Object.entries(exported)
  .filter(([name, file]) => name !== "./shown" && /\.tsx?$/.test(file))
  .map(([name, file]) => ({ name: name.slice(2), text: readFileSync(`${UI}/${file.slice(2)}`, "utf8") }));

/** The components a module exports: a function or a class whose name opens with a capital. */
const drawnBy = (text: string): string[] =>
  [...text.matchAll(/^export (?:function|class|const) ([A-Z]\w*[a-z]\w*)(?=[(<:\s])(?! = createContext)/gm)].map(
    (match) => match[1] ?? "",
  );

/** The modules that draw nothing: looks, hooks, words and the browser's own ways. It may only get shorter. */
const DRAWS_NOTHING = [
  "arrival",
  "ask-first",
  "calendar-days",
  "change-in-dialog",
  "classes",
  "cssToken",
  "hold-open",
  "icon-actions",
  "lazyScreen",
  "media",
  "motion",
  "page-address",
  "period-words",
  "refresh",
  "scanned",
  "sheetHistory",
  "target",
  "type",
  "useAskFocus",
  "useAsync",
  "useCamera",
  "useFocusOnMount",
  "useLoad",
  "useMinute",
  "useNearView",
  "useOneAtATime",
  "useOtpChallenge",
  "useRowPanel",
  "useRowSelection",
  "useScreenTitle",
  "useSecondsLeft",
  "useTableView",
  "useTurnstile",
  "words",
];

/**
 * The states a stylesheet may have a look for, and the word in their samples' names. The picture run asks more: a sample
 * for each rule (e2e/kit/rules.ts), but only of what is on the page at rest.
 */
const FORCED = [
  [/:hover/, "pointer over"],
  [/:active/, "pressed"],
  [/:focus-(?:visible|within)/, "keyboard focus"],
] as const;

/**
 * Looks with no sample: those of what stands only in a thing that opens, which has one picture, at rest; and in `forms`, a
 * screen's own rule, which no part draws. It may only get shorter.
 */
const OPEN_ALONE = [
  "calendar: pointer over",
  "calendar: keyboard focus",
  "forms: keyboard focus",
  "photo-capture: pressed",
  "search-menu: pointer over",
  "time-grid: pointer over",
];

const shown = new Set(LIBRARY_SAMPLES.map(({ part }) => part));

describe("the library's page", () => {
  it("shows every part the package exports", () => {
    const missing = modules.flatMap(({ text }) => drawnBy(text)).filter((part) => !shown.has(part));
    expect(missing).toEqual([]);
  });

  it("leaves out only the modules that draw nothing", () => {
    const silent = modules.filter(({ text }) => drawnBy(text).length === 0).map(({ name }) => name);
    expect(silent.sort()).toEqual([...DRAWS_NOTHING].sort());
  });

  it("shows nothing the package does not export", () => {
    const drawn = new Set(modules.flatMap(({ text }) => drawnBy(text)));
    expect([...shown].filter((part) => !drawn.has(part))).toEqual([]);
  });

  it("shows a stylesheet's parts in each state that it has a look for", () => {
    const owed = readdirSync(UI)
      .filter((file) => file.endsWith(".module.css"))
      .flatMap((sheet) => {
        const rules = readFileSync(`${UI}/${sheet}`, "utf8");
        const parts = modules.flatMap(({ text }) => (text.includes(`"./${sheet}"`) ? drawnBy(text) : []));
        const states = LIBRARY_SAMPLES.filter(({ part }) => parts.includes(part)).map(({ state }) =>
          state.toLowerCase(),
        );
        // A button's "states" are a row of them all.
        return FORCED.filter(
          ([rule, state]) =>
            rule.test(rules) && !states.some((each) => each.includes(state) || each.endsWith(", states")),
        ).map(([, state]) => `${sheet.replace(".module.css", "")}: ${state}`);
      });
    expect(owed).toEqual(OPEN_ALONE);
  });

  it("names each state of a part once, and each thing that opens once", () => {
    const states = LIBRARY_SAMPLES.map(({ part, state }) => `${part}: ${state}`);
    expect(states.filter((state, at) => states.indexOf(state) !== at)).toEqual([]);
    const opens = LIBRARY_SAMPLES.flatMap((sample) => sample.opens ?? []);
    expect(new Set(opens).size).toBe(opens.length);
  });

  it("opens an order to the strips it says it holds", () => {
    const said = LISTS.orders.map(({ meta }) => parseInt(meta, 10));
    const held = LISTS.orders.map(({ pieces }) => pieces.reduce((sum, { count }) => sum + count, 0));
    expect(held).toEqual(said);
  });

  it("lists the nine groups", () => {
    expect(LIBRARY_GROUPS).toEqual([
      "buttons",
      "sheets",
      "boxes",
      "days",
      "messages",
      "lists",
      "facts",
      "page",
      "pictures",
    ]);
  });
});

describe("the pictures kept of it", () => {
  it("are the ones the run takes: a look's nine groups, and each thing that opens", () => {
    const taken = [
      ...LIBRARY_GROUPS,
      ...LIBRARY_SAMPLES.flatMap(({ opens }) => (opens === undefined ? [] : `open-${opens}`)),
    ];
    const names = KIT_LOOKS.flatMap(({ name }) => taken.map((each) => `${name}-${each}.png`));
    expect(readdirSync("docs/fidelity/kit").sort()).toEqual(names.sort());
  });

  it("are compared closely enough to tell the palest grounds apart", () => {
    // How far apart Playwright's comparison finds the page's grey, 241 243 246, and 243 244 245 on the site.
    expect(config.expect?.toHaveScreenshot?.threshold).toBeLessThan(0.0055);
  });

  it("are written again however little has changed, and compared with a little room", async () => {
    const room = async () => {
      vi.resetModules();
      const { default: read } = await import("../../../playwright.kit.config.ts");
      return read.expect?.toHaveScreenshot?.maxDiffPixels;
    };
    expect(await room()).toBe(10);
    vi.stubEnv("KIT_WRITE", "1");
    expect(await room()).toBe(0);
    vi.unstubAllEnvs();
  });
});

/** The built files under `dist`, where that build was made here. */
const built = (dist: string): string[] =>
  existsSync(dist) ? readdirSync(dist, { recursive: true }).map((file) => String(file).replaceAll("\\", "/")) : [];

describe("a build that ships", () => {
  it.each(["app", "ops", "tech"])("mounts the page in %s on a local build alone", (app) => {
    const main = readFileSync(`apps/${app}/src/main.tsx`, "utf8");
    expect(main.match(/@maneman\/ui\/shown/g)).toHaveLength(1);
    expect(main).toMatch(
      /import\.meta\.env\.MM_ENV === "local"\s+\? lazyScreen\(\(\) => import\("@maneman\/ui\/shown"\)/,
    );
  });

  it("adds the site's route on a local build alone, and names it in no sitemap", async () => {
    const config = readFileSync("site/astro.config.ts", "utf8");
    expect(config.match(/_kit/g)).toHaveLength(1);
    expect(config).toContain('if (environment === "local") injectRoute({ pattern: "/_kit"');
    const { pagePath } = await import("../../../site/src/lib/static-files.ts");
    expect(pagePath("_kit.html")).toBeNull();
  });

  it.each(["staging", "production"])("carries none of it for %s, where one was built here", (environment) => {
    const files = ["apps/app", "apps/ops", "apps/tech", "site"].flatMap((root) => built(`${root}/dist/${environment}`));
    expect(files.filter((file) => /LibraryPage-|(^|\/)Library\.|_kit/.test(file))).toEqual([]);
  });
});
