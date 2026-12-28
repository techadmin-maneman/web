// The messages a screen says (packages/ui/say.ts), drawn on the page as each app draws them, so that a test of one
// screen can read what it said.

import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach } from "vitest";
import { Messages } from "../../packages/ui/Messages.tsx";
import { forgetSaid } from "../../packages/ui/say.ts";

/** `undoes` where the test presses an Undo, as the app gives it. */
export function drawMessages(undoes?: ComponentProps<typeof Messages>["undoes"]): void {
  let place: HTMLElement;
  let root: Root;
  beforeEach(() => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    place = document.createElement("div");
    document.body.append(place);
    root = createRoot(place);
    act(() => {
      root.render(createElement(Messages, undoes && { undoes }));
    });
  });
  afterEach(() => {
    act(() => {
      root.unmount();
      forgetSaid();
    });
    place.remove();
  });
}
