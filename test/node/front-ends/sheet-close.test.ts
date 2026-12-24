// The white Close above a sheet stands on the page behind it, seen through the sheet's scrim. axe cannot see a
// backdrop, so the word is held here to WCAG's 4.5:1 over the lightest page there is, white.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hexOf, ratio } from "../contrast.ts";

const read = (file: string) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** A scrim of the brand's file as it looks over a white page. */
function overWhite(name: string): string {
  const found = new RegExp(`${name}:\\s*rgba\\((\\d+), (\\d+), (\\d+), ([\\d.]+)\\)`).exec(
    read("packages/brand/tokens.css"),
  );
  if (found === null) throw new Error(`${name} is no scrim`);
  const [red, green, blue, part] = found.slice(1).map(Number) as [number, number, number, number];
  const seen = [red, green, blue].map((channel) => Math.round(channel * part + 255 * (1 - part)));
  return `#${seen.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** The scrim a stylesheet's rule draws. */
const scrimOf = (file: string, selector: string) =>
  new RegExp(`${selector} \\{\\s*background: var\\((--[\\w-]+)\\)`).exec(read(file))?.[1] ?? "";

describe("Close above a sheet", () => {
  it.each([
    ["the technician app", "packages/ui/sheet.module.css", "\\.frame::backdrop"],
    ["the client app", "apps/app/src/styles/look.css", "dialog\\[open\\]"],
  ])("reads on the page behind it in %s", (_app, file, selector) => {
    const word = /\.close \{[^}]*?\scolor: var\((--[\w-]+)\)/.exec(read("packages/ui/sheet.module.css"))?.[1] ?? "";
    expect(ratio(hexOf(word), overWhite(scrimOf(file, selector)))).toBeGreaterThanOrEqual(4.5);
  });
});
