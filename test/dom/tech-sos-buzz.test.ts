// The SOS held in the technician app (apps/tech/src/frame/Safety.tsx): the phone buzzes as each second of the hold
// starts, so a hand that cannot look knows it is counting; let go early, it buzzes no more and nothing is raised.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Safety, UnsentSos } from "../../apps/tech/src/frame/Safety.tsx";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

let page: HTMLDivElement;
let root: Root;
let raised: string[];
const vibrate = vi.fn(() => true);

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  openDialogsAsJsdomCan();
  raised = [];
  vibrate.mockClear();
  Reflect.set(navigator, "vibrate", vibrate);
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url: string, init?: RequestInit) => {
      if (init?.method === "POST") raised.push(url);
      return Promise.resolve(notTheApi());
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render([
      createElement(UnsentSos, { key: "sheet", technician: "7e000000-0000-4000-8000-000000000001" }),
      createElement(Safety, { key: "shield", jobId: "a1000000-0000-4000-8000-000000000001" }),
    ]);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  Reflect.deleteProperty(navigator, "vibrate");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("buzzes at each second it is held, and not once it is let go", () => {
  act(() => {
    page.querySelector("button")?.click();
  });
  // The one button that says how to hold it.
  const sos = document.querySelector<HTMLButtonElement>("dialog button[aria-describedby]");
  if (sos === null) throw new Error("no SOS");
  sos.setPointerCapture = () => undefined;
  const hold = (type: "pointerdown" | "pointerup") => {
    act(() => {
      sos.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }));
    });
  };
  hold("pointerdown");
  for (const buzzes of [1, 2, 3]) {
    expect(vibrate).toHaveBeenCalledTimes(buzzes);
    act(() => {
      vi.advanceTimersByTime(buzzes === 3 ? 900 : 1000);
    });
  }
  hold("pointerup");
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(vibrate).toHaveBeenCalledTimes(3);
  expect(raised).toEqual([]);
});
