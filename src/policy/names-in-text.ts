// Whether what somebody wrote names a person who is not the one it was written of (docs/decisions/0461-what-a-call-is-told.md).
// It is for a text in English letters, as ./free-text.ts gives it one. A name we hold is known in either script, and any word
// that is no everyday one is taken for a name. One taken for a name wrongly costs one line, so it errs that way.

import { isEveryday } from "./everyday-words.ts";

/** Words that may have a capital in the middle of a sentence and name nobody. */
const NOBODY = new Set(
  [
    "i sir maam madam mam ji ok okay hi hello hey thanks thank yes no please good morning afternoon evening night namaste",
    "mondays tuesdays wednesdays thursdays fridays saturdays sundays weekend weekends",
    "monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun",
    "january february march april may june july august september october november december",
    "jan feb mar apr jun jul aug sep sept oct nov dec diwali holi eid christmas navratri rakhi dussehra",
    "india indian hindi english hinglish punjabi delhi ncr gurgaon gurugram noida faridabad ghaziabad mumbai pune",
    "bengaluru bangalore hyderabad chennai kolkata jaipur chandigarh lucknow ahmedabad metro sector phase block",
    "mane man maneman whatsapp instagram google maps youtube facebook gpay paytm phonepe upi razorpay",
    "lace mono skin french swiss base patch demo tape glue stage norwood minoxidil finasteride am pm ac tv",
    "care ops admin tech team growth staff support office sales info technician test",
  ]
    .join(" ")
    .split(" "),
);
/** What a name comes after, their dots no end of a sentence. */
const TITLES = new Set("mr mrs ms dr smt shri sri".split(" "));
const SHORTENED = new Set([...TITLES, ..."sh prof capt col maj adv er st".split(" ")]);
/** What is put on the end of a name in one word with it: "Kabirji". */
const COURTESY = /(?<=^.{3,})(?:ji|jee|bhai|bhaiya|uncle|aunty|didi|saab|sahab)$/;
/** The rest of a word cut short by a mark before it: the "t" of "don't". */
const AFTER_MARK = /['\u2019]$/;

/** Every word of a text, in small letters with no accents. */
const wordsIn = (text: string): string[] =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .match(/[\p{L}\p{M}]+/gu) ?? [];

const HINDI = /\p{Script=Devanagari}/u;
/** How each Hindi letter sounds in English ones, those that Latin spells in several ways as one. */
const SOUNDS = new Map(
  [
    ["कख", "k"],
    ["गघ", "g"],
    ["चछ", "c"],
    ["जझ", "j"],
    ["टठतथ", "t"],
    ["डढदध", "d"],
    ["ङञणन", "n"],
    ["पफ", "p"],
    ["बभ", "b"],
    ["मँंं", "m"],
    ["य", "y"],
    ["र", "r"],
    ["लळ", "l"],
    ["व", "v"],
    ["शषस", "s"],
    ["ह", "h"],
    ["इईिी", "i"],
    ["उऊुू", "u"],
    ["एऐेैॅऍ", "e"],
    ["ओऔोौॉऑ", "o"],
    ["ऋृ", "ri"],
  ].flatMap(([letters = "", sound = ""]) => Array.from(letters, (letter) => [letter, sound] as const)),
);
/** The two letters whose dot below makes them an "r"; on any other it changes nothing here. */
const FLAPPED = /[डढ]\u093C/g;
const LATIN_SOUNDS = [
  [/chh?/g, "C"],
  [/ck/g, "k"],
  [/sh/g, "s"],
  [/ph|f/g, "p"],
  [/([tdbkgj])h/g, "$1"],
  [/ee|(?<![aeiou])y$/g, "i"],
  [/oo|ou/g, "u"],
  [/ai/g, "e"],
  [/au/g, "o"],
  [/w/g, "v"],
  [/z/g, "j"],
  [/q|c/g, "k"],
  [/x/g, "ks"],
  [/C/g, "c"],
] as const;
/**
 * A word by how it sounds, whichever script it is in: "कबीर" and "Kabir" are one. An "a" is dropped, as Hindi writes only
 * some, and "n" is "m", as one dot is both.
 */
function soundOf(word: string): string {
  const said = HINDI.test(word)
    ? Array.from(word.replace(FLAPPED, "र"), (letter) => SOUNDS.get(letter) ?? "").join("")
    : LATIN_SOUNDS.reduce((all, [from, to]) => all.replace(from, to), word);
  return said
    .replace(/a/g, "")
    .replace(/n/g, "m")
    .replace(/(.)\1+/g, "$1");
}

/** Names to look for: as they are written, and those we hold in Hindi by how they sound. */
export interface Names {
  readonly words: ReadonlySet<string>;
  readonly sounds: ReadonlySet<string>;
}
export function namesOf(texts: readonly string[], but?: Names): Names {
  const words = texts
    .flatMap(wordsIn)
    .filter((word) => Array.from(word).length > 1 && (but === undefined || (!isIn(but, word) && !NOBODY.has(word))));
  const sounds = words.filter((word) => HINDI.test(word)).map(soundOf);
  return { words: new Set(words), sounds: new Set(sounds.filter((sound) => sound.length > 1)) };
}
const isIn = ({ words, sounds }: Names, word: string): boolean => words.has(word) || sounds.has(soundOf(word));

/** Whether a word begins a sentence or a line, by what stands between it and the word before. */
const begins = (gap: string, before: string | null): boolean =>
  before === null ||
  /[\n\r\u2028\u2029]/.test(gap) ||
  (/[.!?]\s+$/.test(gap) && !(gap.trimEnd() === "." && (before.length === 1 || SHORTENED.has(before))));

/**
 * Whether a text in English letters may name somebody else: one of `others`, whoever a title is of, a word that is no
 * everyday one, or one with a capital that begins no sentence, unless it is in `known` or names nobody.
 */
export function namesAnother(text: string, others: Names, known: Names): boolean {
  let before: string | null = null;
  let from = 0;
  for (const { 0: said, index } of text.matchAll(/[A-Za-z]+/g)) {
    const word = said.toLowerCase();
    const bare = word.replace(COURTESY, "");
    const isFirst = begins(text.slice(from, index), before);
    const isTitled = before !== null && TITLES.has(before);
    const isRest = AFTER_MARK.test(text.slice(from, index));
    before = word;
    from = index + said.length;
    if (isTitled || [word, bare].some((each) => isIn(others, each))) return true;
    if (isIn(known, word) || isIn(known, bare)) continue;
    if (word.length === 1 && !isRest && !["a", "i", "x"].includes(word)) return true;
    if (!NOBODY.has(word) && !isEveryday(word)) return true;
    const hasCapital = said !== word && !(isFirst && said.slice(1) === word.slice(1));
    if (hasCapital && !NOBODY.has(word)) return true;
  }
  return false;
}
