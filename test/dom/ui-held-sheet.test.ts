// A sheet whose answer is on its way (packages/ui/Sheet.tsx, `held`): Close, Escape, a tap around it and a phone's Back
// each leave it open until that is done, and each closes it after.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sheet, SheetClose } from "../../packages/ui/Sheet.tsx";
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
        labelledBy: "title",
        held,
        onClose,
        ...(onCancel === undefined ? {} : { onCancel }),
        children: createElement(SheetClose, { onClose, children: "Close" }),
      }),
    );
  });
  const sheet = document.querySelector("dialog");
  if (sheet === null) throw new Error("No sheet");
  return sheet;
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
  ["Close", (sheet) => sheet.querySelector("button")?.click(), 0],
  [
    "a tap around it",
    (sheet) => {
      sheet.click();
      if (!sheet.open) sheet.dispatchEvent(new Event("close"));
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
});
