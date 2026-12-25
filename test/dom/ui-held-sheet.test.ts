// A sheet whose answer is on its way (packages/ui/Sheet.tsx, `held`): Close, Escape, a tap around it and a phone's Back
// each leave it open until that is done, and each closes it after.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sheet } from "../../packages/ui/Sheet.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

let page: HTMLElement;
let root: Root;
let closed: number;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  closed = 0;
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

const onClose = () => {
  closed += 1;
};

function draw(held: boolean, onCancel?: () => void): HTMLDialogElement {
  act(() => {
    root.render(
      createElement(Sheet, {
        title: "Title",
        closeLabel: "Close",
        held,
        onClose,
        ...(onCancel === undefined ? {} : { onCancel }),
        children: "x",
      }),
    );
  });
  const sheet = document.querySelector("dialog");
  if (sheet === null) throw new Error("No sheet");
  return sheet;
}

/** A sheet closed from the page's own code: jsdom's close says nothing of itself, as a browser's does. */
function told(sheet: HTMLDialogElement): void {
  if (!sheet.open) sheet.dispatchEvent(new Event("close"));
}

/** A press outside it, begun and ended there. jsdom lays nothing out, so everything but its corner is outside. */
function pressOutside(sheet: HTMLDialogElement): void {
  const at = { bubbles: true, clientX: 5, clientY: 5 };
  sheet.dispatchEvent(new MouseEvent("pointerdown", at));
  sheet.dispatchEvent(new MouseEvent("click", at));
}

/** The browser closing it, by its own ask first, as Escape makes it, or at once, as a phone's Back can. */
function closes(sheet: HTMLDialogElement, asks: boolean): void {
  act(() => {
    if (asks && !sheet.dispatchEvent(new Event("cancel", { cancelable: true }))) return;
    sheet.close();
    sheet.dispatchEvent(new Event("close"));
  });
}

/** Each way out, and how often the browser closes the sheet all the same, for it to open again where it was. */
const ways: readonly (readonly [string, (sheet: HTMLDialogElement) => void, number])[] = [
  [
    "its cross",
    (sheet) => {
      sheet.querySelector("button")?.click();
      told(sheet);
    },
    0,
  ],
  [
    "a tap around it",
    (sheet) => {
      pressOutside(sheet);
      told(sheet);
    },
    0,
  ],
  [
    "Escape",
    (sheet) => {
      closes(sheet, true);
    },
    0,
  ],
  [
    "a phone's Back",
    (sheet) => {
      closes(sheet, false);
    },
    1,
  ],
];

describe("a sheet with its answer on its way", () => {
  it.each(ways)("is not closed by %s until that is done", (_, leave, again) => {
    const sheet = draw(true);
    const opened = vi.spyOn(sheet, "showModal");
    act(() => {
      leave(sheet);
    });
    expect(closed).toBe(0);
    expect(sheet.open).toBe(true);
    expect(opened).toHaveBeenCalledTimes(again);

    draw(false);
    act(() => {
      leave(sheet);
    });
    expect(closed).toBe(1);
  });

  it("takes no answer from Escape, where Escape is one, until that is done", () => {
    const sheet = draw(true, onClose);
    closes(sheet, true);
    expect(closed).toBe(0);
    draw(false, onClose);
    closes(sheet, true);
    expect(closed).toBe(1);
  });

  it("keeps its Escape from the browser, which would close it on a second", () => {
    const escape = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    draw(true);
    expect(escape()).toBe(false);
    draw(false);
    expect(escape()).toBe(true);
  });

  it("leaves a dialog opened over it its own Escape", () => {
    draw(true);
    const over = document.createElement("dialog");
    page.append(over);
    over.showModal();
    expect(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }))).toBe(true);
    over.close();
    expect(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }))).toBe(false);
  });

  it("is not closed by a press that began in it and ended outside, as a word selected does", () => {
    const sheet = draw(false);
    act(() => {
      sheet.querySelector("h2")?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      sheet.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 5, clientY: 5 }));
    });
    expect(sheet.open).toBe(true);
  });

  it("takes the focus itself as it opens, and gives it to the title of a step that comes", () => {
    const sheet = draw(false);
    expect(document.activeElement).toBe(sheet);
    act(() => {
      root.render(createElement(Sheet, { title: "The next step", closeLabel: "Close", onClose, children: "x" }));
    });
    expect(document.activeElement?.textContent).toBe("The next step");
  });

  it("gives the focus to the title of the step a press at its foot brings, though the button pressed stands on as the next", () => {
    const step = (title: string, label: string) => {
      act(() => {
        const foot = createElement("button", { type: "button" }, label);
        root.render(createElement(Sheet, { title, closeLabel: "Close", onClose, foot, children: "x" }));
      });
    };
    step("Cancel it?", "Cancel the visit");
    const pressed = [...document.querySelectorAll("button")].find((each) => each.textContent === "Cancel the visit");
    pressed?.focus();
    step("It is cancelled", "Done");
    expect(pressed?.textContent).toBe("Done");
    expect(document.activeElement?.textContent).toBe("It is cancelled");
  });

  it("keeps its Escape from what it stands in", () => {
    const heard: string[] = [];
    const stop = (event: KeyboardEvent) => {
      heard.push(event.key);
    };
    document.addEventListener("keydown", stop);
    const inside = draw(false).querySelector("button");
    inside?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    inside?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    document.removeEventListener("keydown", stop);
    expect(heard).toEqual(["Enter"]);
  });

  it("keeps its Escape from an element it is drawn in, a row being changed, that listens as the page has it", () => {
    const heard: string[] = [];
    page.addEventListener("keydown", (event) => heard.push(event.key));
    const inside = draw(false).querySelector("button");
    inside?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(heard).toEqual([]);
  });
});

describe("a sheet only its cross closes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const drawCrossOnly = (crossOnly = true): HTMLDialogElement => {
    act(() => {
      root.render(createElement(Sheet, { title: "Title", closeLabel: "Close", crossOnly, onClose, children: "x" }));
    });
    const sheet = document.querySelector("dialog");
    if (sheet === null) throw new Error("No sheet");
    return sheet;
  };
  const press = (sheet: HTMLDialogElement) => {
    act(() => {
      sheet.querySelector("button")?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    });
  };
  const letGo = (sheet: HTMLDialogElement) => {
    act(() => {
      sheet.querySelector("button")?.click();
    });
  };

  it.each(ways.slice(1))("is not closed by %s", (_, leave) => {
    const sheet = drawCrossOnly();
    vi.advanceTimersByTime(600);
    act(() => {
      leave(sheet);
    });
    expect(closed).toBe(0);
    expect(sheet.open).toBe(true);
    press(sheet);
    letGo(sheet);
    expect(closed).toBe(1);
  });

  it("takes a press on its cross begun half a second after it opens, and none begun before, however long", () => {
    const sheet = drawCrossOnly();
    vi.advanceTimersByTime(400);
    press(sheet);
    vi.advanceTimersByTime(700);
    letGo(sheet);
    expect(closed).toBe(0);
    letGo(sheet);
    expect(closed).toBe(1);
  });

  it("counts the half second from when it becomes one, in a sheet open already", () => {
    const sheet = drawCrossOnly(false);
    vi.advanceTimersByTime(5000);
    press(sheet);
    drawCrossOnly();
    letGo(sheet);
    expect(closed).toBe(0);
    expect(sheet.open).toBe(true);
  });
});
