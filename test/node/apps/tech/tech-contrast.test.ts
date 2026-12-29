// The technician app is read at arm's length in direct sun, so its colours are
// held to the design's own rule (docs/prompts/phase2-frontend.md): "Every
// colour pairing meets the design's contrast table: at least 5.8:1, and 7:1 for
// all but one pairing. A test checks each pair." This is that test.
//
// The board's table was wrong about two pairs it draws: the disabled action,
// #A8B2C2 on #2A3A56, is 5.34:1 and not the 7.0 it claims, and an angle not yet
// taken, #8C96A8 on #131C2E, is 5.71:1. The app draws both lighter, which is
// ADR 0025's "The technician boards".
//
// A pairing is a text colour on the ground it sits on. Which ground a word sits
// on is the page's to say, not one rule's, so the pairings are listed below by
// hand; the test then reads every stylesheet of the app, so a colour or a
// ground that is not listed fails it rather than slipping by.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { edgeOf, hexOf, ratio, rolesIn, rulesOf, tokenRatio } from "../../contrast.ts";

interface Pairing {
  readonly text: string;
  readonly ground: string;
  readonly where: string;
}

const PAIRINGS: readonly Pairing[] = [
  { text: "--paper", ground: "--ink-deep", where: "every screen’s words" },
  { text: "--ink-soft", ground: "--ink-deep", where: "a line beneath a heading, access notes, a caution" },
  { text: "--ink-muted", ground: "--ink-deep", where: "labels: a stage’s name, a row’s key (the one below 7:1)" },
  { text: "--cool-200", ground: "--ink-deep", where: "the stage a job card is at, read in sunlight" },
  { text: "--error-on-ink", ground: "--ink-deep", where: "a check-in that failed, a job whose queue stopped" },
  { text: "--ink-deep", ground: "--paper", where: "the offline banner, a ticked box (ADR 0025, item 59)" },
  { text: "--ink-tag", ground: "--ink-disabled", where: "an action not usable yet" },
  { text: "--ink-soft", ground: "--ink-frame", where: "the capture guide, an angle not taken yet" },
  { text: "--paper", ground: "--ink-raised", where: "an angle taken, a chosen outcome" },
  { text: "--white", ground: "--ink-deep", where: "a banner’s button" },
  // The shared parts' words light on the ink (packages/brand/tokens.css), the paper in the apps.
  { text: "--on-ink", ground: "--ink-deep", where: "an onInk field's and an outline's words" },
];

/**
 * The new look (apps/tech/src/styles/look.css; docs/decisions/0239-technician-light-look.md), held to the redesign
 * brief's own rule: "Text contrast 4.5:1 minimum" (docs/prompts/tech-redesign.md). Its screens are drawn on white
 * rather than the ink, so the older screens' 5.8:1 is not theirs.
 */
const LIGHT_PAIRINGS: readonly Pairing[] = [
  { text: "--ink-900", ground: "--white", where: "every redrawn screen’s words" },
  { text: "--ink-500", ground: "--white", where: "a line beneath a title, a label, a helper line" },
  { text: "--ink", ground: "--white", where: "titles, a section’s head, a link, a stepper’s key" },
  { text: "--red-700", ground: "--white", where: "an error, an alert" },
  { text: "--white", ground: "--ink", where: "the primary action, a chosen chip, the no-signal bar" },
  { text: "--white", ground: "--navy-700", where: "the primary action, pressed" },
  { text: "--ink-500", ground: "--disabled", where: "an action not usable yet" },
  { text: "--amber-700", ground: "--white", where: "a consumable running low" },
  { text: "--amber-700", ground: "--amber-wash", where: "a badge to wait on" },
  { text: "--green-700", ground: "--green-wash", where: "a badge for what is done" },
  { text: "--red-700", ground: "--red-wash", where: "a badge for what went wrong" },
  { text: "--white", ground: "--green-700", where: "a day's mark, done" },
  { text: "--ink-900", ground: "--ui-tint", where: "a quiet button’s words" },
  { text: "--ink-900", ground: "--cool-100", where: "what did not load, a list with nothing in it" },
  { text: "--ink", ground: "--cool-100", where: "a step’s number on its disc" },
  { text: "--ink-500", ground: "--cool-100", where: "why a list has nothing in it, a code being checked" },
  { text: "--ink-900", ground: "--red-wash", where: "a problem card’s title" },
  { text: "--ink-500", ground: "--red-wash", where: "a problem card’s words" },
  { text: "--ink-900", ground: "--cool-200", where: "a quiet button’s words, pressed" },
  { text: "--ink", ground: "--cool-200", where: "a tab’s words, pressed" },
  { text: "--red-700", ground: "--cool-100", where: "the icon of what did not load" },
  { text: "--red-700", ground: "--cool-200", where: "an action that takes something away, pressed" },
  { text: "--ink-900", ground: "--disabled", where: "a person’s initials" },
  { text: "--ink-900", ground: "--amber-wash", where: "a note on the warm wash: a reschedule asked" },
  { text: "--white", ground: "--red-700", where: "a destructive action" },
  { text: "--white", ground: "--sos-900", where: "a destructive action, pressed" },
  { text: "--white", ground: "--ink-500", where: "the tick on a no-show's or a fit not made's mark" },
  { text: "--white", ground: "--ink-900", where: "the sign on a Timeline's mark for what is done" },
  { text: "--white", ground: "--camera-900", where: "the camera’s head and its prompt" },
  { text: "--ink-500", ground: "--disabled", where: "the map’s line beneath its pin" },
  { text: "--ink-900", ground: "--disabled", where: "the map’s pin" },
  { text: "--white", ground: "--camera-700", where: "the camera’s view when it will not open" },
  { text: "--mist-300", ground: "--camera-900", where: "the camera’s count, its lines beneath" },
];

/** The roles the shared parts are drawn in on the app's light ground: the shared ones, then what the look sets itself. */
const LOOK_ROLES = new Map([
  ...rolesIn("packages/brand/tokens.css", ":root"),
  ...rolesIn("apps/tech/src/styles/look.css", '[data-look="light"]'),
]);

/** The palette colour a role comes to. */
function inLook(token: string): string {
  const next = LOOK_ROLES.get(token);
  return next === undefined ? token : inLook(next);
}

/** The new look's control edges, at 3:1 on its white: a field's, a box's, a stepper's key's, and one chosen or refused. */
const LIGHT_EDGES: readonly EdgePairing[] = [
  { edge: "--stone", ground: "--white", where: "a field, a box to tick, a radio, a stepper’s key, a chip" },
  { edge: "--ink", ground: "--white", where: "a field being typed in, a box ticked, a chip chosen" },
  { edge: "--red-700", ground: "--white", where: "a field refused" },
];

/** Grounds that never carry a word: the upload bar's track, and the scrim behind a confirmation. */
const WORDLESS_GROUNDS = new Set(["--ink-rule", "--ink-night"]);

interface EdgePairing {
  readonly edge: string;
  readonly ground: string;
  readonly where: string;
}

/**
 * The edges that show a control is there, which WCAG 1.4.11 holds to 3:1 against its ground. The boards draw
 * them in --ink-line, 2:1 on the ink and too faint in the sun, so the app draws them in --ink-line-strong.
 */
const EDGE_PAIRINGS: readonly EdgePairing[] = [
  {
    edge: "--ink-line-strong",
    ground: "--ink-deep",
    where: "a field, a box of the sign-in code, a checklist box not yet ticked, a piece to pick",
  },
  { edge: "--paper", ground: "--ink-deep", where: "the label’s field, a ticked box" },
  // A role, read as the ink's: the shared code field's boxes.
  { edge: "--border-control", ground: "--ink-deep", where: "a box of the sign-in code" },
];

/**
 * The controls the edge pairings speak for, each by its stylesheet and its rule: the shared ones the app draws on the
 * ink (a code's box, a field, the sign-in number's among them).
 */
const CONTROLS = [
  { file: "packages/ui/code-field.module.css", selector: ".box" },
  { file: "packages/ui/field.module.css", selector: ".onInk" },
] as const;

function stylesheets(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return stylesheets(path);
    return path.endsWith(".css") ? [path] : [];
  });
}

/**
 * The shared button this app draws on the ink (packages/ui/Button.tsx), read with the app's own rules. It draws none in
 * gold: every look's words are held to 4.5:1 on their fill, at rest, pressed and not usable, on this app's grounds and
 * the others', in test/dom/ui-button-looks.test.ts.
 */
const SHARED_BUTTONS = { file: "packages/ui/button.module.css", looks: [".onNavy"] } as const;

/**
 * The screens redrawn in the new look, which carry data-look="light", and the look itself. Each redesign PR adds the
 * folders of the screens it redraws; their colours are read as the look sets them and held to its 4.5:1.
 */
const REDRAWN = [
  // Its "Signing out…" alone: the ink ground while it asks whether there is a session is its stylesheet's still.
  "apps/tech/src/App.tsx",
  "apps/tech/src/frame/safety.module.css",
  "apps/tech/src/styles/look.css",
  "apps/tech/src/today/",
  "apps/tech/src/me/",
  "apps/tech/src/schedule/",
  "apps/tech/src/kit/",
  "apps/tech/src/job/client-history.module.css",
  "apps/tech/src/job/ClientHistoryScreen.tsx",
  "apps/tech/src/frame/card-frame.module.css",
  "apps/tech/src/frame/CardFrame.tsx",
  "apps/tech/src/job/check-in.module.css",
  "apps/tech/src/job/CheckIn.tsx",
  "apps/tech/src/job/client-record.module.css",
  "apps/tech/src/job/ClientRecord.tsx",
  "apps/tech/src/job/photo-tiles.module.css",
  "apps/tech/src/job/PhotoTiles.tsx",
  "apps/tech/src/frame/chevron.module.css",
  "apps/tech/src/frame/Chevron.tsx",
  "apps/tech/src/frame/RowEnd.tsx",
  "apps/tech/src/job/door.module.css",
  "apps/tech/src/job/DoorScreen.tsx",
  "apps/tech/src/job/job-card.module.css",
  "apps/tech/src/job/JobCard.tsx",
  "apps/tech/src/job/job-screen.module.css",
  "apps/tech/src/job/JobScreen.tsx",
  "apps/tech/src/job/reschedule.module.css",
  "apps/tech/src/job/Reschedule.tsx",
  "apps/tech/src/job/tell-client.module.css",
  "apps/tech/src/job/TellClient.tsx",
  "apps/tech/src/camera/one-photo.module.css",
  "apps/tech/src/camera/OnePhoto.tsx",
  "apps/tech/src/camera/capture.module.css",
  "apps/tech/src/camera/CaptureScreen.tsx",
  "apps/tech/src/camera/FramingGuide.tsx",
  "apps/tech/src/visit/",
  "apps/tech/src/steps/",
  "apps/tech/src/frame/light.module.css",
  "apps/tech/src/frame/job-failed.module.css",
  "apps/tech/src/frame/JobFailed.tsx",
  "apps/tech/src/frame/States.tsx",
  "apps/tech/src/frame/error-boundary.module.css",
  "apps/tech/src/frame/ErrorBoundary.tsx",
  "apps/tech/src/frame/interrupted.module.css",
  "apps/tech/src/frame/Interrupted.tsx",
  "apps/tech/src/frame/safety.module.css",
  "apps/tech/src/frame/Safety.tsx",
  "apps/tech/src/waiting/",
  "apps/tech/src/guides/",
  "apps/tech/src/alerts/",
  "apps/tech/src/login/",
  "apps/tech/src/lang/",
];
const slashed = (file: string) => file.replace(/\\/g, "/");
const isRedrawn = (file: string) => REDRAWN.some((place) => slashed(file).startsWith(place));

/** The older screens' rules on the ink, with the shared buttons' rules for the looks they draw. */
function inkRules(): [string, string][] {
  // A look by its whole class name.
  const shared = rulesOf(SHARED_BUTTONS.file).filter(([selector]) =>
    SHARED_BUTTONS.looks.some((look) => new RegExp(`\\${look}(?![\\w-])`).test(selector)),
  );
  const own = stylesheets("apps/tech/src").filter((file) => !isRedrawn(file));
  return [...own.flatMap(rulesOf), ...shared];
}

/** The redrawn screens' rules. */
const lightRules = (): [string, string][] => stylesheets("apps/tech/src").filter(isRedrawn).flatMap(rulesOf);

/** A rule that colours a glyph and no words, a row's chevron: held to a control's 3:1 (WCAG 1.4.11), not words' 4.5:1. */
const GLYPH = /\.chevron\b/;

/** The app's own names for a ground, as the brand's colour each holds. */
const OWN = rolesIn("apps/tech/src/styles/tokens.css", ":root");

/** Every token each rule sets as a text colour and as a ground, the rules that set both, and each glyph's. */
const GROUND_PROPERTIES = new Set(["background", "background-color", "--button-fill", "--button-pressed"]);
/** The clear button's press, a faint white over navy: its white words stand on more than 9:1 there. */
const CLEAR_PRESSED = "--white-016";

function coloursUsed(rules: [string, string][]): {
  texts: Set<string>;
  grounds: Set<string>;
  both: [string, string, string][];
  glyphs: Set<string>;
} {
  const texts = new Set<string>();
  const grounds = new Set<string>();
  const glyphs = new Set<string>();
  const both: [string, string, string][] = [];
  for (const [selector, body] of rules) {
    let text: string | null = null;
    // A button gives two: its fill at rest and its fill pressed (packages/ui/button.module.css).
    const own: string[] = [];
    for (const declaration of body.split(";")) {
      const [property = "", value = ""] = declaration.split(/:(.*)/s).map((part) => part.trim());
      const token = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
      if (token === undefined) continue;
      if (property === "color") text = token;
      if (GROUND_PROPERTIES.has(property) && token !== CLEAR_PRESSED) own.push(OWN.get(token) ?? token);
    }
    if (text !== null && GLYPH.test(selector) && own.length === 0) {
      glyphs.add(text);
      continue;
    }
    if (text !== null) texts.add(text);
    for (const ground of own) {
      grounds.add(ground);
      if (text !== null) both.push([selector, text, ground]);
    }
  }
  return { texts, grounds, both, glyphs };
}

function ratioOf(pairing: Pairing): number {
  return tokenRatio(pairing.text, pairing.ground);
}

describe("the technician app’s colour pairings", () => {
  it.each(PAIRINGS.map((pairing) => [`${pairing.text} on ${pairing.ground}`, pairing] as const))(
    "%s clears 5.8:1",
    (_name, pairing) => {
      expect(ratioOf(pairing)).toBeGreaterThanOrEqual(5.8);
    },
  );

  it("clears 7:1 in every pairing but one", () => {
    const below = PAIRINGS.filter((pairing) => ratioOf(pairing) < 7).map((pairing) => pairing.where);
    expect(below).toHaveLength(1);
  });

  it("draws the disabled action at 7:1 or better, which the board’s own pair is not", () => {
    expect(ratio("#a8b2c2", "#2a3a56")).toBeLessThan(5.8);
    expect(ratioOf({ text: "--ink-tag", ground: "--ink-disabled", where: "" })).toBeGreaterThanOrEqual(7);
  });
});

describe("the new look’s colour pairings", () => {
  it.each(LIGHT_PAIRINGS.map((pairing) => [`${pairing.text} on ${pairing.ground}`, pairing] as const))(
    "%s clears 4.5:1",
    (_name, pairing) => {
      expect(ratioOf(pairing)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(LIGHT_EDGES.map((pairing) => [`${pairing.edge} on ${pairing.ground}`, pairing] as const))(
    "edges a control in %s, which clears 3:1",
    (_name, pairing) => {
      expect(tokenRatio(pairing.edge, pairing.ground)).toBeGreaterThanOrEqual(3);
    },
  );

  it("does not edge a control in the brief’s --line-200, which falls short of 3:1, but in --stone", () => {
    expect(tokenRatio("--line-200", "--white")).toBeLessThan(3);
    expect(inLook("--ui-line-control")).toBe("--stone");
    expect(inLook("--border-control")).toBe("--stone");
  });

  it("gives the shared parts' words and grounds only colours its pairings list", () => {
    const texts = new Set(LIGHT_PAIRINGS.map((pairing) => pairing.text));
    const grounds = new Set(LIGHT_PAIRINGS.map((pairing) => pairing.ground));
    const words = ["--ui-text", "--ui-text-soft", "--ui-text-muted", "--ui-text-quiet", "--ui-hint", "--ui-strong"];
    const under = ["--ui-ground", "--ui-raised", "--ui-box", "--ui-shade", "--ui-tint", "--ui-strong"];
    expect(words.map(inLook).filter((token) => !texts.has(token))).toEqual([]);
    expect(under.map(inLook).filter((token) => !grounds.has(token))).toEqual([]);
    expect([inLook("--ui-on-strong"), inLook("--ui-strong")]).toEqual(["--white", "--ink"]);
  });
});

describe("the technician app’s control edges", () => {
  it.each(EDGE_PAIRINGS.map((pairing) => [`${pairing.edge} on ${pairing.ground}`, pairing] as const))(
    "%s clears 3:1",
    (_name, pairing) => {
      expect(tokenRatio(pairing.edge, pairing.ground)).toBeGreaterThanOrEqual(3);
    },
  );

  // A piece to pick, and every toggle on the ink, takes the app's own edge.
  it("edges the shared outlines on the ink in --ink-line-strong, as every app does", () => {
    expect(readFileSync("packages/ui/base.css", "utf8")).toMatch(/--edge-on-ink: var\(--ink-line-strong\);/);
  });

  it("does not use the boards' --ink-line, which falls short of 3:1 on the ink", () => {
    expect(tokenRatio("--ink-line", "--ink-deep")).toBeLessThan(3);
    expect(EDGE_PAIRINGS.map((pairing) => pairing.edge)).not.toContain("--ink-line");
  });

  it.each(CONTROLS.map((control) => [`${control.selector} in ${control.file}`, control] as const))(
    "edges %s in a colour the edge pairings list",
    (_name, control) => {
      const listed = EDGE_PAIRINGS.map((pairing) => pairing.edge);
      expect(listed).toContain(edgeOf(control.file, control.selector));
    },
  );
});

describe("what the older screens’ stylesheets use", () => {
  const used = coloursUsed(inkRules());

  it("reads every stylesheet’s colours, so the checks below check something", () => {
    // Few, since the older screens are nearly all redrawn: the page's own words, and a banner's button.
    expect([...used.texts].sort()).toEqual(["--on-ink", "--white"]);
    expect(used.both.map(([, text, ground]) => [text, ground])).toEqual([["--on-ink", "--ink-deep"]]);
  });

  it("sets no text colour the pairings do not list", () => {
    const listed = new Set(PAIRINGS.map((pairing) => pairing.text));
    expect([...used.texts].filter((token) => !listed.has(token))).toEqual([]);
  });

  it("sets no ground the pairings do not list, bar the ones that carry no words", () => {
    const listed = new Set(PAIRINGS.map((pairing) => pairing.ground));
    expect([...used.grounds].filter((token) => !listed.has(token) && !WORDLESS_GROUNDS.has(token))).toEqual([]);
  });

  it("pairs every rule that sets both a text colour and a ground as the pairings list it", () => {
    const listed = new Set(PAIRINGS.map((pairing) => `${pairing.text} on ${pairing.ground}`));
    expect(used.both.filter(([, text, ground]) => !listed.has(`${text} on ${ground}`))).toEqual([]);
  });
});

/** The brief's own colours: packages/brand/tokens.css, under "the technician app's light ground". */
function briefColours(): Set<string> {
  const css = readFileSync("packages/brand/tokens.css", "utf8");
  const block = /technician app's light ground[\s\S]*?(?=\/\* ----)/.exec(css)?.[0] ?? "";
  return new Set([...block.matchAll(/(--[\w-]+):/g)].map((match) => match[1] ?? ""));
}

const COLOUR_PROPERTY = /^(color|background(-color)?|border(-[a-z]+)*|outline(-color)?|fill|stroke|box-shadow)$/;
/** Sizes a colour declaration may name beside its colour: a border's width. */
const NOT_A_COLOUR = /^--(radius-[\w-]+|hairline|rule-strong|focus-[\w-]+)$/;

describe("what the redrawn screens use", () => {
  const used = coloursUsed(lightRules());

  it("knows which screens are redrawn: every one that takes the new look", () => {
    const screens = readdirSync("apps/tech/src", { recursive: true, encoding: "utf8" })
      .map((file) => slashed(join("apps/tech/src", file)))
      .filter((file) => file.endsWith(".tsx") && readFileSync(file, "utf8").includes('data-look="light"'));
    expect(screens.length).toBeGreaterThan(0);
    expect(screens.filter((file) => !isRedrawn(file))).toEqual([]);
  });

  it("rounds corners only as the look does, a circle aside, and draws no shadow", () => {
    const outside = lightRules().flatMap(([selector, body]) =>
      body.split(";").flatMap((declaration) => {
        const [property = "", value = ""] = declaration.split(/:(.*)/s).map((part) => part.trim());
        if (
          property.endsWith("radius") &&
          !/^(0|50%|var\(--radius-(control|card|sheet|pill|inner|tick)\))$/.test(value)
        ) {
          return [`${selector} ${property}: ${value}`];
        }
        return property === "box-shadow" && value !== "none" ? [`${selector} box-shadow: ${value}`] : [];
      }),
    );
    expect(outside).toEqual([]);
  });

  it("draws only in the brief's colours and the look's roles", () => {
    const brief = briefColours();
    expect(brief.has("--ink-900")).toBe(true);
    const allowed = new Set([...brief, ...LOOK_ROLES.keys()]);
    const outside = lightRules().flatMap(([selector, body]) =>
      body.split(";").flatMap((declaration) => {
        const [property = "", value = ""] = declaration.split(/:(.*)/s).map((part) => part.trim());
        if (!COLOUR_PROPERTY.test(property)) return [];
        return [...value.matchAll(/var\((--[\w-]+)/g)]
          .map((match) => match[1] ?? "")
          .filter((token) => !allowed.has(token) && !NOT_A_COLOUR.test(token))
          .map((token) => `${selector} ${property}: ${token}`);
      }),
    );
    expect(outside).toEqual([]);
  });

  it("sets each text colour and ground, read as the look sets them, as the new look's pairings list them", () => {
    const texts = new Set(LIGHT_PAIRINGS.map((pairing) => pairing.text));
    const grounds = new Set(LIGHT_PAIRINGS.map((pairing) => pairing.ground));
    const listed = new Set(LIGHT_PAIRINGS.map((pairing) => `${pairing.text} on ${pairing.ground}`));
    expect([...used.texts].filter((token) => !texts.has(inLook(token)))).toEqual([]);
    expect([...used.grounds].filter((token) => !grounds.has(inLook(token)))).toEqual([]);
    expect(used.both.filter(([, text, ground]) => !listed.has(`${inLook(text)} on ${inLook(ground)}`))).toEqual([]);
  });

  it("draws a chevron in a colour the control edges list, which clears 3:1 on the ground", () => {
    expect(used.glyphs.size).toBeGreaterThan(0);
    const edges = new Set(LIGHT_EDGES.map((pairing) => pairing.edge));
    expect([...used.glyphs].filter((token) => !edges.has(inLook(token)))).toEqual([]);
  });
});

/** A colour as sRGB's three channels, 0 to 255. */
const channelsOf = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** `share` of one colour over another, as CSS's color-mix(in srgb, …) mixes them. */
function mixed(over: string, share: number, under: string): string {
  const bottom = channelsOf(under);
  const mix = channelsOf(over).map((value, at) => Math.round(value * share + (bottom[at] ?? 0) * (1 - share)));
  return `#${mix.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

describe("the shared parts in the new look", () => {
  // Each rule of packages/ui that sets its words and its ground both in roles the look sets.
  const both = readdirSync("packages/ui")
    .filter((file) => file.endsWith(".css"))
    .flatMap((file) => coloursUsed(rulesOf(`packages/ui/${file}`)).both.map((rule) => [file, ...rule] as const))
    .filter(([, , text, ground]) => LOOK_ROLES.has(text) && LOOK_ROLES.has(ground));

  it("reads the shared parts' pairs, so the check below checks something", () => {
    expect(both.length).toBeGreaterThanOrEqual(3);
  });

  it("pairs each shared part's words and ground, as the look sets them, as the new look's pairings list them", () => {
    const listed = new Set(LIGHT_PAIRINGS.map((pairing) => `${pairing.text} on ${pairing.ground}`));
    const unlisted = both
      .filter(([, , text, ground]) => !listed.has(`${inLook(text)} on ${inLook(ground)}`))
      .map(([file, selector, text, ground]) => `${file} ${selector}: ${inLook(text)} on ${inLook(ground)}`);
    expect(unlisted).toEqual([]);
  });

  // A badge's ground is its own tone at 12% over the raised ground (packages/ui/badge.module.css).
  it.each(["--on-surface-muted", "--status-done", "--status-attention", "--status-warning", "--status-error"])(
    "draws a %s badge at 4.5:1 or better on its own tint",
    (role) => {
      const tone = hexOf(inLook(role));
      expect(ratio(tone, mixed(tone, 0.12, hexOf(inLook("--ui-raised"))))).toBeGreaterThanOrEqual(4.5);
    },
  );
});
