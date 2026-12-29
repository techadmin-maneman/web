// The divider of a before and after (packages/ui/Compare.tsx): a sideways finger takes it and holds it, one that goes up
// is the page's, a tap glides it, a second returns it to the middle, and the keyboard goes on from where it was left.
// The stage is 200 px wide, and frames come when told.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Compare } from "../../packages/ui/Compare.tsx";

let page: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let still: boolean;

const stage = () => page.firstElementChild as HTMLElement;
const range = () => {
  const input = page.querySelector("input");
  if (input === null) throw new Error("the stage has no range");
  return input;
};
const drawn = () => Number(stage().style.getPropertyValue("--at-n"));
const point = (type: string, x: number, y = 100, over: PointerEventInit & { at?: number } = {}) => {
  const event = new PointerEvent(type, {
    bubbles: true,
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: "touch",
    isPrimary: true,
    ...over,
  });
  Object.defineProperty(event, "timeStamp", { value: over.at ?? 0 });
  act(() => {
    stage().dispatchEvent(event);
  });
};
const tap = (x: number, at: number) => {
  point("pointerdown", x, 100, { at });
  point("pointerup", x, 100, { at });
};
/** Every frame asked for, until none is. */
const settle = () => {
  act(() => {
    for (let now = performance.now(); frames.size > 0; now += 50) {
      const due = [...frames.values()];
      frames.clear();
      for (const each of due) each(now);
    }
  });
};
const touchMove = () => {
  const event = new Event("touchmove", { bubbles: true, cancelable: true });
  stage().dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  frames = new Map();
  still = false;
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (each: FrameRequestCallback) => {
    frames.set((id += 1), each);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (each: number) => frames.delete(each));
  vi.stubGlobal("matchMedia", () => ({ matches: still }));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(
      createElement(Compare, { label: "Compare", valueText: (at) => `${String(at)}% before`, children: null }),
    );
  });
  stage().getBoundingClientRect = () => new DOMRect(0, 0, 200, 250);
  stage().setPointerCapture = vi.fn();
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

it("follows a finger that goes sideways first, and holds the page still, however far it strays", () => {
  point("pointerdown", 100);
  expect(touchMove()).toBe(false);
  point("pointermove", 60);
  expect([drawn(), range().value]).toEqual([30, "30"]);
  expect(touchMove()).toBe(true);
  point("pointermove", 50, 900);
  expect(drawn()).toBe(25);
  point("pointerup", 50, 900);
  expect(drawn()).toBe(25);
  expect(touchMove()).toBe(false);
});

it("leaves a finger that goes up first to the page, and the keyboard where it was", () => {
  point("pointerdown", 40);
  point("pointermove", 42, 80);
  point("pointermove", 120, 60);
  point("pointerup", 120, 60);
  settle();
  expect(drawn()).toBe(50);
  expect(touchMove()).toBe(false);
  expect(document.activeElement).not.toBe(range());
});

it("lets go, with no tap counted, where the browser takes the finger or a second one comes", () => {
  point("pointerdown", 20);
  point("pointercancel", 20);
  point("pointerup", 20);
  point("pointerdown", 20);
  point("pointerdown", 160, 100, { pointerId: 2, isPrimary: false });
  point("pointermove", 180);
  point("pointerup", 180);
  settle();
  expect(drawn()).toBe(50);
});

it("glides to a tap, and to the middle on a second one there soon after", () => {
  tap(180, 1000);
  expect(range().value).toBe("90");
  expect(drawn()).toBe(50);
  settle();
  expect(drawn()).toBe(90);
  tap(180, 1200);
  settle();
  expect(drawn()).toBe(50);
  tap(180, 1400);
  settle();
  expect(drawn()).toBe(90);
  tap(180, 5000);
  settle();
  expect(drawn()).toBe(90);
});

it("moves at once with motion asked to stay still", () => {
  still = true;
  tap(180, 1000);
  expect(drawn()).toBe(90);
});

it("does nothing for a right press", () => {
  point("pointerdown", 20, 100, { button: 2, pointerType: "mouse" });
  point("pointerup", 20, 100, { button: 2, pointerType: "mouse" });
  settle();
  expect(drawn()).toBe(50);
});

it("puts the keyboard on the divider after a press, its ring hidden until a key, and says a whole per cent", () => {
  tap(33, 1000);
  settle();
  expect(document.activeElement).toBe(range());
  expect(stage().hasAttribute("data-pressed")).toBe(true);
  expect(range().getAttribute("aria-valuetext")).toBe("17% before");
  act(() => {
    range().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(range(), "18");
    range().dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(stage().hasAttribute("data-pressed")).toBe(false);
  expect(drawn()).toBe(18);
});
