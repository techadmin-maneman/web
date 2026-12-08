// A day down the hours (packages/ui/DayColumn.tsx): a block as many rows as its five-minute steps, one starting inside
// the block before it starting where that one ends, one wholly inside it listed in its cell, and the minute it is now.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type DayBlock, DayColumn } from "../../packages/ui/DayColumn.tsx";

const visit = (key: string, start: number, minutes: number): DayBlock => ({
  key,
  start,
  minutes,
  look: "visit",
  title: `Visit ${key}`,
  to: `/jobs/${key}`,
});

const draw = (blocks: DayBlock[], now: number | null = null) =>
  renderToStaticMarkup(
    createElement(DayColumn, {
      label: "Thursday",
      from: 8 * 60,
      to: 12 * 60,
      hour: (minute: number) => `${String(minute / 60)}h`,
      blocks,
      now,
      nowLabel: "Now",
    }),
  );

/** The rows a block's cell spans, found by its words. */
function rowsOf(markup: string, words: string): number | null {
  const cell = [...markup.matchAll(/<td[^>]*rowSpan="(\d+)"[^>]*>(.*?)<\/td>/gi)].find((match) =>
    (match[2] ?? "").includes(words),
  );
  return cell === undefined ? null : Number(cell[1]);
}

describe("a day down the hours", () => {
  it("draws a visit as many rows as its five-minute steps, and every hour's time", () => {
    const markup = draw([visit("a", 9 * 60, 90)]);
    expect(rowsOf(markup, "Visit a")).toBe(18);
    for (const hour of ["8h", "9h", "10h", "11h", "12h"]) expect(markup).toContain(`>${hour}<`);
    expect(markup).toContain('href="/jobs/a"');
  });

  it("starts a block that would start inside the one before where that one ends", () => {
    const markup = draw([visit("a", 9 * 60, 60), visit("b", 9 * 60 + 30, 60)]);
    expect(rowsOf(markup, "Visit a")).toBe(12);
    expect(rowsOf(markup, "Visit b")).toBe(6);
  });

  // A 10-minute drive was two rows, its line "10 min · leave 1:50 pm" cut in half.
  it("draws a drive too short for its line as tall as the line, up into free time, then beneath a visit's words", () => {
    const drive = (start: number, minutes: number): DayBlock => ({
      key: `drive-${String(start)}`,
      start,
      minutes,
      look: "drive",
      title: `Drive ${String(minutes)}`,
    });
    expect(rowsOf(draw([drive(9 * 60 + 50, 10), visit("a", 10 * 60, 60)]), "Drive 10")).toBe(4);
    expect(rowsOf(draw([drive(9 * 60, 30), visit("a", 9 * 60 + 30, 60)]), "Drive 30")).toBe(6);
    const between = draw([visit("a", 9 * 60, 50), drive(9 * 60 + 50, 10), visit("b", 10 * 60, 60)]);
    expect(rowsOf(between, "Drive 10")).toBe(4);
    expect(rowsOf(between, "Visit a")).toBe(8);
    expect(rowsOf(between, "Visit b")).toBe(12);
  });

  it("leaves a visit the rows its words need, and draws no drive where there is no time for one", () => {
    const drive: DayBlock = { key: "drive", start: 9 * 60 + 30, minutes: 10, look: "drive", title: "Drive" };
    const short = draw([visit("a", 9 * 60, 30), drive, visit("b", 9 * 60 + 40, 60)]);
    expect(rowsOf(short, "Visit a")).toBe(6);
    expect(rowsOf(short, "Drive")).toBe(2);
    const none = draw([visit("a", 9 * 60, 60), { ...drive, start: 9 * 60 + 50 }, visit("b", 10 * 60, 60)]);
    expect(rowsOf(none, "Visit a")).toBe(12);
    expect(rowsOf(none, "Drive")).toBeNull();
  });

  it("draws a drive longer than the time since the visit before from that visit's end, and the visit whole", () => {
    // An hour's drive to the visit at 10:30, whose visit before started at 9:45.
    const drive: DayBlock = { key: "drive", start: 9 * 60 + 30, minutes: 60, look: "drive", title: "Drive" };
    const markup = draw([visit("a", 9 * 60 + 45, 30), drive, visit("b", 10 * 60 + 30, 60)]);
    expect(rowsOf(markup, "Visit a")).toBe(6);
    expect(rowsOf(markup, "Drive")).toBe(3);
    expect(rowsOf(markup, "Visit b")).toBe(12);
  });

  it("lists a block wholly inside the one before in that one's cell, so it is never undrawn", () => {
    const markup = draw([visit("a", 10 * 60, 90), visit("b", 10 * 60 + 30, 30)]);
    expect(rowsOf(markup, "Visit a")).toBe(18);
    expect(markup).toContain('href="/jobs/b"');
  });

  it("marks the minute it is now, which a screen reader hears", () => {
    expect(draw([], 9 * 60 + 15)).toContain(">Now<");
    expect(draw([visit("a", 9 * 60, 60)], 9 * 60 + 15)).toContain(">Now<");
    expect(draw([])).not.toContain(">Now<");
  });

  // A visit cut at the now-line kept its words and its link above the line alone, a sliver early in the visit, and
  // the part below covered them: the technician could neither read the visit on now nor open it from Schedule.
  it("keeps a visit whole with now inside it, its words and link on top, the now-line drawn over it at the minute", () => {
    const markup = draw([visit("a", 9 * 60 + 30, 90)], 9 * 60 + 35);
    expect(rowsOf(markup, "Visit a")).toBe(18);
    expect(markup.match(/href="\/jobs\/a"/g)).toHaveLength(1);
    expect(markup).toContain('viewBox="0 0 1 90"');
    expect(markup).toMatch(/<line[^>]*y1="5"[^>]*y2="5"/);
    expect(markup).toContain(">Now<");
  });
});
