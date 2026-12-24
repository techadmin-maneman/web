// What a changed line must keep before the Words page saves it (docs/decisions/0126-the-words-page.md): the holes the
// page or the message fills, "hair patch", no price or reward typed by hand, no placeholder text, a length, and for
// a WhatsApp message a first line that says nothing of the visit, since a phone shows it on its lock screen. The
// production build's own gate holds the site to the same (site/src/lib/publish-gate.ts).

/** Why a line is refused, as the page names the box. */
export type WordRefusal =
  | "empty"
  | "holes"
  | "hair_system"
  | "price"
  | "visits"
  | "placeholder"
  | "length"
  | "first_line"
  | "starts_on_detail"
  | "ends_on_detail";

/** Marks nobody sees that turn the text after them round, so a name would read as another. */
const TURNS_TEXT = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
/** Whether a name ops give a message or a call has a letter or a figure, and reads as it is written. */
export const isReadable = (name: string): boolean => /[\p{L}\p{N}]/u.test(name) && !TURNS_TEXT.test(name);

/** Marks that show nothing: the joiners shape a Hindi word, so a name keeps them. */
const SHOWS_NOTHING = /[\p{Cc}\p{Cf}\u115F\u1160\u3164]/gu;
const JOINERS = /\u200C|\u200D/g;
const isKept = (mark: string): boolean => mark === "\u200C" || mark === "\u200D" || TURNS_TEXT.test(mark);

/** A name as it reads: one space where it has several or a new line, and no mark that shows nothing. */
export const asRead = (name: string): string =>
  name
    .normalize("NFC")
    .replaceAll(/\s+/gu, " ")
    .replaceAll(SHOWS_NOTHING, (mark) => (isKept(mark) ? mark : ""))
    .trim();

/** What two names are compared by: names that read alike, whatever their capitals, have one. */
export const nameKey = (name: string): string =>
  asRead(name).normalize("NFKC").replaceAll(JOINERS, "").replaceAll(/\s+/gu, " ").trim().toLowerCase();

/** "{city}" on the site, "{{2}}" in a message: what the page or the sender fills. */
const HOLE = /\{\{\d+\}\}|\{[a-zA-Z]+\}/g;

/**
 * A sum in rupees, in English or in Hindi, its figures in either: a price written into a sentence, where the price book
 * fills a hole. In "by 5 – Rs. {{3}}" the sum is the hole's, and the 5 something else.
 */
const TYPED_PRICE =
  /(?:(?:\b(?:Rs\.?|INR|rupees?)|\u20B9|(?<![\u0900-\u097F])(?:रु\.?|रुपये|रुपए))[\s:=*~-]*|(?<!['’])\bRe\.?\s*)[\d०-९]|[\d०-९][\s*~-]*(?:(?:Rs|INR|rupees?)\b|\/-|रु(?![\u0900-\u097F])|रुपये|रुपए)(?!\.?\s*\{)/i;

/** What it is never called, in either script or both, however its two words are joined: a client has a hair patch. */
const HAIR_SYSTEM = /(?:\bhair|(?:हे|है)[यअ]र)(?:[\s*~`'’"-]*|[./·])(?:systems?\b|सिस्ट[ेिी]?म)/iu;

/**
 * A text as the checks read it: characters nobody sees taken out, and every space, dash and underscore made the plain
 * one, so none of them hides a word or a number.
 */
const evened = (text: string): string =>
  text
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .normalize("NFKC")
    .replace(/[\p{Pd}\u2212_]/gu, "-");

/** Whether a text has a sum in rupees written into it, however it is spaced. */
export const hasTypedPrice = (text: string): boolean => TYPED_PRICE.test(evened(text));

/** A count of visits a referral earns, in figures or in words, which what ops set builds. */
const TYPED_VISITS =
  /[\d०-९]+ (?:सर्विस )?विज\u093C?िट|\b\d+ (?:service )?visits?\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:service )?visits? (?:free|lands?|do(?:es)? not apply)\b/i;

const PLACEHOLDER = /\bplaceholder\b|\blorem\b|\bTODO\b|\bTBD\b/i;

/** Text marked to be written later, which no one should read. */
export const isPlaceholder = (text: string): boolean => PLACEHOLDER.test(text);

/**
 * What a message's first line may not name: the lock screen shows it to anyone near the phone. "Fit" in Hindi is written
 * with its dot (U+093C) and without; a dispatch is no patch, and "विगत", the past, no wig.
 */
const SAYS_THE_VISIT = /hair|fit|\bpatch|\bwig|बाल|हेयर|फ\u093C?िट|पैच|(?<![\u0900-\u097F])विग(?!त)/i;

/**
 * A web or an email address, "{{4}}.com" included, and a UPI ID: WhatsApp makes links of the first two, and money goes to
 * the last, with a space before its "@", or an address's last dot, too. "6 p.m.", "e.g." and "@ 10:30" are none.
 */
const ADDRESS =
  /(?:https?:\/\/|www\.)\S+|(?:\{\{\d+\}\}|[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*)[ \t]*\.[a-z]{2,}(?![a-z0-9])\S*|[a-z0-9][\w.-]*(?:@[a-z0-9]|\s+@[a-z])[a-z0-9]+/gi;

/** A phone number: ten digits or more, in either script, however they are spaced. */
const PHONE = /[\d०-९](?:[ \t\u00A0().+/-]*[\d०-९]){9,}/g;

const addressesOf = (text: string): string[] => [
  ...[...text.matchAll(ADDRESS)].map(([address]) => address.toLowerCase().replace(/[^\p{L}\p{N}]+$/u, "")),
  ...[...text.matchAll(PHONE)].map(([number]) => number.replace(/[^\d०-९]/g, "")),
];

/** Whether a text has an address, a UPI ID or a phone number its wording before did not. */
export function addsAddress(text: string, wording: string): boolean {
  const before = new Set(addressesOf(evened(wording)));
  return addressesOf(evened(text)).some((address) => !before.has(address));
}

const DEVANAGARI = /[\u0900-\u097F]/;
/** Three English words in a row: a sentence, where one or two are names Hindi has none for, such as "app". */
const ENGLISH_RUN = /[a-z]+(?:[^\p{L}\p{N}]+[a-z]+){2,}/iu;

/** Whether a message's text or a button's label is written in its language: no Hindi in the English, and no English sentence in the Hindi. */
export const isWrittenIn = (text: string, language: "en" | "hi"): boolean =>
  language === "en"
    ? !DEVANAGARI.test(text)
    : DEVANAGARI.test(text) && !ENGLISH_RUN.test(evened(text).replace(HOLE, "0").replaceAll("Mane Man", "0"));

const holesOf = (text: string): string[] => [...text.matchAll(HOLE)].map((match) => match[0]).sort();

const sameHoles = (one: string, other: string): boolean => holesOf(one).join(" ") === holesOf(other).join(" ");

/** The longest a line may grow: half again as long as the code's wording, and never less than 20 more. */
export const longestOf = (wording: string): number => Math.max(Math.ceil(wording.length * 1.5), wording.length + 20);

/** Why a message's text is refused, beyond what every line keeps; null when it may be sent. */
function messageRefusal(text: string, wording: string): WordRefusal | null {
  const first = text.split("\n")[0] ?? "";
  const wordingFirst = wording.split("\n")[0] ?? "";
  if (!sameHoles(first, wordingFirst)) return "first_line";
  const startsOnHole = /^\s*\{\{\d+\}\}/;
  if (startsOnHole.test(text) && !startsOnHole.test(wording)) return "starts_on_detail";
  const endsOnHole = /\{\{\d+\}\}\s*$/;
  if (endsOnHole.test(text) && !endsOnHole.test(wording)) return "ends_on_detail";
  return null;
}

/**
 * Why `text` may not replace the code's `wording` for a line, or null when it may. What the code's own wording does,
 * such as the comparison's prices elsewhere, a changed line may do too.
 */
export function wordRefusal(
  text: string,
  wording: string,
  surface: "site" | "message",
  longest = longestOf(wording),
): WordRefusal | null {
  const [said, before] = [evened(text), evened(wording)];
  if (said.trim() === "") return "empty";
  if (!sameHoles(text, wording)) return "holes";
  // Before what a hair patch is called: said right, it could not stand in the first line either.
  if (surface === "message" && SAYS_THE_VISIT.test(said.split("\n")[0] ?? "")) return "first_line";
  if (HAIR_SYSTEM.test(said) && !HAIR_SYSTEM.test(before)) return "hair_system";
  if (TYPED_PRICE.test(said) && !TYPED_PRICE.test(before)) return "price";
  if (TYPED_VISITS.test(said) && !TYPED_VISITS.test(before)) return "visits";
  if (PLACEHOLDER.test(said) && !PLACEHOLDER.test(before)) return "placeholder";
  if (text.length > longest) return "length";
  return surface === "message" ? messageRefusal(said, before) : null;
}
