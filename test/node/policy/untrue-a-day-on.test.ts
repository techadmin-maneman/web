// What the words of a message may not say once it goes the day after it fell due (src/policy/time-words.ts).

import { describe, expect, it } from "vitest";
import { timesNamed, untrueADayOn, untrueNow } from "../../../src/policy/time-words.ts";

const TODAY = "2026-09-24";
const said = (text: string, day: string | null) => untrueNow(text, untrueADayOn(day, TODAY)) !== undefined;

describe("a message that goes the day after it fell due", () => {
  it.each([
    ["the day itself", "2026-09-24", { today: false, tomorrow: true, yesterday: false, कल: true }],
    ["the day before", "2026-09-23", { today: true, tomorrow: false, yesterday: false, कल: false }],
    ["two days before", "2026-09-22", { today: true, tomorrow: false, yesterday: true, कल: true }],
    ["a week on", "2026-10-01", { today: true, tomorrow: false, yesterday: false, कल: false }],
    ["about no day", null, { today: true, tomorrow: false, yesterday: false, कल: false }],
  ])("may not say what the wait made untrue, %s", (_which, day, untrue) => {
    const words = Object.keys(untrue);
    expect(Object.fromEntries(words.map((word) => [word, said(`It is ${word}, you know.`, day)]))).toEqual(untrue);
  });

  it("may ask something of today, and say what is soon or weeks ago", () => {
    for (const text of ["Call us today.", "Answer soon.", "It has been two weeks ago."])
      expect(said(text, "2026-09-22"), text).toBe(false);
  });

  it("still knows yesterday for a time named", () => {
    expect(timesNamed("How has it been since yesterday?")).toEqual([{ time: "yesterday", word: "yesterday" }]);
  });
});
