// The day along the hours (packages/ui/DayTimeline.tsx): a row's name with its line and booked bar, a row that warns,
// a visit in its kind's look, the drive to it hatched before it, leave as a band, and a line down the day at the minute it
// is now.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DayTimeline, type TimelineRow } from "../../packages/ui/DayTimeline.tsx";
import { VisitBlock } from "../../packages/ui/VisitBlock.tsx";

const STEPS = [
  { key: "540", label: "9 am" },
  { key: "570", label: "" },
  { key: "600", label: "10 am" },
  { key: "630", label: "" },
];

const draw = (rows: TimelineRow[], at: number | null = null) =>
  renderToStaticMarkup(
    createElement(DayTimeline, {
      label: "Monday",
      labelledBy: "day",
      steps: STEPS,
      rows,
      now: at === null ? null : { at, time: "9:15 am", said: "Now, 9:15 am" },
    }),
  );

/** Where the lines drawn in a class stand, across the cell each is in. */
const linesOf = (markup: string, name: string) =>
  [...markup.matchAll(new RegExp(`<svg class="_${name}_[^>]*>(.*?)</svg>`, "g"))].flatMap(([, lines]) =>
    [...(lines ?? "").matchAll(/<line x1="([^"]+)"/g)].map(([, x]) => x),
  );

const IMRAN: TimelineRow = {
  key: "imran",
  head: "Imran Qureshi",
  meta: "2 visits · 3 h booked",
  load: 0.5,
  cells: [
    { key: "a", span: 2, look: "visits", children: "Arjun Sethi" },
    { key: "b", span: 2, look: "idle" },
  ],
};

describe("a day along the hours", () => {
  it("names a row with its line beneath, and how much of the day is booked as a bar", () => {
    const markup = draw([IMRAN]);
    expect(markup).toContain(">2 visits · 3 h booked<");
    expect(markup).toMatch(/<progress [^>]*max="100" value="50" aria-hidden="true"/);
  });

  it("warns by the name of a row nobody is on", () => {
    const nobody = draw([{ key: "none", head: "No technician", tone: "warning", cells: [] }]);
    expect(nobody).toMatch(/<th scope="row" class="[^" ]+ [^"]+">/);
    expect(draw([IMRAN])).toMatch(/<th scope="row" class="[^" ]+">/);
  });

  it("writes the time it is now at the head of its line, and says it once, on the day it is alone", () => {
    const today = draw([IMRAN], 0.5);
    expect(today).toMatch(/<caption><span[^>]*>Now, 9:15 am<\/span><\/caption>/);
    expect(today.match(/>9:15 am</g)).toHaveLength(1);
    expect(draw([IMRAN])).not.toMatch(/caption|9:15 am/);
  });

  it("keeps every visit of a stretch, one beneath another, each its own button", () => {
    const visit = (title: string) =>
      createElement(VisitBlock, { key: title, look: "service", size: "board", title, onOpen: () => undefined });
    const cells = [{ key: "both", span: 4, look: "visits" as const, children: [visit("Rohit M."), visit("Karan B.")] }];
    expect(draw([{ ...IMRAN, cells }]).match(/<button/g)).toHaveLength(2);
  });

  it("draws a line at the minute it is now, across a visit or an empty stretch, and none on another day", () => {
    const at = (now: number | null) => linesOf(draw([IMRAN], now), "now");
    expect(at(0.5)).toEqual(["25%"]);
    expect(at(2)).toEqual(["0%"]);
    expect(at(3.9)).toEqual(["95%"]);
    expect(at(null)).toEqual([]);
    expect(draw([IMRAN], 0.5)).toMatch(/Arjun Sethi<\/div><svg[^>]* aria-hidden="true"/);
  });

  it("marks each hour in its head and down the stretches nothing fills, and never across a visit", () => {
    expect(linesOf(draw([IMRAN]), "hour")).toEqual(["0%", "0%", "0%"]);
    const free: TimelineRow = { key: "free", head: "Faizan Ali", cells: [{ key: "all", span: 4, look: "idle" }] };
    expect(linesOf(draw([free]), "hour")).toEqual(["0%", "0%", "0%", "50%"]);
  });

  it("hatches the drive to a visit before it, through a free start, and never over the visit before", () => {
    /** Where each cell's hatch begins, and how much of the cell it takes. */
    const hatched = (cells: TimelineRow["cells"]) =>
      [...draw([{ key: "imran", head: "Imran Qureshi", cells }]).matchAll(/<rect x="([^"]+)" width="([^"]+)"/g)].map(
        ([, x, width]) => [x, width],
      );
    const visit = (drive?: number) => ({ key: "visit", span: 1, look: "visits" as const, drive });
    const open = (key: string, span: number, look: "idle" | "free" = "idle") => ({ key, span, look });
    expect(hatched([open("a", 3), visit(0.75)])).toEqual([["75%", "25%"]]);
    expect(hatched([open("a", 2), open("b", 1, "free"), visit(1.5)])).toEqual([
      ["75%", "25%"],
      ["0%", "100%"],
    ]);
    expect(hatched([open("a", 1), { key: "before", span: 1, look: "visits" }, open("b", 1), visit(3)])).toEqual([
      ["0%", "100%"],
    ]);
    expect(hatched([visit(1), { ...visit(1), key: "next" }, open("a", 2)])).toEqual([]);
    expect(hatched([open("a", 3), visit()])).toEqual([]);
  });

  it("makes every step as wide as the next, so the line falls at its time in each row", () => {
    const css = readFileSync("packages/ui/day-timeline.module.css", "utf8");
    expect(css).toMatch(/\.timeline \{[^}]*table-layout: fixed;/);
    expect(draw([IMRAN])).toMatch(/<colgroup><col class="[^"]+"\/><col class="[^"]+" span="4"\/><\/colgroup>/);
  });
});

describe("the days a visit can be booked on", () => {
  it("say beneath each day how many starts are free, where they say it", async () => {
    const { DateStrip } = await import("../../packages/ui/DateStrip.tsx");
    const day = { date: "2026-11-03", weekday: "Tue", number: "3", label: "Tuesday 3 November", open: true };
    const strip = (note?: string) =>
      renderToStaticMarkup(
        createElement(DateStrip, { name: "day", days: [{ ...day, note }], chosen: null, onChoose: () => undefined }),
      );
    expect(strip("4 free")).toMatch(/<span class="[^"]+" aria-hidden="true">4 free<\/span>/);
    expect(strip()).not.toContain("free");
  });
});
