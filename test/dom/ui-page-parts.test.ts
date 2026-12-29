// @vitest-environment jsdom
// A page's own parts: a figure's tile while it is read, once read and where it opens something, and the small ones a
// record's panel holds (packages/ui/StatTile.tsx).

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NoValue } from "../../packages/ui/NoValue.tsx";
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
