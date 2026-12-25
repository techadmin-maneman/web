// A form's refusal (packages/ui/Refusal.tsx): said under the form, or at the box it names and told to a
// screen reader, and one that says what was acted on had changed reads the page again either way.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormRefusal } from "../../packages/ui/Refusal.tsx";
import { changed } from "../../apps/ops/src/content/common.ts";
import { PageRefresh } from "../../packages/ui/refresh.ts";

const ERRORS = { place_id: changed("Unknown place."), note: "Say what happened.", failed: "That didn’t save." };

let page: HTMLDivElement;
let root: Root;
let refresh: ReturnType<typeof vi.fn<(note: string) => void>>;
/** What was brought into view, in order. */
let shown: Element[];

beforeEach(() => {
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  refresh = vi.fn<(note: string) => void>();
  shown = [];
  Reflect.set(Element.prototype, "scrollIntoView", function (this: Element) {
    shown.push(this);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

function draw(fields: readonly string[], boxes: readonly string[]) {
  const refusal = createElement(FormRefusal, {
    errors: ERRORS,
    failure: { code: "invalid_request", fields },
    boxes,
  });
  act(() => {
    const marked = (name: string) => createElement("p", null, createElement("input", { name, "aria-invalid": true }));
    const form = createElement("div", null, marked("its own"), createElement("div", null, refusal));
    root.render(createElement(PageRefresh.Provider, { value: refresh }, marked("another form's"), form));
  });
}

describe("a form's refusal", () => {
  it("is said under the form when no box drawn names it", () => {
    draw(["note"], ["place_id"]);
    expect(page.textContent).toBe("Say what happened.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is left to its box when its box says it, which takes the keyboard", () => {
    draw(["note"], ["note"]);
    expect(page.querySelector("[role=alert]")).toBeNull();
    expect(page.textContent).toBe("");
    expect(document.activeElement).toBe(page.querySelector("[name='its own']"));
  });

  it("is brought into view: its own line, or the box it names", () => {
    draw(["note"], []);
    expect(shown).toEqual([page.querySelector("[role=alert]")]);
    draw(["note"], ["note"]);
    expect(shown.at(-1)).toBe(page.querySelector("[name='its own']"));
  });

  it.each([
    ["at its box", ["place_id"]],
    ["under the form", []],
  ])("reads the page again when what it names had changed, said %s", (_, boxes) => {
    draw(["place_id"], boxes);
    expect(refresh).toHaveBeenCalledWith("Unknown place.");
  });
});
