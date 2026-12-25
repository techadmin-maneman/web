// The days a message counts to a day or from it, in either language: "in 2 days", "only two days", "परसों", "दो दिन में".
// Read for one count alone, the one that was right as the message fell due: any other is of something else.

/** A twenty or a thirty that is not the start of a twenty-one. */
const NO_MORE = "(?![ -](?:one|two|three|four|five|six|seven|eight|nine))";
/** The counts a text writes in words, from one, in English and in Hindi. */
const COUNTS: readonly (readonly [string, string])[] = [
  ["one", "एक"],
  ["two|(?:a )?couple(?: of)?", "दो"],
  ["three", "तीन"],
  ["four", "चार"],
  ["five", "पाँच|पांच"],
  ["six", "छह|छः|छे"],
  ["seven", "सात"],
  ["eight", "आठ"],
  ["nine", "नौ"],
  ["ten", "दस"],
  ["eleven", "ग्यारह"],
  ["twelve", "बारह"],
  ["thirteen", "तेरह"],
  ["fourteen", "चौदह"],
  ["fifteen", "पंद्रह|पन्द्रह"],
  ["sixteen", "सोलह"],
  ["seventeen", "सत्रह"],
  ["eighteen", "अठारह|अट्ठारह"],
  ["nineteen", "उन्नीस"],
  [`twenty${NO_MORE}`, "बीस"],
  ["twenty[ -]one", "इक्कीस"],
  ["twenty[ -]two", "बाईस|बाइस"],
  ["twenty[ -]three", "तेईस|तेइस"],
  ["twenty[ -]four", "चौबीस"],
  ["twenty[ -]five", "पच्चीस"],
  ["twenty[ -]six", "छब्बीस"],
  ["twenty[ -]seven", "सत्ताईस|सत्ताइस"],
  ["twenty[ -]eight", "अट्ठाईस|अट्ठाइस|अठाईस"],
  ["twenty[ -]nine", "उनतीस|उन्तीस"],
  [`thirty${NO_MORE}`, "तीस"],
  ["thirty[ -]one", "इकतीस|इकत्तीस"],
];

/** Not in a longer word or number, "2.5" and "twenty-two" included. */
const STARTS = "(?<![\\p{L}\\p{M}\\p{Nd}]|\\p{Nd}[.,]|(?:twenty|thirty)[ -])";
const ENDS = "(?![\\p{L}\\p{M}\\p{Nd}])";
/** Between the two counts of a range: "2-3 days", "one or two days", "दो तीन दिन". */
const TO = "(?: ?(?:[-–/]|or|to|या|से) ?| )";
const DAYS =
  "[ -]?(?:(?:more|full|whole|short|last|clear|extra|calendar) )?(?:days?|nights?)|" +
  " ?(?:(?:और|ही|पूरे|पूरा) )?(?:दिन(?:ों)?|दिवस)";
const HOURS = "[ -]?(?:hours?|hrs?)| ?घ(?:ं|ण्)ट(?:े|ों)";
/** "A day" counts one only so: "once a day" and "have a great day" count none. */
const A_DAY_AHEAD =
  "(?:in|within|only|just) a day|a day (?:to go|left|away|more|later|remaining|or two|from (?:now|today))";
const A_DAY_GONE = "a day (?:ago|back|on|since|after|later|earlier)|been a day";
/** The days that have a word of their own, by how far off they are. */
const NAMED = new Map([
  [-3, "[नत]रसों"],
  [-2, "day before yesterday|परसों|a day or two"],
  [-1, `last (?:night|evening)|${A_DAY_GONE}`],
  [1, A_DAY_AHEAD],
  [2, "day after tomorrow|परसों"],
  [3, "[नत]रसों"],
]);

/** A number in figures, ours or Hindi's own. */
function inFigures(count: number): string {
  const ours = String(count);
  return `0?${ours}|०?${ours.replace(/\d/g, (figure) => String.fromCodePoint(0x0966 + Number(figure)))}`;
}

/**
 * Whether a text counts the days to a day so many ahead, or gone by where that is less than none, however it puts it. The
 * days to come only grow fewer, so of a range it is the low count that a day makes untrue; of days gone by, the high one.
 */
export function countsDays(text: string, days: number): boolean {
  const size = Math.abs(days);
  const count = [inFigures(size), ...(COUNTS[size - 1] ?? [])].join("|");
  const any = `\\p{Nd}+|${COUNTS.flat().join("|")}`;
  const asOne = (counted: string, unit: string) =>
    days > 0
      ? `(?<!${STARTS}(?:${any})${TO})(?:${counted})(?:${TO}(?:${any}))?(?:${unit})`
      : `(?:${counted})(?:${unit})`;
  const ways = [
    asOne(count, DAYS),
    asOne(inFigures(size * 24), HOURS),
    `(?:days?|दिन) (?:left|to go|remaining|बाक़?ी|बचे) ?[:–-] ?(?:${count})`,
    ...[NAMED.get(days) ?? []].flat(),
  ];
  // Without the marks WhatsApp has for bold and the like, and what is not seen.
  const read = text
    .replace(/[*_~`\p{Default_Ignorable_Code_Point}]/gu, "")
    .replace(/\s+/g, " ")
    .normalize("NFC");
  return new RegExp(`${STARTS}(?:${ways.join("|")})${ENDS}`.normalize("NFC"), "iu").test(read);
}
