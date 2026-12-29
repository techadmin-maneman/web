// The board's Day view (apps/ops/src/lib/day-cells.ts): a technician's day as half hours, a visit spanning the
// half hours it holds, a free start its own, and the time between run together.

import { describe, expect, it } from "vitest";
import { cellsOf, hourLabel, minuteOfDay, stepsOf } from "../../../../apps/ops/src/lib/day-cells.ts";

describe("a technician's day on the board", () => {
  it("reads an instant as its minute of India's day", () => {
    expect(minuteOfDay("2026-09-22T06:00:00.000Z")).toBe(11 * 60 + 30);
  });

  it("labels each hour, and a day run past midnight with the next day's hours", () => {
    expect(hourLabel(9 * 60)).toBe("9:00 am");
    expect(hourLabel(9 * 60 + 30)).toBe("");
    const late = stepsOf([{ from: 23 * 60 + 35, to: 25 * 60 + 35 }]);
    expect(late.at(-1)).toBe(25 * 60 + 30);
    expect(
      late
        .map(hourLabel)
        .filter((label) => label !== "")
        .slice(-3),
    ).toEqual(["11:00 pm", "12:00 am", "1:00 am"]);
  });

  it("runs from 8 am to 8 pm, wider where a visit falls outside", () => {
    expect(stepsOf([])).toHaveLength(24);
    const steps = stepsOf([{ from: 7 * 60 + 15, to: 9 * 60 }]);
    expect(steps[0]).toBe(7 * 60);
    expect(steps.at(-1)).toBe(19 * 60 + 30);
  });

  it("fits a drawer's day to what is in it, a start at the end taking its own step", () => {
    expect(
      stepsOf(
        [
          { from: 12 * 60, to: 12 * 60 },
          { from: 16 * 60, to: 16 * 60 },
        ],
        true,
      ),
    ).toEqual([12 * 60, 12 * 60 + 30, 13 * 60, 13 * 60 + 30, 14 * 60, 14 * 60 + 30, 15 * 60, 15 * 60 + 30, 16 * 60]);
  });

  it("spans a visit over its half hours, gives a free start its own, and runs the rest together", () => {
    const steps = stepsOf([]);
    const visit = { from: 9 * 60, to: 10 * 60 + 30, name: "Rohit" };
    const start = { at: 11 * 60, time: "11:00" };
    const cells = cellsOf(steps, [visit], [start]);
    expect(cells.map((cell) => [cell.kind, cell.from, cell.span])).toEqual([
      ["idle", 8 * 60, 2],
      ["busy", 9 * 60, 3],
      ["idle", 10 * 60 + 30, 1],
      ["free", 11 * 60, 1],
      ["idle", 11 * 60 + 30, 17],
    ]);
    expect(cells.reduce((sum, cell) => sum + cell.span, 0)).toBe(steps.length);
  });

  it("draws a visit over another's time from where the first ends", () => {
    const steps = stepsOf([]);
    const cells = cellsOf(
      steps,
      [
        { from: 9 * 60, to: 10 * 60 },
        { from: 9 * 60 + 30, to: 11 * 60 },
      ],
      [],
    );
    expect(cells.filter((cell) => cell.kind === "busy").map((cell) => [cell.from, cell.span])).toEqual([
      [9 * 60, 2],
      [10 * 60, 2],
    ]);
  });

  it("draws every visit once, one inside another's half hours in that one's cell", () => {
    const steps = [540, 570, 600, 630];
    const long = { from: 540, to: 630, name: "long" };
    const inside = { from: 570, to: 600, name: "inside" };
    const same = { from: 540, to: 555, name: "same half hour" };
    const past = { from: 600, to: 660, name: "past its end" };
    const cells = cellsOf(steps, [long, inside, same, past], []);
    const drawn = cells.flatMap((cell) =>
      cell.kind === "busy" ? [[cell.busy.name, ...cell.within.map(({ name }) => name)]] : [],
    );
    expect(drawn).toEqual([["long", "same half hour", "inside"], ["past its end"]]);
  });
});
