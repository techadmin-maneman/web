// A chart of bars (packages/ui/BarChart.tsx): the figures are read and the drawing is not; nought keeps its track and no
// figure at all has none; and a chart that is all nought, or past its whole, is drawn in its room.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BarChart, type Bar } from "../../packages/ui/BarChart.tsx";

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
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

const bar = (key: string, value: number | null): Bar => ({ key, label: key, value, shown: String(value ?? "None") });

/** Each line's bar: how long, "nought" for a track alone, or null for no track. */
function drawn(bars: readonly Bar[], outOf?: number): (string | null)[] {
  act(() => {
    root.render(createElement(BarChart, { label: "Reasons", bars, ...(outOf === undefined ? {} : { outOf }) }));
  });
  return [...page.querySelectorAll("li")].map((line) => {
    const track = line.querySelector('[aria-hidden="true"]');
    if (track === null) return null;
    return track.querySelector("span")?.style.getPropertyValue("--local-share") ?? "nought";
  });
}

describe("a chart of bars", () => {
  it("draws each bar as its share of the largest, nought as a track alone, and no figure as neither", () => {
    expect(drawn([bar("a", 8), bar("b", 2), bar("c", 0), bar("d", null)])).toEqual(["100%", "25%", "nought", null]);
  });

  it("reads each name with its figure, and not the drawing", () => {
    drawn([bar("a", 8), bar("d", null)]);
    expect(page.querySelector("figure")?.getAttribute("aria-label")).toBe("Reasons");
    expect([...page.querySelectorAll("li")].map((line) => line.textContent)).toEqual(["a8", "dNone"]);
  });

  it("draws none where every figure is nought, and no more than full past the whole", () => {
    expect(drawn([bar("a", 0), bar("b", 0)])).toEqual(["nought", "nought"]);
    expect(drawn([bar("a", 140), bar("b", 50), bar("c", -3)], 100)).toEqual(["100%", "50%", "nought"]);
  });
});
