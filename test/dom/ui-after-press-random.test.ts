// When a day's box reads what was typed in it (packages/ui/useAfterPress.ts), in random orders of what a person and a
// browser may do, a press that never ends included: once it has been left and no press is under way, and never before.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DatePicker } from "../../packages/ui/DatePicker.tsx";

const TYPED = "21 Oct 2026";

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function Form() {
  const [value, setValue] = useState("");
  return createElement(
    "div",
    null,
    createElement(DatePicker, { label: "Ends", value, onDay: setValue }),
    createElement("button", { type: "button" }, "Save"),
    createElement("input", { type: "checkbox" }),
  );
}

let page: HTMLElement;
let root: Root;
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(HTMLElement.prototype, "showPopover", () => undefined);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
  Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
});

const found = (selector: string): HTMLElement => {
  const element = page.querySelector<HTMLElement>(selector);
  if (element === null) throw new Error(`no ${selector}`);
  return element;
};
const box = () => found('input[role="combobox"]') as HTMLInputElement;
const save = () => found('button[type="button"]');
const hears = (at: () => HTMLElement, type: string) => () => {
  at().dispatchEvent(new Event(type, { bubbles: true }));
};

const DO = {
  type: () => {
    box().focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box(), TYPED);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  },
  leave: () => {
    box().blur();
  },
  "press in the box": hears(box, "mousedown"),
  "press elsewhere": hears(save, "mousedown"),
  "let go": hears(save, "mouseup"),
  "let go over a button that is off": () => {
    hears(save, "pointerup")();
    vi.runAllTimers();
  },
  "end a drag": hears(save, "dragend"),
  "strike a key": hears(save, "keydown"),
  "click by script": hears(save, "click"),
  "tick by script": hears(() => found('input[type="checkbox"]'), "click"),
};
type Act = keyof typeof DO;
const EVENTS = Object.keys(DO) as Act[];
const ENDS = new Set<Act>(["let go", "let go over a button that is off", "end a drag", "strike a key"]);

/** What a person expects: whether the keyboard is in the box, a press is under way, and the box was left during it. */
const expected = { isIn: false, isPressed: false, isLeft: false };

/** Whether what is typed is to be read as this happens. */
function reads(event: Act): boolean {
  const { isIn, isPressed, isLeft } = expected;
  if (event === "type") expected.isIn = true;
  if (event === "leave") {
    Object.assign(expected, { isIn: false, isLeft: isLeft || (isIn && isPressed) });
    return isIn && !isPressed;
  }
  if (event.startsWith("press"))
    Object.assign(expected, { isPressed: true, isLeft: isLeft || (isIn && event === "press elsewhere") });
  // A click with no press before it is a tool's, and the keyboard may still be in the box.
  const isClicked = event === "click by script" && (isIn || isLeft);
  if (ENDS.has(event) || isClicked) Object.assign(expected, { isPressed: false, isLeft: false });
  return isClicked || (ENDS.has(event) && isLeft);
}

it("reads what was typed once the box is left and no press is under way, in any order", () => {
  const met = new Set<string>();
  for (let seed = 1; seed <= 60; seed += 1) {
    const next = numbers(seed);
    const done: string[] = [];
    let isTyped = false;
    Object.assign(expected, { isIn: false, isPressed: false, isLeft: false });
    act(() => {
      root.render(createElement(Form, { key: seed }));
    });
    for (let step = 0; step < 40; step += 1) {
      const event = EVENTS[Math.floor(next() * EVENTS.length)] ?? "type";
      met.add(`${expected.isLeft ? "owed" : expected.isPressed ? "down" : "none"}: ${event}`);
      const isRead = reads(event);
      act(DO[event]);
      done.push(event);
      if (event === "type") isTyped = true;
      if (isRead) isTyped = false;
      expect([seed, done.join(", "), box().value === TYPED]).toEqual([seed, done.join(", "), isTyped]);
    }
  }
  expect(met.size, "each state met by each event").toBe(3 * EVENTS.length);
});
