// A finger's second tap on the spot of its first does nothing where what stands there has changed since
// (packages/ui/second-tap.ts): a panel opened or closed, or a screen arrived. On the technician's screens: e2e/tech/job.e2e.ts.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changedUnderfoot } from "../../packages/ui/second-tap.ts";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { Sheet } from "../../packages/ui/Sheet.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

let page: HTMLElement;
let root: Root;
let started: number;
const at = { clientX: 195, clientY: 800 };

const button = (id: string) => {
  const found = document.querySelector<HTMLElement>(`#${id}`);
  if (found === null) throw new Error(`No ${id}`);
  return found;
};
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
/** A finger's tap on what is named, so many pixels from the spot both buttons stand on. */
const tap = (id: string, away = 0) => {
  const spot = { ...at, clientY: at.clientY - away };
  act(() => {
    button(id).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, ...spot }));
  });
  act(() => {
    button(id).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, ...spot }));
  });
};

/** A page's one button, and over it a panel whose No stands where that button does. */
function Door({ panel }: { readonly panel: "sheet" | "drawer" }) {
  const [open, setOpen] = useState(true);
  const no = createElement("button", { id: "no", onClick: () => { setOpen(false); } }, "No"); // prettier-ignore
  return createElement(
    "div",
    null,
    createElement("button", { id: "start", onClick: () => { started += 1; } }, "Start"), // prettier-ignore
    open && panel === "sheet" && createElement(Sheet, { title: "Close it?", closeLabel: "Close", children: no }),
    open && panel === "drawer" && createElement(Drawer, { title: "Close it?", onClose: () => undefined, children: no }),
  );
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  // The clock starts again with each test, so the last panel of the one before is not still to come.
  changedUnderfoot();
  vi.advanceTimersByTime(500);
  started = 0;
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

describe.each(["sheet", "drawer"] as const)("as a %s closes", (panel) => {
  beforeEach(() => {
    act(() => {
      root.render(createElement(Door, { panel }));
    });
    wait(600);
  });

  it.each([60, 150, 300, 450])("takes no second tap %i ms after the one that closed it", (ms) => {
    tap("no");
    expect(document.querySelector("dialog:not([data-leaving])")).toBeNull();
    wait(ms);
    tap("start", 10);
    expect(started).toBe(0);
    wait(500);
    tap("start");
    expect(started).toBe(1);
  });

  it("takes a press elsewhere, and a key's or a screen reader's, at once", () => {
    tap("no");
    tap("start", 60);
    expect(started).toBe(1);
    act(() => {
      button("start").click();
    });
    expect(started).toBe(2);
  });
});

it("takes two quick presses side by side in a panel that has just opened, once neither is where it was opened", () => {
  act(() => {
    root.render(createElement("button", { id: "start", onClick: () => { started += 1; } }, "Start")); // prettier-ignore
  });
  tap("start");
  changedUnderfoot();
  tap("start", 100);
  tap("start", 120);
  tap("start", 10);
  expect(started).toBe(4);
});

it("takes no second tap on a screen that arrives, and any on one that stays", () => {
  act(() => {
    root.render(createElement("button", { id: "start", onClick: () => { started += 1; } }, "Start")); // prettier-ignore
  });
  tap("start");
  tap("start");
  expect(started).toBe(2);
  changedUnderfoot();
  tap("start");
  expect(started).toBe(2);
});
