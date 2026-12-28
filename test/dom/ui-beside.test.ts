// A panel beside what opened it (packages/ui/useBeside.ts) keeps inside the window, and inside the drawer it is opened from.

import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useBeside } from "../../packages/ui/useBeside.ts";

/** A window 1000 px wide, a drawer 484 px wide standing 12 px in from its right edge, and a box at the drawer's right. */
const WINDOW = 1000;
const DRAWER = new DOMRect(504, 12, 484, 700);
const BOX = new DOMRect(740, 100, 228, 40);

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(WINDOW);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return this.tagName === "DIALOG" ? DRAWER : BOX;
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
});

function Beside({ room }: { readonly room?: "side" }) {
  const at = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useBeside(true, at, panel, { room });
  return createElement("div", null, createElement("button", { ref: at }), createElement("div", { ref: panel }));
}

/** Where a panel of that width starts, opened from the box in a drawer or on the page. */
function startOf(width: number, inside: "dialog" | "div"): string | undefined {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
  act(() => {
    root.render(createElement(inside, null, createElement(Beside)));
  });
  return page.querySelector<HTMLElement>("button + div")?.style.getPropertyValue("--beside-x");
}

it.each([
  ["the drawer it is opened from", 400, "dialog", "580px"],
  ["the window, on the page", 400, "div", "592px"],
  ["the window, where it is wider than the drawer", 600, "dialog", "392px"],
] as const)("keeps 8 px inside %s", (_, width, inside, start) => {
  expect(startOf(width, inside)).toBe(start);
});

it("stands inside the window's foot where the page has grown and its box is beneath it", () => {
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(200);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 900, 228, 40));
  startOf(228, "div");
  expect(page.querySelector<HTMLElement>("button + div")?.style.getPropertyValue("--beside-y")).toBe("392px");
});

it.each([
  [
    "above its box, where beneath it would stand over the drawer's actions",
    { box: 400, foot: 640, tall: 280 },
    "116px",
  ],
  ["beneath it, clear of them", { box: 400, foot: 640, tall: 180 }, "444px"],
  ["beneath it, where there is no room above", { box: 100, foot: 640, tall: 520 }, "144px"],
  ["beneath it, in a drawer with no actions", { box: 400, foot: null, tall: 280 }, "444px"],
] as const)("stands %s", (_, { box, foot, tall }, top) => {
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(760);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(tall);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.tagName === "DIALOG") return DRAWER;
    if (this.hasAttribute("data-panel-foot")) return foot === null ? new DOMRect() : new DOMRect(504, foot, 484, 72);
    return new DOMRect(740, box, 228, 40);
  });
  act(() => {
    root.render(createElement("dialog", null, createElement(Beside), createElement("div", { "data-panel-foot": "" })));
  });
  expect(page.querySelector<HTMLElement>("button + div")?.style.getPropertyValue("--beside-y")).toBe(top);
});

it("keeps off the actions of the step it is in, not of one hidden beneath", () => {
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(760);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(280);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.tagName === "DIALOG") return DRAWER;
    if (this.closest("[hidden]") !== null) return new DOMRect();
    if (this.hasAttribute("data-panel-foot")) return new DOMRect(504, 640, 484, 72);
    return new DOMRect(740, 400, 228, 40);
  });
  const foot = () => createElement("div", { "data-panel-foot": "" });
  // The part beneath has a form's own buttons in its body, as well as a foot.
  const beneath = createElement("div", { "data-drawer-part": "", hidden: true }, foot(), foot());
  const step = createElement("div", { "data-drawer-part": "" }, createElement(Beside), foot());
  act(() => {
    root.render(createElement("dialog", null, beneath, step));
  });
  expect(page.querySelector<HTMLElement>("button + div")?.style.getPropertyValue("--beside-y")).toBe("116px");
});

it("is placed again as the page scrolls, and left as it is while it is scrolled itself", () => {
  startOf(228, "div");
  const panel = page.querySelector<HTMLElement>("button + div");
  const moved = () => {
    panel?.style.setProperty("--beside-y", "0px");
    return () => panel?.style.getPropertyValue("--beside-y") !== "0px";
  };
  const byItself = moved();
  panel?.dispatchEvent(new Event("scroll"));
  expect(byItself()).toBe(false);
  const byThePage = moved();
  document.dispatchEvent(new Event("scroll"));
  expect(byThePage()).toBe(true);
});

it.each([
  ["beneath", 900],
  ["above", -500],
])("is no taller than the window where its box is %s it", (_, boxTop) => {
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(600);
  // A list longer than any room it is given, as tall as it may be.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return Math.min(2000, Number.parseFloat(this.style.getPropertyValue("--beside-room")));
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(100, boxTop, 228, 40));
  act(() => {
    root.render(createElement(Beside, { room: "side" }));
  });
  const panel = page.querySelector<HTMLElement>("button + div");
  expect(panel?.style.getPropertyValue("--beside-room")).toBe("584px");
  expect(panel?.style.getPropertyValue("--beside-y")).toBe("8px");
});
