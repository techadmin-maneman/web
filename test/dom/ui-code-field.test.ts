// A one-time code's boxes (packages/ui/CodeField.tsx): the box marked next is where the field's focus shows. With every
// digit typed none was, so a focused, full field looked the same as one without focus (WCAG 2.4.7), in every sign-in.

import { readFileSync } from "node:fs";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodeField } from "../../packages/ui/CodeField.tsx";
import { NOT_RECORDED } from "../../packages/web-kit/usage.ts";
import { answered } from "./render-hook.ts";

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

/** What a person does to the box: puts `text` in place of what stands between two carets, as a key or a paste does. */
interface Edit {
  readonly from: number;
  readonly to?: number;
  readonly text?: string;
  readonly by?: string;
}

/** A code box on a form that keeps what it is told, and refuses a code when asked to. */
function form(start = "") {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const told: string[] = [];
  const sent: string[] = [];
  const say: { refused?: (is: boolean) => void } = {};
  function Form() {
    const [value, keep] = useState(start);
    const [invalid, refused] = useState(false);
    say.refused = refused;
    return createElement(CodeField, {
      value,
      invalid,
      label: "Code",
      onChange: (next) => {
        told.push(next);
        keep(next);
      },
      onComplete: (code) => sent.push(code),
    });
  }
  act(() => {
    root.render(createElement(Form));
  });
  const input = page.querySelector("input");
  if (input === null) throw new Error("no box");
  // Past React's own watch on the box, as the browser itself writes to it.
  const set = (value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  };
  const pressing = (at = 0) => {
    act(() => {
      input.focus();
      input.click();
      input.setSelectionRange(at, at);
    });
  };
  const marked = () => input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0);
  return {
    told,
    sent,
    input,
    marked,
    caret: () => input.selectionStart,
    refuse: (is = true) => {
      act(() => {
        say.refused?.(is);
      });
    },
    /** A press whose click has just ended: the caret is where it fell, and no timer has run. */
    pressing,
    /** As a browser presses: the caret goes where the press fell, and once more after the click where that was marked. */
    press: async () => {
      pressing();
      await answered();
    },
    edit: ({ from, to = from, text = "", by = "insertText" }: Edit) => {
      act(() => {
        set(input.value.slice(0, from) + text + input.value.slice(to));
        input.setSelectionRange(from + text.length, from + text.length);
        input.dispatchEvent(
          new InputEvent("input", { bubbles: true, inputType: by, data: by.startsWith("delete") ? null : text }),
        );
      });
    },
    /** Types over what is marked, a digit at a time, wherever the caret is. */
    type: (digits: string) => {
      for (const text of digits) {
        const [from, to] = [input.selectionStart ?? 0, input.selectionEnd ?? 0];
        act(() => {
          set(input.value.slice(0, from) + text + input.value.slice(to));
          input.setSelectionRange(from + 1, from + 1);
          input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
        });
      }
    },
    close: () => {
      act(() => {
        root.unmount();
      });
      page.remove();
    },
  };
}

describe("a digit more than a code has", () => {
  it.each([0, 3, 6])("is refused at place %i of a full box, which keeps its own", (from) => {
    const box = form("123456");
    box.edit({ from, text: "9" });
    expect([box.input.value, box.caret(), box.told, box.sent]).toEqual(["123456", from, [], []]);
    box.close();
  });

  it("puts in only what there is room for, where it was put", () => {
    const box = form("1234");
    box.edit({ from: 2, text: "999", by: "insertFromPaste" });
    expect([box.input.value, box.caret()]).toEqual(["129934", 4]);
    box.close();
  });

  it.each([0, 3, 6])("a whole code pasted at place %i takes the place of the one there", (from) => {
    const box = form("123456");
    box.edit({ from, text: "654 321", by: "insertFromPaste" });
    expect([box.input.value, box.caret(), box.sent]).toEqual(["654321", 6, ["654321"]]);
    box.close();
  });
});

describe("a code refused", () => {
  it("is marked whole as its box is pressed, so what is typed begins the next one", async () => {
    const box = form("123456");
    box.refuse();
    await box.press();
    expect(box.marked()).toBe("123456");
    box.type("654321");
    expect([box.input.value, box.sent]).toEqual(["654321", ["654321"]]);
    box.close();
  });

  // On a busy phone the keys waiting are read before any timer, so before the code is marked.
  it.each([0, 3, 6])("gives way to what is typed right after a press at place %i, marked yet or not", (at) => {
    const box = form("123456");
    box.refuse();
    box.pressing(at);
    expect(box.marked()).toBe("");
    box.type("654321");
    expect([box.input.value, box.caret(), box.sent]).toEqual(["654321", 6, ["654321"]]);
    box.close();
  });

  it("gives way to part of a code pasted right after a press", () => {
    const box = form("123456");
    box.refuse();
    box.pressing(3);
    box.edit({ from: 3, text: "65", by: "insertFromPaste" });
    expect([box.input.value, box.caret(), box.sent]).toEqual(["65", 2, []]);
    box.close();
  });

  it("keeps its digits where a letter follows a press, and gives way to the digit after it", () => {
    const box = form("123456");
    box.refuse();
    box.pressing(3);
    box.edit({ from: 3, text: "a" });
    expect(box.input.value).toBe("123456");
    box.edit({ from: 3, text: "7" });
    expect(box.input.value).toBe("7");
    box.close();
  });

  it("is a code put right, not another, where its last digit is taken off after a press", () => {
    const box = form("123456");
    box.refuse();
    box.pressing(6);
    box.edit({ from: 5, to: 6, by: "deleteContentBackward" });
    box.edit({ from: 5, text: "6" });
    box.edit({ from: 6, text: "7" });
    expect([box.input.value, box.sent]).toEqual(["123456", []]);
    box.close();
  });

  it("is marked where the keyboard is in its box already", async () => {
    const box = form("123456");
    await box.press();
    expect(box.marked()).toBe("");
    box.refuse();
    expect(box.marked()).toBe("123456");
    box.close();
  });

  it("is not marked again once some of the next one is typed", async () => {
    const box = form("123456");
    box.refuse();
    await box.press();
    box.type("65");
    await box.press();
    expect(box.marked()).toBe("");
    box.close();
  });

  it("never sends itself with a digit of the refused one left in it", () => {
    const box = form("123456");
    box.refuse();
    box.edit({ from: 5, to: 6, by: "deleteContentBackward" });
    box.edit({ from: 5, text: "7" });
    expect([box.input.value, box.sent]).toEqual(["123457", []]);
    box.close();
  });

  it("sends itself once it was cleared and all of the next one typed", () => {
    const box = form("123456");
    box.refuse();
    box.edit({ from: 0, to: 6, by: "deleteContentBackward" });
    box.type("123457");
    expect(box.sent).toEqual(["123457"]);
    box.close();
  });

  it("is left as it is typed on where it was only short", async () => {
    const box = form("123");
    await box.press();
    box.refuse();
    expect(box.marked()).toBe("");
    box.edit({ from: 3, text: "4" });
    expect(box.input.value).toBe("1234");
    box.close();
  });
});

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
