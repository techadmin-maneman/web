// The first name somebody gave on a call (docs/decisions/0461-what-a-call-is-told.md): kept only where they are heard giving
// it in answer to our asking, and where it is no ordinary word. In any doubt none is, and the next call asks again.

import { EVERYDAY } from "./everyday-words.ts";
import { soundAlike } from "./names-in-text.ts";

/** The key a call's answers hold it by. No answer of a kind can have it, as theirs have no space. */
export const NAME_SAID = "their name";

const wordsOf = (...lines: readonly string[]): ReadonlySet<string> =>
  new Set(lines.flatMap((line) => line.normalize("NFC").split(" ")));

/** Whom somebody may speak of, or for, in place of themselves. */
const RELATIONS = wordsOf(
  "wife husband spouse partner father mother dad mom mum papa mummy mama brother sister son daughter uncle aunt aunty cousin",
  "friend bhai bhaiya bhabhi didi behen beta beti pati patni chacha chachi maa family relative neighbour neighbor colleague boss",
  "driver cook maid guard watchman servant secretary receptionist assistant manager",
  "पत्नी पति पापा मम्मी माँ मां पिता भाई भैया बहन दीदी भाभी बेटा बेटी दोस्त ड्राइवर गार्ड चाचा चाची मैनेजर",
);
/** What is no name beside the everyday words, those of a call that gave none and Hindi as it is written among them. */
export const NOT_NAMES: ReadonlySet<string> = new Set([
  ...RELATIONS,
  ...wordsOf(
    "none unspecified undisclosed unidentified unintelligible inaudible unclear unavailable withheld redacted omitted hidden",
    "unknown anonymous unnamed null undefined nil na blank empty secret private refused refuses refuse declined declines decline",
    "skip wrong number answer voicemail caller speaker speaking owner resident customer client person user human robot agent",
    "madamji sirji sahab sahib saab boliye haanji hanji hmm hm uh um uhh umm er ah oh hold say says tell told good goodbye",
    "sir madam maam mr mrs ms dr doctor smt shri security company pvt ltd limited llp inc corp corporation enterprises",
    "enterprise services solutions traders stores electricals electronics hospital clinic motors agency associates sons team",
    "industries group bank garage rehne koi nahin next no",
    "नहीं नही ना हाँ हां हांजी जी क्या क्यों कौन कब कहाँ कहां नाम मेरा मेरी मैं हूँ हूं बस बाद में कोई रहने दो है हैं था थी",
    "कंपनी लिमिटेड सर मैडम हेलो हैलो हलो हाय नमस्ते नमस्कार बोलिए बोलो बोल कहिए ठीक अच्छा माफ़ माफ सॉरी थैंक्स धन्यवाद शुक्रिया",
    "कल आज अभी सुबह शाम दोपहर हिंदी हिन्दी अंग्रेज़ी अंग्रेजी गलत नंबर फ़ोन फोन कॉल रुकिए रुको जल्दी व्यस्त मीटिंग घर ऑफिस डॉक्टर",
    "यह वह ये वो आप हम तुम और या पर से को का की के अगर लेकिन प्लीज़ प्लीज ओके यस नो",
  ),
]);

/** A word of a name: letters of one script, a mark that belongs to them, and "O'Neil", "Jean-Luc" or "R." */
const LATIN = /^\p{Script=Latin}[\p{Script=Latin}\p{M}]*(?:['’-]\p{Script=Latin}[\p{Script=Latin}\p{M}]*)*\.?$/u;
const HINDI = /^\p{Script=Devanagari}[\p{Script=Devanagari}\p{M}\u200c\u200d]*\.?$/u;
/** "Don't" and "I'll" begin a sentence, and are no name. */
const SHORTENED = /(?:n['’]t|['’](?:ll|ve|re|m|d|s))$/i;
const LONGEST_WORD = 30;
/** A whole name has as many words at most: more is a sentence. */
const MOST_WORDS = 3;

function isWordOfName(word: string): boolean {
  const small = word.toLowerCase().replace(/\.$/, "");
  return (
    word.length <= LONGEST_WORD &&
    (LATIN.test(word) || HINDI.test(word)) &&
    !SHORTENED.test(word) &&
    !NOT_NAMES.has(small) &&
    !EVERYDAY.has(small)
  );
}

/** The first name in what was given, a capital first where it was typed small; null where that is none, or one letter. */
function firstNameIn(given: string | null): string | null {
  const words = (given ?? "")
    .normalize("NFC")
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "");
  const [first] = words;
  if (first === undefined || words.length > MOST_WORDS || !words.every(isWordOfName)) return null;
  const name = first.replace(/\.$/, "");
  if ((name.match(/\p{L}/gu) ?? []).length < 2) return null;
  const [initial = ""] = Array.from(name);
  const isOneCase = name === name.toLowerCase() || name === name.toUpperCase();
  return isOneCase ? `${initial.toUpperCase()}${name.slice(initial.length).toLowerCase()}` : name;
}

/** One turn of a call's talk. */
interface Turn {
  readonly who: "assistant" | "person";
  readonly said: string;
}

/** Our asking them for their own name, in either language and script. */
const ASKS_NAME = new RegExp(
  [
    String.raw`\byour (?:(?:good|full|first|own) )*name\b`,
    String.raw`\bwho am i (?:speaking|talking)\b`,
    String.raw`\b(?:aap ?ka|aapke|apna) (?:(?:shubh|pura|poora|pehla) )*(?:naam|name)\b`,
    String.raw`\bshubh naam\b`,
    String.raw`\bkaun (?:bol|baat kar) rah[aei]\b`,
    "(?:आपका|आपके|अपना) (?:(?:शुभ|पूरा|पहला) )*नाम",
    "शुभ नाम",
    "कौन (?:बोल|बात कर) रहे",
  ]
    .join("|")
    .normalize("NFC"),
  "iu",
);
/** Whether we ended on asking for their name: not where we went on to ask something else. */
function isAsking(said: string): boolean {
  const asked = ASKS_NAME.exec(said.normalize("NFC"));
  if (asked === null) return false;
  const after = asked.input.slice(asked.index + asked[0].length);
  return !after.replace(/^[^.?!।]*[.?!।]?/u, "").includes("?");
}

const BEFORE = "(?:(?:yes|yeah|haan|ji|sure|okay|ok|hello|hi|हाँ|हां|जी|हैलो|हेलो) )*";
const SPEAK = "(?:bol|baat kar) rah[ai] (?:hoon|hun|hu)|(?:बोल|बात कर) (?:रहा|रही) (?:हूँ|हूं)";
/** All a turn that gives a name may have beside it, the name being what is caught. */
const ANSWERS = [
  "(.+?)(?: (?:here|speaking|bhai|भाई))?",
  "(?:my name is|my name's|i am|i'm|im|this is|it's|its|myself|माय नेम इज़|दिस इज़|आई एम) (.+?)(?: (?:here|speaking))?",
  "(?:(?:mera|मेरा) )?(?:naam|name|नाम) (?:(?:hai|है) )?(.+?)(?: (?:hai|है))?",
  "(.+?) (?:hai mera naam|है मेरा नाम)",
  `(?:(?:main|mai|मैं) )?(.+?) (?:${SPEAK})`,
  "(?:main|mai|मैं) (.+?)(?: (?:hoon|hun|hu|हूँ|हूं))?",
].map((form) => new RegExp(`^${BEFORE}${form}(?: (?:ji|जी))?$`.normalize("NFC"), "u"));
/** How many of their turns after our asking may answer it. */
const ANSWERED_WITHIN = 2;

const heard = (said: string): string[] =>
  said
    .normalize("NFC")
    .toLowerCase()
    .replace(/’/g, "'")
    .match(/[\p{L}\p{M}\u200c\u200d]+(?:['-][\p{L}\p{M}]+)*/gu) ?? [];

/** Whether the words are the name and nothing else, in part or whole, be it said twice. */
function isTheName(words: readonly string[], name: readonly string[]): boolean {
  let at = 0;
  while (at < words.length) {
    const said = name.findIndex((part, nth) => !soundAlike(words[at + nth] ?? "", part));
    if (said === 0) return false;
    at += said === -1 ? name.length : said;
  }
  return words.length > 0;
}

/** Whether a turn of theirs is the answer to our asking for their name: the name, and no word that does not go with one. */
function gaveIt(name: readonly string[], turns: readonly Turn[]): boolean {
  let answersLeft = 0;
  return turns.some(({ who, said }) => {
    if (who === "assistant") {
      if (isAsking(said)) answersLeft = ANSWERED_WITHIN;
      else if (said.includes("?")) answersLeft = 0;
      return false;
    }
    answersLeft -= 1;
    if (answersLeft < 0) return false;
    const turn = heard(said).join(" ");
    return ANSWERS.some((form) => isTheName(form.exec(turn)?.[1]?.split(" ") ?? [], name));
  });
}

/** The first name the person gave as their own on a call, by what was read of it and what was said; null in any doubt. */
export function firstNameSaid(given: string | null, turns: readonly Turn[]): string | null {
  const name = firstNameIn(given);
  return name !== null && gaveIt(heard(given ?? ""), turns) ? name : null;
}
