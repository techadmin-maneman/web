// A sheet's or a drawer's body that scrolls (packages/ui/useScrollStop.ts): one of words alone is a stop for the
// keyboard, which could not move it otherwise.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { Sheet } from "../../packages/ui/Sheet.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
});

const nothing = () => undefined;
const panels = {
  sheet: (children: ReactNode) =>
    createElement(Sheet, { title: "What changed", closeLabel: "Close", onClose: nothing, foot: "Foot", children }),
  drawer: (children: ReactNode) => createElement(Drawer, { title: "What changed", onClose: nothing, children }),
};

describe.each(Object.entries(panels))("the body of a %s", (_, panel) => {
  /** Its words `tall` px high in a body of 300. */
  const draw = async (tall: number, children: ReactNode) => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(tall);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(300);
    await act(async () => {
      root.render(panel(children));
      await Promise.resolve();
    });
  };
  const stop = () => document.querySelector('dialog [role="group"][tabindex="0"]');

  it("is a stop by the panel's name where it scrolls and holds words alone", async () => {
    await draw(900, "Words alone");
    const named = stop()?.getAttribute("aria-labelledby") ?? "";
    expect(document.getElementById(named)?.textContent).toBe("What changed");
  });

  it("is none where it fits", async () => {
    await draw(300, "Words alone");
    expect(stop()).toBeNull();
  });

  it("is none once it holds a control, and one again as that goes", async () => {
    await draw(900, createElement("p", null, createElement("button", { type: "button" }, "Undo")));
    expect(stop()).toBeNull();
    await draw(900, createElement("p", null, "Undone"));
    expect(stop()).not.toBeNull();
  });
});
