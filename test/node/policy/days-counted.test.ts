// Which counts of days a message may not make once it goes the day after it fell due (src/policy/days-counted.ts): the one
// that was right of its day then, however it is put, and no other.

import { describe, expect, it } from "vitest";
import { countsDays } from "../../../src/policy/days-counted.ts";
import { addDays } from "../../../src/lib/india-time.ts";
import { timesNamed, untrueADayOn, untrueNow } from "../../../src/policy/time-words.ts";

const TODAY = "2026-09-24";
/** Whether a text is held back in a message that fell due the day before, about a day so far off then. */
const isHeld = (text: string, days: number) =>
  untrueNow(text, untrueADayOn(addDays(TODAY, days - 1), TODAY)) !== undefined;

const ENGLISH = [
  ...["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen"],
  ...["fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty", "twenty-one", "twenty two"],
  ...["twenty-three", "twenty-four", "twenty-five", "twenty-six", "twenty-seven", "twenty-eight", "twenty-nine"],
  ...["thirty", "thirty-one"],
];
const HINDI = [
  ...[
    "एक",
    "दो",
    "तीन",
    "चार",
    "पाँच",
    "छह",
    "सात",
    "आठ",
    "नौ",
    "दस",
    "ग्यारह",
    "बारह",
    "तेरह",
    "चौदह",
    "पंद्रह",
    "सोलह",
  ],
  ...["सत्रह", "अठारह", "उन्नीस", "बीस", "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस"],
  ...["उनतीस", "तीस", "इकतीस"],
];
const inHindiFigures = (count: number) => String(count).replace(/\d/g, (figure) => "०१२३४५६७८९".charAt(Number(figure)));
/** Every way of writing so many days. */
const written = (count: number): string[] => [
  `${String(count)} days`,
  `${ENGLISH[count - 1] ?? ""} days`,
  `${String(count * 24)} hours`,
  `${String(count)} दिन`,
  `${inHindiFigures(count)} दिन`,
  `${HINDI[count - 1] ?? ""} दिन`,
];
const COUNTS = ENGLISH.map((_, at) => at + 1);

describe("a count of days in a message that goes the day after it fell due", () => {
  it.each([1, -1])(
    "is held back by its number alone, in figures and words, 1 to 31, on side %i",
    (side) => {
      const wrong = COUNTS.flatMap((of) =>
        COUNTS.flatMap((day) =>
          written(of)
            .filter((words) => countsDays(`नमस्ते {{1}}, ${words}. {{2}}`, side * day) !== (of === day))
            .map((words) => `${words}, of a day ${String(side * day)} off`),
        ),
      );
      expect(wrong).toEqual([]);
    },
    30_000,
  );

  it.each([
    [
      1,
      [
        "in a day",
        "a day to go",
        "within a day",
        "one day left",
        "one more day",
        "1 day more",
        "एक दिन में",
        "tomorrow",
      ],
    ],
    [
      2,
      ["in 2 days", "in two days' time", "in just 2 days", "in a couple of days", "Only two days left", "2 more days"],
    ],
    [2, ["just 2 days before they end", "last 2 days to use them", "only 2 days to use them", "in the next 2 days"]],
    [
      2,
      [
        "within 2 days",
        "valid for 2 days",
        "2 days are left",
        "2 full days",
        "a 2-day offer",
        "the day after tomorrow",
      ],
    ],
    [
      2,
      [
        "they end in *2 days*",
        "*2* days left",
        "_two_ days",
        "in 2\n days",
        "in\u00a02\u00a0days",
        "2\u200b days",
        "Days left: 2",
      ],
    ],
    [
      2,
      [
        "दो दिन में",
        "दो ही दिन",
        "दो दिनों में",
        "आख़िरी दो दिन",
        "सिर्फ़ दो दिन",
        "दो दिन के अंदर",
        "आपके पास दो दिन हैं",
      ],
    ],
    [2, ["दो और दिन", "अगले दो दिन", "परसों", "48 घंटे में", "दिन बाक़ी: 2", "*दो* दिन"]],
    [3, ["तीन दिन में", "नरसों"]],
    [-1, ["a day ago", "one day on", "it has been a day", "last night", "last evening", "एक दिन पहले"]],
    [-2, ["2 days ago", "the day before yesterday", "2 days after your visit", "it has been 2 days", "two days on"]],
    [-2, ["दो दिन पहले", "दो दिन हुए", "दो दिन हो गए", "परसों"]],
  ])("is held back however it is put, of a day %i off: %s", (days, ways) => {
    for (const way of ways) expect(isHeld(`नमस्ते {{1}}, ${way}. See {{3}}`, days), way).toBe(true);
  });

  it.each([
    ["2-3 days", { 1: false, 2: true, 3: false }],
    ["1 to 2 days", { 1: true, 2: false, 3: false }],
    ["in a day or two", { 1: true, 2: false, 3: false }],
    ["दो-तीन दिन", { 1: false, 2: true, 3: false }],
    ["दो तीन दिन", { 1: false, 2: true, 3: false }],
    ["2-3 days ago", { [-1]: false, [-2]: false, [-3]: true }],
    ["one or two days ago", { [-1]: false, [-2]: true, [-3]: false }],
    ["a day or two ago", { [-1]: false, [-2]: true, [-3]: false }],
  ])("is held back in a range only once the range is untrue: %s", (text, held) => {
    const read = Object.keys(held).map((days) => [days, isHeld(text, Number(days))]);
    expect(Object.fromEntries(read)).toEqual(held);
  });

  it.each([1, -1, 2, -2, 3])("leaves alone what a day does not make untrue, of a day %i off", (days) => {
    for (const text of [
      ...[
        "in a few days",
        "in 2 weeks",
        "two weeks ago",
        "3 months ago",
        "22 days",
        "in 12 days",
        "2.5 days",
        "12.2 days",
      ],
      ...[
        "in 2 working days",
        "Visit 2, days to go",
        "twice a day",
        "Have a great day",
        "any time of the day",
        "every day",
      ],
      ...["2 visits in 5 days", "कुछ दिन में", "दो हफ़्ते में", "दो महीने पहले", "दिन में दो बार", "आपके दो विज़िट"],
    ])
      expect(isHeld(text, days), text).toBe(false);
  });

  it("is of no day in a flow about none, or on the very day", () => {
    for (const text of ["in 2 days", "दो दिन में"]) {
      expect(untrueNow(text, untrueADayOn(null, TODAY)), text).toBeUndefined();
      expect(isHeld(text, 0), text).toBe(false);
    }
  });

  it("is not a time named as a flow is published", () => {
    expect(timesNamed("Only 2 days to use them.")).toEqual([]);
  });

  it("is read quickly in the longest message, whatever fills it", () => {
    const began = performance.now();
    for (const fill of [" ", "2 ", "2-", "दो ", "a day or ", "twenty-"])
      for (const days of [2, -2]) countsDays(fill.repeat(550).slice(0, 550), days);
    expect(performance.now() - began).toBeLessThan(2000);
  });
});
