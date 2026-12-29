// @vitest-environment jsdom
// A page's own parts: a figure's tile while it is read, once read and where it opens something, and the small ones a
// record's panel holds (packages/ui/StatTile.tsx); a named section of a page, who a request is about, and
// the head of a screen in the two apps.

import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CaseHead } from "../../packages/ui/CaseHead.tsx";
import { NoValue } from "../../packages/ui/NoValue.tsx";
import { ScreenHead } from "../../packages/ui/ScreenHead.tsx";
import { Section } from "../../packages/ui/Section.tsx";
import { StatTile, StatTiles } from "../../packages/ui/StatTile.tsx";
import { states } from "../../packages/ui/words.ts";

function drawn(part: ReactElement): HTMLElement {
  const page = document.createElement("div");
  page.innerHTML = renderToStaticMarkup(part);
  return page;
}

describe("a figure's tile", () => {
  it("is one link where it opens something, an arrow at the end of its name, and says no more than its figure", () => {
    const page = drawn(createElement(StatTile, { label: "Overdue", value: 4, to: "/tasks" }));
    const links = page.querySelectorAll("a, button");
    expect(links).toHaveLength(1);
    expect(page.firstElementChild).toBe(links[0]);
    expect(links[0]?.getAttribute("href")).toBe("/tasks");
    const [name, figure] = links[0]?.children ?? [];
    expect([name?.textContent, figure?.textContent]).toEqual(["Overdue", "4"]);
    expect(name?.lastElementChild?.tagName).toBe("svg");
    expect(name?.lastElementChild?.getAttribute("aria-hidden")).toBe("true");
  });

  it("has no arrow and is no link where it opens nothing", () => {
    const page = drawn(createElement(StatTile, { label: "Visits", value: 18 }));
    expect(page.querySelector("a, button, svg")).toBeNull();
  });

  it("says it is loading while it is on its way, and draws no dash", () => {
    const page = drawn(createElement(StatTile, { label: "Visits", value: null, note: "" }));
    expect(page.textContent).toBe(`Visits${states.loading}`);
    expect(page.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
  });

  it("keeps the dash for a figure there is none of, never said to be loading", () => {
    const page = drawn(createElement(StatTile, { label: "Lead time", value: createElement(NoValue) }));
    expect(page.textContent).toContain("—");
    expect(page.textContent).not.toContain(states.loading);
  });

  it("carries a short line beneath the figure where it has one", () => {
    expect(drawn(createElement(StatTile, { label: "Visits", value: 18, note: "6 done" })).textContent).toBe(
      "Visits186 done",
    );
    expect(drawn(createElement(StatTile, { label: "Visits", value: 18 })).textContent).toBe("Visits18");
  });
});

describe("a record's small figures", () => {
  it("are one list, each a name and then its figure", () => {
    const page = drawn(
      createElement(StatTiles, {
        size: "small",
        children: [
          createElement(StatTile, { key: "paid", size: "small", label: "Paid to date", value: "Rs. 31,000" }),
          createElement(StatTile, { key: "visits", size: "small", label: "Visits done", value: 1693 }),
        ],
      }),
    );
    expect(page.querySelectorAll("dl")).toHaveLength(1);
    expect([...page.querySelectorAll("dl > div > *")].map((each) => `${each.tagName} ${each.textContent}`)).toEqual([
      "DT Paid to date",
      "DD Rs. 31,000",
      "DT Visits done",
      "DD 1,693",
    ]);
  });
});

describe("a section of a page", () => {
  const section = (count: number) =>
    drawn(createElement(Section, { title: "Visits", count, children: createElement("p", null, "Sat 26 Dec") }));

  it("is named by its title alone, how many it holds beside it", () => {
    const page = section(1200);
    expect(page.querySelector("section")?.getAttribute("aria-label")).toBe("Visits");
    expect(page.querySelector("h2 > span")?.textContent).toBe("1,200");
    expect(page.textContent).toBe("Visits\u00a01,200Sat 26 Dec");
  });

  it("says no nought", () => {
    expect(section(0).textContent).toBe("VisitsSat 26 Dec");
  });
});

describe("who a request is about", () => {
  const name = createElement("a", { href: "/clients/1" }, "Rohan Mehta");

  it("is their name and what is left on one line, with no heading of its own", () => {
    const page = drawn(createElement(CaseHead, { title: name, end: "2 days left", sub: "Asked on 26 Dec" }));
    expect(page.querySelector("h1, h2, h3")).toBeNull();
    expect(page.textContent).toBe("Rohan Mehta2 days leftAsked on 26 Dec");
  });

  it("is a heading that names the case where its kind stands over it", () => {
    const page = drawn(
      createElement(CaseHead, { lead: "Dispute", title: name, titleId: "case-title", end: "2 days left" }),
    );
    expect(page.querySelector("h3")?.id).toBe("case-title");
    expect(page.textContent).toBe("Dispute2 days leftRohan Mehta");
  });
});

describe("the head of a screen in an app", () => {
  it("has one title and one Back, though the title is drawn again, small, as it scrolls away", () => {
    const page = drawn(createElement(ScreenHead, { size: "page", title: "Payments", line: "2 to pay", back: "/me" }));
    expect([...page.querySelectorAll("h1")].map((each) => each.textContent)).toEqual(["Payments"]);
    expect([...page.querySelectorAll("a, button")].map((each) => each.getAttribute("href"))).toEqual(["/me"]);
    const again = [...page.querySelectorAll("span")].filter((each) => each.textContent === "Payments");
    expect(again.map((each) => each.getAttribute("aria-hidden"))).toEqual(["true"]);
  });

  it("has no Back on a tab's own page", () => {
    expect(drawn(createElement(ScreenHead, { size: "tab", title: "Visits" })).querySelector("a, button")).toBeNull();
  });

  it("draws its bar once the title is above it, and not where the title is only out of sight below", () => {
    let tell: (entries: readonly object[]) => void = () => undefined;
    class Seen {
      constructor(told: typeof tell) {
        tell = told;
      }
      readonly observe = vi.fn();
      readonly disconnect = vi.fn();
    }
    vi.stubGlobal("IntersectionObserver", Seen);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const page = document.createElement("div");
    const root = createRoot(page);
    act(() => {
      root.render(createElement(ScreenHead, { size: "tab", title: "Visits" }));
    });
    const isDrawnWith = (isIntersecting: boolean, bottom: number) => {
      act(() => {
        tell([{ isIntersecting, boundingClientRect: { bottom } }]);
      });
      return page.querySelector("[data-away]") !== null;
    };
    expect(isDrawnWith(false, -20)).toBe(true);
    expect(isDrawnWith(true, 40)).toBe(false);
    expect(isDrawnWith(false, 900)).toBe(false);
    act(() => {
      root.unmount();
    });
    vi.unstubAllGlobals();
  });
});
