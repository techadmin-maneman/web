// The one bar of actions (packages/ui/ActionBar.tsx): its order, where it stands, and in a drawer that it still sends the
// form it is written in, is in view from its first drawing, and brings a refusal above it into view.

import { act, createElement, useEffect, useRef, type ReactNode, type SyntheticEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionBar } from "../../packages/ui/ActionBar.tsx";
import { BarPlace } from "../../packages/ui/bar-place.ts";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { UnderForm } from "../../packages/ui/form-bar.tsx";
import { Refusal } from "../../packages/ui/Refusal.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

let page: HTMLDivElement;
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
});

const draw = (what: ReactNode) => {
  act(() => {
    root.render(what);
  });
};
const button = (words: string, type: "button" | "submit" = "button") => createElement("button", { type }, words);
const bar = () =>
  createElement(ActionBar, {
    second: button("Change"),
    danger: button("Withdraw"),
    cancel: button("Cancel"),
    children: button("Save", "submit"),
  });
const inDrawer = (children: ReactNode, foot?: ReactNode) =>
  createElement(Drawer, { title: "A visit", onClose: () => undefined, foot, children });
const footOf = () => document.querySelector("dialog [data-panel-foot]");
const named = (words: string) => [...document.querySelectorAll("button")].find((each) => each.textContent === words);

describe("the bar", () => {
  it("puts the way out first and the main act last, whatever order they are given in", () => {
    draw(bar());
    expect([...page.querySelectorAll("button")].map((each) => each.textContent)).toEqual([
      "Cancel",
      "Withdraw",
      "Change",
      "Save",
    ]);
  });

  it("stands at the form's end on the console's pages, and at the screen's foot where one says so", () => {
    draw(createElement(BarPlace, { value: UnderForm }, bar()));
    expect(page.querySelector("[data-panel-foot]")).not.toBeNull();
    expect(page.querySelector("[data-page-foot]")).toBeNull();
    draw(createElement(BarPlace, { value: UnderForm }, createElement(BarPlace, { value: null }, bar())));
    expect(page.querySelector("[data-page-foot]")).not.toBeNull();
  });
});

describe("a form's bar in a drawer", () => {
  it("stands in the foot, in place of the drawer's own, and sends its form", () => {
    const sent = vi.fn((event: SyntheticEvent) => {
      event.preventDefault();
    });
    draw(inDrawer(createElement("form", { onSubmit: sent }, createElement("input"), bar()), button("Snooze")));
    expect(footOf()?.contains(named("Save") ?? null)).toBe(true);
    expect(named("Snooze")?.closest("[hidden]")).not.toBeNull();
    act(() => {
      named("Save")?.click();
    });
    expect(sent).toHaveBeenCalledTimes(1);
    draw(inDrawer(null, button("Snooze")));
    expect(named("Snooze")?.closest("[hidden]")).toBeNull();
  });

  it("can be given the keyboard in the drawing that puts it in another's place", () => {
    const Approve = () => {
      const reject = useRef<HTMLButtonElement>(null);
      useEffect(() => {
        // jsdom gives a hidden button the keyboard, which a browser does not.
        if (reject.current?.closest("[hidden]") === null) reject.current.focus();
      }, []);
      const cancel = createElement("button", { ref: reject, type: "button" }, "Reject");
      return createElement("form", null, createElement(ActionBar, { cancel, children: button("Approve") }));
    };
    draw(inDrawer(createElement("form", { key: "why" }, bar())));
    draw(inDrawer(createElement(Approve, { key: "approve" })));
    expect(document.activeElement?.textContent).toBe("Reject");
  });

  it("brings what it was refused for into view, the same words a second time too", () => {
    const seen = vi.fn();
    HTMLElement.prototype.scrollIntoView = seen;
    const refused = (nth: number | null) =>
      inDrawer(
        createElement(
          "form",
          null,
          nth !== null && createElement(Refusal, { key: nth, said: "Not saved. Try again." }),
          createElement(ActionBar, { key: "bar", children: button("Save") }),
        ),
      );
    draw(refused(null));
    expect(seen).not.toHaveBeenCalled();
    draw(refused(1));
    draw(refused(1));
    expect(seen).toHaveBeenCalledTimes(1);
    draw(refused(2));
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("stays in the drawer's own foot where it is written there, with what is above it", () => {
    draw(inDrawer(null, createElement("form", { id: "move" }, bar())));
    expect(document.querySelector("dialog #move")?.contains(named("Save") ?? null)).toBe(true);
    expect(named("Save")?.closest("[hidden]")).toBeNull();
  });
});
