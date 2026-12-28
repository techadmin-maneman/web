// When an icon's name shows (packages/ui/ActionTips.tsx): after a rest of 350 ms, at once on the icon beside one whose
// name has only just gone, at once for the keyboard, with its keys where it has any. In a browser, with where it stands:
// e2e/ops/action-tips.e2e.ts.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ICONS } from "../../packages/brand/icons.ts";
import { ActionTips } from "../../packages/ui/ActionTips.tsx";
import { IconButton } from "../../packages/ui/IconButton.tsx";

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  // jsdom has no popover: shown is an attribute here, which the label asks of itself as `:popover-open`.
  Reflect.set(HTMLElement.prototype, "showPopover", function (this: HTMLElement) {
    this.dataset.shown = "";
  });
  Reflect.set(HTMLElement.prototype, "hidePopover", function (this: HTMLElement) {
    delete this.dataset.shown;
  });
  const matches = Object.getOwnPropertyDescriptor(Element.prototype, "matches")?.value as Element["matches"];
  vi.spyOn(HTMLElement.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
    return matches.call(this, selector.replace(":popover-open", "[data-shown]"));
  });
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(
      createElement(
        Fragment,
        null,
        createElement(IconButton, { d: ICONS.plus, label: "Add" }),
        createElement(IconButton, { d: ICONS.cross, label: "Close", "aria-keyshortcuts": "Escape" }),
        createElement(ActionTips),
      ),
    );
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  Reflect.deleteProperty(HTMLElement.prototype, "hidePopover");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const icon = (at: 0 | 1): HTMLButtonElement => {
  const button = page.querySelectorAll("button")[at];
  if (button === undefined) throw new Error("no icon");
  return button;
};
const shown = () => page.querySelector("[data-shown]")?.textContent ?? null;
const wait = (ms: number) => {
  vi.advanceTimersByTime(ms);
};
/** The pointer comes to rest on something, off whatever it was on. */
const over = (element: Element) =>
  element.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));

describe("an icon's name", () => {
  it("shows once the pointer has rested on it for 350 ms", () => {
    over(icon(0));
    wait(349);
    expect(shown()).toBeNull();
    wait(1);
    expect(shown()).toBe("Add");
  });

  it("shows at once on the next, within half a second of leaving the last", () => {
    over(icon(0));
    wait(350);
    over(page);
    expect(shown()).toBeNull();
    wait(499);
    over(icon(1));
    wait(0);
    expect(shown()).toBe("Close  Escape");
  });

  it("waits again once half a second has gone by", () => {
    over(icon(0));
    wait(350);
    over(page);
    wait(500);
    over(icon(1));
    wait(349);
    expect(shown()).toBeNull();
    wait(1);
    expect(shown()).toBe("Close  Escape");
  });

  it("shows at once as the keyboard comes to it", () => {
    act(() => {
      icon(1).focus();
    });
    expect(shown()).toBe("Close  Escape");
  });
});
