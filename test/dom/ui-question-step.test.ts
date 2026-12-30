// The one question as a step of the console's open drawer (packages/ui/ConfirmSheet.tsx's `step`, QuestionDrawer.tsx): in
// place of what the drawer shows, on No, with Back, and one within another. Every other place is in ui-question.test.ts.

import { act, createElement, Fragment, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfirmSheet, type QuestionProps } from "../../packages/ui/ConfirmSheet.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

const YES = "Refund Rs. 2,000";

let page: HTMLElement;
let root: Root;
let said: string[];

const draw = (children: ReactNode) => {
  act(() => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, children));
  });
};
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name && each.closest("[hidden]") === null,
  );
const press = (name: string) => {
  const found = button(name);
  if (found === undefined) throw new Error(`No button "${name}"`);
  act(() => {
    found.click();
  });
};
const dialogs = () => [...document.querySelectorAll("dialog[open]")];
const isFocused = (name: string) => document.activeElement === button(name);
/** Escape, as the browser asks a dialog to close. */
const escape = () => {
  act(() => {
    dialogs()[0]?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
};
const frame = () =>
  act(async () => {
    await new Promise((done) => requestAnimationFrame(done));
  });
const no = () => {
  said.push("no");
};
const question = (props: Partial<QuestionProps> = {}) =>
  createElement(ConfirmSheet, { yes: YES, onNo: no, onYes: () => undefined, ...props });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  said = [];
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(async () => {
  act(() => {
    root.unmount();
  });
  await historySettled();
  page.remove();
});

/** A step that asks, over the drawer's own part, and one within it that asks again. */
function Twice({ from }: { readonly from: "record" | "step" }) {
  const [at, setAt] = useState<"record" | "step" | "again">(from);
  const again =
    at === "again" &&
    question({
      yes: "Refund anyway",
      step: true,
      onNo: () => {
        said.push("no again");
        setAt("step");
      },
    });
  return createElement(
    Drawer,
    {
      title: "Rohan",
      children: null,
      onClose: () => {
        said.push("closed");
      },
      foot: createElement("button", { type: "button" }, "Save"),
    },
    createElement(
      "button",
      {
        type: "button",
        onClick: () => {
          setAt("step");
        },
      },
      "Ask",
    ),
    at !== "record" &&
      question({
        step: true,
        onNo: () => {
          said.push("no");
          setAt("record");
        },
        children: createElement(
          Fragment,
          null,
          createElement("input", { type: "checkbox" }),
          createElement(
            "button",
            {
              type: "button",
              onClick: () => {
                setAt("again");
              },
            },
            "Go on",
          ),
          again,
        ),
      }),
  );
}

describe("a question that is a step of the open drawer", () => {
  const inView = () => document.querySelector("dialog [data-drawer-part]:not([hidden])");
  const titleInView = () => inView()?.querySelector("h2")?.textContent;

  it("stands in place of what the drawer shows, on No, and Back gives the keyboard to what asked", async () => {
    draw(createElement(Twice, { from: "record" }));
    button("Ask")?.focus();
    press("Ask");
    expect(dialogs()).toHaveLength(1);
    expect(titleInView()).toBe(`${YES}?`);
    expect(document.querySelector("[data-question]")).toBeNull();
    expect(button("Save")).toBeUndefined();
    expect(isFocused(DISMISS.cancel)).toBe(true);
    press(DISMISS.back);
    expect(said).toEqual(["no"]);
    await frame();
    expect(titleInView()).toBe("Rohan");
    expect(isFocused("Ask")).toBe(true);
  });

  it("has the keyboard on No in a drawer that opens on it", () => {
    draw(createElement(Twice, { from: "step" }));
    expect(titleInView()).toBe(`${YES}?`);
    expect(isFocused(DISMISS.cancel)).toBe(true);
  });

  it("is closed with its drawer by the cross and by Escape", () => {
    for (const leave of [
      () => {
        press(CLOSE);
      },
      escape,
    ]) {
      said = [];
      draw(null);
      draw(createElement(Twice, { from: "step" }));
      leave();
      expect(said).toEqual(["no", "closed"]);
    }
  });

  it("keeps what was filled in it beneath the next, whose Back returns to it", async () => {
    draw(createElement(Twice, { from: "step" }));
    const box = document.querySelector<HTMLInputElement>("dialog input");
    act(() => {
      box?.click();
    });
    button("Go on")?.focus();
    press("Go on");
    expect(titleInView()).toBe("Refund anyway?");
    expect(isFocused(DISMISS.cancel)).toBe(true);
    press(DISMISS.cancel);
    await frame();
    expect(said).toEqual(["no again"]);
    expect(titleInView()).toBe(`${YES}?`);
    expect(box?.checked).toBe(true);
    expect(isFocused("Go on")).toBe(true);
  });

  it("has no way out while its act is on its way", () => {
    draw(createElement(Drawer, { title: "Rohan", children: null, onClose: no }, question({ step: true, busy: true })));
    escape();
    expect(button(CLOSE)).toBeUndefined();
    press(DISMISS.cancel);
    expect(said).toEqual([]);
  });
});
