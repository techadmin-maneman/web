// A row of tabs (packages/ui/useTabRow.ts), chosen, scrolled and resized by chance, the same for each seed: the current
// tab is in view once chosen and stays so as the row changes, one scrolled away from is left, and the fades are true.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TAB, Tabs } from "../../packages/ui/Tabs.tsx";

const NAMES = ["Timeline", "Visits", "Hair patches", "Payments", "Messages", "Photos", "History"];
/** Widths the row is given: a phone's, a desk's, one narrower than some tabs, and two in which nothing is drawn. */
const WIDTHS = [358, 288, 800, 70, 1, 0];

let root: Root;
let host: HTMLElement;
let width: number;
let widths: number[];
let scrolled: number;
let resized: () => void;

const total = () => widths.reduce((sum, each) => sum + each, 0);
const isRow = (element: Element) => element.parentElement?.tagName === "NAV";
const clamped = (left: number) => Math.min(Math.max(left, 0), Math.max(0, total() - width));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(tell: () => void) {
        resized = tell;
      }
      observe = () => undefined;
      disconnect = () => undefined;
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => Math.max(total(), width));
  vi.spyOn(Element.prototype, "scrollLeft", "get").mockImplementation(() => scrolled);
  vi.spyOn(Element.prototype, "scrollLeft", "set").mockImplementation(function (this: Element, left: number) {
    if (isRow(this)) scrollTo(left);
  });
  Reflect.set(Element.prototype, "scrollTo", ({ left }: { readonly left: number }) => {
    scrollTo(left);
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const at = [...host.querySelectorAll("a")].indexOf(this as HTMLAnchorElement);
    if (at === -1) return new DOMRect(0, 0, width, 48);
    const before = widths.slice(0, at).reduce((sum, each) => sum + each, 0);
    return new DOMRect(before - scrolled, 0, widths[at], 48);
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  Reflect.deleteProperty(Element.prototype, "scrollTo");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const row = () => host.querySelector<HTMLElement>("nav > div");
/** What changes in the frame between a scroll and the browser telling of it. */
let meanwhile: (() => void) | null = null;
function scrollTo(left: number): void {
  scrolled = clamped(left);
  const change = meanwhile;
  meanwhile = null;
  change?.();
  row()?.dispatchEvent(new Event("scroll"));
}

function choose(current: number): void {
  act(() => {
    root.render(
      createElement(Tabs, {
        label: "Client",
        children: NAMES.map((name, at) =>
          createElement(
            "a",
            { key: name, href: `#${String(at)}`, className: TAB, "aria-current": at === current ? "page" : undefined },
            name,
          ),
        ),
      }),
    );
  });
}

/** Whole, or filling a row narrower than it. */
function isSeen(at: number): boolean {
  const left = widths.slice(0, at).reduce((sum, each) => sum + each, 0) - scrolled;
  const right = left + (widths[at] ?? 0);
  return (left >= -1 && right <= width + 1) || (left <= 1 && right >= width - 1);
}

it.each(Array.from({ length: 60 }, (_, nth) => nth + 1))("keeps the current tab in view: seed %i", (seed) => {
  let at = seed;
  /** A number below `most`, the same for the same seed. */
  const pick = (most: number): number => {
    at = (at * 48_271) % 2_147_483_647;
    return at % most;
  };
  [width, scrolled, widths] = [358, 0, NAMES.map((name) => name.length * 8 + 24)];
  let current = pick(NAMES.length);
  choose(current);
  let isKept = true;
  const did = [`${String(current)} at ${String(width)}`];
  for (let step = 0; step < 40; step += 1) {
    const doing = pick(4);
    if (doing === 0) {
      current = pick(NAMES.length);
      did.push(`chose ${String(current)}`);
      // A font come in, or a count, as the row's own scroll is on its way.
      const isChanged = width >= 24 && pick(2) === 0;
      if (isChanged)
        meanwhile = () => {
          width = WIDTHS.filter((each) => each >= 24)[pick(3)] ?? 358;
          scrolled = clamped(scrolled);
          did.push(`${String(width)} wide before that was told`);
        };
      choose(current);
      const isTold = isChanged && meanwhile === null;
      meanwhile = null;
      if (isTold) {
        resized();
        expect(isSeen(current), did.join("; ")).toBe(true);
      }
      // One chosen again is no choice: it is left where it was scrolled to.
      if (width >= 24) isKept = isSeen(current);
    } else if (doing === 1 && width >= 24) {
      scrollTo(pick(total()));
      isKept = isSeen(current);
      did.push(`scrolled to ${String(scrolled)}`);
    } else {
      if (doing === 2) width = WIDTHS[pick(WIDTHS.length)] ?? 358;
      else widths = widths.map((each, nth) => (nth === pick(NAMES.length) ? each + 8 : each));
      // The browser holds the row within its own ends before it tells of the change.
      scrolled = clamped(scrolled);
      did.push(`${String(width)} wide, tabs ${String(total())}`);
      resized();
      if (width >= 24 && isKept) expect(isSeen(current), did.join("; ")).toBe(true);
      if (width >= 24) isKept = isSeen(current);
    }
    if (width < 24) continue;
    const more = [scrolled > 1 && "start", total() - width - scrolled > 1 && "end"].filter(Boolean).join(" ");
    expect(row()?.dataset.more, did.join("; ")).toBe(more);
  }
});
