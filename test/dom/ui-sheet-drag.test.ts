// A sheet dragged down by its handle or its head (packages/ui/useDragShut.ts): past a third of its height, or flicked, it
// closes; short of that it springs back; and one that is held, or asks a question, does not follow the finger.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmSheet } from "../../packages/ui/ConfirmSheet.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { Sheet } from "../../packages/ui/Sheet.tsx";
import { CLOSE } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

/** How tall the sheet is drawn, which jsdom does not say. */
const TALL = 300;

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: TALL });
  Reflect.set(Element.prototype, "setPointerCapture", () => undefined);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  Reflect.deleteProperty(HTMLElement.prototype, "offsetHeight");
  Reflect.deleteProperty(Element.prototype, "setPointerCapture");
  vi.unstubAllGlobals();
});

function draw(props: { held?: boolean; outsideTapCloses?: boolean; onCancel?: () => void } = {}): HTMLDialogElement {
  act(() => {
    root.render(createElement(Sheet, { title: "Why", closeLabel: "Close", ...props, children: "x" }));
  });
  const sheet = document.querySelector("dialog");
  if (sheet === null) throw new Error("No sheet");
  return sheet;
}

function finger(at: Element, type: string, y: number, time: number, buttons = 1): void {
  const event = new MouseEvent(type, { bubbles: true, clientY: y, button: 0, buttons });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    isPrimary: { value: true },
    // React takes a time of nought for none.
    timeStamp: { value: time + 1 },
  });
  act(() => {
    at.dispatchEvent(event);
  });
}

/** A finger put on the head, moved down by `by` over `ms`, still for a while unless it flicks, and let go. */
function drag(sheet: Element, by: number, ms: number, { flicks = false, letsGo = "pointerup" } = {}): void {
  const head = sheet.querySelector("h2");
  if (head === null) throw new Error("No head");
  finger(head, "pointerdown", 100, 0);
  finger(head, "pointermove", 100 + by / 2, ms / 2);
  finger(head, "pointermove", 100 + by, ms);
  const end = flicks ? ms : ms + 500;
  finger(head, letsGo, 100 + by, end);
}

describe("a sheet under a finger", () => {
  it("follows it down, and the page behind clears as it goes", () => {
    const sheet = draw();
    const head = sheet.querySelector("h2");
    if (head === null) throw new Error("No head");
    finger(head, "pointerdown", 100, 0);
    finger(head, "pointermove", 160, 100);
    expect(sheet.style.transform).toBe("translateY(60px)");
    expect(sheet.style.getPropertyValue("--local-dragged")).toBe("0.2");
    finger(head, "pointermove", 40, 200);
    expect(sheet.style.transform).toBe("translateY(0px)");
  });

  it("does not follow a mouse let go off the head and brought back, and goes back to its place", () => {
    const sheet = draw();
    const head = sheet.querySelector("h2");
    if (head === null) throw new Error("No head");
    finger(head, "pointerdown", 100, 0);
    finger(head, "pointermove", 130, 100, 0);
    expect(sheet.style.transform).toBe("");

    finger(head, "pointerdown", 100, 200);
    finger(head, "pointermove", 130, 300);
    expect(sheet.style.transform).toBe("translateY(30px)");
    finger(head, "pointermove", 140, 400, 0);
    expect(sheet.style.transform).toBe("");
    expect(sheet.open).toBe(true);
  });

  it("is back in its place at the next press, where its last was never let go", () => {
    const sheet = draw();
    const head = sheet.querySelector("h2");
    if (head === null) throw new Error("No head");
    finger(head, "pointerdown", 100, 0);
    finger(head, "pointermove", 130, 100);
    finger(head, "pointerdown", 100, 200);
    expect(sheet.style.transform).toBe("");
  });

  it("closes past a third of its height", () => {
    const sheet = draw();
    drag(sheet, TALL / 3 + 1, 1000);
    expect(sheet.open).toBe(false);
  });

  it("closes on a flick, however short", () => {
    const sheet = draw();
    drag(sheet, 60, 100, { flicks: true });
    expect(sheet.open).toBe(false);
  });

  it("springs back from a short drag, and from one the browser takes over", () => {
    const sheet = draw();
    drag(sheet, TALL / 3 - 1, 1000);
    expect(sheet.open).toBe(true);
    expect(sheet.style.transform).toBe("");
    drag(sheet, TALL / 2, 1000, { letsGo: "pointercancel" });
    expect(sheet.open).toBe(true);
    expect(sheet.style.transform).toBe("");
  });

  it("answers No where that is its way out", () => {
    const no = vi.fn();
    drag(draw({ onCancel: no }), TALL / 2, 1000);
    expect(no).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["is held", { held: true }],
    ["wants an answer", { outsideTapCloses: false }],
  ])("does not move one that %s", (_, props) => {
    const sheet = draw(props);
    drag(sheet, TALL / 2, 1000);
    expect(sheet.open).toBe(true);
    expect(sheet.style.transform).toBe("");
  });

  it("closes a drawer on a phone, and springs back from one that was typed in, which its cross still closes", () => {
    const phone = (condition: string) => ({
      matches: condition.includes("max-width"),
      addEventListener,
      removeEventListener,
    });
    vi.stubGlobal("matchMedia", phone);
    const onClose = vi.fn();
    act(() => {
      root.render(createElement(Drawer, { title: "Note", onClose, children: createElement("input") }));
    });
    const shown = document.querySelector("dialog");
    if (shown === null) throw new Error("No drawer");
    drag(shown, TALL / 2, 1000);
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => {
      shown.querySelector("input")?.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
    const head = shown.querySelector("h2");
    if (head === null) throw new Error("No head");
    finger(head, "pointerdown", 100, 2000);
    finger(head, "pointermove", 100 + TALL / 2, 2500);
    expect(shown.style.transform).toBe(`translateY(${String(TALL / 2)}px)`);
    finger(head, "pointerup", 100 + TALL / 2, 3000);
    expect(onClose).toHaveBeenCalledTimes(1);
    return vi.waitFor(() => {
      expect(shown.style.transform).toBe("");
      act(() => shown.querySelector<HTMLButtonElement>(`button[aria-label="${CLOSE}"]`)?.click());
      expect(onClose).toHaveBeenCalledTimes(2);
    });
  });

  it("gives a question no handle to drag", () => {
    const nothing = () => undefined;
    act(() => {
      root.render(
        createElement(ConfirmSheet, {
          onPaper: true,
          title: "Sure?",
          yes: "Yes",
          no: "No",
          onYes: nothing,
          onNo: nothing,
        }),
      );
    });
    expect(document.querySelector("dialog [aria-hidden]")).toBeNull();
  });
});
