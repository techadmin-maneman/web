// A before and an after side by side (packages/ui/ComparePair.tsx): the whole pair is one button that opens both large,
// a side that is not there says why and opens nothing, and one that does not load says so in its own half.

import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComparePair } from "../../packages/ui/ComparePair.tsx";
import { states } from "../../packages/ui/words.ts";

type Props = ComponentProps<typeof ComparePair>;
const BEFORE = { src: "/before", alt: "Their photo", name: "Photo" };
const AFTER = { src: "/after", alt: "The look", name: "Look" };

let page: HTMLDivElement;
let root: Root;
const onOpen = vi.fn();
const draw = (over: Partial<Props> = {}) => {
  const open = { label: "Compare the try-on", onOpen };
  act(() => {
    root.render(createElement(ComparePair, { before: BEFORE, after: AFTER, aside: "1 Nov 2026", open, ...over }));
  });
};
const buttons = () => [...page.querySelectorAll("button")];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  onOpen.mockClear();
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

it("is one button by its own name, and opens from either half", () => {
  draw();
  expect(buttons().map((each) => each.getAttribute("aria-label"))).toEqual(["Compare the try-on"]);
  for (const picture of page.querySelectorAll("img"))
    act(() => {
      picture.click();
    });
  expect(onOpen).toHaveBeenCalledTimes(2);
  expect(page.textContent).toContain("Photo");
  expect(page.textContent).toContain("Look");
});

it("opens nothing where a side is not there, and says why", () => {
  draw({ after: { icon: "M0 0", gone: "Look deleted" } });
  expect(buttons()).toEqual([]);
  expect(page.textContent).toContain("Look deleted");
});

it("says a side did not load in its own half, beside the other, and still opens", () => {
  draw();
  act(() => {
    page.querySelector('img[src="/after"]')?.dispatchEvent(new Event("error"));
  });
  expect(page.textContent).toContain(`The look. ${states.failed}`);
  expect([...page.querySelectorAll("img")].map((each) => each.getAttribute("src"))).toEqual(["/before"]);
  expect(buttons()).toHaveLength(1);
});
