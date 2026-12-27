// The star rating (packages/ui/StarRating.tsx): five buttons named "n of 5" in a group named for what is rated. A tap
// or a finger lifted from a slide gives that many, once; an arrow key only moves; the stars stay filled while the rating
// is on its way and empty if it is refused. On stars that have only just come: ./ui-star-second-tap.test.ts. Given and left without onRate, they are one image, and nothing can be chosen.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StarRating } from "../../packages/ui/StarRating.tsx";

let page: HTMLElement;
let root: Root;
let sent: number[];
let answer: () => void;

const starLabel = (stars: number) => `${String(stars)} of 5`;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  sent = [];
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const stars = () => [...page.querySelectorAll<HTMLButtonElement>("button")];
const filled = () => stars().filter((star) => /_on_|\bon\b/.test(star.className)).length;

/** Five empty stars, 50 px apart from the left edge, whose rating waits for `answer`. */
function offered(): HTMLElement {
  const onRate = (given: number) => {
    sent.push(given);
    return new Promise<void>((resolve) => {
      answer = resolve;
    });
  };
  act(() => {
    root.render(createElement(StarRating, { label: "Rate this visit", starLabel, value: null, onRate }));
  });
  const group = page.querySelector<HTMLElement>('[role="group"]');
  if (group === null) throw new Error("no stars");
  group.getBoundingClientRect = () => new DOMRect(0, 0, 250, 48);
  for (const [at, star] of stars().entries()) star.getBoundingClientRect = () => new DOMRect(at * 50, 0, 48, 48);
  return group;
}

function point(on: HTMLElement, type: string, clientX: number, { clientY = 20, pointerType = "touch" } = {}) {
  const event = new MouseEvent(type, { bubbles: true, clientX, clientY, button: 0 });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  act(() => {
    on.dispatchEvent(event);
  });
}

const press = (key: string) => {
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
};

describe("the star rating", () => {
  it("offers five stars, each named, one Tab stop among them", () => {
    expect(offered().getAttribute("aria-label")).toBe("Rate this visit");
    expect(stars().map((star) => star.getAttribute("aria-label"))).toEqual([1, 2, 3, 4, 5].map(starLabel));
    expect(stars().map((star) => star.tabIndex)).toEqual([0, -1, -1, -1, -1]);
  });

  it("moves with the arrows, Home and End, and sends nothing until the star is pressed", () => {
    offered();
    act(() => {
      stars()[0]?.focus();
    });
    press("ArrowRight");
    press("ArrowRight");
    expect(document.activeElement).toBe(stars()[2]);
    expect(filled()).toBe(3);
    press("End");
    expect(filled()).toBe(5);
    press("ArrowRight");
    press("Home");
    press("ArrowLeft");
    expect(filled()).toBe(1);
    expect(sent).toEqual([]);
    act(() => {
      (document.activeElement as HTMLElement).click();
    });
    expect(sent).toEqual([1]);
  });

  it("fills up to the finger as it slides, and gives the star it is lifted from, once", () => {
    const group = offered();
    point(group, "pointerdown", 60);
    expect(filled()).toBe(2);
    point(group, "pointermove", 170);
    expect(filled()).toBe(4);
    expect(sent).toEqual([]);
    point(group, "pointerup", 170);
    act(() => {
      stars()[3]?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    expect(sent).toEqual([4]);
  });

  it("leaves a tap to its click, and takes a slide of 10 px, or on to the next star however near", () => {
    const group = offered();
    point(group, "pointerdown", 60);
    point(group, "pointerup", 66);
    expect(sent).toEqual([]);
    act(() => {
      stars()[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    expect(sent).toEqual([2]);
  });

  it.each([
    ["10 px along the same star", 60, 71, 2],
    ["6 px, on to the next star", 96, 102, 3],
  ])("gives the star a finger is lifted from after %s", (_, from, to, given) => {
    const group = offered();
    point(group, "pointerdown", from);
    point(group, "pointerup", to);
    expect(sent).toEqual([given]);
  });

  it("gives nothing when the finger is lifted well away, or the page scrolls under it", () => {
    const group = offered();
    point(group, "pointerdown", 60);
    point(group, "pointerup", 60, { clientY: 200 });
    point(group, "pointerdown", 60);
    point(group, "pointercancel", 60);
    expect(sent).toEqual([]);
    expect(filled()).toBe(0);
  });

  it("fills under a mouse, and not for a finger that is not down", () => {
    const group = offered();
    point(group, "pointermove", 120);
    expect(filled()).toBe(0);
    point(group, "pointermove", 120, { pointerType: "mouse" });
    expect(filled()).toBe(3);
    point(group, "pointerout", 300, { pointerType: "mouse" });
    expect(filled()).toBe(0);
  });

  it("stays filled and takes no other while it is on its way, and empties if it is refused", async () => {
    const group = offered();
    act(() => {
      stars()[2]?.click();
    });
    expect(filled()).toBe(3);
    expect(stars().map((star) => star.getAttribute("aria-busy"))).toEqual(["false", "false", "true", "false", "false"]);
    act(() => {
      stars()[4]?.click();
    });
    expect(filled()).toBe(3);
    expect(sent).toEqual([3]);
    await act(async () => {
      answer();
      await Promise.resolve();
    });
    expect(filled()).toBe(0);
    expect(group.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("shows the stars given as one image once rated, with nothing to choose", () => {
    act(() => {
      root.render(createElement(StarRating, { label: "Rate this visit", starLabel, value: 4 }));
    });
    expect(page.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("4 of 5");
    expect(stars()).toHaveLength(0);
  });
});
