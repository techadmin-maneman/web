// A day down the hours (packages/ui/DayColumn.tsx): a block as many rows as its five-minute steps and never fewer than a
// finger or its words need, one starting inside the block before it starting where that one ends and saying its own time,
// every block drawn, the hours in step beside them, and the minute it is now.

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

const drive = (start: number, minutes: number): DayBlock => ({
  key: `drive-${String(start)}`,
  start,
  minutes,
  look: "drive",
  title: `Drive ${String(minutes)}`,
});

/** The rows each hour's time spans, in order. */
const hoursIn = (markup: string) =>
  [...markup.matchAll(/<th[^>]*rowSpan="(\d+)"[^>]*>/gi)].map((match) => Number(match[1]));

/** Every row the table has but its last, which closes the day. */
const rowsIn = (markup: string) => [...markup.matchAll(/<tr/g)].length - 1;

/** The rows its cells span, which are the table's when no cell stands in another's place. */
const spanned = (markup: string) =>
  [...markup.matchAll(/<td[^>]*rowSpan="(\d+)"/gi)].reduce((sum, match) => sum + Number(match[1]), 0);

describe("a day down the hours", () => {
  it("draws a visit as many rows as its five-minute steps, and every hour's time", () => {
    const markup = draw([visit("a", 9 * 60, 90)]);
    expect(rowsOf(markup, "Visit a")).toBe(18);
    for (const hour of ["8h", "9h", "10h", "11h", "12h"]) expect(markup).toContain(`>${hour}<`);
    expect(markup).toContain('href="/jobs/a"');
  });

  it("starts a block that would start inside the one before where that one ends", () => {
    const markup = draw([visit("a", 9 * 60, 60), visit("b", 9 * 60 + 30, 60)]);
    expect(rowsOf(markup, "Visit a")).toBe(16);
    expect(rowsOf(markup, "Visit b")).toBe(16);
    expect(markup).toContain("9.5h");
  });

  // A 10-minute drive was two rows, its line cut in half and too small for a gloved finger.
  it("gives a short drive ten rows, from the minute it starts, and takes none from the visit before it", () => {
    const markup = draw([visit("a", 9 * 60, 50), drive(9 * 60 + 50, 10), visit("b", 10 * 60, 60)]);
    expect(rowsOf(markup, "Visit a")).toBe(16);
    expect(rowsOf(markup, "Drive 10")).toBe(10);
    expect(rowsOf(markup, "Visit b")).toBe(16);
    // The added rows are the nine o'clock hour's: six of the visit's, eight of the drive's.
    expect(hoursIn(markup)).toEqual([12, 26, 16, 12]);
    expect(rowsOf(draw([drive(9 * 60, 90)]), "Drive 90")).toBe(18);
  });

  it("draws a drive there is no time for, before the visit it leads to", () => {
    const markup = draw([visit("a", 9 * 60, 60), drive(9 * 60 + 50, 10), visit("b", 10 * 60, 60)]);
    expect(rowsOf(markup, "Visit a")).toBe(16);
    expect(rowsOf(markup, "Drive 10")).toBe(10);
    expect(rowsOf(markup, "Visit b")).toBe(16);
    expect(hoursIn(markup)).toEqual([12, 26, 16, 12]);
    expect(markup.indexOf("Drive 10")).toBeLessThan(markup.indexOf("Visit b"));
  });

  it("draws a drive longer than the time since the visit before from that visit's end, and the visit whole", () => {
    // An hour's drive to the visit at 10:30, whose visit before started at 9:30.
    const markup = draw([visit("a", 9 * 60 + 15, 60), drive(9 * 60 + 30, 60), visit("b", 10 * 60 + 30, 60)]);
    expect(rowsOf(markup, "Visit a")).toBe(16);
    expect(rowsOf(markup, "Drive 60")).toBe(10);
    expect(rowsOf(markup, "Visit b")).toBe(16);
  });

  it("draws each of two visits at one time, and each one's drive, the second saying when it starts", () => {
    const markup = draw([
      drive(9 * 60, 30),
      visit("a", 9 * 60 + 30, 60),
      drive(9 * 60 + 10, 20),
      visit("b", 9 * 60 + 30, 60),
    ]);
    for (const words of ["Drive 30", "Visit a", "Drive 20", "Visit b"]) expect(rowsOf(markup, words)).not.toBeNull();
    expect(rowsOf(markup, "Visit b")).toBe(16);
    expect(markup.match(/9\.5h/g)).toHaveLength(1);
  });

  it("draws a block wholly inside the one before after it, in rows of its own", () => {
    const markup = draw([visit("a", 10 * 60, 90), visit("b", 10 * 60 + 30, 30)]);
    expect(rowsOf(markup, "Visit a")).toBe(18);
    expect(rowsOf(markup, "Visit b")).toBe(16);
    expect(markup).toContain('href="/jobs/b"');
  });

  it("keeps the hours and the blocks to the same rows, whatever is added", () => {
    const days = [
      [drive(8 * 60, 0), visit("a", 8 * 60, 30), visit("b", 8 * 60, 30)],
      [visit("a", 9 * 60, 60), drive(10 * 60, 0), visit("b", 10 * 60, 30), visit("c", 10 * 60 + 30, 30)],
      [visit("a", 11 * 60 + 30, 30), visit("b", 11 * 60 + 30, 30)],
      [drive(8 * 60 + 50, 20), visit("a", 9 * 60 + 10, 60)],
    ];
    for (const blocks of days) {
      const markup = draw(blocks, 9 * 60);
      expect(spanned(markup)).toBe(rowsIn(markup));
      expect(hoursIn(markup).reduce((sum, rows) => sum + rows, 0)).toBe(rowsIn(markup));
      expect(hoursIn(markup)).toHaveLength(4);
      expect(markup.match(/>Now</g)).toHaveLength(1);
    }
  });

  it("places the line for now by the block's rows, those added to a short one counted", () => {
    const markup = draw([drive(8 * 60 + 50, 20)], 8 * 60 + 55);
    expect(markup).toContain('viewBox="0 0 1 50"');
    expect(markup).toMatch(/<line[^>]*y1="5"[^>]*y2="5"/);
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
