// What keeps a drawer open (packages/ui/Drawer.tsx, Dialog.tsx, hold-open.ts): a write of the app's, however its form
// sends it, and anything else in it on its way, until the last has been answered; where the focus goes after; and whose
// Escape it is, with another dialog or a file box in it.

import { act, createElement, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BackButton, CancelButton } from "../../packages/ui/CancelButton.tsx";
import { Dialog } from "../../packages/ui/Dialog.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { writeSent } from "../../packages/ui/hold-open.ts";
import { useOneAtATime } from "../../packages/ui/useOneAtATime.ts";

const CLOSE = "Close";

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

const drawer = (id: string, children: ReactNode) =>
  createElement(Drawer, {
    titleId: id,
    title: id,
    close: CLOSE,
    onDismiss: () => {
      dismissed.push(id);
    },
    children,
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

/** Two frames, with what they change drawn. */
const twoFrames = () =>
  act(async () => {
    await new Promise((drawn) => requestAnimationFrame(drawn));
    await new Promise((drawn) => requestAnimationFrame(drawn));
  });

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
    draw(drawer("task", [createElement(Sender, { key: 1, name: "Send" }), over(true)]));
    askedToClose(dialogOf("over"));
    expect(dismissed).toEqual(["over"]);

    press("Send");
    expect(escapeKept(dialogOf("over"))).toBe(false);
    // With the focus on nothing, it is still the one on top that Escape would close.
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
