// A button that opens a drawer (packages/ui/DrawerButton.tsx): it says it opens a dialog, Cancel in the drawer closes it
// (packages/ui/CancelButton.tsx), and the keyboard goes back to the button however the drawer is left.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CancelButton } from "../../packages/ui/CancelButton.tsx";
import { DrawerButton } from "../../packages/ui/DrawerButton.tsx";
import { ActionBar } from "../../packages/ui/ActionBar.tsx";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  openDialogsAsJsdomCan();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(
      createElement(DrawerButton, {
        label: "Add a supplier",
        children: () => createElement(ActionBar, { cancel: createElement(CancelButton), children: null }),
      }),
    );
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
});

const opener = (): HTMLButtonElement => {
  const button = page.querySelector("button");
  if (button === null) throw new Error("no button");
  return button;
};
const drawer = () => document.querySelector("dialog");

/** Pressed as a person presses it: the keyboard goes to it first. */
function press(button: HTMLButtonElement | null | undefined) {
  act(() => {
    button?.focus();
    button?.click();
  });
}

/** The drawer's own movement and the frame after it, over. */
function settle() {
  act(() => {
    vi.advanceTimersByTime(1000);
  });
}

describe("a button that opens a drawer", () => {
  it("says so, and never that it is expanded", () => {
    expect(opener().getAttribute("aria-haspopup")).toBe("dialog");
    expect(opener().hasAttribute("aria-expanded")).toBe(false);
    expect(drawer()).toBeNull();
  });

  it.each([
    ["Cancel", DISMISS.cancel],
    ["its cross", CLOSE],
  ])("has the keyboard back once %s closes the drawer", (_by, words) => {
    press(opener());
    expect(drawer()).not.toBeNull();
    const out = [...(drawer()?.querySelectorAll("button") ?? [])].find(
      (each) => each.textContent.trim() === words || each.getAttribute("aria-label") === words,
    );
    expect(out, words).toBeDefined();
    press(out);
    settle();
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(opener());
  });
});
