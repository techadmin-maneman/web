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
 * that is one of those as well is that name. One that only sounds as `own` may be somebody else's, as Anita's is अमित's.
 */
export function mayBeTold(text: string, others: Names, own: Names): boolean {
  const rest = text.replace(WHEN, " ");
  if (!PLAIN.test(rest)) return false;
  return (rest.toLowerCase().match(WORD) ?? []).every((said) => {
    const word = said.replace(OWNS, "").replace(/['\u2019]/g, "");
    return !isNamed(others, word) && (own.words.has(word) || EVERYDAY.has(word));
  });
}

const STARTS = String.raw`(?<![\p{L}\p{M}])`;
const ENDS = String.raw`(?![\p{L}\p{M}])`;
const MARKS = String.raw`[\s\p{P}\p{S}]`;
/** What a short word of a way in is run together with. */
const OF_WHAT =
  "(?:gate|door|main|home|house|ghar|flat|card|atm|upi|wifi|bank|entry|lobby|lift|tower|society|building|intercom|safe|गेट|डोर|मेन|घर|फ्लैट|कार्ड|एटीएम|बैंक|लिफ्ट)?";
/** Words of a way in that are also typed a letter at a time, "p.i.n." or "c o d e", in Hindi a syllable at a time. */
const LETTER_BY_LETTER = [
  ...["code", "key", "keys", "lock", "latch", "pin", "otp", "password", "passcode", "account", "acct"],
  ...["chabi", "chaabi", "kunji", "tala", "taala", "khata"],
  ...["कोड", "लॉक", "पिन", "ओटीपी", "पासवर्ड", "पासकोड", "अकाउंट", "चाबी", "चाभी", "कुंजी", "ताला", "खाता"],
].map((word) => (word.normalize("NFC").match(/\p{L}\p{M}*/gu) ?? []).join(`${MARKS}{1,3}`));

/**
 * The common words for a code, a key, a lock, a password or an account, in English and in Hindi in either script, by their
 * stems: "gatecode", "pass-word", "p.i.n.", "a/c" and "chabiyan", but not the lock of a block, a clock and a flock. A way in
 * put in other words is not known for one.
 */
const WAY_IN = new RegExp(
  [
    // A code, in figures or a word.
    String.raw`code|combination|${STARTS}${OF_WHAT}(?:[ck]oad|kode|[ck]od|[mt]?pin)s?${ENDS}|otps?${ENDS}`,
    String.raw`pin${MARKS}*(?:(?:no|number|is)${MARKS}*)?\p{Nd}{3}`,
    String.raw`(?<!झि)कोड(?!रमा|ा|म)|कॉम्बिने?शन|${STARTS}${OF_WHAT}(?:पिन|पी${MARKS}*आई${MARKS}*एन|ओटीपी)${ENDS}`,
    String.raw`\p{Nd}{3}[#*]|\*\p{Nd}{3}`,
    // A password.
    String.raw`pa+s+w[ao]*r?d|pass?${MARKS}{1,2}(?:wo?rd|phrase)|passphrase|pswd|प[ाॉ]स्?व[ाॉ]?र्ड|पास${MARKS}{1,2}वर्ड`,
    String.raw`${STARTS}(?:wi${MARKS}?fi|net|gate|door)${MARKS}*(?:pass|pwd|pw)${ENDS}|${STARTS}pass *[:=]`,
    String.raw`${STARTS}(?:pass|pwd|pw)${MARKS}*(?:(?:no|number|is)${MARKS}*)?\p{Nd}|वाई${MARKS}?फाई${MARKS}*पास${ENDS}`,
    // A key.
    String.raw`(?<!tur|mon|don|hoc|joc|mic|whis|smo)keys?${ENDS}`,
    String.raw`key(?:pad|box|card|safe|ring|chain|hole|less|fob|tag|holder|guard)|chh?a+[bv]h?(?:i|ee|y)|k(?:u|oo)njh?(?:i|ee)`,
    String.raw`चा[बभव][ीि]|कु(?:ं|न्|ञ्)ज[ीि]|की-?(?:कार्ड|पैड|बॉक्स|चेन)`,
    // A lock or a latch.
    String.raw`(?<![bcf]|sher|have)lock|latch|(?:digital|door|gate|smart)${MARKS}*lok${ENDS}|(?:ch|s)itk[ai]*n(?:i|ee)`,
    String.raw`${STARTS}(?:${OF_WHAT}ta+l(?:a+|e|on)|ta+laband\p{L}*|k(?:u|oo)nd(?:i|ee)(?:y[ao]+n?)?|sa+nkal)${ENDS}`,
    String.raw`(?<!्)ल(?:ॉ|ाॅ)क|${STARTS}${OF_WHAT}ल[ौा]क${ENDS}|${STARTS}${OF_WHAT}(?:ताल[ेी]ं?|तालों|ताला(?!ब(?!ं|न्)))|कु(?:ं|ण्)डी|[चस]ि?टक[ि]?नी|सांकल`,
    // An account.
    String.raw`a(?:c+|k+)(?:ou|o|au|u)n+t(?!an)|${STARTS}(?:acc|acc?n?ts?|a ?[/\\] ?c|ए ?[/\\] ?सी)${ENDS}`,
    String.raw`${STARTS}(?:a\. ?c|ए\. ?सी)${MARKS}*\p{Nd}`,
    String.raw`${STARTS}a ?c${MARKS}{0,3}(?:no|num|number)${ENDS}|${STARTS}(?:a ?c|ए ?सी)[ .:#]*(?:नंबर[ .:#]*)?\p{Nd}{4}`,
    String.raw`[अए]का[उऊ](?:ं|न्)ट(?!े)|${STARTS}${OF_WHAT}(?:kha+t(?:a+|e|on?)|खात[ाे]|खातों)${ENDS}`,
    `${STARTS}(?:${LETTER_BY_LETTER.join("|")})${ENDS}`,
  ]
    .join("|")
    .normalize("NFC"),
  "iu",
);
/** More than four figures together, or seven, as few as a number to ring has, with no more than marks and spaces between. */
const LONG_NUMBER = /\p{Nd}{5}|\p{Nd}(?:[^\p{L}\p{Nd}]*\p{Nd}){6}/u;

/** Whether a part somebody typed of their address may go: no common word for a way in, no e-mail and no long number. */
export function saysOnlyWhere(typed: string, pincode: string): boolean {
  const text = typed
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    // The dot under a letter is as often left out, and the two marks for a nasal are typed one for the other.
    .replace(/\u093c/gu, "")
    .replace(/\u0901/gu, "\u0902")
    .normalize("NFC")
    .replace(new RegExp(`(?:(?:\\bpin(?: ?code)?|पिन(?: ?कोड)?)[ :.-]*)?(?<!\\d)${pincode}(?!\\d)`, "giu"), " ");
  return !text.includes("@") && !LONG_NUMBER.test(text) && !WAY_IN.test(text);
}
