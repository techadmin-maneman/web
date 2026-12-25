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

/** A way in, or whose home it is, in what was typed of an address: in English, and in Hindi in either script. */
const WAY_IN =
  /(?<![\p{L}\p{M}])(?:doors?|gates?|locks?|locked|unlocked|keys?|keypad|lockbox|latch|guards?|security|ring|bell|doorbell|intercom|codes?|otp|passwords?|pin|call|phone|mobile|darwaa?za|taa?la|chaa?bhi|chaa?bi|ghanti|[csdw]\/o|गेट|दरवाज़ा|दरवाजा|ताला|चाबी|घंटी|गार्ड|कोड|फ़ोन|फोन)(?![\p{L}\p{M}])/iu;
/** Five figures or more, with no more than marks and spaces between: longer than any flat's. */
const LONG_NUMBER = /\p{Nd}(?:[^\p{L}\p{Nd}]{0,3}\p{Nd}){4,}/u;

/** Whether what was typed of an address says where it is and no more: no way in, no number to ring and no way to write. */
export function saysOnlyWhere(typed: string): boolean {
  const text = typed
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .normalize("NFC");
  return !text.includes("@") && !LONG_NUMBER.test(text) && !WAY_IN.test(text);
}
