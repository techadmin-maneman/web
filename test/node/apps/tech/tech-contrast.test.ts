// The technician app is read at arm's length in direct sun, so its colours are held to the redesign brief's own rule:
// "Text contrast 4.5:1 minimum" (docs/prompts/tech-redesign.md; docs/decisions/0239-technician-light-look.md).
//
// A pairing is a text colour on the ground it sits on. Which ground a word sits on is the page's to say, not one rule's,
// so the pairings are listed below by hand; the test then reads every stylesheet of the app, so a colour or a ground that
// is not listed fails it rather than slipping by.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hexOf, ratio, rolesIn, rulesOf, tokenRatio } from "../../contrast.ts";

interface Pairing {
  readonly text: string;
  readonly ground: string;
  readonly where: string;
}

const PAIRINGS: readonly Pairing[] = [
  { text: "--ink-900", ground: "--white", where: "every screen’s words" },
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

/** The look's control edges, at 3:1 on its white: a field's, a box's, a stepper's key's, and one chosen or refused. */
const EDGES: readonly EdgePairing[] = [
  { edge: "--stone", ground: "--white", where: "a field, a box to tick, a radio, a stepper’s key, a chip" },
  { edge: "--ink", ground: "--white", where: "a field being typed in, a box ticked, a chip chosen" },
  { edge: "--red-700", ground: "--white", where: "a field refused" },
];

interface EdgePairing {
  readonly edge: string;
  readonly ground: string;
  readonly where: string;
}

function stylesheets(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return stylesheets(path);
    return path.endsWith(".css") ? [path] : [];
  });
}

const slashed = (file: string) => file.replace(/\\/g, "/");
/** Every rule of the app's own stylesheets. */
const ownRules = (): [string, string][] => stylesheets("apps/tech/src").flatMap(rulesOf);

/** A rule that colours a glyph and no words, a row's chevron: held to a control's 3:1 (WCAG 1.4.11), not words' 4.5:1. */
const GLYPH = /\.chevron\b/;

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
      if (GROUND_PROPERTIES.has(property) && token !== CLEAR_PRESSED) own.push(token);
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
    "%s clears 4.5:1",
    (_name, pairing) => {
      expect(ratioOf(pairing)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(EDGES.map((pairing) => [`${pairing.edge} on ${pairing.ground}`, pairing] as const))(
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
    const texts = new Set(PAIRINGS.map((pairing) => pairing.text));
    const grounds = new Set(PAIRINGS.map((pairing) => pairing.ground));
    const words = ["--ui-text", "--ui-text-soft", "--ui-text-muted", "--ui-text-quiet", "--ui-hint", "--ui-strong"];
    const under = ["--ui-ground", "--ui-raised", "--ui-box", "--ui-shade", "--ui-tint", "--ui-strong"];
    expect(words.map(inLook).filter((token) => !texts.has(token))).toEqual([]);
    expect(under.map(inLook).filter((token) => !grounds.has(token))).toEqual([]);
    expect([inLook("--ui-on-strong"), inLook("--ui-strong")]).toEqual(["--white", "--ink"]);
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
const NOT_A_COLOUR = /^--(radius-[\w-]+|hairline|rule-strong|sp-4|focus-[\w-]+)$/;

describe("what the app's stylesheets use", () => {
  const used = coloursUsed(ownRules());

  it("takes the look from the page's root alone", () => {
    expect(readFileSync("apps/tech/index.html", "utf8")).toMatch(/<html[^>]* data-look="light">/);
    const again = readdirSync("apps/tech/src", { recursive: true, encoding: "utf8" })
      .map((file) => slashed(join("apps/tech/src", file)))
      .filter((file) => file.endsWith(".tsx") && readFileSync(file, "utf8").includes("data-look="));
    expect(again).toEqual([]);
  });

  it("rounds corners only as the look does, a circle aside, and draws no shadow", () => {
    const outside = ownRules().flatMap(([selector, body]) =>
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
    const allowed = new Set([...brief, ...LOOK_ROLES.keys(), "--white"]);
    const outside = ownRules().flatMap(([selector, body]) =>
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

  it("sets each text colour and ground, read as the look sets them, as the pairings list them", () => {
    const texts = new Set(PAIRINGS.map((pairing) => pairing.text));
    const grounds = new Set(PAIRINGS.map((pairing) => pairing.ground));
    const listed = new Set(PAIRINGS.map((pairing) => `${pairing.text} on ${pairing.ground}`));
    expect([...used.texts].filter((token) => !texts.has(inLook(token)))).toEqual([]);
    expect([...used.grounds].filter((token) => !grounds.has(inLook(token)))).toEqual([]);
    expect(used.both.filter(([, text, ground]) => !listed.has(`${inLook(text)} on ${inLook(ground)}`))).toEqual([]);
  });

  it("draws a chevron in a colour the control edges list, which clears 3:1 on the ground", () => {
    expect(used.glyphs.size).toBeGreaterThan(0);
    const edges = new Set(EDGES.map((pairing) => pairing.edge));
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

describe("the shared parts in the look", () => {
  // Each rule of packages/ui that sets its words and its ground both in roles the look sets.
  const both = readdirSync("packages/ui")
    .filter((file) => file.endsWith(".css"))
    .flatMap((file) => coloursUsed(rulesOf(`packages/ui/${file}`)).both.map((rule) => [file, ...rule] as const))
    .filter(([, , text, ground]) => LOOK_ROLES.has(text) && LOOK_ROLES.has(ground));

  it("reads the shared parts' pairs, so the check below checks something", () => {
    expect(both.length).toBeGreaterThanOrEqual(3);
  });

  it("pairs each shared part's words and ground, as the look sets them, as the pairings list them", () => {
    const listed = new Set(PAIRINGS.map((pairing) => `${pairing.text} on ${pairing.ground}`));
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
