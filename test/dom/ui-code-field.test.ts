// A one-time code's boxes (packages/ui/CodeField.tsx): the box marked next is where the field's focus shows. With every
// digit typed none was, so a focused, full field looked the same as one without focus (WCAG 2.4.7), in every sign-in.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodeField } from "../../packages/ui/CodeField.tsx";

/** The selectors of the code field's rules. */
const selectors = [
  ...readFileSync("packages/ui/code-field.module.css", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/([^{}@]+)\{[^{}]*\}/g),
].map(([, selector = ""]) => selector.trim());

/** Which boxes are marked next, by their place. */
function nextBoxes(value: string): number[] {
  const html = renderToStaticMarkup(createElement(CodeField, { value, label: "Code", onChange: () => undefined }));
  return [...html.matchAll(/data-next="(true|false)"/g)].flatMap((match, index) =>
    match[1] === "true" ? [index] : [],
  );
}

describe("CodeField", () => {
  it("marks the first box next while nothing is typed", () => {
    expect(nextBoxes("")).toEqual([0]);
  });

  it("marks the box after the last digit next", () => {
    expect(nextBoxes("12")).toEqual([2]);
  });

  it("marks the last box once every digit is typed, so focus still shows", () => {
    expect(nextBoxes("123456")).toEqual([5]);
  });

  // The designs draw every box of a wrong code in the error colour, the one typed last as well.
  it("draws the next box as the others once the code is marked wrong", () => {
    const next = selectors.filter((selector) => selector.includes('[data-next="true"]'));
    expect(next.length).toBeGreaterThan(0);
    for (const selector of next) expect(selector).toContain(':not([data-invalid="true"])');
  });
});
