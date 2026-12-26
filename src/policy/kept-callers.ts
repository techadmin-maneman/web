// A caller to play when a kind of call is tried, kept from a real call (docs/decisions/0465-calls-reviewed.md): what to
// say, in words of our own. The card outlives the call, so it says nothing of the person: no name, number or place.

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

/** A text as whole words with a space round each, so that "Dev" is not found in "develop". */
const asWords = (text: string): string =>
  ` ${nameKey(text)
    .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()} `;
/** Set before or after a name, and said to anybody. */
const TITLES: ReadonlySet<string> = new Set(["mr", "mrs", "ms", "dr", "ji", "sir"]);
/** What a landmark is given with: "near Neem Arcade" is Neem Arcade. */
const BESIDE = /^(?:near|opp(?:osite)?|behind|beside|next to|above|below)\b[\s.]*/i;
const says = (text: string, phrase: string): boolean => {
  const words = asWords(phrase);
  return words.trim() !== "" && asWords(text).includes(words);
};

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
    .filter((place) => place.length > 2);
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
