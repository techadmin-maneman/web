// While what a press asked for is on its way, a second press sends nothing, at every kind of button the library has:
// packages/ui/Button.tsx, IconButton.tsx, TextLink.tsx, DocumentLink.tsx and Shutter.tsx; but at HoldButton.tsx, the
// SOS's, which never waits on the one before it. A browser turns Enter and Space on a button into a click that counts
// none, so that is the keyboard's press here.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ICONS } from "../../packages/brand/icons.ts";
import { Button } from "../../packages/ui/Button.tsx";
import { DocumentButton } from "../../packages/ui/DocumentLink.tsx";
import { HoldButton } from "../../packages/ui/HoldButton.tsx";
import { IconButton } from "../../packages/ui/IconButton.tsx";
import { Shutter } from "../../packages/ui/Shutter.tsx";
import { TextButton } from "../../packages/ui/TextLink.tsx";

type Draw = (busy: boolean, act: () => void) => ReactElement;

const PRESSED: Record<string, Draw> = {
  Button: (busy, onClick) => createElement(Button, { variant: "primary", busy, onClick }, "Save"),
  IconButton: (busy, onClick) => createElement(IconButton, { d: ICONS.cross, label: "Close", busy, onClick }),
  TextButton: (busy, onClick) => createElement(TextButton, { busy, onClick }, "Asha Rao"),
  DocumentButton: (busy, onClick) => createElement(DocumentButton, { icon: ICONS.cross, busy, onClick }, "Invoice"),
  Shutter: (saving, onTake) => createElement(Shutter, { label: "Take photo", saving, onTake }),
};

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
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
});

/** The button as drawn, busy or not, and what its presses have asked for. */
function drawn(draw: Draw, busy: boolean) {
  const asked = vi.fn();
  act(() => {
    root.render(draw(busy, asked));
  });
  const button = page.querySelector("button");
  if (button === null) throw new Error("no button");
  // jsdom has no pointer capture.
  button.setPointerCapture = () => undefined;
  const send = (event: Event) => {
    act(() => {
      button.dispatchEvent(event);
    });
  };
  return { asked, button, send };
}

const click = (detail: number) => new MouseEvent("click", { bubbles: true, cancelable: true, detail });

describe.each(Object.entries(PRESSED))("%s", (_name, draw) => {
  it("acts on a finger's press and on the keyboard's", () => {
    const { asked, send } = drawn(draw, false);
    send(click(1));
    send(click(0));
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("sends nothing while it is busy, says so at once, and keeps the keyboard", () => {
    const { asked, button, send } = drawn(draw, true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    button.focus();
    send(click(1));
    send(click(0));
    expect(asked).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
  });
});

describe.each([
  ["Button", (onClick: () => void) => createElement(Button, { variant: "secondary", settling: true, onClick }, "Save")],
  [
    "IconButton",
    (onClick: () => void) => createElement(IconButton, { d: ICONS.cross, label: "Close", settling: true, onClick }),
  ],
])("%s waiting for one beside it", (_name, draw) => {
  it("sends nothing, is said unavailable, and keeps the keyboard and its look", () => {
    const { asked, button, send } = drawn((_busy, onClick) => draw(onClick), false);
    button.focus();
    send(click(1));
    send(click(0));
    expect(asked).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-busy")).toBeNull();
    // What the stylesheets leave its colours to (packages/ui/button.module.css, icon-button.module.css).
    expect(button.dataset.settling).toBe("true");
  });
});

describe("HoldButton", () => {
  it.each([
    ["a finger", () => new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 })],
    ["the keyboard", () => new KeyboardEvent("keydown", { bubbles: true, key: "Enter" })],
  ])("held again by %s while it is busy sends it again", (_by, press) => {
    const { asked, button, send } = drawn(
      (busy, onHeld) => createElement(HoldButton, { busy, onHeld, children: "SOS" }),
      true,
    );
    send(press());
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(asked).toHaveBeenCalledTimes(1);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });
});
