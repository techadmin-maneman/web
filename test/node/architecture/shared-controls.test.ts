// Every control is drawn by the shared package (packages/ui): a button, a link, a field, a choice, a fold. An app or
// a site island that draws its own <button> or <input> draws a look of its own beside the shared one, so neither
// stays the house's. An Astro page renders no component of the shared package's, so its raw element takes the shared
// look instead: buttonLook(), textLinkLook(), iconButtonLook(), skipLinkLook(), tableLook(), panelDisclosureLook() or the
// ruled disclosure's classes. Nor does one use the browser's own box for a time, or two of its day boxes for a period:
// those are the shared TimePicker and DateRange.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOTS = ["apps/ops/src", "apps/app/src", "apps/tech/src", "site/src"];
const CONTROLS = ["a", "button", "input", "select", "textarea", "label", "fieldset", "legend", "details", "summary"];
const OTHERS = ["table", "dialog", "progress", "meter"];
const TAG = new RegExp(`<(${[...CONTROLS, ...OTHERS].join("|")})(?=[\\s>/])`, "g");
const SHARED_LOOK =
  /^<\w+\s[^>]*?\bclass=\{(?:typeLook\("\w+", )?(buttonLook|textLinkLook|iconButtonLook|skipLinkLook|tableLook|panelDisclosureLook|ruled\.\w+)\b/s;

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return filesUnder(path);
    return /\.(tsx|astro)$/.test(entry.name) ? [path] : [];
  });
}

/** The file without its comments, so a comment that names an element is not one. */
const withoutComments = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1");

/** Each raw element's opening tag, up to the > that closes it outside any {expression}. */
function openingTags(text: string): { tag: string; line: number }[] {
  const found: { tag: string; line: number }[] = [];
  for (const match of text.matchAll(TAG)) {
    let depth = 0;
    let end = match.index;
    for (; end < text.length; end += 1) {
      const ch = text[end];
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      else if (ch === ">" && depth === 0) break;
    }
    found.push({ tag: text.slice(match.index, end + 1), line: text.slice(0, match.index).split("\n").length });
  }
  return found;
}

function rawControls(): string[] {
  return ROOTS.flatMap(filesUnder).flatMap((file) => {
    const astro = file.endsWith(".astro");
    return openingTags(withoutComments(readFileSync(file, "utf8")))
      .filter(({ tag }) => !(astro && SHARED_LOOK.test(tag)))
      .map(({ tag, line }) => `${file}:${String(line)} ${tag.replace(/\s+/g, " ").slice(0, 80)}`);
  });
}

/** A day box of the browser's own, by its component or its type, and a time box. */
const DAY_BOX = /<(?:DateInput|DayInput)\b|type="date"/g;
const TIME_BOX = 'type="time"';
/** The names a period's two ends go by. */
const ENDS = /label=\{[^}]*\.(?:from|to|until|startsOn|endsOn|firstDay|lastDay)\}/g;

const periodOfTwoBoxes = (text: string): boolean =>
  (text.match(DAY_BOX)?.length ?? 0) > 1 && (text.match(ENDS)?.length ?? 0) > 1;

describe("the controls the apps and the site draw", () => {
  it("are the shared package's, or on an Astro page take its look", () => {
    expect(rawControls()).toEqual([]);
  });

  it("would catch one that is not", () => {
    const tags = openingTags(`<div><button type="button">Go</button><a class={buttonLook({ variant: "primary" })}>`);
    expect(tags.map(({ tag }) => SHARED_LOOK.test(tag))).toEqual([false, true]);
    // In a text style, the shared look still has to be there.
    const styled = openingTags(
      `<summary class={typeLook("body", ruled.summary)}><summary class={typeLook("body", own)}>`,
    );
    expect(styled.map(({ tag }) => SHARED_LOOK.test(tag))).toEqual([true, false]);
  });

  it("choose a period in the date range and a time in the time picker", () => {
    const files = ["apps/ops/src", "apps/app/src", "apps/tech/src"]
      .flatMap(filesUnder)
      .map((file) => ({ file, text: withoutComments(readFileSync(file, "utf8")) }));
    expect(files.filter(({ text }) => text.includes(TIME_BOX)).map(({ file }) => file)).toEqual([]);
    expect(files.filter(({ text }) => periodOfTwoBoxes(text)).map(({ file }) => file)).toEqual([]);
  });

  it("would catch a period of two day boxes", () => {
    const end = (name: string) => `<Field label={copy.${name}}>{(control) => <DateInput {...control} />}</Field>`;
    expect(periodOfTwoBoxes(end("from") + end("to"))).toBe(true);
    expect(periodOfTwoBoxes(end("received") + end("expires"))).toBe(false);
  });
});
