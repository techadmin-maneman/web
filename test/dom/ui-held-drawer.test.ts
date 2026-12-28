// What keeps a drawer open (packages/ui/Drawer.tsx, Dialog.tsx, hold-open.ts): a write of the app's, however its form
// sends it, and anything else in it on its way, until the last has been answered; where the focus goes after; and whose
// Escape it is, with another dialog or a file box in it.

import { act, createElement, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stockLabels } from "../../apps/ops/src/content/stock-labels.ts";
import { ItemLine } from "../../apps/ops/src/lib/ItemLine.tsx";
import { PieceList } from "../../apps/ops/src/stock/PieceScans.tsx";
import { BackButton, CancelButton } from "../../packages/ui/CancelButton.tsx";
import { DateRangeField } from "../../packages/ui/DateRange.tsx";
import { DATES } from "../../packages/ui/date-words.ts";
import { Dialog } from "../../packages/ui/Dialog.tsx";
import { Drawer, type DrawerProps } from "../../packages/ui/Drawer.tsx";
import { DrawerFoot } from "../../packages/ui/drawer-inside.tsx";
import { Popover } from "../../packages/ui/Popover.tsx";
import { SearchMenu } from "../../packages/ui/SearchMenu.tsx";
import { writeSent } from "../../packages/ui/hold-open.ts";
import { TimePicker } from "../../packages/ui/TimePicker.tsx";
import { CLOSE } from "../../packages/ui/words.ts";
import { useOneAtATime } from "../../packages/ui/useOneAtATime.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { twoFrames } from "./render-hook.ts";

let page: HTMLElement;
let root: Root;
let dismissed: string[];
let answers: Map<string, () => void>;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom draws a <dialog> but cannot open one as a modal.
  Reflect.set(HTMLDialogElement.prototype, "showModal", function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  Reflect.set(HTMLDialogElement.prototype, "close", function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  dismissed = [];
  answers = new Map();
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

/** Something in a drawer that sends, and is answered by `answer`. */
function Sender({ name }: { readonly name: string }) {
  const [, once] = useOneAtATime();
  return createElement(
    "button",
    {
      onClick: () => {
        void once(
          () =>
            new Promise<void>((resolve) => {
              answers.set(name, resolve);
            }),
        );
      },
    },
    name,
  );
}

const drawer = (id: string, children: ReactNode, rest: Partial<DrawerProps> = {}) =>
  createElement(Drawer, {
    titleId: id,
    title: id,
    onClose: () => {
      dismissed.push(id);
    },
    children,
    ...rest,
  });

function draw(children: ReactNode) {
  act(() => {
    root.render(children);
  });
}

function press(name: string) {
  const found = [...document.querySelectorAll("button")].find((each) => each.textContent === name);
  if (found === undefined) throw new Error(`No button "${name}"`);
  act(() => {
    found.click();
  });
}

async function answer(name: string) {
  await act(async () => {
    answers.get(name)?.();
    await Promise.resolve();
  });
}

const dialogOf = (id: string) => {
  const found = document.querySelector(`dialog[aria-labelledby="${id}"]`);
  if (found === null) throw new Error(`No dialog "${id}"`);
  return found;
};

const crosses = () => document.querySelectorAll(`button[aria-label="${CLOSE}"]`).length;

/** The browser's own ask to close, as Escape and a phone's Back make it. */
function askedToClose(at: Element) {
  act(() => {
    at.dispatchEvent(new Event("cancel", { cancelable: true, bubbles: at instanceof HTMLInputElement }));
  });
}

/** Whether Escape pressed there is kept from the browser, which would close the dialog on a second one. */
function escapeKept(at: Element): boolean {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  at.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("a drawer with something on its way in it", () => {
  it("stays open until the last is answered, its cross gone and Escape kept from the browser", async () => {
    draw(
      drawer("visit", [
        createElement(Sender, { key: 1, name: "Send" }),
        createElement(Sender, { key: 2, name: "Let go" }),
      ]),
    );
    expect(crosses()).toBe(1);
    expect(escapeKept(dialogOf("visit"))).toBe(false);

    press("Send");
    press("Let go");
    expect(crosses()).toBe(0);
    expect(escapeKept(dialogOf("visit"))).toBe(true);
    expect(escapeKept(document.body)).toBe(true);
    askedToClose(dialogOf("visit"));
    expect(dismissed).toEqual([]);

    await answer("Send");
    expect(crosses()).toBe(0);
    await answer("Let go");
    expect(crosses()).toBe(1);
    expect(escapeKept(dialogOf("visit"))).toBe(false);
    askedToClose(dialogOf("visit"));
    expect(dismissed).toEqual(["visit"]);
  });

  it("is let go when what was sending leaves it", () => {
    draw(drawer("visit", createElement(Sender, { name: "Send" })));
    press("Send");
    expect(crosses()).toBe(0);
    draw(drawer("visit", "Sent"));
    expect(crosses()).toBe(1);
  });
});

/**
 * A form that keeps its own word for sending, as many do: its box is held while it sends, and until it draws the
 * answer; and gone if `goes`.
 */
function OwnForm({ goes = false }: { readonly goes?: boolean }) {
  const [step, setStep] = useState<"open" | "sending" | "refused">("open");
  return createElement(
    "form",
    {
      onSubmit: (event: Event) => {
        event.preventDefault();
        answers.set("write", writeSent());
        setStep("sending");
        answers.set("form", () => {
          setStep("refused");
        });
      },
    },
    goes && step === "refused" ? "Gone" : createElement("input", { disabled: step === "sending" }),
  );
}

/** Enter in the form's box, and the answer, which lets the drawer go two frames before the form draws it. */
async function sendAndAnswer() {
  const box = document.querySelector("input");
  act(() => {
    box?.focus();
    box?.form?.requestSubmit();
    // jsdom leaves the focus on a box that can no longer have it; a browser takes it away.
    box?.blur();
  });
  expect(crosses()).toBe(0);
  expect(document.activeElement).toBe(document.body);
  await answer("write");
  expect(crosses()).toBe(1);
  await twoFrames();
  await answer("form");
  await twoFrames();
}

describe("a write on its way", () => {
  it("holds the drawer open over it, and gives the focus back to the box it was sent from", async () => {
    draw(drawer("visit", createElement(OwnForm)));
    await sendAndAnswer();
    expect(document.activeElement?.tagName).toBe("INPUT");
  });

  it("leaves the focus on the dialog where that box has gone", async () => {
    draw(drawer("visit", createElement(OwnForm, { goes: true })));
    await sendAndAnswer();
    expect(document.activeElement).toBe(dialogOf("visit"));
  });

  // A photograph is made small before it goes, its box held from the start.
  it("leaves the focus on the dialog where the box was held before any write went", async () => {
    draw(drawer("visit", createElement(Sender, { name: "Send" })));
    act(() => {
      document.querySelector<HTMLButtonElement>("button:not([aria-label])")?.focus();
    });
    press("Send");
    act(() => {
      (document.activeElement as HTMLElement).blur();
    });
    await answer("Send");
    await twoFrames();
    expect(document.activeElement).toBe(dialogOf("visit"));
  });

  it("makes Cancel and Back wait too, but not those of the page beneath", () => {
    const left: string[] = [];
    const ways = (where: string) => [
      createElement(CancelButton, { key: 1, onClick: () => left.push(`${where} cancel`) }),
      createElement(BackButton, { key: 2, onClick: () => left.push(`${where} back`) }),
    ];
    draw([createElement("div", { key: 1, id: "page" }, ways("page")), drawer("visit", ways("drawer"))]);
    const pressAll = () => {
      act(() => {
        for (const each of document.querySelectorAll<HTMLButtonElement>("button:not([aria-label])")) each.click();
      });
    };
    const answered: (() => void)[] = [];
    act(() => {
      answered.push(writeSent());
    });
    pressAll();
    expect(left).toEqual(["page cancel", "page back"]);
    act(() => {
      answered[0]?.();
    });
    pressAll();
    expect(left.slice(2)).toEqual(["page cancel", "page back", "drawer cancel", "drawer back"]);
  });
});

describe("a dialog's own Escape", () => {
  const over = (canClose: boolean) =>
    createPortal(
      createElement(Dialog, {
        labelledBy: "over",
        className: undefined,
        canClose,
        onDismiss: () => {
          dismissed.push("over");
        },
        children: "x",
      }),
      document.body,
    );

  it("is not passed to the drawer it was opened from, nor kept from the browser by that one, held beneath", () => {
    draw(drawer("task", [createElement(Sender, { key: 1, name: "Send" })]));
    draw(drawer("task", [createElement(Sender, { key: 1, name: "Send" }), over(true)]));
    askedToClose(dialogOf("over"));
    expect(dismissed).toEqual(["over"]);

    press("Send");
    expect(escapeKept(dialogOf("over"))).toBe(false);
    // With the focus on nothing, it is still the one on top that Escape would close.
    expect(escapeKept(document.body)).toBe(false);
  });

  it("is that of the one opened last, wherever each is drawn in the page", () => {
    const page = (asks: boolean) => [
      createElement(
        "div",
        { key: 1 },
        asks &&
          createElement(Dialog, {
            labelledBy: "asks",
            className: undefined,
            canClose: true,
            onDismiss: () => undefined,
            children: "x",
          }),
      ),
      createElement(Drawer, {
        key: 2,
        titleId: "task",
        title: "Task",
        busy: true,
        onClose: () => undefined,
        children: "x",
      }),
    ];
    draw(page(false));
    expect(escapeKept(document.body)).toBe(true);
    draw(page(true));
    expect(escapeKept(document.body)).toBe(false);
  });

  it("is not a file box's, put aside with nothing chosen", () => {
    draw(drawer("upload", createElement("input", { type: "file" })));
    const box = document.querySelector("input");
    if (box === null) throw new Error("No file box");
    askedToClose(box);
    expect(dismissed).toEqual([]);
  });
});

/** A press on the page around a drawer. jsdom lays nothing out, so everything but its corner is outside. */
function pressOutside(at: Element, from: Element = at): void {
  const where = { bubbles: true, clientX: 5, clientY: 5 };
  act(() => {
    from.dispatchEvent(new MouseEvent("pointerdown", where));
    at.dispatchEvent(new MouseEvent("click", where));
  });
}

describe("a press outside a drawer", () => {
  it("closes one nothing was typed or chosen in, and only where it began outside too", () => {
    draw(drawer("visit", createElement("p", null, "Words")));
    pressOutside(dialogOf("visit"), document.querySelector("dialog p") ?? document.body);
    expect(dismissed).toEqual([]);
    pressOutside(dialogOf("visit"));
    expect(dismissed).toEqual(["visit"]);
  });

  it("leaves one that was typed in, which its cross and Escape still close", () => {
    draw(drawer("visit", createElement("input")));
    act(() => {
      const box = document.querySelector("dialog input");
      box?.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
    pressOutside(dialogOf("visit"));
    expect(dismissed).toEqual([]);
    askedToClose(dialogOf("visit"));
    expect(dismissed).toEqual(["visit"]);
  });

  it("leaves one where something was chosen by a press, and one that is held", () => {
    draw(drawer("visit", createElement("button", { "aria-pressed": false }, "Morning")));
    press("Morning");
    pressOutside(dialogOf("visit"));
    draw(drawer("held", "x", { busy: true }));
    pressOutside(dialogOf("held"));
    expect(dismissed).toEqual([]);
  });
});

describe("a drawer where something was changed by a plain press or a key", () => {
  const nothing = () => undefined;
  const gone = vi.fn();
  const line = () =>
    createElement(ItemLine, {
      words: { item: "Item", remove: "Remove" },
      items: [["tape", "Tape"]],
      code: "tape",
      onCode: nothing,
      label: "Quantity",
      hint: undefined,
      maxLength: 4,
      quantity: "2",
      onQuantity: nothing,
      removeLabel: "Remove tape",
      onRemove: gone,
    });
  const named = (name: string) => () => {
    act(() => {
      document.querySelector<HTMLElement>(`dialog button[aria-label="${name}"]`)?.click();
    });
  };
  const timeByKeys = () => {
    const box = document.querySelector("dialog input");
    for (const key of ["ArrowDown", "Enter"])
      act(() => {
        box?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      });
  };
  const pieces = () => createElement(PieceList, { units: ["PC-1"], onUnits: gone });
  const time = () => createElement(TimePicker, { label: "Started", value: "", onTime: gone });

  const days = () =>
    createElement(DateRangeField, {
      range: { from: "2026-12-01", to: "2026-12-03" },
      onRange: gone,
    });
  const daysCleared = async () => {
    act(() => {
      document.querySelector<HTMLElement>("dialog [data-period] button")?.click();
    });
    // The calendar is a file of its own.
    await vi.waitFor(async () => {
      await act(async () => {
        await twoFrames();
      });
      press(DATES.clear);
    });
  };

  beforeEach(() => {
    openDialogsAsJsdomCan();
    gone.mockClear();
  });

  it.each([
    ["a line taken out", line, named("Remove tape")],
    ["a piece taken off", pieces, named(stockLabels.removeLabel("PC-1"))],
    ["a time taken by the keys", time, timeByKeys],
    ["its days cleared", days, daysCleared],
  ])("stays for a press outside after %s, and its cross still closes it", async (_, holds, change) => {
    draw(drawer("visit", holds()));
    // A time's grid is a file of its own.
    await act(async () => {
      await twoFrames();
    });
    await change();
    expect(gone).toHaveBeenCalled();
    // One press closes what stands over the drawer, where something does.
    pressOutside(dialogOf("visit"));
    pressOutside(dialogOf("visit"));
    expect(dismissed).toEqual([]);
    named(CLOSE)();
    expect(dismissed).toEqual(["visit"]);
  });
});

describe("a press outside a drawer with something open over it", () => {
  it("closes a menu first, and the drawer at the next press", () => {
    const menu = createElement(Popover, {
      label: "More",
      button: "More",
      children: () => createElement("p", null, "In the menu"),
    });
    draw(drawer("visit", menu));
    press("More");
    expect(document.querySelector("[data-beside]")).not.toBeNull();
    pressOutside(dialogOf("visit"));
    expect(document.querySelector("[data-beside]")).toBeNull();
    expect(dismissed).toEqual([]);
    pressOutside(dialogOf("visit"));
    expect(dismissed).toEqual(["visit"]);
  });

  it("closes a search's results first, and the drawer at the next press", () => {
    openDialogsAsJsdomCan();
    const search = createElement(SearchMenu, {
      label: "Find",
      value: "",
      onChange: () => undefined,
      none: "None",
      groups: [{ key: "all", results: [{ key: "a", label: "Arif", onChoose: () => undefined }] }],
    });
    draw(drawer("visit", search));
    const box = document.querySelector("dialog input");
    act(() => {
      box?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    });
    expect(document.querySelector('[role="option"]')).not.toBeNull();
    pressOutside(dialogOf("visit"));
    expect(document.querySelector('[role="option"]')).toBeNull();
    expect(dismissed).toEqual([]);
    pressOutside(dialogOf("visit"));
    expect(dismissed).toEqual(["visit"]);
  });
});

describe("a step further in", () => {
  const step = (title: string, onBack?: () => void) => drawer("visit", "x", { title, onBack });

  it("is the same drawer with Back, and its title takes the focus", () => {
    const back: string[] = [];
    draw(step("Service visit"));
    const opened = dialogOf("visit");
    draw(step("Price", () => back.push("back")));
    expect(dialogOf("visit")).toBe(opened);
    expect(document.activeElement?.textContent).toBe("Price");
    expect(document.querySelector<HTMLElement>("[data-drawer-body]")?.dataset.step).toBe("in");
    act(() => {
      document.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    });
    expect(back).toEqual(["back"]);
    expect(dismissed).toEqual([]);
    draw(step("Service visit"));
    expect(document.querySelector<HTMLElement>("[data-drawer-body]")?.dataset.step).toBe("back");
  });
});

/** Asks a question in the place of the drawer's foot. */
function Asker() {
  const foot = useContext(DrawerFoot);
  const [back, setBack] = useState<(() => void) | null>(null);
  return createElement(
    "button",
    {
      onClick: () => {
        if (back === null) setBack(() => foot?.stand(createElement("button", { id: "sure" }, "Sure")) ?? null);
        else back();
      },
    },
    "Ask",
  );
}

describe("a question in a drawer's foot", () => {
  it("stands in place of its actions, which are there again once it is answered", () => {
    draw(drawer("visit", createElement(Asker), { foot: createElement("button", { id: "save" }, "Save") }));
    const waits = () => document.querySelector("#save")?.closest("[hidden]") !== null;
    expect(waits()).toBe(false);
    press("Ask");
    expect(waits()).toBe(true);
    expect(document.querySelector("#sure")).not.toBeNull();
    press("Ask");
    expect(waits()).toBe(false);
    expect(document.querySelector("#sure")).toBeNull();
  });
});
