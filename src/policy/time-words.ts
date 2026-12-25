// The words of a message that name when it goes, in either language: "tomorrow", "today", "soon", "in two hours", "a few
// weeks on". At another time they would be untrue, so a flow is not published so nor words approved so
// (./flow-timing.ts), and a message late for them is not sent (../queues/send-content.ts).

import { DAY_MS } from "../lib/durations.ts";
import { addDays } from "../lib/india-time.ts";

const TIMES_NAMED = ["tomorrow", "today", "soon", "counted", "yesterday", "since", "either"] as const;
export type TimeNamed = (typeof TIMES_NAMED)[number];

/** A day by how far off it was as a message fell due: two for "in 2 days", less two for "2 days ago". */
interface DaysOff {
  readonly days: number;
  readonly why: string;
}

/** Why a message would be untrue were it to go now, by the time its words might name; none for a time that holds. */
export type UntrueNow = Partial<Readonly<Record<TimeNamed, string>>> & { readonly daysOff?: DaysOff };

/** A time a text names, and the words it does so in, as they are written. */
export interface TimeSaid {
  readonly time: TimeNamed;
  readonly word: string;
}

/** Whole words alone: JavaScript's own word edge knows no Hindi. */
const whole = (words: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])`.normalize("NFC"), "iu");

const MANY =
  "\\p{Nd}+|half an|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:a )?few|(?:a )?couple of";
const UNITS = "hours?|hrs?|minutes?|mins?";
/** The dot under ढ is written and left out, as under फ below. */
const MANY_IN_HINDI = "\\p{Nd}+|आधे|एक|डेढ़?|ढ़?ाई|दो|तीन|चार|पाँच|पांच|छह|सात|आठ|नौ|दस|ग्यारह|बारह|कुछ(?: ही)?";
/** What follows "just" where it tells of a visit over: "just finished", never "just reply", "just need" or "just wanted". */
const DONE = "now|been|came|come|completed|done|ended|finished|fitted|gone|got|had|left|made|met|seen|visited";
/** What we do to a patch at a visit, and a client may at home: a visit over only where "we" did it, and not to a thing of ours. */
const DONE_BY_US =
  "applied|attached|changed|cleaned|fixed|installed|reattached|refitted|removed|repaired|replaced|serviced|shaped|" +
  "styled|trimmed|washed";
const BY_US = "(?<=(?<!\\p{L})we(?: have|['’]ve)? )";

/** Something asked of the reader, which is true on whichever day it is read: "Call us today.", "Book your visit today." */
const ASKED =
  "(?:^|[.!?,;:।—–\\n]\\s*|\\bplease )(?:(?:call|message|text|write to) us|reply|" +
  "book(?: (?:a|your)(?: free| next)? (?:demo|fit|fitting|visit))?) ";
const ASKED_WHOLE = "\\s*(?:$|[.!?;।\\n])";
/** The same in Hindi: "आज ही कॉल करें।". Never "करेंगे", which is what we will do, nor with a question mark, which is "shall we?". */
const ASKED_IN_HINDI =
  "(?:^|[.!?,;:।—–\\n]\\s*|(?<!\\p{L})कृपया )(?:हमें |अपन(?:ी|ा) (?:(?:मुफ़?्त|फ़?्री|अगल(?:ी|ा)) )?(?:विज़?िट|डेमो|फ़?िट|फ़?िटिंग) )?";
const ASKED_WHOLE_IN_HINDI = " ही (?:(?:हमें )?(?:कॉल|मैसेज) करें|बुक करें|जवाब दें)\\s*(?:$|[.!;।\\n])";

/** The word for tomorrow too, and named as that: which it is, only the day it is read on says. */
const YESTERDAY_IN_HINDI = whole("कल");

const PATTERNS: Readonly<Record<TimeNamed, RegExp>> = {
  tomorrow: whole("tomorrow|कल"),
  today: whole(
    `(?<!${ASKED})today|today(?!${ASKED_WHOLE})|tonight|this (?:morning|afternoon|evening)|just (?:${DONE})|${BY_US}just (?:${DONE_BY_US})(?! our )|(?<!${ASKED_IN_HINDI})आज|आज(?!${ASKED_WHOLE_IN_HINDI})`,
  ),
  // "As soon as" and "जल्द से जल्द" promise no time.
  soon: whole("(?<!\\bas )soon|shortly|(?:थोड़ी|कुछ)(?: ही)? देर|जल्दी?(?! से)(?<!से जल्दी?)"),
  /** Hours or minutes, counted. */
  counted: whole(
    `(?:in|within) (?:about |around |the next )?(?:${MANY}) (?:${UNITS})|(?:${MANY}) (?:${UNITS}) (?:to go|from now)|` +
      `(?:${MANY_IN_HINDI}) (?:घंटे|घंटों|मिनट)(?: के अंदर| के भीतर| में)`,
  ),
  yesterday: whole("yesterday"),
  // Hindi is written with the dot under फ and without.
  since: whole(
    "(?:days?|weeks?|months?) (?:on|ago)|last week|पिछले हफ़?्त(?:ा|े)|" +
      "(?:दिन(?:ों)?|हफ़?्त(?:ा|े|ों)|महीन(?:ा|े|ों)) पहले",
  ),
  /** Days or weeks away, still to come or gone by: "two days later", and परसों, which is either side of today. */
  either: whole(
    "(?:days?|weeks?|months?) later|next week|परसों|एक हफ़?्त(?:ा|े)(?! पहले)|" +
      "(?:दिन(?:ों)?|हफ़?्त(?:ा|े|ों)|महीन(?:ा|े|ों)) बाद",
  ),
};

/** The counts a text writes in words, from one, in English and in Hindi. */
const COUNTS: readonly (readonly [string, string])[] = [
  ["an?|one", "एक"],
  ["two|(?:a )?couple of", "दो"],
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
];
/** A count in a range, "2-3 days", "one or two days", "एक-दो दिन", is no count of its own. */
const notInARange = (): string =>
  `(?<!\\p{Nd}[.,]?|(?<![\\p{L}\\p{M}])(?:\\p{Nd}+|${COUNTS.flat().join("|")})\\s*(?:[-–]|or|to|या|से)?\\s*)`;

/** A number in figures, ours or Hindi's own. */
function inFigures(count: number): string {
  const ours = String(count);
  return `0?${ours}|०?${ours.replace(/\d/g, (figure) => String.fromCodePoint(0x0966 + Number(figure)))}`;
}

/** The words that count one day from the day they are read on, so many days ahead, or gone by where it is less than none. */
function daysCounted(days: number): RegExp {
  const count = Math.abs(days);
  const alone = notInARange();
  const [english = "", hindi = ""] = COUNTS[count - 1] ?? [];
  const many = (words: string) => `${alone}(?:${[inFigures(count), words].filter(Boolean).join("|")})`;
  const hours = `${alone}(?:${inFigures(count * 24)})`;
  const en = `(?:${many(english)} ?days?|${hours} ?(?:hours?|hrs?))`;
  const hi = `(?:${many(hindi)}(?: ही)? ?दिन(?:ों)?|${hours} ?घंट(?:े|ों))(?: ही)?`;
  const either = [
    `${en} later`,
    `${hi} (?:के )?बाद`,
    ...(count === 2 ? ["परसों"] : []),
    ...(count === 3 ? ["[नत]रसों"] : []),
  ];
  const ahead = [
    `in (?:just |only |exactly |another )?${en}(?! or )`,
    `(?:have|got) (?:just |only )?${en}`,
    `${many(english)} more days?`,
    `${en} (?:to go|left|more|away|remain(?:ing|s)?|until|till|from (?:now|today))`,
    `${hi} (?:में|और|शेष|बाक़?ी|बच(?:ा|े)|रह (?:गए|गये|गया))`,
    `${many(hindi)} और दिन`,
    ...(count === 2 ? ["day after tomorrow"] : []),
  ];
  const gone = [
    `${en} (?:ago|back|earlier|on|since)`,
    `been (?:just |only )?${en}`,
    `${hi} (?:पहले|पूर्व|(?:हो|बीत) (?:गए|गये|गया|चुके|चुका))`,
    ...(count === 2 ? ["day before yesterday"] : []),
  ];
  return whole([...either, ...(days > 0 ? ahead : gone)].join("|"));
}

/** Every time a text names, each once. A detail put in as it goes, "{{3}}", names none: it is true whenever that is. */
export function timesNamed(text: string): TimeSaid[] {
  const read = text.normalize("NFC");
  return TIMES_NAMED.flatMap((time) => {
    const [word] = PATTERNS[time].exec(read) ?? [];
    return word === undefined ? [] : [{ time, word }];
  });
}

/**
 * What is untrue of a message that goes the day after it fell due, though it was true then: "today", but where that is
 * the day it is about, "tomorrow" once that day has come, and "yesterday" once it is two days gone. Any other "tomorrow"
 * may be of anything, and so may a count of days that was not right of it the day before.
 */
export function untrueADayOn(day: string | null, today: string): UntrueNow {
  const why = "it fell due the day before";
  const days = day === null ? 0 : (Date.parse(day) - Date.parse(addDays(today, -1))) / DAY_MS;
  return {
    ...(day === today ? {} : { today: why }),
    ...(day === today ? { tomorrow: why } : {}),
    ...(day === addDays(today, -2) ? { yesterday: why } : {}),
    ...(days === 0 ? {} : { daysOff: { days, why } }),
  };
}

/** Why a text is not sent now: the first time it names that no longer holds; undefined where all do. */
export function untrueNow(text: string, untrue: UntrueNow): string | undefined {
  const [first] = timesNamed(text).flatMap(({ time }) => untrue[time] ?? []);
  if (first !== undefined) return first;
  const read = text.normalize("NFC");
  const { yesterday, daysOff } = untrue;
  if (yesterday !== undefined && YESTERDAY_IN_HINDI.test(read)) return yesterday;
  return daysOff !== undefined && daysCounted(daysOff.days).test(read) ? daysOff.why : undefined;
}
