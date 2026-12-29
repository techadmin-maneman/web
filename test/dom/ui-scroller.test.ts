// What scrolls the page around an element (packages/ui/scroller.ts).

import { afterEach, expect, it } from "vitest";
import { scrollerOf } from "../../packages/ui/scroller.ts";

/** A box `outer` about a box `inner` about the element, each with how much more it holds than it shows. */
function boxes(inner: { x?: number; y?: number; style: string }, outer: { x?: number; y?: number; style: string }) {
  const [far, near, at] = [outer, inner, { style: "" }].map((each) => {
    const box = document.createElement("div");
    box.setAttribute("style", each.style);
    const { x = 0, y = 0 }: { x?: number; y?: number } = each;
    Object.defineProperties(box, { scrollWidth: { value: x }, scrollHeight: { value: y } });
    return box;
  });
  if (far === undefined || near === undefined || at === undefined) throw new Error("three boxes");
  document.body.append(far);
  far.append(near);
  near.append(at);
  return { far, near, at };
}

const BOTH = "overflow-x: auto; overflow-y: auto";

afterEach(() => {
  document.body.replaceChildren();
});

it("passes over a box that could scroll and has nothing more to show", () => {
  const { at, far } = boxes({ style: BOTH }, { y: 100, style: BOTH });
  expect(scrollerOf(at, "down")).toBe(far);
});

it("passes over a box that scrolls sideways alone, but where either way is asked for", () => {
  const { at, near, far } = boxes({ x: 100, style: BOTH }, { y: 100, style: BOTH });
  expect(scrollerOf(at, "down")).toBe(far);
  expect(scrollerOf(at, "either")).toBe(near);
});

it("is the window's own, by null, where nothing about it scrolls, the document's own element included", () => {
  const { at } = boxes({ style: "" }, { y: 100, style: "overflow-y: hidden" });
  document.documentElement.style.overflowY = "scroll";
  expect(scrollerOf(at, "down")).toBeNull();
  document.documentElement.style.overflowY = "";
});
