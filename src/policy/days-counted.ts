// Whether a message may count the days to a day or from it, in either language: "in 2 days", "2 days left", "दो दिन में".
// People put a count in more ways than can be listed, so only two things are looked for, wherever each stands: that very
// count, and a word for days, hours or weeks. Words that have both and count something else are taken for it too: a
// message not sent costs less than one that tells somebody the wrong day.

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

/** Two days and three in hours, which are written in words too. */
const IN_HOURS = new Map([
  [48, ["forty[ -]eight", "अड़तालीस"]],
  [72, ["seventy[ -]two", "बहत्तर"]],
]);

/** Not part of a longer number, "2.5", "1,200" and "twenty-two" included. */
const COUNT_STARTS = "(?<![\\p{L}\\p{M}]|\\p{Nd}[.,]?|(?:twen|thir|for|fif|six|seven|eigh|nine)ty[ -])";
const WORD_STARTS = "(?<![\\p{L}\\p{M}])";
const WORD_ENDS = "(?![\\p{L}\\p{M}])";

/**
 * Each length of time a count may be of, and how many of its own make up so many days. What is `beside` counts only right
 * against the number: the "d" of "we'd" is no day, nor the "रात" of a time at night.
 */
const LENGTHS = [
  {
    one: "day|night",
    many: "days|nights",
    beside: "d|रात",
    hindi: "दिन(?:ों)?|दिवस|रातें|रातों",
    of: (days: number) => days,
  },
  { one: "hour", many: "hours|hrs?", beside: "h", hindi: "घ(?:ं|ण्)ट(?:ा|े|ों)", of: (days: number) => days * 24 },
  {
    one: "week|wk",
    many: "weeks|wks",
    beside: "w",
    hindi: "हफ़?्त(?:ा|े|ों)|सप्ताह(?:ों)?",
    of: (days: number) => days / 7,
  },
] as const;

/** A day that is none counted: one to choose, "pick a day" and "दिन चुनें", or any at all, "every day" and "हर दिन". */
const OF_ANY = [
  "(?:pick|choose|select|find|set|fix|name|suggest|book|share|confirm|change|tell us)(?: (?:a|an|the|your|any|another))?(?: (?:new|good|better|different|free))? (?:day|night|week)",
  "(?:every|each|any|which|whichever|what|whatever|same|that|this|have a (?:good|great|nice|lovely|wonderful)) (?:day|night|week)",
  "(?:once|twice|times|hours) (?:a|per) (?:day|night|week)",
  "all (?:day|night|week)|(?:day|night) (?:and|or|after|to) (?:day|night)|(?:need|want|prefer) another (?:day|night|week)",
  "(?:day|night|week) (?:(?:that|which) (?:suits|works)|(?:that |which )?you (?:like|want|choose|pick|prefer)|(?:or|and) time)",
  "(?:हर|किसी(?: भी)?|कोई(?: भी)?|किस|जिस|उस|इस|अपना|पसंद का) दिन",
  "दिन (?:चुन(?:ें|िए|िये|ना|ने|कर)|तय|बताएँ|बताएं|बुक|और समय|या समय)",
].join("|");

/** The first to the seventh, which count only right against their day: "your second day", "दूसरा दिन". */
const NTH = [
  ["first", "पहल(?:ा|े)"],
  ["second", "दूसर(?:ा|े)"],
  ["third", "तीसर(?:ा|े)"],
  ["fourth", "चौथ(?:ा|े)"],
  ["fifth", "(?:पाँच|पांच)व(?:ाँ|ां|ें)"],
  ["sixth", "छठ(?:ा|े)"],
  ["seventh", "सातव(?:ाँ|ां|ें)"],
];

/** The days that have words of their own, by how far off they are. */
const NAMED = new Map([
  [-3, "[नत]रसों"],
  [-2, "day before yesterday|day or two|परसों"],
  [-1, "last evening"],
  [2, "day after tomorrow|day or two|परसों"],
  [3, "[नत]रसों"],
  [14, "fortnight"],
  [-14, "fortnight"],
]);

const has = (text: string, pattern: string): boolean => new RegExp(pattern.normalize("NFC"), "iu").test(text);
const hasWord = (text: string, words: string): boolean => has(text, `${WORD_STARTS}(?:${words})${WORD_ENDS}`);

/** A number in figures, ours or Hindi's own, or in words. */
function counted(count: number): string {
  const ours = String(count);
  const hindi = ours.replace(/\d/g, (figure) => String.fromCodePoint(0x0966 + Number(figure)));
  const inWords = COUNTS[count - 1] ?? IN_HOURS.get(count);
  return [
    `(?<!\\p{Nd}[.,]?)(?:0?${ours}|०?${hindi})(?![.,]?\\p{Nd})`,
    ...(inWords === undefined ? [] : [`${COUNT_STARTS}(?:${inWords.join("|")})${WORD_ENDS}`]),
  ].join("|");
}

/** Whether a text may count the days to a day so many ahead, or gone by where that is less than none. */
export function mayCountDays(text: string, days: number): boolean {
  const read = text
    // The number of a detail put in as it goes, and the marks WhatsApp has for bold and the like.
    .replace(/\{\{[^{}]*\}\}/g, " ")
    .replace(/[*_~`\p{Default_Ignorable_Code_Point}]|\u20e3/gu, "")
    .replace(/\s+/g, " ")
    .normalize("NFKC")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(new RegExp(`${WORD_STARTS}(?:${OF_ANY})${WORD_ENDS}`.normalize("NFC"), "giu"), "; ");
  const named = NAMED.get(days);
  if (named !== undefined && hasWord(read, named)) return true;
  return LENGTHS.some(({ one, many, beside, hindi, of }) => {
    const count = of(Math.abs(days));
    if (!Number.isInteger(count)) return false;
    // "A day", "another day" and "the last day" are one with no number.
    if (count === 1 && hasWord(read, one)) return true;
    const nth = [`${String(count)}(?:st|nd|rd|th)`, ...(NTH[count - 1] ?? [])].join("|");
    const against = [
      `(?:${counted(count)})[ -]?(?:${one}|${many}|${beside})`,
      `${WORD_STARTS}(?:${one})[ -]?(?:${counted(count)})`,
      `(?<![\\p{L}\\p{M}\\p{Nd}])(?:${nth}) (?:${one}|${hindi})`,
    ];
    if (against.some((way) => has(read, `(?:${way})${WORD_ENDS}`))) return true;
    return hasWord(read, count === 1 ? hindi : `${many}|${hindi}`) && has(read, counted(count));
  });
}
