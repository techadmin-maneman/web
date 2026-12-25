// Whether a note of ours or a message of a chat may be told to the agent of a call, whole
// (docs/decisions/0461-what-a-call-is-told.md). It is the only way such words reach whoever places our calls, and any doubt
// leaves them out: that costs the call one line, where the other way would give away a price, a number or somebody else.

import { namesAnother, type Names } from "./names-in-text.ts";
import { holdsPrice, SUM_UNITS } from "./price-figures.ts";

/**
 * The words that tell of an allergy or a skin condition, in English, in Hindi and in Hindi as it is typed. "Skin" alone is
 * a base of a patch, so it is not one.
 */
const HEALTH = new RegExp(
  [
    "allerg|elerg[iy]|alerg|rash|(?<![a-z])itch|eczema|psoria|dermat|dandruff|seborr|fung(?:al|us)|infect|irritat|inflam|blister",
    "swell(?:ing|s)|swollen|redness|hives|sores?\\b|burning|steroid|skin (?:condition|problem|issue|disease|reaction)",
    "sensitive (?:skin|scalp)|react(?:s|ed|ion)|khujli|khujali|kharish|daane|chakatt|rusi\\b|jalan|acne|pimple|bleed|scab|burn(?:s|ed)|vitiligo|ringworm|follicul|alopecia|boils?\\b|red patch|peel|flak[ey]|khujlee|psoras|eczma|ecxema|turn(?:s|ed) red",
    "एलर्ज|ऐलर्ज|अलर्ज|खुजली|खारिश|दाने|चकत्त|रूसी|जलन|सूजन|संक्रमण|एक्ज़?िमा|सोरायसिस|फंगल|इन्फ़?ेक्शन|त्वचा",
  ].join("|"),
  "iu",
);

/** A text as the checks read it: nothing in it that is not seen, one way to write each letter, and no accents. */
const evened = (text: string): string =>
  text
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC");

/** Whether a text tells of an allergy or a skin condition, by a list of words: one put another way is not caught. */
export const tellsOfHealth = (text: string): boolean => HEALTH.test(evened(text).replace(/\s+/g, " "));

const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY = "(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?";
const YEAR = "(?:,? (?:19\\d\\d|20[0-4]\\d))?";
const HALF = "\\s?[ap]\\.?m\\b\\.?";
/** A day or a time as we write them, "3 March 2026" and "4:30 pm", with no other figure beside it. */
const WHEN = new RegExp(
  `(?<![\\d:./-])(?:${DAY} (?:of )?${MONTH}\\b${YEAR}|${MONTH} ${DAY}\\b${YEAR}|(?:1[0-2]|0?[1-9])(?:[:.][0-5]\\d)?${HALF}|(?:[01]?\\d|2[0-3]):[0-5]\\d\\b(?!:|${HALF}))(?![\\d/])`,
  "gi",
);

/** Two figures or more with only spaces and marks between: "98 10 00", "24,50" and "12/29". */
const JOINED = /\d+(?:[^A-Za-z\d]{1,3}\d+)+/g;
const FIGURES_AT_MOST = 2;
/** All of a text's figures, which one number parted by words would have. */
const FIGURES_TOGETHER = 6;
const NUMBER_WORDS =
  "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|double|triple|shunya|ek|teen|chaar|char|paanch|panch|chhe|chhah|saat|aath|nau|das)";
const TENS = "(?:eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty)";
const PRIVATE = [
  /** A web or an e-mail address, or a UPI ID, said out loud too. */
  /@|https?:|www\.|[a-z0-9]\.[a-z]{2,}|\b(?:dot (?:com|in|net|co)|at the rate|gmail|yahoo|hotmail)\b/i,
  /** An account, or a way into it or into a home. */
  /\ba\/c\b|\b(?:acct|ac no|account no|account number|ifsc|iban|cvv|otp|password|passcode|pin|codes?|keys?|keypad|lockbox|locks?|intercom|unlocked|chaa?bi|left open)\b/i,
  /** Money by its sign, its name, or what it is counted in. */
  /\p{Sc}|\b(?:rs|inr|rupees?|rupaye|rupaya|paise|paisa|grand|k)\b/iu,
  new RegExp(`(?<![\\p{L}\\p{M}])(?:${SUM_UNITS})(?![\\p{L}\\p{M}])`, "iu"),
  /\d\s?-?(?:k|l|t|cr)\b/i,
  new RegExp(`\\b(?:${NUMBER_WORDS}|${TENS}|do)(?:[^A-Za-z\\d]{1,3}(?:${NUMBER_WORDS}|${TENS}|do)){2,}\\b`, "i"),
];
/** How many of a thing that is counted aloud and is no money: "30%", "5 by 8 inches", "2 or 3 days". */
const COUNT = `(?:\\d{1,3}(?:\\.\\d)?|${NUMBER_WORDS}|${TENS})`;
const COUNTED = new RegExp(
  `(?<![\\p{L}\\d.,])${COUNT}(?:\\s?(?:-|to|or|by|x)\\s?${COUNT})?\\s?(?:%|percent\\b|(?:inch(?:es)?|cms?|mm|min(?:ute)?s?|hours?|hrs?|days?|weeks?|months?|years?|times|baje|o'clock|visits?|patch(?:es)?|photos?|pictures?|people)\\b)`,
  "giu",
);
/** An hour as it is said: "after 6", "between 4 and 6". "At 6" may be a price, so it is not one. */
const HOUR = `(?:1[0-2]|[1-9]|${NUMBER_WORDS}|eleven|twelve)`;
const HOURS = new RegExp(
  `\\b(?:after|before|till|until|between) ${HOUR}(?: (?:and|to|or) ${HOUR})?\\b(?![\\d:.,]*\\d)`,
  "gi",
);
/** Any number left once those are out, but for "one" and the "do" and "ek" that are words of their own. */
const LEFT_OVER = new RegExp(`\\d|\\b(?!(?:one|ek|char)\\b)(?:${NUMBER_WORDS}|${TENS})\\b`, "i");
const OF_MONEY =
  /\b(?:owe[sd]?|owing|fees?|total|sold|worth|spent|spend|prices?|rates?|costs?|quoted?|quotes|charged?|charges|paid|pay|payment|refund(?:ed)?|discount|budget|emi|advance|deposit|amount|bill|offer(?:ed)?|balance|dues?)\b/i;
const ANY_NUMBER = new RegExp(`\\d|\\b(?:${NUMBER_WORDS}|${TENS})\\b`, "i");

/** Whether a text has a number that is no day, no time and no count of a thing, or any beside a word of money. */
function hasFigure(text: string): boolean {
  const figures = text.match(/\d+/g) ?? [];
  const joined = (text.match(JOINED) ?? []).map((all) => all.replace(/\D/g, ""));
  return (
    [...figures, ...joined].some((figure) => figure.length > FIGURES_AT_MOST) ||
    figures.join("").length > FIGURES_TOGETHER ||
    (OF_MONEY.test(text) && ANY_NUMBER.test(text)) ||
    LEFT_OVER.test(text.replace(COUNTED, " ").replace(HOURS, " "))
  );
}

/**
 * Whether what somebody wrote may be told, whole: nothing in it is in doubt. A letter of any script but English is a
 * doubt, as Hindi has no capitals to tell a name by. `others` are the names we hold of anybody else, `known` what the
 * call is told of its person already.
 */
export function mayBeTold(text: string, others: Names, known: Names): boolean {
  const all = evened(text);
  if (/[^\P{L}A-Za-z]|[^\P{N}0-9]|\p{M}/u.test(all)) return false;
  if (tellsOfHealth(text) || holdsPrice(text) || PRIVATE.some((each) => each.test(all))) return false;
  const rest = all.replace(WHEN, (when) => (when.endsWith(".") ? " ; . " : " ; "));
  return !hasFigure(rest) && !namesAnother(rest, others, known);
}
