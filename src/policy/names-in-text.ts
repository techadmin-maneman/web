// The names a text is held against, whichever script each is in (docs/decisions/0461-what-a-call-is-told.md): a word that sounds
// as a name we hold in Hindi letters is that name.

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
/** A word's sounds in English letters, with no "a", as Hindi writes only some. */
const soundsOf = (word: string): string =>
  (HINDI.test(word)
    ? Array.from(word.replace(FLAPPED, "र"), (letter) => SOUNDS.get(letter) ?? "").join("")
    : LATIN_SOUNDS.reduce((all, [from, to]) => all.replace(from, to), word)
  ).replace(/a/g, "");
const once = (sounds: string): string => sounds.replace(/(.)\1+/g, "$1");
/** A word by how it sounds, whichever script it is in: "कबीर" and "Kabir" are one. "n" is "m", as one dot is both. */
const soundOf = (word: string): string => once(soundsOf(word).replace(/n/g, "m"));
/** The same with an "n" and the "a" it begins with kept, which is all that some have: "अमन" and "Aman", "आशा" and "Asha". */
const closeSoundOf = (word: string): string => (/^[aअआ]/u.test(word) ? "a" : "") + once(soundsOf(word));

/** Names to look for: as they are written, and those we hold in Hindi by how they sound. */
export interface Names {
  readonly words: ReadonlySet<string>;
  readonly sounds: ReadonlySet<string>;
}
export function namesOf(texts: readonly string[]): Names {
  const words = texts.flatMap(wordsIn).filter((word) => Array.from(word).length > 1);
  const sounds = words.filter((word) => HINDI.test(word)).map(soundOf);
  return { words: new Set(words), sounds: new Set(sounds.filter((sound) => sound.length > 1)) };
}
/** Whether a word, in small letters, is one of them. */
export const isNamed = ({ words, sounds }: Names, word: string): boolean =>
  words.has(word) || sounds.has(soundOf(word));

/** Whether two words are one name, whichever script each is in. */
export function soundAlike(one: string, other: string): boolean {
  const [first, second] = [one, other].map((word) => wordsIn(word).join(""));
  if (first === undefined || second === undefined || first === "" || second === "") return false;
  if (first === second) return true;
  return [soundOf, closeSoundOf].some((heard) => heard(first).length > 1 && heard(first) === heard(second));
}
