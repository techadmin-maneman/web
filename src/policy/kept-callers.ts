// A caller to play when a kind of call is tried, kept from a real call (docs/decisions/0465-calls-reviewed.md): what to
// say, in words of our own. The card outlives the call, so it says nothing of the person: no name, number or place.

import { CITY_WORDS } from "./city-words.ts";
import { EVERYDAY } from "./everyday-words.ts";
import { HINDI_NUMBERS } from "./hindi-numbers.ts";
import { soundAlike } from "./names-in-text.ts";
import { COMMUNITIES, NOT_NAMES } from "./said-names.ts";
import { asRead, nameKey } from "./word-checks.ts";

/** The longest each part may be, in characters. */
export const LONGEST_CALLER = { name: 60, part: 1200, goes_well: 200 } as const;
export type CallerPart = keyof typeof LONGEST_CALLER;
const PARTS = ["name", "part", "goes_well"] as const;

export type Caller = Readonly<Record<CallerPart, string>>;
/** `person`, `number` and `place` are the person's own name, any long number, and where they or we are. */
export type CallerRefusal = {
  readonly at: CallerPart;
  readonly why: "empty" | "length" | "line_break" | "person" | "number" | "place";
};

/** Figures with nothing but spaces and marks between them. */
const RUN = /[\d०-९](?:[\s().,+/:_\p{Pd}]*[\d०-९])*/gu;
const TIME = "(?:[01०१]?[\\d०-९]|[2२][0-3०-३]):[0-5०-५][\\d०-९]";
const MONEY = "[\\d०-९]{1,2}(?:,[\\d०-९]{2})*,[\\d०-९][0०]{2}";
/** Times and round amounts alone, as "10:30, 11:30" and "2,00,000" are written. */
const TIMES_OR_MONEY = new RegExp(`^(?:${TIME}|${MONEY})(?:[\\s,/\\p{Pd}]+(?:${TIME}|${MONEY}))*$`, "u");
/** Each figure as it is said, in English and in Hindi, in either script; "ninety" is a 9, as "ninety eight" is 98. */
const FIGURES: ReadonlyMap<string, string> = new Map([
  ...[
    "zero oh shunya sifar शून्य सिफर ज़ीरो जीरो",
    "one ek एक वन",
    "two do दो टू",
    "three teen तीन थ्री",
    "four char chaar चार फोर",
    "five panch paanch पांच पाँच फाइव",
    "six che chhe chhah छह छः छे सिक्स",
    "seven saat सात सेवन",
    "eight aath आठ एट",
    "nine nau नौ नाइन",
  ].flatMap((said, figure) => said.split(" ").map((word) => [word.normalize("NFKC"), String(figure)] as const)),
  ..."ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen"
    .split(" ")
    .map((word, nth) => [word, String(nth + 10)] as const),
  ..."twenty thirty forty fifty sixty seventy eighty ninety"
    .split(" ")
    .map((word, nth) => [word, String(nth + 2)] as const),
  ...HINDI_NUMBERS.flatMap((said, nth) =>
    said.split(" ").map((word) => [word.normalize("NFKC"), String(nth + 10)] as const),
  ),
  ...["hundred", "sau", "सौ"].map((word) => [word, "00"] as const),
]);
const TIMES: ReadonlyMap<string, number> = new Map([
  ...["double", "डबल"].map((word) => [word, 2] as const),
  ...["triple", "ट्रिपल"].map((word) => [word, 3] as const),
]);
/** A text with each figure said in words put as a figure, so "nine eight double one" and "9 8 double 1" are 9 8 11. */
function inFigures(text: string): string {
  let times = 1;
  return text.normalize("NFKC").replaceAll(/[\p{L}\p{M}ः]+|[\d०-९]+/gu, (said) => {
    const word = said.toLowerCase();
    const many = TIMES.get(word);
    if (many !== undefined) {
      times = many;
      return "";
    }
    const figure = /^[\d०-९]$/.test(word) ? word : FIGURES.get(word);
    const put = figure?.repeat(times) ?? said;
    times = 1;
    return put;
  });
}
/** Whether it has four figures together, or six however they are spaced: a pincode, a phone, a flat, a code. */
const hasNumber = (text: string): boolean =>
  (inFigures(text).match(RUN) ?? []).some(
    (run) => (/[\d०-९]{4}/.test(run) || run.replaceAll(/[^\d०-९]/g, "").length >= 6) && !TIMES_OR_MONEY.test(run),
  );
const LINE_BREAK = /[\r\n\v\f\u0085\u2028\u2029]/;

/** A text's whole words, so that "Dev" is not found in "develop". */
const wordsOf = (text: string): string[] => nameKey(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** Set before or after a name, and said to anybody. */
const TITLES: ReadonlySet<string> = new Set(["mr", "mrs", "ms", "dr", "ji", "sir", "जी", "श्री", "श्रीमती", "डॉ"]);
const JI = /(?<=..)(?:ji|जी)$/u;
/** Joined to a name in speech: "Karanji", "Karanbhai" and "Karans" are Karan, and "दिल्लीवाले" is of दिल्ली. */
const JOINED = /(?<=..)(?:ji|bhai|bhaiya|saab|sahab|wal[aei]|s|जी|भाई|भैया|साब|साहब|वाल[ािी]|वाले)$/u;
const HINDI = /\p{Script=Devanagari}/u;
/** What is said to anybody and sounds as a surname: "खाना" is not Khanna, nor "दस" Das. */
const HINDI_EVERYDAY: ReadonlySet<string> = new Set(
  [
    "बात बातें कम खाना खाने करना करने करनी दस बाल बालों पूरा पूरी पूरे काला काली काले मदद डर उम्र",
    "साल दिन घर समय पैसे पैसा जाना आना देना लेना रहना कहना पता सही बड़ा बड़ी छोटा छोटी नया नई",
    "दे दी दिए आधा आधे",
  ].flatMap((line) => line.normalize("NFC").split(" ")),
);
/** "दिया" is "gave" before one of these, as in "समय दिया है", and Diya anywhere else, as in "मेरा नाम दिया है". */
const GAVE = /(?<![\p{L}\p{M}]|नाम\s+)दिया(?=\s+(?:है|था|हो|होगा|गया|जाए|जाएगा)(?![\p{L}\p{M}]))/gu;
/** Said to anybody, so it is no name for sounding as one: "मैं" is not Naina. */
const isEveryday = (word: string): boolean =>
  (EVERYDAY.has(word) || NOT_NAMES.has(word) || HINDI_EVERYDAY.has(word)) && !COMMUNITIES.has(word);

/** Names and parts of an address that English spells otherwise than they sound, as Hindi writes them. */
const SPELT = [
  [/^david$/, "devid"],
  [/^palm$/, "pam"],
  [/^menon$/, "menan"],
  [/^jha$/, "झा"],
  [/^rao$/, "rav"],
  [/^naidu$/, "naydu"],
  [/^dutta?$/, "datta"],
  [/oel$/, "oyal"],
  [/ose$/, "os"],
  [/over$/, "ovar"],
  [/don$/, "dan"],
  [/llai$/, "lli"],
  [/thore$/, "thor"],
  [/^geo/, "jo"],
  [/rge$/, "rj"],
  [/^iye/, "y"],
  [/qu(?=i)/g, "k"],
  [/ei/g, "e"],
  [/er(?=[jm])/g, "r"],
  [/med$/, "md"],
  [/ay$/, "ai"],
  [/ey$/, "e"],
  [/sai$/, "si"],
  [/air$/, "ayr"],
  [/ia/g, "iya"],
  [/ou(?=[rd])/g, "o"],
  [/tor$/, "tr"],
  [/ज्ञ/g, "ग्य"],
  [/ंह/g, "ंग"],
  [/(?<![्िीुूेैोौ])य$/u, "ै"],
] as const;
const asHeard = (word: string): string => SPELT.reduce((all, [from, to]) => all.replace(from, to), word);
const soundsAs = (one: string, other: string): boolean =>
  soundAlike(one, other) || soundAlike(asHeard(one), asHeard(other));

/**
 * Whether a word of a text is one we hold: written alike, or, where either is in Hindi letters, sounding alike. Two in
 * English letters are held to their spelling, as "meet" sounds as Amit does.
 */
function isTheirs(word: string, held: string): boolean {
  const isAcross = (HINDI.test(word) || HINDI.test(held)) && !isEveryday(word);
  return [word, word.replace(JOINED, "")].some(
    (said) => said === held || said === held.replace(JI, "") || (isAcross && soundsAs(said, held)),
  );
}
/** What a landmark is given with: "near Neem Arcade" is Neem Arcade. */
const BESIDE = /^(?:near|opp(?:osite)?|behind|beside|next to|above|below)\b[\s.]*/i;
const says = (text: string, phrase: string): boolean => {
  const [words, held] = [wordsOf(text), wordsOf(phrase)];
  return held.length > 0 && words.some((_, at) => held.every((each, nth) => isTheirs(words[at + nth] ?? "", each)));
};
/** Every name of each city a place says: somebody of "New Delhi" is of "दिल्ली". */
const citiesIn = (place: string): readonly string[] =>
  CITY_WORDS.filter((names) => wordsOf(place).some((word) => names.includes(word))).flat();

/** A caller as it is kept: the part a line each, with no line left empty. */
export const callerAsKept = ({ name, part, goes_well }: Caller): Caller => ({
  name: asRead(name),
  part: part
    .split(/[\r\n\v\f\u0085\u2028\u2029]+/)
    .map(asRead)
    .filter((line) => line !== "")
    .join("\n"),
  goes_well: asRead(goes_well),
});

/**
 * Why a caller may not be kept from a call with this person, the first part that is wrong; null where it may. Their
 * `name` is every one we have of them, in one line.
 */
export function callerRefusal(
  caller: Caller,
  person: { readonly name: string; readonly places: readonly string[] },
): CallerRefusal | null {
  // One letter is an initial, which is a word of its own in "I" and "a"; a building may be called "A" or "12".
  const names = person.name.split(/[^\p{L}\p{M}]+/u).filter((word) => word.length > 1 && !TITLES.has(nameKey(word)));
  // A line of an address holds several things: "Tower 9, Neem Lane" is told by either.
  const places = person.places
    .flatMap((place) => place.split(/[,;/\n]+/))
    .map((place) => place.trim().replace(BESIDE, ""))
    .filter((place) => place.length > 2)
    .flatMap((place) => [place, ...citiesIn(place)]);
  for (const at of PARTS) {
    const text = caller[at];
    if (text.trim() === "") return { at, why: "empty" };
    if (text.length > LONGEST_CALLER[at]) return { at, why: "length" };
    if (at !== "part" && LINE_BREAK.test(text.trim())) return { at, why: "line_break" };
    if (hasNumber(text)) return { at, why: "number" };
    if (names.some((name) => says(text.normalize("NFC").replace(GAVE, " "), name))) return { at, why: "person" };
    if (places.some((place) => says(text, place))) return { at, why: "place" };
  }
  return null;
}
