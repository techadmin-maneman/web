// Which counts of days a message may not make once it goes the day after it fell due (src/policy/days-counted.ts): the one
// that was right of its day then, wherever it stands, and no other.

import { describe, expect, it } from "vitest";
import { mayCountDays } from "../../../src/policy/days-counted.ts";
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
            .filter((words) => mayCountDays(`नमस्ते {{1}}, ${words}. {{2}}`, side * day) !== (of === day))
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
        "within a day",
        "a day until they end",
        "a day till they end",
        "A full day left",
        "a single day left",
      ],
    ],
    [
      1,
      [
        "another day left",
        "one final day",
        "a day of your plan left",
        "you have a full day left",
        "one good day left",
        "the one day you have left",
        "less than a day",
        "1 day more",
        "24h left",
        "in twenty-four hours",
      ],
    ],
    [1, ["एक दिन में", "बस एक और दिन", "चौबीस घंटे में", "tomorrow"]],
    [
      2,
      [
        "in 2 days",
        "in two days' time",
        "in a couple of days",
        "Only two days left",
        "2 more days",
        "2 more full days",
      ],
    ],
    [
      2,
      [
        "just 2 days before they end",
        "last 2 days to use them",
        "your 2 remaining days",
        "2 days are left",
        "a 2-day offer",
        "a 2\u2011day offer",
        "two nights left",
      ],
    ],
    [
      2,
      [
        "within 2 days",
        "valid for 2 days",
        "2 (two) days left",
        "two (2) days left",
        "2\ufe0f\u20e3 days left",
        "２ days left",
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
        "your fit is ₹999 - 2 days left",
        "₹999 – 2 days left",
        "₹1,999, 2 days left",
        "Offer 1 - 2 days left",
        "2d left",
      ],
    ],
    [
      2,
      ["call us on 98765 43210\n2 days left", "98765 43210 - 2 days left", "free visits left: 3\n2 days to use them"],
    ],
    [
      2,
      [
        "free visits left: 1\n2 days to use them",
        "in 48 hours",
        "48-hour offer",
        "in forty-eight hours",
        "अड़तालीस घंटे में",
      ],
    ],
    [
      2,
      [
        "the day after tomorrow",
        "परसों",
        "दो दिन में",
        "दो ही दिन",
        "आख़िरी दो दिन",
        "सिर्फ़ दो दिन",
        "दो दिन के अंदर",
      ],
    ],
    [
      2,
      [
        "आपके पास दो दिन हैं",
        "दो और दिन",
        "सिर्फ़ दो रातें बाकी",
        "दो रात",
        "दो पूरे दिन",
        "48 घंटे में",
        "दिन बाक़ी: 2",
        "*दो* दिन",
        "सिर्फ़ ₹999 - 2 दिन बाकी",
      ],
    ],
    [3, ["free visits left: 2\n3 days to use them", "in 72 hours", "in seventy-two hours", "बहत्तर घंटे में", "नरसों"]],
    [7, ["1 week left", "in a week", "one more week", "7 days left", "एक हफ़्ते में", "एक हफ्ता"]],
    [14, ["2 weeks left", "in two weeks", "in a fortnight", "दो हफ़्ते में", "in 14 days"]],
    [-1, ["a day ago", "one day on", "it has been a day", "last night", "last evening", "एक दिन पहले"]],
    [
      -2,
      [
        "it is day 2 of your new look",
        "Day two",
        "how is your second day with it",
        "the 2nd day",
        "दूसरा दिन",
        "दूसरे दिन",
      ],
    ],
    [21, ["twenty\u2011one days left", "21 days", "3 weeks", "the 21st day"]],
    [-2, ["2 days ago", "the day before yesterday", "2 days after your visit", "it has been 2 days", "two days on"]],
    [-2, ["दो दिन पहले", "दो दिन हुए", "परसों", "one or two days ago", "दो-तीन दिन पहले"]],
    [-7, ["a week ago", "last week", "1 week on"]],
  ])("is held back however it is put, of a day %i off: %s", (days, ways) => {
    for (const way of ways) expect(isHeld(`नमस्ते {{1}}, ${way}. See {{3}}`, days), way).toBe(true);
  });

  it.each([
    [2, ["2 visits in 5 days", "Book at 2, we are open all days", "दो विज़िट, पाँच दिन में"]],
    [1, ["Make a day of it", "open 24 hours", "it makes our day", "एक दोस्त को बताएँ, आपका दिन शुभ हो"]],
  ])("is taken for one where the same number, %i, stands by a word for days of something else", (days, ways) => {
    for (const way of ways) expect(isHeld(way, days), way).toBe(true);
  });

  it.each([1, -1, 2, -2, 3, 7])("leaves alone what has no such count, of a day %i off", (days) => {
    for (const text of [
      ...[
        "We reply in 5 days",
        "in a few days",
        "22 days",
        "12 days",
        "2.5 days",
        "12.2 days",
        "1,200 days",
        "twenty-two days",
      ],
      ...[
        "in thirty-one days",
        "3 months ago",
        "2 visits left",
        "Only 1 left",
        "Book your birthday visit",
        "every Sunday",
      ],
      ...["we'd love to see you, 2 free visits left", "You’d still have 1 visit left", "They'd be 7 free services"],
      ...[
        "feel confident all day",
        "wear it day and night",
        "day or night, 2 of us",
        "need another day? Tell us",
        "रात 9 बजे, 2 विज़िट",
      ],
      ...["Pick a day: {{3}}", "Choose your day", "2 free visits left. Pick a day", "1 visit left, any day you like"],
      ...[
        "2 visits left. Tell us which day suits",
        "Have a great day",
        "Hair for every day",
        "Pick a new day and time",
      ],
      ...[
        "2 विज़िट बाकी। दिन चुनें: {{3}}",
        "1 विज़िट बाकी। अपना दिन चुनें",
        "दो विज़िट, हर दिन",
        "This week, 7 visits left",
      ],
      ...["कुछ दिन में", "दो महीने पहले", "आपके दो विज़िट", "{{2}} days left", "{{1}}, {{7}} दिन", "See you soon"],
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
    for (const fill of [" ", "2 ", "2-", "2", "दो ", "a day or ", "twenty-", "{{", "days "])
      for (const days of [2, -2]) mayCountDays(fill.repeat(550).slice(0, 550), days);
    expect(performance.now() - began).toBeLessThan(2000);
  });
});
