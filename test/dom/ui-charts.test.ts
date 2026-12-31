// A chart of bars (packages/ui/BarChart.tsx): the figures are read and the drawing is not; nought keeps its track and no
// figure at all has none; and a chart that is all nought, or past its whole, is drawn in its room. A column a day
// (ColumnChart.tsx), as high as its parts add up to, and a whole as one bar (ShareBar.tsx), whose tones are never gold.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { BarChart, type Bar } from "../../packages/ui/BarChart.tsx";
import { ColumnChart, type Column } from "../../packages/ui/ColumnChart.tsx";
import { ShareBar } from "../../packages/ui/ShareBar.tsx";

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = () => undefined;
      disconnect = () => undefined;
    },
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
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

describe("a column a day", () => {
  const day = (at: number, soft: number, strong: number, was: number | null = null): Column => ({
    ...{ key: String(at), day: `2027-09-0${String(at)}`, was },
    parts: [
      { key: "soft", tone: "soft", value: soft },
      { key: "strong", tone: "strong", value: strong },
    ],
  });
  /** Each day's parts from the foot up: where it starts above the foot, how high it is, and whether its top is round. */
  const columns = (days: readonly Column[]) => {
    act(() => {
      root.render(createElement(ColumnChart, { columns: days, written: String }));
    });
    const foot = Number(page.querySelector("svg > rect")?.getAttribute("y"));
    return [...page.querySelectorAll("svg > g")].map((each) =>
      [...each.querySelectorAll("path")].map((part) => {
        const [, bottom = "", straight = "", r = ""] =
          /^M\S+ (\S+)v-([\d.]+)a([\d.]+) /.exec(part.getAttribute("d") ?? "") ?? [];
        return { from: foot - Number(bottom), high: Number(straight) + Number(r), round: Number(r) > 0 };
      }),
    );
  };

  it("stands a day's parts on each other, 2 px apart, as high together as their sum", () => {
    expect(columns([day(1, 60, 100), day(2, 80, 0), day(3, 0, 40), day(4, 0, 0)])).toEqual([
      [
        { from: 0, high: 60, round: false },
        { from: 62, high: 98, round: true },
      ],
      [{ from: 0, high: 80, round: true }],
      [{ from: 0, high: 40, round: true }],
      [],
    ]);
    expect([...page.querySelectorAll("text:first-child")].map((figure) => figure.textContent)).toEqual([
      ...["160", "80", "40", "0"],
    ]);
  });

  it("marks what the days before came to only where there are any, and is never read out", () => {
    columns([day(1, 60, 100, 0), day(2, 60, 100)]);
    expect(page.querySelectorAll("g > rect")).toHaveLength(1);
    expect(page.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("a whole as one bar", () => {
  const parts = [
    { key: "a", value: 3, tone: "done" },
    { key: "b", value: 0, tone: "edge" },
    { key: "c", value: 1, tone: "attention" },
  ] as const;
  const bar = (props: Partial<Parameters<typeof ShareBar>[0]> = {}) => {
    act(() => {
      root.render(createElement(ShareBar, { parts, ...props }));
    });
    return [...page.querySelectorAll<HTMLElement>("span > span")].map((part) => ({
      share: part.style.getPropertyValue("--local-share"),
      faint: part.className.includes("unlit"),
    }));
  };

  it("draws a part for each share above nought, and what is left to the most", () => {
    expect(bar().map(({ share }) => share)).toEqual(["3", "1"]);
    expect(bar({ of: 10 }).map(({ share }) => share)).toEqual(["3", "1", "6"]);
  });

  it("keeps the parts lit, and draws the rest faint", () => {
    expect(bar({ lit: ["c"] }).map(({ faint }) => faint)).toEqual([true, false]);
    expect(bar().map(({ faint }) => faint)).toEqual([false, false]);
  });
});

it("takes no chart's colour from the brand's gold, in light or dark", () => {
  const tones = readFileSync("packages/ui/chart-tones.module.css", "utf8");
  const roles = new Set([...tones.matchAll(/var\((--[\w-]+)\)/g)].map(([, role = ""]) => role));
  expect(roles.size).toBeGreaterThan(5);
  const themes = ["packages/brand/tokens.css", "apps/ops/src/styles/theme.css"].map((file) =>
    readFileSync(file, "utf8"),
  );
  for (const role of roles) {
    const given = themes.flatMap((css) => [...css.matchAll(new RegExp(`${role}:([^;]+);`, "g"))].map(([, to]) => to));
    expect(given.length, role).toBeGreaterThan(0);
    expect(given.join(" "), role).not.toMatch(/brass|gold|--ui-accent|--ui-strong/);
  }
});
