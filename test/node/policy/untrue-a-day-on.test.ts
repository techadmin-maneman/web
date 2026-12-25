// What the words of a message may not say once it goes the day after it fell due (src/policy/time-words.ts).

import { describe, expect, it } from "vitest";
import { addDays } from "../../../src/lib/india-time.ts";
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

  /** Ways to say how far off a day is, by how far off it was as the message fell due. */
  const COUNTED: readonly (readonly [number, readonly string[]])[] = [
    [
      1,
      [
        "in 1 day",
        "in a day",
        "a day to go",
        "one day left",
        "one more day",
        "in 24 hours",
        "एक दिन में",
        "1 दिन बाकी",
      ],
    ],
    [
      2,
      ["in 2 days", "in two days' time", "in just 2 days", "in a couple of days", "2 days to go", "Only two days left"],
    ],
    [2, ["two more days", "2 days away", "you have 2 days", "the day after tomorrow", "2 days later", "in 48 hours"]],
    [
      2,
      ["दो दिन में", "2 दिन में", "२ दिन में", "दो ही दिन में", "दो दिनों में", "दो दिन बाद", "दो दिन के बाद", "परसों"],
    ],
    [2, ["दो दिन बचे हैं", "2 दिन रह गए", "दो दिन बाक़ी", "दो और दिन", "48 घंटे में"]],
    [3, ["in 3 days", "three days left", "तीन दिन में", "नरसों"]],
    [6, ["in six days", "छह दिन में", "छः दिन में"]],
    [12, ["in 12 days", "twelve days to go", "बारह दिन में", "१२ दिन में"]],
    [15, ["in 15 days", "15 दिन में"]],
    [-1, ["1 day ago", "a day ago", "one day on", "एक दिन पहले", "24 hours ago"]],
    [-2, ["2 days ago", "two days ago", "the day before yesterday", "2 days later", "it has been 2 days"]],
    [-2, ["दो दिन पहले", "2 दिन पहले", "दो दिन बाद", "दो दिन के बाद", "दो दिन हो गए", "परसों"]],
    [-10, ["ten days ago", "10 days on", "दस दिन पहले"]],
  ];
  const DAYS_OFF = [...new Set(COUNTED.map(([days]) => days))];

  it.each(COUNTED)("counts no days to a day that was %i off: %s", (days, ways) => {
    for (const way of ways) {
      const text = `नमस्ते {{1}}, ${way}. See {{3}}`;
      expect(said(text, addDays(TODAY, days - 1)), way).toBe(true);
      expect(
        timesNamed(text).some(({ time }) => time === "yesterday"),
        way,
      ).toBe(way.includes("yesterday"));
    }
  });

  it("may count days that were never right of its day, or in a flow about none", () => {
    for (const [days, ways] of COUNTED)
      for (const way of ways) {
        const others = DAYS_OFF.filter((other) => !COUNTED.some(([same, as]) => same === other && as.includes(way)));
        // "The day after tomorrow" and "the day before yesterday" say those words too, by which they are held on that day.
        const far = others.filter((other) => !/morrow|yesterday/.test(way) || Math.abs(other) > 2);
        for (const other of far) expect(said(way, addDays(TODAY, other - 1)), `${way}, ${String(other)}`).toBe(false);
        expect(said(way, null), `${way}, of ${String(days)}`).toBe(false);
      }
  });

  it.each([2, -2, 3, 1, -1])("may say what a day does not make untrue, of a day %i off", (days) => {
    for (const text of [
      ...["in a few days", "in 2-3 days", "2-3 days to go", "one or two days ago", "in a day or two", "within 2 days"],
      ...["in 2 weeks", "two weeks ago", "3 months ago", "for the next 2 days", "It lasts 2 days", "22 days ago"],
      ...[
        "in 12 days",
        "in 2.5 days",
        "Visit 2, days to go",
        "कुछ दिन में",
        "एक-दो दिन में",
        "दो-तीन दिन में",
        "दो दिन के अंदर",
      ],
      ...["दो हफ़्ते में", "दो महीने पहले", "अगले दो दिन"],
    ])
      expect(said(text, addDays(TODAY, days - 1)), text).toBe(false);
  });

  it("still knows yesterday for a time named", () => {
    expect(timesNamed("How has it been since yesterday?")).toEqual([{ time: "yesterday", word: "yesterday" }]);
  });
});
