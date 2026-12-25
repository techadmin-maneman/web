// The technician app's page is navy and its screens are white, with navy and the camera's dark inside them again. Each
// ground has to set every role its words are drawn in, or the words of the ground around it show through: white on white.

import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { hexOf, ratio } from "../node/contrast.ts";

const STYLES = ["packages/brand/tokens.css", "apps/tech/src/styles/look.css"];
const PAGE = /<body([^>]*)>/.exec(readFileSync("apps/tech/index.html", "utf8"))?.[1] ?? "";

const WORDS = ["--ui-text", "--ui-title", "--ui-text-soft", "--ui-text-muted", "--ui-text-quiet", "--ui-hint"];
const GROUNDS = ["--ui-ground", "--ui-raised", "--ui-box", "--ui-tint"];

/** The part a set of grounds, each inside the last, comes down to, on the app's own page. */
function standing(...grounds: string[]): Element {
  const style = document.createElement("style");
  style.textContent = STYLES.map((file) => readFileSync(file, "utf8")).join("\n");
  document.head.append(style);
  const open = grounds.map((ground) => `<div ${ground}>`).join("");
  for (const [, name = "", value = ""] of PAGE.matchAll(/([\w-]+)="([^"]*)"/g)) document.body.setAttribute(name, value);
  document.body.innerHTML = `${open}<p></p>`;
  const words = document.querySelector("p");
  if (words === null) throw new Error("no part drawn");
  return words;
}

/** A role's colour where an element stands, each name read through the one it points at. */
function colourOf(role: string, at: Element): string {
  const value = getComputedStyle(at).getPropertyValue(role).trim();
  const next = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (next === undefined) return hexOf(role);
  return colourOf(next, at);
}

const LIGHT = 'data-look="light"';

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  delete document.body.dataset.ground;
});

describe.each([
  { where: "a white screen", grounds: [LIGHT], ground: "--white" },
  { where: "a sheet over a white screen", grounds: [LIGHT, 'data-ground="card"'], ground: "--white" },
  { where: "the stopped line on a white screen", grounds: [LIGHT, 'data-ground="ink"'], ground: "--ink" },
  { where: "the camera", grounds: [LIGHT, 'data-chrome="camera"'], ground: "--camera-900" },
  {
    where: "a sheet over the camera",
    grounds: [LIGHT, 'data-chrome="camera"', 'data-ground="card"'],
    ground: "--white",
  },
])("on $where", ({ grounds, ground }) => {
  it("a part stands on its own ground", () => {
    expect(colourOf("--ui-raised", standing(...grounds))).toBe(hexOf(ground));
  });

  it("words, a chosen thing's words and the keyboard's ring are seen", () => {
    const at = standing(...grounds);
    const faint = WORDS.flatMap((word) =>
      GROUNDS.filter((under) => ratio(colourOf(word, at), colourOf(under, at)) < 4.5).map(
        (under) => `${word} ${under}`,
      ),
    );
    expect(faint).toEqual([]);
    expect(ratio(colourOf("--ui-on-strong", at), colourOf("--ui-strong", at))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(colourOf("--focus-colour", at), colourOf("--ui-raised", at))).toBeGreaterThanOrEqual(3);
  });
});
