// Whether a note of ours or a message of a chat may be told to the agent of a call, whole
// (docs/decisions/0461-what-a-call-is-told.md). It is the only way such words reach whoever places our calls, and any doubt
// leaves them out: that costs the call one line, where the other way would give away a price, a number or somebody else.

import { EVERYDAY } from "./everyday-words.ts";
import { isNamed, type Names } from "./names-in-text.ts";

const WEEKDAY = "(?:(?:mon|tue|wed|thu|fri|sat|sun) )?";
const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
/** A day and a time as we write them ourselves, "Thu 8 Oct 2026" and "4:30 pm", with no other figure against it. */
const WHEN = new RegExp(
  `(?<![\\w:./-])(?:${WEEKDAY}(?:[1-9]|[12]\\d|3[01]) ${MONTH}(?: 20[0-4]\\d)?|(?:1[0-2]|[1-9])(?::[0-5]\\d)? [ap]m)(?![\\w:/-]|\\.\\d)`,
  "gi",
);
/** English letters, spaces and the marks of a sentence: no figure, no other script, and nothing that is not seen. */
const PLAIN = /^[A-Za-z \t\r\n.,!?;:()'"\u2018\u2019\u201C\u201D-]*$/;
/** A word with what a mark cuts short in it: "don't" is one. */
const WORD = /[A-Za-z]+(?:['\u2019][A-Za-z]+)*/g;
const OWNS = /['\u2019]s$/;

/**
 * Whether what somebody wrote may be told, whole: each of its words is an everyday one or the first name of who it was
 * written of, `own`, and each of its figures is of a day or a time. `others` are the names we hold of anybody else: a word
 * that is one of those as well is that name.
 */
export function mayBeTold(text: string, others: Names, own: Names): boolean {
  const rest = text.replace(WHEN, " ");
  if (!PLAIN.test(rest)) return false;
  return (rest.toLowerCase().match(WORD) ?? []).every((said) => {
    const word = said.replace(OWNS, "").replace(/['\u2019]/g, "");
    return !isNamed(others, word) && (isNamed(own, word) || EVERYDAY.has(word));
  });
}

const STARTS = String.raw`(?<![\p{L}\p{M}])`;
const ENDS = String.raw`(?![\p{L}\p{M}])`;
/** What one of these words is run together with, where it is too short to look for within any word. */
const OF_WHAT = "(?:gate|door|main|home|house|ghar|flat|card|atm|upi|wifi|bank|गेट|डोर|मेन|घर|फ्लैट|कार्ड|एटीएम|बैंक)?";
/** Words of a way in that are also typed a letter at a time, "p.i.n." or "c o d e", in Hindi a syllable at a time. */
const LETTER_BY_LETTER = [
  ...["code", "key", "keys", "lock", "latch", "pin", "otp", "password", "passcode", "account", "acct"],
  ...["chabi", "chaabi", "kunji", "tala", "taala", "khata"],
  ...["कोड", "लॉक", "पिन", "ओटीपी", "पासवर्ड", "पासकोड", "अकाउंट", "चाबी", "चाभी", "कुंजी", "ताला", "खाता"],
].map((word) => (word.normalize("NFC").match(/\p{L}\p{M}*/gu) ?? []).join(String.raw`[\s\p{P}\p{S}]{1,3}`));

/**
 * A code, a key, a lock, a password or an account, in English and in Hindi in either script, however it is run together or
 * set apart: "gatecode", "pass-word", "p.i.n." and "a/c", but not the lock of a block, a clock and a flock.
 */
const WAY_IN = new RegExp(
  [
    String.raw`code|(?<![bcf])lock|latch|pass[\s\p{P}]{0,2}(?:wor?d|phrase)|pswd|account`,
    String.raw`${STARTS}key(?!\p{L}*(?:nes|stone))|(?<!tur|mon|don|hoc|joc|mic|whis|smo)keys?${ENDS}`,
    String.raw`${STARTS}${OF_WHAT}(?:kod|otp|[mt]?pin|chh?a+[bv]h?(?:i+|ee|y)|k(?:u|oo)nj(?:i+|ee)|ta+l(?:a+|e)|kha+t(?:a+|e))s?${ENDS}`,
    String.raw`${STARTS}(?:acc|acc?n?ts?|a ?[/.\\] ?c|ए ?[/.\\] ?सी)${ENDS}`,
    String.raw`${STARTS}(?:pass|pwd)[\s\p{P}\p{S}]*(?:(?:no|number|is)[\s\p{P}\p{S}]*)?\p{Nd}`,
    String.raw`${STARTS}(?:a ?c|ए ?सी)[ .:#]*(?:(?:no|number|नंबर)[ .:#]*)?\p{Nd}{4}`,
    String.raw`कोड|पास[\s\p{P}]{0,2}वर्ड|(?<!्)ल(?:ॉ|ाॅ)क|चा[बभव][ीि]|कु(?:ं|न्|ञ्)ज[ीि]|[अए]का(?:उ|ऊ)(?:ं|न्)ट`,
    String.raw`${STARTS}${OF_WHAT}(?:पिन|पी[\s\p{P}]*आई[\s\p{P}]*एन|ओटीपी|ताल[ाेी]|तालों|खात[ाे]|खातों)${ENDS}`,
    `${STARTS}(?:${LETTER_BY_LETTER.join("|")})${ENDS}`,
  ]
    .join("|")
    .normalize("NFC"),
  "iu",
);
/** More than four figures together, or seven, as few as a number to ring has, with no more than marks and spaces between. */
const LONG_NUMBER = /\p{Nd}{5}|\p{Nd}(?:[^\p{L}\p{Nd}]*\p{Nd}){6}/u;

/** Whether a part somebody typed of their address says where it is, and holds no way in, no number to ring or to write to. */
export function saysOnlyWhere(typed: string, pincode: string): boolean {
  const text = typed
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .normalize("NFC")
    .replace(new RegExp(`(?:(?:\\bpin(?: ?code)?|पिन(?: ?कोड)?)[ :.-]*)?(?<!\\d)${pincode}(?!\\d)`, "giu"), " ");
  return !text.includes("@") && !LONG_NUMBER.test(text) && !WAY_IN.test(text);
}
