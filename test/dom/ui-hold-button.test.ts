// A button that acts only once held (packages/ui/HoldButton.tsx): held its full time it acts once; let go sooner it
// does nothing, and the fill goes; Space and Enter hold it as a finger does.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HoldButton, holdMs } from "../../packages/ui/HoldButton.tsx";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.useRealTimers();
});

function held(onHeld: () => void, onTick?: (left: number) => void): HTMLButtonElement {
  act(() => {
    root.render(createElement(HoldButton, { onHeld, ...(onTick === undefined ? {} : { onTick }), children: "SOS" }));
  });
  const button = host.querySelector("button");
  if (button === null) throw new Error("no button");
  // jsdom has no pointer capture.
  button.setPointerCapture = () => undefined;
  return button;
}

const pointer = (button: HTMLButtonElement, type: "pointerdown" | "pointerup") => {
  act(() => {
    button.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }));
  });
};

const key = (button: HTMLButtonElement, type: "keydown" | "keyup", name: string) => {
  act(() => {
    button.dispatchEvent(new KeyboardEvent(type, { bubbles: true, key: name }));
  });
};

describe("how long it is held", () => {
  // A built stylesheet writes 3000ms as 3s; read as a number alone, that was three milliseconds.
  it("is read from the token in its own unit", () => {
    expect(holdMs("3000ms")).toBe(3000);
    expect(holdMs("3s")).toBe(3000);
    expect(holdMs("")).toBe(3000);
  });
});

describe("a button held to act", () => {
  it("acts once held its full time", () => {
    const onHeld = vi.fn();
    const button = held(onHeld);
    pointer(button, "pointerdown");
    expect(button.hasAttribute("data-holding")).toBe(true);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onHeld).toHaveBeenCalledTimes(1);
    expect(button.hasAttribute("data-holding")).toBe(false);
  });

  it("counts its seconds down, each told as it starts, for the eye alone", () => {
    const told: number[] = [];
    const button = held(
      () => undefined,
      (left) => told.push(left),
    );
    pointer(button, "pointerdown");
    const drawn = () => button.lastElementChild?.textContent;
    for (const left of [3, 2, 1]) {
      expect(told.at(-1)).toBe(left);
      expect(drawn()).toBe(String(left));
      expect(button.lastElementChild?.getAttribute("aria-hidden")).toBe("true");
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    expect(told).toEqual([3, 2, 1]);
    expect(button.textContent).toBe("SOS");
  });

  it("starts its count again when it is held again", () => {
    const told: number[] = [];
    const button = held(
      () => undefined,
      (left) => told.push(left),
    );
    pointer(button, "pointerdown");
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    pointer(button, "pointerup");
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(told).toEqual([3, 2]);
    pointer(button, "pointerdown");
    expect(told).toEqual([3, 2, 3]);
  });

  it("does nothing when let go sooner, and the fill goes", () => {
    const onHeld = vi.fn();
    const button = held(onHeld);
    pointer(button, "pointerdown");
    act(() => {
      vi.advanceTimersByTime(2900);
    });
    pointer(button, "pointerup");
    expect(button.hasAttribute("data-holding")).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onHeld).not.toHaveBeenCalled();
  });

  it("is held with Space or Enter as with a finger", () => {
    const onHeld = vi.fn();
    const button = held(onHeld);
    key(button, "keydown", " ");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    key(button, "keyup", " ");
    expect(onHeld).not.toHaveBeenCalled();

    key(button, "keydown", "Enter");
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onHeld).toHaveBeenCalledTimes(1);
  });
});

describe("what ends a hold", () => {
  const onHeld = vi.fn();
  const rest = () => {
    act(() => {
      vi.advanceTimersByTime(3000);
    });
  };
  const lift = (type: string, pointerId: number) => {
    act(() => {
      document.body.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId }));
    });
  };
  beforeEach(() => {
    onHeld.mockClear();
  });

  it("is not a panel that opens over it, which takes the keyboard and the finger's capture", () => {
    const button = held(onHeld);
    pointer(button, "pointerdown");
    act(() => {
      button.dispatchEvent(new PointerEvent("lostpointercapture", { bubbles: true, pointerId: 1 }));
      button.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      button.dispatchEvent(new FocusEvent("blur"));
    });
    rest();
    expect(onHeld).toHaveBeenCalledTimes(1);
  });

  it("is its own finger lifted, wherever it is by then, and no other", () => {
    const button = held(onHeld);
    pointer(button, "pointerdown");
    lift("pointerup", 2);
    expect(button.hasAttribute("data-holding")).toBe(true);
    lift("pointerup", 1);
    expect(button.hasAttribute("data-holding")).toBe(false);
    rest();
    expect(onHeld).not.toHaveBeenCalled();
  });

  it.each([
    [
      "taken by the browser",
      () => document.body.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 })),
    ],
    ["the window left", () => window.dispatchEvent(new Event("blur"))],
    ["the page put away", () => document.dispatchEvent(new Event("visibilitychange"))],
  ])("is %s", (_, end) => {
    const button = held(onHeld);
    pointer(button, "pointerdown");
    act(() => {
      end();
    });
    rest();
    expect(onHeld).not.toHaveBeenCalled();
  });
});
