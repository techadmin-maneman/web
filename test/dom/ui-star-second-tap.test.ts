// Five stars (packages/ui/StarRating.tsx) under the rule for second taps (packages/ui/second-tap.ts): a panel closed over
// them by the first of two taps gives no rating by the second, tapped or slipped along them; one meant does.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { refuseSecondTaps } from "../../packages/ui/second-tap.ts";
import { StarRating } from "../../packages/ui/StarRating.tsx";
import { down, layOut, lift, says, startAfresh, tap, wait } from "./spots.ts";

let page: HTMLElement;
let root: Root;
let sent: number[];
let refuse: () => void;

const Y = 24;
/** On the second star, and on the fourth: each is 48 px, 50 px apart. */
const SECOND = 70;
const FOURTH = 170;

const place = (part: Element | undefined | null, at: string) => part?.setAttribute("data-at", at);

beforeAll(refuseSecondTaps);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  layOut();
  sent = [];
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  const onRate = (stars: number) => {
    sent.push(stars);
    return new Promise<void>((resolve) => {
      refuse = resolve;
    });
  };
  act(() => {
    root.render(createElement(StarRating, { label: "Rate this visit", starLabel: String, value: null, onRate }));
  });
  place(page.querySelector('[role="group"]'), "0 0 250 48");
  for (const [at, star] of page.querySelectorAll("button").entries()) place(star, `${String(at * 50)} 0 48 48`);
});
afterEach(async () => {
  await startAfresh();
  act(() => {
    root.unmount();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A panel over the stars, gone as it is tapped. */
function coverStars(): void {
  const close = document.createElement("button");
  close.textContent = "Close";
  place(close, "0 0 250 48");
  close.addEventListener("click", () => {
    close.remove();
  });
  document.body.append(close);
}

const finger = (type: string, x: number) =>
  says(
    document.elementFromPoint(x, Y) ?? document.body,
    new PointerEvent(type, { bubbles: true, clientX: x, clientY: Y, pointerType: "touch" }),
  );
/** A finger set down at one place, and lifted at another. */
async function slide(from: number, to: number): Promise<void> {
  await down(from, Y);
  await finger("pointermove", to);
  await finger("pointerup", to);
}

it.each([
  ["tapped", () => tap(SECOND, Y)],
  ["slipped 12 px", () => slide(SECOND, SECOND + 12)],
  ["slid along them", () => slide(SECOND, FOURTH)],
])("gives no rating by a second tap, %s, as what covered them goes", async (_, second) => {
  coverStars();
  await tap(SECOND, Y);
  await wait(120);
  await second();
  expect(sent).toEqual([]);
  expect(page.querySelectorAll('[aria-busy="true"]')).toHaveLength(0);
});

it("gives the rating slid to once they have stood there for half a second", async () => {
  coverStars();
  await tap(SECOND, Y);
  await wait(600);
  await slide(SECOND, FOURTH);
  expect(sent).toEqual([4]);
});

it("sends once for a tap repeated as a quick refusal comes back, and again for one meant", async () => {
  await tap(SECOND, Y);
  await act(async () => {
    refuse();
    await Promise.resolve();
  });
  await wait(100);
  await tap(SECOND, Y);
  expect(sent).toEqual([2]);
  await wait(600);
  await down(SECOND, Y);
  await lift(SECOND, Y);
  expect(sent).toEqual([2, 2]);
});
