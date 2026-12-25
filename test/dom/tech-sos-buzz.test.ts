// The SOS held in the technician app (apps/tech/src/frame/Safety.tsx): the phone buzzes as each second of the hold
// starts, so a hand that cannot look knows it is counting; let go early, it buzzes no more and nothing is raised. Its
// sheet closes while the SOS goes, and one that does not go opens it again, on whichever screen has the shield by then.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Safety } from "../../apps/tech/src/frame/Safety.tsx";
import { safety } from "../../apps/tech/src/content.ts";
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
    root.render(createElement(Safety, { jobId: null }));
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

describe("an SOS that does not go", () => {
  let refuse: () => void;

  beforeEach(() => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    refuse = () => {
      resolve(notTheApi());
    };
    vi.stubGlobal(
      "fetch",
      contractChecked("tech", (_url: string, init?: RequestInit) =>
        init?.method === "POST" ? promise : Promise.resolve(notTheApi()),
      ),
    );
  });

  const sheet = () => document.querySelector("dialog");
  const failed = () => sheet()?.querySelector('[role="alert"]')?.textContent;
  const settle = async () => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
  };
  const raise = async () => {
    act(() => {
      page.querySelector("button")?.click();
    });
    const sos = document.querySelector<HTMLButtonElement>("dialog button[aria-describedby]");
    if (sos === null) throw new Error("no SOS");
    sos.setPointerCapture = () => undefined;
    act(() => {
      sos.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3500);
    });
  };
  const leave = () => {
    act(() => {
      const cross = document.querySelector<HTMLButtonElement>(`dialog button[aria-label="${safety.close}"]`);
      expect(cross?.disabled).toBe(false);
      cross?.click();
      sheet()?.dispatchEvent(new Event("close"));
    });
    expect(sheet()).toBeNull();
  };

  it("opens its sheet again, closed while it went, and says so once", async () => {
    await raise();
    leave();
    refuse();
    await settle();
    expect(failed()).toBe(safety.failed);
    leave();
    await settle();
    expect(sheet()).toBeNull();
  });

  it("is said on the next screen with the shield, once the one it was raised on has gone", async () => {
    await raise();
    leave();
    act(() => {
      root.render(null);
    });
    refuse();
    await settle();
    expect(sheet()).toBeNull();
    act(() => {
      root.render(createElement(Safety, { jobId: null }));
    });
    expect(failed()).toBe(safety.failed);
  });
});
