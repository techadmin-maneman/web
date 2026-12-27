// A question (packages/ui/ConfirmSheet.tsx) answers no press begun before it opened or within half a second after, by a
// finger, a mouse or a key held (useRead.ts): what asked and an answer may stand in one place, so a second tap on the
// one is a tap on the other. Every way a question is asked is here; that no screen asks one another way is
// test/node/architecture/one-question.test.ts. A finger's two taps on the screens themselves: e2e/tap-twice.ts.

import { act, createElement, Fragment, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AskFirst } from "../../apps/ops/src/lib/AskFirst.tsx";
import { CheckPanel } from "../../packages/ui/CheckPanel.tsx";
import { ConfirmSheet } from "../../packages/ui/ConfirmSheet.tsx";
import { DeleteAction } from "../../packages/ui/DeleteAction.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { deleting, review } from "../../packages/ui/words.ts";
import { refuseSecondTaps } from "../../packages/ui/second-tap.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { layOut, says, wait as later, startAfresh } from "./spots.ts";

openDialogsAsJsdomCan();

const YES = "Send the link";
let page: HTMLElement;
let root: Root;
let sent: number;

const send = () => {
  sent += 1;
  return new Promise<never>(() => undefined);
};

/** What asks, gone from the page once it has: as a step's foot gives way to its question. */
function Asks({ question }: { readonly question: (close: () => void) => ReactNode }) {
  const [asking, setAsking] = useState(false);
  const button = createElement("button", { type: "button", onClick: () => { setAsking(true); } }, "Ask"); // prettier-ignore
  return asking
    ? question(() => {
        setAsking(false);
      })
    : button;
}
const confirm = () =>
  createElement(Asks, {
    question: (onNo) => createElement(ConfirmSheet, { yes: YES, onYes: send, onNo }),
  });
const remove = () =>
  createElement(DeleteAction, { name: "Bandra", send, refusal: () => "", onDeleted: () => undefined });
const check = () =>
  createElement(Asks, {
    question: (onBack) => createElement(CheckPanel, { busy: false, onSend: () => void send(), onBack }),
  });
const askFirst = () =>
  createElement(Asks, {
    question: (onClose) =>
      createElement(AskFirst, {
        title: "Send it?",
        act: YES,
        busy: false,
        refusal: null,
        onAct: () => void send(),
        onClose,
        children: "One line",
      }),
  });
const inConsole = (children: ReactNode) => createElement(QuestionPlace, { value: QuestionDrawer }, children);
const inDrawer = (children: ReactNode) =>
  inConsole(createElement(Drawer, { title: "Rohan", onClose: () => undefined, children }));

const PLACES: readonly (readonly [string, () => ReactNode, string, string])[] = [
  ["in a sheet", () => confirm(), "Ask", YES],
  ["in a drawer of its own", () => inConsole(confirm()), "Ask", YES],
  ["at an open drawer's foot", () => inDrawer(confirm()), "Ask", YES],
  ["of a deletion, in a sheet", remove, deleting.label("Bandra"), deleting.confirm],
  ["of a deletion, in a drawer", () => inDrawer(remove()), deleting.label("Bandra"), deleting.confirm],
  ["before an act of the console's own", askFirst, "Ask", YES],
  ["with a check of a change", () => inConsole(check()), "Ask", review.send],
];

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name && each.closest("[hidden]") === null,
  );
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
/** A finger's tap, or a mouse's click, on whatever is named so now. */
const tap = (name: string) => {
  const at = button(name);
  if (at === undefined) throw new Error(`No button "${name}"`);
  act(() => {
    at.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  act(() => {
    window.dispatchEvent(new PointerEvent("pointerup"));
    at.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  });
};
/** Enter as the browser gives it to what has the keyboard: a press for each time it repeats. */
const enter = (repeat: boolean) => {
  const at = document.activeElement;
  act(() => {
    const key = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, repeat });
    at?.dispatchEvent(key);
    if (at instanceof HTMLButtonElement) at.click();
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  sent = 0;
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

describe.each(PLACES)("a question %s", (_place, asks, opener, yes) => {
  const open = () => {
    act(() => {
      root.render(asks());
    });
  };

  it.each([60, 150, 300, 450])("sends nothing by a second tap %i ms after the one that asked", (ms) => {
    open();
    tap(opener);
    wait(ms);
    tap(yes);
    expect(sent).toBe(0);
    expect(button(yes)).toBeDefined();
    wait(500);
    tap(yes);
    expect(sent).toBe(1);
  });

  it("stands, and sends nothing, through Enter held from what asked", () => {
    open();
    button(opener)?.focus();
    enter(false);
    for (let held = 0; held < 3000; held += 50) {
      wait(50);
      enter(true);
    }
    expect(sent).toBe(0);
    expect(button(yes)).toBeDefined();
  });

  it("is marked while it takes no press, so none is drawn pressed", () => {
    open();
    tap(opener);
    const dialog = button(yes)?.closest("dialog");
    expect(dialog?.hasAttribute("data-unread")).toBe(true);
    wait(500);
    expect(dialog?.hasAttribute("data-unread")).toBe(false);
  });
});

// The console's own, a form's foot as much as a question's, does not take the keyboard to its Cancel.
describe.each(PLACES.filter(([, asks]) => asks !== askFirst))("a question %s", (_place, asks, opener, yes) => {
  it("has the keyboard on No, which Enter gives once it can be read", () => {
    act(() => {
      root.render(asks());
    });
    tap(opener);
    wait(500);
    enter(false);
    expect([sent, button(yes)]).toEqual([0, undefined]);
  });
});

describe("two questions asked at once in one drawer", () => {
  it("are marked until the one that stands takes a press, though the other goes sooner", () => {
    function Two() {
      const [isFirst, setIsFirst] = useState(true);
      const one = (yes: string, onNo: () => void) => createElement(ConfirmSheet, { key: yes, yes, onYes: send, onNo });
      return createElement(Fragment, null, [
        one(YES, () => undefined),
        isFirst &&
          one("Remove", () => {
            window.setTimeout(() => {
              setIsFirst(false);
            }, 100);
          }),
      ]);
    }
    act(() => {
      root.render(inDrawer(createElement(Two)));
    });
    const dialog = document.querySelector("dialog");
    wait(300);
    expect(dialog?.hasAttribute("data-unread")).toBe(true);
    wait(200);
    expect(dialog?.hasAttribute("data-unread")).toBe(false);
    expect(button(YES)).toBeDefined();
  });
});

describe("a box in a question", () => {
  it("is ticked by a press on its label, which clicks both", () => {
    const tick = createElement("label", null, createElement("input", { type: "checkbox" }), "Confirmed");
    act(() => {
      root.render(createElement(ConfirmSheet, { yes: YES, onYes: send, onNo: () => undefined, children: tick }));
    });
    const label = document.querySelector("label");
    const box = document.querySelector("input");
    const press = () => {
      act(() => {
        label?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        label?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
      });
    };
    press();
    expect(box?.checked).toBe(false);
    wait(500);
    press();
    expect(box?.checked).toBe(true);
  });
});

// Last, as what refuses a second tap is started once for a page and heard from then on.
describe("the foot a question gives back, whose act stands where the answers stood", () => {
  beforeAll(refuseSecondTaps);
  let booked: number;
  let answers: () => void;
  /** A drawer that books, with a booking in its way to let go, asked first. */
  const drawn = async () => {
    booked = 0;
    const answered = new Promise<void>((resolve) => {
      answers = resolve;
    });
    const question = (close: () => void) =>
      createElement(ConfirmSheet, { yes: YES, onNo: close, onYes: () => answered.then(close) });
    const book = createElement("button", { type: "button", onClick: () => { booked += 1; } }, "Book"); // prettier-ignore
    act(() => {
      root.render(
        inConsole(
          createElement(Drawer, {
            title: "Rohan",
            foot: book,
            onClose: () => undefined,
            children: createElement(Asks, { question }),
          }),
        ),
      );
    });
    await press("Ask");
    await later(517);
  };
  const lets = async () => {
    await act(async () => {
      answers();
      await Promise.resolve();
    });
    await later(17);
  };
  const no = () => {
    const at = button(YES)?.parentElement?.querySelector("button");
    if (at === null || at === undefined) throw new Error("No way out");
    return at.textContent;
  };
  const named = (name: string) => {
    const at = button(name);
    if (at === undefined) throw new Error(`No button "${name}"`);
    return at;
  };
  const put = (name: string) =>
    says(named(name), new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
  const lift = (name: string) =>
    says(named(name), new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  const press = async (name: string) => {
    await put(name);
    await lift(name);
  };

  beforeEach(async () => {
    // The step back that closing the last test's panel took comes in its own time, and Back is a question's No.
    vi.useRealTimers();
    await new Promise((done) => {
      setTimeout(done, 20);
    });
    vi.useFakeTimers();
    // One button on another, as on a phone: the foot's last that is drawn.
    layOut(() => {
      const seen = [...document.querySelectorAll("[data-panel-foot] button")].filter(
        (each) => each.closest("[hidden]") === null,
      );
      return seen.at(-1) ?? document.body;
    });
  });
  afterEach(async () => {
    await startAfresh();
    vi.restoreAllMocks();
  });

  it.each([60, 150, 300, 450])("takes no second tap on No, %i ms after it", async (ms) => {
    await drawn();
    await press(no());
    expect(button(YES)).toBeUndefined();
    await later(ms);
    await press("Book");
    expect(booked).toBe(0);
    await later(500);
    await press("Book");
    expect(booked).toBe(1);
  });

  it.each([60, 150, 300, 450])("takes no second tap on the act, %i ms after it is done", async (ms) => {
    await drawn();
    await press(YES);
    await later(200);
    await lets();
    expect(button(YES)).toBeUndefined();
    await later(ms);
    await press("Book");
    expect(booked).toBe(0);
    await later(500);
    await press("Book");
    expect(booked).toBe(1);
  });

  it("takes no finger down on the act as it is done, however long after it is lifted", async () => {
    await drawn();
    await press(YES);
    await put(YES);
    await lets();
    await later(900);
    await lift("Book");
    expect(booked).toBe(0);
    await press("Book");
    expect(booked).toBe(1);
  });

  it("takes a screen reader's press at once", async () => {
    await drawn();
    await press(no());
    act(() => button("Book")?.click());
    expect(booked).toBe(1);
  });
});
