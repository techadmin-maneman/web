// The divider of a before and after (packages/ui/Compare.tsx) in random orders of a finger, a mouse, a key, the browser
// taking the finger, a second finger, the lean and the frames between: it stands where it was last put, in one place for
// the picture and a screen reader, and the page is held still only while it is held.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Compare } from "../../packages/ui/Compare.tsx";

const SEEDS = 40;
const STEPS = 120;
const WIDTH = 200;

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** A press as it goes: where it is and began, whether it holds the divider, and whether a mouse was let go of unseen. */
interface Hand {
  readonly x: number;
  readonly y: number;
  readonly fromX: number;
  readonly fromY: number;
  readonly type: string;
  readonly holds: boolean;
  readonly isGone: boolean;
}

let page: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let clock: number;
let isStill: boolean;
let seen: () => void;

const stage = () => page.firstElementChild as HTMLElement;
const range = () => {
  const input = page.querySelector("input");
  if (input === null) throw new Error("the stage has no range");
  return input;
};
const drawn = () => Number(stage().style.getPropertyValue("--at-n"));
const placeOf = (x: number) => Math.round(Math.min(100, Math.max(0, (x / WIDTH) * 100)));

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  frames = new Map();
  clock = 1000;
  isStill = false;
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (each: FrameRequestCallback) => {
    frames.set((id += 1), each);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (each: number) => frames.delete(each));
  vi.stubGlobal("matchMedia", () => ({ matches: isStill }));
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(on: (entries: { isIntersecting: boolean }[]) => void) {
        seen = () => {
          on([{ isIntersecting: true }]);
        };
      }
      observe() {
        // It comes into sight when told.
      }
      disconnect() {
        seen = () => undefined;
      }
    },
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(
      createElement(Compare, { label: "Compare", valueText: (at) => `${String(at)}% before`, children: null }),
    );
  });
  stage().getBoundingClientRect = () => new DOMRect(0, 0, WIDTH, 250);
  stage().setPointerCapture = vi.fn();
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(Array.from({ length: SEEDS }, (_, seed) => seed))("stands where it was last put, seed %i", (seed) => {
  const next = numbers(seed + 1);
  const between = (from: number, to: number) => Math.round(from + next() * (to - from));
  /** Where the divider was last put. */
  let at = 50;
  /** The finger or button that is down, as the stage may still count it. */
  let hand: Hand | null = null;
  const isHeld = (): boolean => hand?.holds === true;
  let lastTap = { time: Number.NEGATIVE_INFINITY, x: 0, y: 0 };

  const send = (type: string, x: number, y: number, over: PointerEventInit = {}) => {
    const event = new PointerEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: y,
      pointerId: 1,
      isPrimary: true,
      ...over,
    });
    Object.defineProperty(event, "timeStamp", { value: clock });
    act(() => {
      stage().dispatchEvent(event);
    });
  };
  const events: Record<string, () => void> = {
    down: () => {
      if (hand !== null && !hand.isGone) return;
      const type = next() < 0.7 ? "touch" : "mouse";
      // Often where the last tap was, as a double tap is.
      const [x, y] = next() < 0.5 ? [lastTap.x, lastTap.y] : [between(0, WIDTH), between(0, 250)];
      at = Math.round(drawn());
      hand = { x, y, fromX: x, fromY: y, type, holds: false, isGone: false };
      send("pointerdown", x, y, { pointerType: type, buttons: 1 });
    },
    move: () => {
      if (hand === null) return;
      const [x, y] = [hand.x + between(-30, 30), hand.y + between(-30, 30)];
      const [across, along] = [Math.abs(x - hand.fromX), Math.abs(y - hand.fromY)];
      const { type, isGone } = hand;
      const isScroll = !hand.holds && type === "touch" && along >= 8 && along >= across;
      if (isScroll || isGone) hand = null;
      else {
        hand = { ...hand, x, y, holds: hand.holds || across >= 8 };
        if (hand.holds) at = placeOf(x);
      }
      send("pointermove", x, y, { pointerType: type, buttons: isGone ? 0 : 1 });
    },
    "let go of off the stage": () => {
      // Once it holds the divider the stage hears of it wherever it is.
      if (hand?.type === "mouse" && !hand.holds) hand = { ...hand, isGone: true };
    },
    up: () => {
      if (hand === null || hand.isGone) return;
      const { x, y, holds, type } = hand;
      hand = null;
      if (!holds) {
        const isDouble = clock - lastTap.time <= 300 && Math.hypot(x - lastTap.x, y - lastTap.y) <= 40;
        at = isDouble ? 50 : placeOf(x);
        lastTap = { time: isDouble ? Number.NEGATIVE_INFINITY : clock, x, y };
      }
      send("pointerup", x, y, { pointerType: type });
      expect(document.activeElement).toBe(range());
    },
    "taken by the browser": () => {
      hand = null;
      send("pointercancel", 0, 0);
    },
    "a second finger": () => {
      hand = null;
      send("pointerdown", 10, 10, { pointerId: 2, isPrimary: false, pointerType: "touch" });
    },
    "a right press": () => {
      if (hand !== null) return;
      send("pointerdown", 10, 10, { button: 2, pointerType: "mouse" });
      send("pointerup", 10, 10, { button: 2, pointerType: "mouse" });
    },
    "a key": () => {
      const to = Math.min(100, Math.max(0, at + (next() < 0.5 ? -1 : 1)));
      if (to === at) return;
      at = to;
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(range(), String(to));
        range().dispatchEvent(new Event("input", { bubbles: true }));
      });
    },
    "a frame": () => {
      clock += between(5, 120);
      act(() => {
        const due = [...frames.values()];
        frames.clear();
        for (const each of due) each(clock);
      });
    },
    "a while": () => {
      clock += 2000;
      act(() => {
        while (frames.size > 0) {
          const due = [...frames.values()];
          frames.clear();
          for (const each of due) each(clock);
        }
      });
    },
    "comes into sight": () => {
      act(() => {
        seen();
      });
    },
    "motion asked for or not": () => {
      isStill = !isStill;
    },
  };

  const names = Object.keys(events);
  const past: string[] = [];
  for (let step = 0; step < STEPS; step += 1) {
    const name = names[Math.floor(next() * names.length)] ?? "a frame";
    past.push(name);
    events[name]?.();
    const said = past.slice(-8).join(", ");

    expect(range().value, said).toBe(String(at));
    expect(range().getAttribute("aria-valuetext"), said).toBe(`${String(at)}% before`);
    expect(drawn(), said).toBeGreaterThanOrEqual(0);
    expect(drawn(), said).toBeLessThanOrEqual(100);
    // With no frame to come it has arrived, and one that is held is under the finger.
    if (frames.size === 0 || isHeld()) expect(drawn(), said).toBeCloseTo(at, 6);
    expect(stage().hasAttribute("data-held"), said).toBe(isHeld());
    const touch = new Event("touchmove", { bubbles: true, cancelable: true });
    stage().dispatchEvent(touch);
    expect(touch.defaultPrevented, said).toBe(isHeld());
  }
});
