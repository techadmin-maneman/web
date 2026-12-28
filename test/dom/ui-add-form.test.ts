// A form that adds (packages/ui/AddForm.tsx) in a drawer: its buttons are at the foot, and every way out asks before what
// is typed is lost (packages/ui/leave-first.tsx), once, and only where something is.

import { MEDIA } from "@maneman/brand/breakpoints";
import { act, createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddForm } from "../../packages/ui/AddForm.tsx";
import { ConfirmSheet } from "../../packages/ui/ConfirmSheet.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { DrawerStep } from "../../packages/ui/DrawerStep.tsx";
import { undoBegun, writeSent } from "../../packages/ui/hold-open.ts";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { afterSheets, atSheetEntry } from "../../packages/ui/sheetHistory.ts";
import { go } from "../../packages/ui/router.tsx";
import { CLOSE, DISMISS, LEAVING } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { twoFrames } from "./render-hook.ts";

openDialogsAsJsdomCan();

const ADD = "Add alert";
const closed = vi.fn();
const cancelled = vi.fn();
let answers: { ok: true; body: null } | { ok: false; code: string };

type Asks = Parameters<typeof AddForm>[0]["asks"];

/** A drawer holding a form that adds: in the drawer itself or a step of it, gone or kept once it has added, or moved on from. */
function Adding(props: { asks?: Asks; inStep?: boolean; stays?: boolean; opens?: string }) {
  const { asks, inStep = false, stays = false, opens } = props;
  const [isOpen, setIsOpen] = useState(true);
  const [isAdding, setIsAdding] = useState(true);
  if (!isOpen) return null;
  const close = () => {
    closed();
    setIsOpen(false);
  };
  const back = () => {
    cancelled();
    setIsAdding(false);
  };
  const form = createElement(AddForm<null>, {
    title: "An alert",
    words: { add: ADD },
    errors: {},
    boxes: [],
    ...(asks === undefined ? {} : { asks }),
    send: () => Promise.resolve(answers),
    onAdded: () => {
      if (opens !== undefined) go(opens);
      else if (!stays) close();
    },
    onCancel: inStep ? back : close,
    children: createElement("input", { "aria-label": "Name" }),
  });
  const inside = inStep ? createElement(DrawerStep, { title: "Alert", onBack: back, children: form }) : form;
  const foot = createElement("button", { type: "button" }, "Remove");
  return createElement(Drawer, { title: "Arif K.", onClose: close, foot, children: isAdding && inside });
}

let page: HTMLElement;
let root: Root;
const draw = (what: ReactNode) => {
  act(() => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, what));
  });
};
const settle = () =>
  act(async () => {
    await Promise.resolve();
    await new Promise<void>((done) => {
      afterSheets(done);
    });
  });
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  answers = { ok: true, body: null };
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  await settle();
  page.remove();
  vi.unstubAllGlobals();
});

const seen = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name && each.closest("[hidden]") === null,
  );
const press = (name: string) => {
  const at = seen(name);
  if (at === undefined) throw new Error(`no ${name}`);
  act(() => {
    at.click();
  });
};
const box = () => {
  const at = document.querySelector<HTMLInputElement>('input[aria-label="Name"]');
  if (at === null) throw new Error("no box");
  return at;
};
const type = () => {
  act(() => {
    box().focus();
    box().value = "Nickel";
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const send = () =>
  act(async () => {
    seen(ADD)?.click();
    await Promise.resolve();
    await Promise.resolve();
  });
const asked = () => document.querySelector("[data-question] h3")?.textContent ?? null;
const escape = () => {
  act(() => {
    document.querySelector("dialog")?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
};
const pageBack = () =>
  act(async () => {
    const stepped = new Promise((heard) => {
      window.addEventListener("popstate", heard, { once: true });
    });
    window.history.back();
    await stepped;
  });
const asPhone = () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === MEDIA.phone,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
};

describe("a form that adds, in a drawer", () => {
  it("has its buttons at the foot, in the place of the drawer's own, and sends from there", async () => {
    draw(createElement(Adding));
    expect(seen(ADD)?.closest("form")).toBeNull();
    expect(seen(ADD)?.closest("[data-panel-foot]")).not.toBeNull();
    expect([seen(DISMISS.cancel) !== undefined, seen("Remove")]).toEqual([true, undefined]);
    await send();
    expect(closed).toHaveBeenCalledOnce();
  });

  it("sends nothing while an Undo is out, and waits for no other write", async () => {
    draw(createElement(Adding));
    let end: () => void = () => undefined;
    let answered: () => void = () => undefined;
    act(() => {
      answered = writeSent();
      end = undoBegun();
    });
    await send();
    expect(closed).not.toHaveBeenCalled();
    act(() => {
      end();
    });
    await send();
    expect(closed).toHaveBeenCalledOnce();
    act(answered);
  });

  it("gives the foot back as it goes", () => {
    draw(createElement(Adding, { inStep: true }));
    press(DISMISS.cancel);
    expect([cancelled.mock.calls.length, seen("Remove") !== undefined, seen(ADD)]).toEqual([1, true, undefined]);
  });

  it.each([
    [DISMISS.cancel, () => { press(DISMISS.cancel); }], // prettier-ignore
    ["the cross", () => { press(CLOSE); }], // prettier-ignore
    ["Escape", escape],
  ])("goes at once by %s with nothing typed, and asks once with something", (_name, leave) => {
    draw(createElement(Adding));
    leave();
    expect([asked(), closed.mock.calls.length]).toEqual([null, 1]);

    draw(null);
    draw(createElement(Adding));
    type();
    leave();
    expect([asked(), closed.mock.calls.length]).toEqual([LEAVING.asks.adding, 1]);
    // The form's own buttons are not beside the answers.
    expect([seen(ADD), seen(DISMISS.cancel)]).toEqual([undefined, undefined]);
    press(LEAVING.yes);
    expect([asked(), closed.mock.calls.length]).toEqual([null, 2]);
  });

  it("keeps what is typed, and puts the keyboard back in its box, on Keep editing", async () => {
    draw(createElement(Adding));
    type();
    press(DISMISS.cancel);
    press(LEAVING.no);
    await twoFrames();
    expect([asked(), box().value, document.activeElement, closed.mock.calls.length]).toEqual([
      null,
      "Nickel",
      box(),
      0,
    ]);
    expect(seen(ADD)).toBeDefined();
    press(CLOSE);
    expect(asked()).toBe(LEAVING.asks.adding);
  });

  it("asks before a step it stands in goes back, and then goes back alone", () => {
    draw(createElement(Adding, { inStep: true }));
    type();
    press(DISMISS.back);
    expect([asked(), cancelled.mock.calls.length]).toEqual([LEAVING.asks.adding, 0]);
    press(LEAVING.yes);
    expect([cancelled.mock.calls.length, closed.mock.calls.length]).toEqual([1, 0]);
  });

  it("asks once of a step's cross, and then the drawer goes with the step", () => {
    draw(createElement(Adding, { inStep: true }));
    type();
    press(CLOSE);
    press(LEAVING.yes);
    expect([asked(), cancelled.mock.calls.length, closed.mock.calls.length]).toEqual([null, 1, 1]);
  });

  it("asks of a phone's Back, which goes one step", async () => {
    asPhone();
    draw(createElement(Adding, { inStep: true }));
    type();
    await pageBack();
    expect([asked(), cancelled.mock.calls.length]).toEqual([LEAVING.asks.adding, 0]);
    await pageBack();
    expect([asked(), cancelled.mock.calls.length]).toEqual([null, 0]);
    await pageBack();
    press(LEAVING.yes);
    await settle();
    expect([cancelled.mock.calls.length, closed.mock.calls.length]).toEqual([1, 0]);
  });

  it("asks of a desk's Back, which then leaves the page", async () => {
    window.history.pushState(null, "", "/alerts");
    draw(createElement(Adding));
    type();
    await pageBack();
    expect([asked(), closed.mock.calls.length, window.location.pathname]).toEqual([LEAVING.asks.adding, 0, "/alerts"]);
    const left = new Promise((heard) => {
      window.addEventListener("popstate", () => { if (window.location.pathname !== "/alerts") heard(null); }); // prettier-ignore
    });
    press(LEAVING.yes);
    expect(closed).toHaveBeenCalledOnce();
    await act(() => left);
    expect(window.location.pathname).not.toBe("/alerts");
  });

  it("asks nothing once it has added, and leaves no entry in the history", async () => {
    draw(createElement(Adding, { stays: true }));
    type();
    expect(atSheetEntry()).toBe(true);
    await send();
    await settle();
    expect(atSheetEntry()).toBe(false);
    press(CLOSE);
    expect([asked(), closed.mock.calls.length]).toEqual([null, 1]);
  });

  it("still asks where it was refused, and leaves no entry behind when its drawer is taken away", async () => {
    answers = { ok: false, code: "refused" };
    draw(createElement(Adding));
    type();
    await send();
    press(CLOSE);
    expect(asked()).toBe(LEAVING.asks.adding);
    draw(null);
    await settle();
    expect(atSheetEntry()).toBe(false);
  });

  it("says that what was sent with no answer may not be saved, until something is added", async () => {
    draw(createElement(Adding, { stays: true }));
    const words = () => document.querySelector("[data-question]")?.textContent ?? "";
    const askedOfClosing = () => {
      press(CLOSE);
      const says = [asked(), words().includes(LEAVING.unsure)];
      press(LEAVING.no);
      return says;
    };
    type();
    expect(askedOfClosing()).toEqual([LEAVING.asks.adding, false]);
    answers = { ok: false, code: "unconfirmed" };
    await send();
    expect(askedOfClosing()).toEqual([LEAVING.asks.adding, true]);
    answers = { ok: false, code: "refused" };
    await send();
    expect(askedOfClosing()).toEqual([LEAVING.asks.adding, true]);
    answers = { ok: true, body: null };
    await send();
    type();
    expect(askedOfClosing()).toEqual([LEAVING.asks.adding, false]);
  });

  it("moves on to what it added on a phone, one Back from the page it was over", async () => {
    asPhone();
    window.history.pushState(null, "", "/alerts");
    draw(createElement(Adding, { opens: "/alerts/1" }));
    await settle();
    type();
    await send();
    await settle();
    expect(window.location.pathname).toBe("/alerts/1");
    draw(null);
    await settle();
    await pageBack();
    expect([window.location.pathname, atSheetEntry()]).toEqual(["/alerts", false]);
  });

  it("says a change is not saved, and asks nothing where its drawer does", () => {
    draw(createElement(Adding, { asks: "changing" }));
    type();
    press(CLOSE);
    expect(asked()).toBe(LEAVING.asks.changing);
    draw(null);
    draw(createElement(Adding, { asks: false }));
    type();
    press(CLOSE);
    expect([asked(), closed.mock.calls.length]).toEqual([null, 1]);
  });
});

it("shows a question of the drawer's own as a step's cross closes both, with the keyboard in it", async () => {
  function Record() {
    const [isIn, setIsIn] = useState(false);
    const [isLeaving, setIsLeaving] = useState(false);
    const turn = (to: boolean) => () => {
      setIsIn(to);
    };
    const children = [
      createElement("button", { key: "open", type: "button", onClick: turn(true) }, "Open"),
      isIn && createElement(DrawerStep, { key: "step", title: "Alert", onBack: turn(false), children: "Within" }),
      isLeaving && createElement(ConfirmSheet, { key: "ask", yes: "Leave it", onYes: closed, onNo: cancelled }),
    ];
    const onClose = () => {
      setIsLeaving(true);
    };
    return createElement(Drawer, { title: "Arif K.", onClose, children });
  }
  draw(createElement(Record));
  press("Open");
  press(CLOSE);
  await twoFrames();
  expect([asked(), cancelled.mock.calls.length]).toEqual(["Leave it?", 0]);
  expect(document.activeElement).toBe(seen(DISMISS.cancel));
});
