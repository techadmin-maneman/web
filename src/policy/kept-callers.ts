// A caller to play when a kind of call is tried, kept from a real call (docs/decisions/0465-calls-reviewed.md): what to
// say, in words of our own. The card outlives the call, so it says nothing of the person: no name, number or place.

import { CITY_WORDS } from "./city-words.ts";
import { EVERYDAY } from "./everyday-words.ts";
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

/** Four figures together, or six however they are spaced: a pincode, a phone, a flat, a code. "11:30" is none. */
const NUMBER = /[\d०-९]{4}|[\d०-९](?:[\s().+/-]*[\d०-९]){5}/u;
const LINE_BREAK = /[\r\n\v\f\u0085\u2028\u2029]/;

/** A text's whole words, so that "Dev" is not found in "develop". */
const wordsOf = (text: string): string[] => nameKey(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** Set before or after a name, and said to anybody. */
const TITLES: ReadonlySet<string> = new Set(["mr", "mrs", "ms", "dr", "ji", "sir", "जी", "श्री", "श्रीमती", "डॉ"]);
/** Joined to a name in speech: "Karanji" is Karan. */
const JOINED = /(?<=..)(?:ji|जी)$/u;
const HINDI = /\p{Script=Devanagari}/u;
/** Said to anybody, so it is no name for sounding as one: "मैं" is not Naina. */
const isEveryday = (word: string): boolean => (EVERYDAY.has(word) || NOT_NAMES.has(word)) && !COMMUNITIES.has(word);

/**
 * Whether a word of a text is one we hold: written alike, or, where either is in Hindi letters, sounding alike. Two in
 * English letters are held to their spelling, as "meet" sounds as Amit does.
 */
function isTheirs(word: string, held: string): boolean {
  const isAcross = (HINDI.test(word) || HINDI.test(held)) && !isEveryday(word);
  return [word, word.replace(JOINED, "")].some(
    (said) => said === held || said === held.replace(JOINED, "") || (isAcross && soundAlike(said, held)),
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

/** Why a caller may not be kept from a call with this person, the first part that is wrong; null where it may. */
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
    if (NUMBER.test(text.normalize("NFKC"))) return { at, why: "number" };
    if (names.some((name) => says(text, name))) return { at, why: "person" };
    if (places.some((place) => says(text, place))) return { at, why: "place" };
  }
  return null;
}
