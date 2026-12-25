// A one-time code's boxes (packages/ui/CodeField.tsx): the box marked next is where the field's focus shows. With every
// digit typed none was, so a focused, full field looked the same as one without focus (WCAG 2.4.7), in every sign-in.

import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodeField } from "../../packages/ui/CodeField.tsx";
import { NOT_RECORDED } from "../../packages/web-kit/usage.ts";

/** The code field's rules, as their selectors and their declarations. */
const rules = [
  ...readFileSync("packages/ui/code-field.module.css", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/([^{}@]+)\{([^{}]*)\}/g),
].map(([, selector = "", body = ""]) => ({ selector: selector.trim(), body }));

const WRONG = '[data-invalid="true"]';
const NEXT = '[data-next="true"]';

/** Which boxes are marked next, by their place. */
function nextBoxes(value: string): number[] {
  const html = renderToStaticMarkup(createElement(CodeField, { value, label: "Code", onChange: () => undefined }));
  return [...html.matchAll(/data-next="(true|false)"/g)].flatMap((match, index) =>
    match[1] === "true" ? [index] : [],
  );
}

/** What the field says of a code typed or pasted into it: each change, and the whole code once it is whole. */
function pasted(typed: string, checking = false) {
  const page = document.createElement("div");
  const root = createRoot(page);
  const heard: string[] = [];
  const done: string[] = [];
  act(() => {
    root.render(
      createElement(CodeField, {
        value: "",
        label: "Code",
        checking,
        onChange: (value) => {
          heard.push(value);
        },
        onComplete: (code) => {
          done.push(code);
        },
      }),
    );
  });
  act(() => {
    const input = page.querySelector("input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, typed);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const holds = page.querySelector("input")?.maxLength;
  act(() => {
    root.unmount();
  });
  return { heard, done, holds };
}

describe("CodeField", () => {
  it.each(["123 456", "123456", "Code: 123-456.", "1234567"])("takes “%s” whole, as six digits", (typed) => {
    expect(pasted(typed)).toMatchObject({ heard: ["123456"], done: ["123456"] });
  });

  // A length on the box would cut "123 456" before its space is taken out.
  it("leaves the counting to itself, not to the browser", () => {
    expect(pasted("1").holds).toBe(-1);
  });

  it("holds typing while the code is checked", () => {
    expect(pasted("123456", true)).toMatchObject({ heard: [], done: [] });
  });

  it("keeps the digits it draws out of a recording", () => {
    const html = renderToStaticMarkup(
      createElement(CodeField, { value: "48", label: "Code", onChange: () => undefined }),
    );
    const drawn = new DOMParser().parseFromString(html, "text/html").querySelector("[data-next]");
    expect(drawn?.closest(`.${NOT_RECORDED}`)).not.toBeNull();
  });

  it("marks the first box next while nothing is typed", () => {
    expect(nextBoxes("")).toEqual([0]);
  });

  it("marks the box after the last digit next", () => {
    expect(nextBoxes("12")).toEqual([2]);
  });

  it("marks the last box once every digit is typed, so focus still shows", () => {
    expect(nextBoxes("123456")).toEqual([5]);
  });

  // Gilt is for ink alone, and on paper reads at 2.3:1: under the 3:1 a focus indicator needs (WCAG 1.4.11).
  it("marks the next box as every control's focus is ringed, unless an app sets its own", () => {
    const field = rules.find((rule) => rule.selector === ".field");
    expect(field?.body).toContain("--code-box-next: var(--box-typing, var(--focus-colour));");
    expect(field?.body).toContain("--code-box-next-width: var(--focus-width);");
  });

  // The designs draw every box of a wrong code in the error colour, the one typed last as well.
  it("draws a wrong code's next box in the error colour, never the cue's", () => {
    const cue = rules.filter((rule) => rule.selector.includes(NEXT) && rule.body.includes("var(--code-box-next)"));
    expect(cue.length).toBeGreaterThan(0);
    for (const rule of cue) expect(rule.selector).toContain(`:not(${WRONG})`);
  });

  // A wrong code keeps its digits in the client app and on the site, so no caret shows where focus is.
  it("still shows focus on a wrong code: its next box's line is drawn wider, in the error colour", () => {
    const focused = rules.find(
      (rule) =>
        rule.selector.includes(`.field${WRONG}:focus-within`) &&
        rule.selector.includes(NEXT) &&
        rule.body.includes("var(--status-error)"),
    );
    expect(focused?.body).toContain("var(--code-box-next-width)");
  });
});
