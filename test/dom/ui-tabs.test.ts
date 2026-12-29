// Tabs (packages/ui/Tabs.tsx): links stay links, tabs have a browser's own keys and name what they show, a count keeps
// its room before it comes, and the row scrolls to the current one by itself.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TAB, TabCount, TabList, TabPanel, Tabs } from "../../packages/ui/Tabs.tsx";

type City = "Gurgaon" | "Navi Mumbai" | "Pune";
const CITIES: readonly (readonly [City, string])[] = [
  ["Gurgaon", "Gurgaon"],
  ["Navi Mumbai", "Navi Mumbai"],
  ["Pune", "Pune"],
];

function Cities({ start }: { readonly start: City }) {
  const [city, setCity] = useState(start);
  return createElement(
    "div",
    null,
    createElement(TabList<City>, { name: "city", label: "Cities", tabs: CITIES, value: city, onChange: setCity }),
    createElement(TabPanel, { name: "city", tab: city, children: `In ${city}` }),
  );
}

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});

const tabs = () => [...host.querySelectorAll<HTMLElement>('[role="tab"]')];
const chosen = () => tabs().find((tab) => tab.getAttribute("aria-selected") === "true");
const stops = () => tabs().filter((tab) => tab.tabIndex === 0);

function press(key: string, held: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...held });
  act(() => {
    document.activeElement?.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

const draw = (start: City) => {
  act(() => {
    root.render(createElement(Cities, { start }));
  });
  chosen()?.focus();
};

describe("tabs that change the page in place", () => {
  it("have one Tab stop, on the one chosen", () => {
    draw("Navi Mumbai");
    expect(stops()).toEqual([chosen()]);
    expect(chosen()?.textContent).toBe("Navi Mumbai");
  });

  it.each([
    ["ArrowRight", "Navi Mumbai", "Pune"],
    ["ArrowRight", "Pune", "Gurgaon"],
    ["ArrowLeft", "Gurgaon", "Pune"],
    ["Home", "Pune", "Gurgaon"],
    ["End", "Gurgaon", "Pune"],
  ] as const)("%s goes from %s to %s, and chooses it", (key, from, to) => {
    draw(from);
    expect(press(key)).toBe(true);
    expect(chosen()?.textContent).toBe(to);
    expect(document.activeElement).toBe(chosen());
    expect(stops()).toEqual([chosen()]);
  });

  it("leave the page its own keys: up and down, and the browser's Back", () => {
    draw("Navi Mumbai");
    for (const key of ["ArrowUp", "ArrowDown"]) expect(press(key), key).toBe(false);
    expect(press("ArrowLeft", { altKey: true })).toBe(false);
    expect(chosen()?.textContent).toBe("Navi Mumbai");
  });

  it("name their panel, and it them, a name of two words too", () => {
    draw("Navi Mumbai");
    const panel = host.querySelector('[role="tabpanel"]');
    expect(chosen()?.getAttribute("aria-controls")).toBe(panel?.id);
    expect(document.getElementById(panel?.getAttribute("aria-labelledby") ?? "")).toBe(chosen());
    expect(tabs().filter((tab) => tab.hasAttribute("aria-controls"))).toHaveLength(1);
  });
});

describe("tabs that are pages", () => {
  const links = (current: string) =>
    createElement(Tabs, {
      label: "Client",
      children: ["Visits", "Photos", "History"].map((name) =>
        createElement(
          "a",
          { key: name, href: `#${name}`, className: TAB, "aria-current": name === current ? "page" : undefined },
          name,
        ),
      ),
    });

  it("stay links in a navigation, each a Tab stop", () => {
    const markup = renderToStaticMarkup(links("Photos"));
    expect(markup).toMatch(/^<nav[^>]* aria-label="Client"/);
    expect(markup).not.toMatch(/role="tab|tabindex/);
  });

  /** The row is 100 wide; its tabs 60 each, one after another, moved by how far it is scrolled. */
  function measured(width = () => 100) {
    const row = () => host.querySelector<HTMLElement>("nav > div");
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const at = [...host.querySelectorAll("a")].indexOf(this as HTMLAnchorElement);
      return at === -1 ? new DOMRect(0, 0, width(), 48) : new DOMRect(at * 60 - (row()?.scrollLeft ?? 0), 0, 60, 48);
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(width);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(180);
    return row;
  }
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens with the current one in the middle, and says which edges have more", () => {
    const row = measured();
    act(() => {
      root.render(links("Photos"));
    });
    expect(row()?.scrollLeft).toBe(40);
    expect(row()?.dataset.more).toBe("start end");
  });

  it("moves to one chosen though it was in sight", () => {
    const row = measured();
    act(() => {
      root.render(links("Visits"));
    });
    const to = vi.fn();
    Object.assign(row() ?? {}, { scrollTo: to, scrollLeft: 30 });
    act(() => {
      root.render(links("Photos"));
    });
    expect(to).toHaveBeenCalledWith({ left: 40, behavior: "smooth" });
  });

  it("moves to one the keyboard reaches, part of it past the edge", () => {
    const row = measured();
    act(() => {
      root.render(links("Visits"));
    });
    const to = vi.fn();
    Object.assign(row() ?? {}, { scrollTo: to });
    press("Tab");
    host.querySelectorAll("a")[1]?.focus();
    expect(to).toHaveBeenCalledWith({ left: 40, behavior: "smooth" });
  });

  it("brings the current one back whole, once a row narrower than it is wide again", () => {
    let width = 100;
    let sized: () => void = () => undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(tell: () => void) {
          sized = tell;
        }
        observe = () => undefined;
        disconnect = () => undefined;
      },
    );
    const row = measured(() => width);
    act(() => {
      root.render(links("Photos"));
    });
    for (width of [50, 100]) sized();
    expect(row()?.scrollLeft).toBe(40);
    // Too narrow for any tab, as a browser makes the page for a moment to draw it whole: nothing moves.
    width = 1;
    sized();
    expect(row()?.scrollLeft).toBe(40);
  });
});

describe("a tab's count", () => {
  const count = (many: number | null) => renderToStaticMarkup(createElement(TabCount, { count: many }));

  it("keeps its room before it comes, and says nought and a hundred whole", () => {
    expect(count(null)).toMatch(/^<span class="[^"]+"><\/span>$/);
    expect(/class="[^"]+"/.exec(count(null))?.[0]).toBe(/class="[^"]+"/.exec(count(7))?.[0]);
    expect(count(0)).toContain(">0<");
    expect(count(1280)).toContain(">1,280<");
  });
});
