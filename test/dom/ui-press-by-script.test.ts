// A press a tool makes by script, its events in one go with nothing between them, sends the day or the time typed
// (packages/ui/useAfterPress.ts). Each order is a real tool's: Click by Voice's, for Dragon
// (github.com/mdbridge/click-by-voice, activate.js), and Vimium's (github.com/philc/vimium, dom_utils.js).
// Drawn without React's act, which would draw between the events as no browser does.

import { createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DatePicker } from "../../packages/ui/DatePicker.tsx";
import { TimePicker } from "../../packages/ui/TimePicker.tsx";

const sent = vi.fn<(value: string) => void>();

function Form({ time }: { readonly time: boolean }) {
  const [value, setValue] = useState(time ? "09:30" : "2026-10-20");
  const press = () => {
    sent(value);
  };
  return createElement(
    "div",
    null,
    time
      ? createElement(TimePicker, { label: "At", value, quarters: true, onTime: setValue })
      : createElement(DatePicker, { label: "Ends", value, onDay: setValue }),
    createElement("button", { type: "button", "data-save": "", onClick: press }, "Save"),
  );
}

let page: HTMLElement;
let root: Root;
beforeEach(() => {
  sent.mockClear();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  Reflect.set(HTMLElement.prototype, "showPopover", () => undefined);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  root.unmount();
  page.remove();
  Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

const found = (selector: string): HTMLElement => {
  const element = page.querySelector<HTMLElement>(selector);
  if (element === null) throw new Error(`no ${selector}`);
  return element;
};

const TOOLS: Readonly<Record<string, readonly string[]>> = {
  "Click by Voice": ["mouseover", "mousedown", "focus", "mouseup", "click", "mouseout"],
  Vimium: ["pointerover", "mouseover", "pointerdown", "mousedown", "pointerup", "mouseup", "click"],
  "a click alone": ["click"],
};

it.each(Object.keys(TOOLS).flatMap((tool) => [[tool, "day"] as const, [tool, "time"] as const]))(
  "sends what was typed when pressed by %s, a %s",
  async (tool, what) => {
    const time = what === "time";
    flushSync(() => {
      root.render(createElement(Form, { time }));
    });
    await new Promise((drawn) => setTimeout(drawn));
    const box = found("input");
    const save = found("[data-save]");
    box.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      box,
      time ? "10:43 am" : "21 Oct 2026",
    );
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((drawn) => setTimeout(drawn));

    for (const type of TOOLS[tool] ?? []) {
      if (type === "focus") save.focus();
      else save.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    }

    expect(sent.mock.calls).toEqual([[time ? "10:45" : "2026-10-21"]]);
  },
);
