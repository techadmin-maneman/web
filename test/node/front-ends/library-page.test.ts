// The library's page, /_kit (packages/ui/shown/LibraryPage.tsx): every shared part that draws has a sample on it, and no
// build but a local one carries it.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { UserConfig } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KIT_LOOKS } from "../../../e2e/kit/looks.ts";
import { LIBRARY_GROUPS, LIBRARY_SAMPLES } from "../../../packages/ui/shown/LibraryPage.tsx";
import { LISTS } from "../../../packages/ui/shown/page-words.ts";
import config from "../../../playwright.kit.config.ts";
import { LIBRARY_BUILD, libraryApart } from "../../../scripts/build/library-build.ts";

const UI = "packages/ui";
const { exports: exported } = JSON.parse(readFileSync(`${UI}/package.json`, "utf8")) as {
  exports: Readonly<Record<string, string>>;
};
const modules = Object.entries(exported)
  .filter(([name, file]) => name !== "./shown" && /\.tsx?$/.test(file))
  .map(([name, file]) => ({ name: name.slice(2), text: readFileSync(`${UI}/${file.slice(2)}`, "utf8") }));

const PART_FILES = readdirSync(UI)
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => readFileSync(`${UI}/${file}`, "utf8"));

/** The components a module gives out from a file of its own beside it, as Field does its boxes. */
const givenOut = (text: string): string[] =>
  [...text.matchAll(/^export \{ ([^}]+) \} from "\.\/([^"]+\.tsx)";/gm)].flatMap(([, names = "", file = ""]) => {
    const drawn = drawnBy(readFileSync(`${UI}/${file}`, "utf8"));
    return names.split(", ").filter((name) => drawn.includes(name));
  });

/** The components a module exports: a function or a class whose name opens with a capital. */
const drawnBy = (text: string): string[] => [
  ...givenOut(text),
  ...[...text.matchAll(/^export (?:function|class|const) ([A-Z]\w*[a-z]\w*)(?=[(<:\s])(?! = createContext)/gm)].map(
    (match) => match[1] ?? "",
  ),
];

/** The modules that draw nothing: looks, hooks, words and the browser's own ways. It may only get shorter. */
const DRAWS_NOTHING = [
  "arrival",
  "ask-first",
  "bar-place",
  "calendar-days",
  "chart-tone",
  "classes",
  "cssToken",
  "hold-open",
  "icon-actions",
  "keyboard-kept",
  "lazyScreen",
  "leave-first",
  "media",
  "motion",
  "page-address",
  "one-undo",
  "undo-out",
  "period-words",
  "question-place",
  "refresh",
  "say",
  "scroller",
  "scanned",
  "row-press",
  "second-tap",
  "sheetHistory",
  "target",
  "type",
  "useAct",
  "useAskFocus",
  "useAsync",
  "useCamera",
  "useFocusOnMount",
  "useLoad",
  "useMinute",
  "useMissing",
  "useNearView",
  "useOneAtATime",
  "useOtpChallenge",
  "usePressed",
  "useRead",
  "useRowPanel",
  "useRowSelection",
  "useScreenTitle",
  "useSecondsLeft",
  "useTableView",
  "useTurnstile",
  "words",
];

/** The library's files that draw nothing and may hold a look's classes. */
const LOOK_FILES = readdirSync(UI)
  .filter((file) => file.endsWith(".ts"))
  .map((file) => ({ file, text: readFileSync(`${UI}/${file}`, "utf8") }));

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
  "calendar: pressed",
  "calendar: keyboard focus",
  "date-range-panel: pointer over",
  "date-range-panel: pressed",
  "date-range-panel: keyboard focus",
  "forms: keyboard focus",
  "time-grid: pointer over",
];

/** A part with no look at all, which a page opens from a button of its own. */
const UNSEEN = ["FileInput"];

/** What a `DatePicker` and a `DateRange` open, pictured as theirs. */
const OPENED = new Set(["DayPopover", "DaySheet", "RangePopover", "RangeSheet"]);

const shown = new Set(LIBRARY_SAMPLES.map(({ part }) => part));

describe("the library's page", () => {
  it("shows every part the package exports", () => {
    const missing = modules
      .flatMap(({ text }) => drawnBy(text))
      .filter((part) => !shown.has(part) && !OPENED.has(part));
    expect(missing).toEqual(UNSEEN);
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
    const sheets = readdirSync(UI)
      .filter((file) => file.endsWith(".module.css"))
      .map((sheet) => ({ sheet, rules: readFileSync(`${UI}/${sheet}`, "utf8") }));
    const owed = sheets.flatMap(({ sheet, rules }) => {
      // A sheet others compose is drawn by their parts, and a look kept in a file of its own, as the pill's is, by the
      // parts that wear it.
      const from = [
        sheet,
        ...LOOK_FILES.filter(({ text }) => text.includes(`"./${sheet}"`)).map(({ file }) => file),
        ...sheets.filter((each) => each.rules.includes(`from "./${sheet}"`)).map((each) => each.sheet),
      ];
      // Every file's, not only the exported modules': a part may be given out by the module beside it, as TableScroll is.
      const parts = PART_FILES.flatMap((text) =>
        from.some((each) => text.includes(`"./${each}"`)) ? drawnBy(text) : [],
      );
      const states = LIBRARY_SAMPLES.filter(({ part }) => parts.includes(part)).map(({ state }) => state.toLowerCase());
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

  it("lists the thirteen groups", () => {
    expect(LIBRARY_GROUPS).toEqual([
      "buttons",
      "sheets",
      "boxes",
      "ticks",
      "days",
      "choices",
      "messages",
      "lists",
      "tables",
      "facts",
      "page",
      "marks",
      "pictures",
    ]);
  });
});

describe("the pictures kept of it", () => {
  it("are the ones the run takes: a look's thirteen groups, and each thing that opens", () => {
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

describe("a surface's own build", () => {
  const APPS = ["app", "ops", "tech"] as const;
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  /** An app's build, or the build of its library page. */
  async function configOf(app: (typeof APPS)[number], library: "0" | "1"): Promise<UserConfig> {
    vi.stubEnv(LIBRARY_BUILD, library);
    vi.resetModules();
    const read = (await import(`../../../apps/${app}/vite.config.ts`)) as { default: UserConfig };
    return read.default;
  }
  const holdsApart = ({ plugins = [] }: UserConfig) =>
    plugins.some(
      (each) => each !== null && typeof each === "object" && "name" in each && each.name === libraryApart.name,
    );

  it.each(APPS)("of %s refuses the library's page, which is built alone and beside it", async (app) => {
    const own = await configOf(app, "0");
    const page = await configOf(app, "1");
    expect([holdsApart(own), holdsApart(page)]).toEqual([true, false]);
    expect([own.build?.assetsDir, own.build?.emptyOutDir]).toEqual(["assets", true]);
    expect([page.build?.assetsDir, page.build?.emptyOutDir]).toEqual(["_kit", false]);
    expect(page.build?.rolldownOptions?.input).toMatch(/_kit\.html$/);
  });

  it("stops at any file of the page's, and at no other", () => {
    const refused: string[] = [];
    const load = libraryApart.load as (this: { error: (said: string) => void }, id: string) => void;
    for (const id of [
      "C:/web/packages/ui/shown/LibraryPage.tsx",
      "/web/packages/ui/shown/x.module.css",
      "/web/packages/ui/Button.tsx",
    ]) {
      load.call({ error: () => refused.push(id) }, id);
    }
    expect(refused).toEqual(["C:/web/packages/ui/shown/LibraryPage.tsx", "/web/packages/ui/shown/x.module.css"]);
  });

  it.each(APPS)("of %s for local holds none of it, where one was built here", (app) => {
    const dist = `apps/${app}/dist/local`;
    const kept = built(dist).filter((file) => /^assets\/.*\.js$/.test(file));
    expect(kept.filter((file) => readFileSync(`${dist}/${file}`, "utf8").includes("data-library"))).toEqual([]);
  });

  it("of the site refuses it too, and names it in no sitemap", async () => {
    const config = readFileSync("site/astro.config.ts", "utf8");
    expect(config).toContain("...(library ? [] : [libraryApart])");
    expect(config).toContain('if (library || (command === "dev" && environment === "local")) {');
    const { pagePath } = await import("../../../site/src/lib/static-files.ts");
    expect(pagePath("_kit.html")).toBeNull();
  });

  it.each(["staging", "production"])("carries none of it for %s, where one was built here", (environment) => {
    const files = ["apps/app", "apps/ops", "apps/tech", "site"].flatMap((root) => built(`${root}/dist/${environment}`));
    expect(files.filter((file) => /LibraryPage-|(^|\/)Library\.|_kit/.test(file))).toEqual([]);
  });
});
