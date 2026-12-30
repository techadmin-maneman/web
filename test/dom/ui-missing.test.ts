// What a form still needs (packages/ui/useMissing.ts): its button is live, and a press with a box empty sends nothing,
// marks each such box and goes to the first.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Field, TextInput } from "../../packages/ui/Field.tsx";
import { goToMarked } from "../../packages/ui/marked.ts";
import { useMissing } from "../../packages/ui/useMissing.ts";

let page: HTMLDivElement;
let root: Root;
const send = vi.fn();

/** A name with words for it, a city with none, and Send beside a Cancel. */
function Form({ refused }: { readonly refused: string | null }) {
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const missing = useMissing({ name: name === "" ? "Write a name" : null, city: city === "" ? "" : null }, (box) =>
    box === "name" ? refused : null,
  );
  const box = (label: string, at: string, value: string, onValue: (value: string) => void) =>
    createElement(Field, {
      label,
      error: missing.at(at),
      children: (control) =>
        createElement(TextInput, {
          ...control,
          value,
          onChange: (event) => {
            onValue(event.target.value);
          },
        }),
    });
  return createElement(
    "div",
    null,
    box("Name", "name", name, setName),
    box("City", "city", city, setCity),
    createElement("div", null, createElement("button", { type: "button", onClick: missing.press(send) }, "Send")),
  );
}

const input = (at: number): HTMLInputElement => {
  const found = page.querySelectorAll("input")[at];
  if (found === undefined) throw new Error(`No box ${String(at)} in: ${page.innerHTML}`);
  return found;
};

const press = () => {
  act(() => {
    page.querySelector("button")?.click();
  });
};

const type = (at: number, value: string) => {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input(at), value);
    input(at).dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const draw = (refused: string | null = null) => {
  act(() => {
    root.render(createElement(Form, { refused }));
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  send.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

describe("a form with a box still empty", () => {
  it("marks nothing before a press", () => {
    draw();
    expect(page.querySelector("[aria-invalid]")).toBeNull();
  });

  it("sends nothing, marks each empty box and goes to the first", () => {
    draw();
    press();
    expect(send).not.toHaveBeenCalled();
    expect(page.textContent).toContain("Write a name");
    expect(document.activeElement === input(0)).toBe(true);
    expect(input(0).getAttribute("aria-invalid")).toBe("true");
    // One with no words of its own is marked, and says nothing.
    expect(input(1).getAttribute("aria-invalid")).toBe("true");
    expect(input(1).getAttribute("aria-describedby")).toBeNull();
    expect(page.querySelectorAll("p")).toHaveLength(1);
  });

  it("shows a group of choices, then its line, and both again once the line is open", async () => {
    const seen: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      seen.push(this);
    });
    page.innerHTML = '<div data-missing><input type="radio"><p role="alert">Pick a time</p></div>';
    goToMarked(page);
    expect(document.activeElement).toBe(page.querySelector("input"));
    expect(seen).toEqual([page.querySelector("div"), page.querySelector("p")]);

    // Its line can stand outside it, and be named by it.
    seen.length = 0;
    page.innerHTML =
      '<p id="why">Choose one</p><div aria-invalid="true" aria-describedby="why"><input type="radio"></div>';
    const opened = Promise.withResolvers<null>();
    const line = page.querySelector("p");
    if (line !== null) Reflect.set(line, "getAnimations", () => [{ finished: opened.promise }]);
    goToMarked(page);
    const both = [page.querySelector("div"), line];
    expect(seen).toEqual(both);
    opened.resolve(null);
    await vi.waitFor(() => {
      expect(seen).toEqual([...both, ...both]);
    });

    // A field's line is opened by what it is in.
    seen.length = 0;
    page.innerHTML =
      '<input aria-invalid="true" aria-describedby="wrong"><div data-told><div><p id="wrong">Write it</p></div></div>';
    const room = page.querySelector("[data-told]");
    if (room !== null) Reflect.set(room, "getAnimations", () => [{ finished: Promise.resolve() }]);
    goToMarked(page);
    const field = [page.querySelector("input"), page.querySelector("p")];
    await vi.waitFor(() => {
      expect(seen).toEqual([...field, ...field]);
    });
  });

  it("clears a box as it is filled, and the next press goes to the one left", () => {
    draw();
    press();
    type(0, "Asha");
    expect(input(0).hasAttribute("aria-invalid")).toBe(false);
    press();
    expect(document.activeElement === input(1)).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it("sends once nothing is missing, and says then what was refused", () => {
    draw("Already used");
    press();
    expect(page.textContent).not.toContain("Already used");
    type(0, "Asha");
    type(1, "Pune");
    press();
    expect(send).toHaveBeenCalledTimes(1);
    expect(page.textContent).toContain("Already used");
  });
});
