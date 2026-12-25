// The first name somebody gave on a call (docs/decisions/0461-what-a-call-is-told.md), as whoever placed it heard it: kept
// only where it reads as one. A refusal, a figure, a company or a sentence is no name, and then none is kept.

/** The key a call's answers hold it by. No answer of a kind can have it, as theirs have no space. */
export const NAME_SAID = "their name";

const NOT_NAMES = new Set(
  [
    "no not none never nothing nobody someone yes yeah ok okay hi hello hey who what why how when where i am im my name is this it the a an",
    "you we he she they me skip later busy private secret unknown anonymous unnamed customer client caller person user human assistant",
    "sir madam maam mr mrs ms dr null undefined na nil refused refuses refuse declined declines decline rather say said wrong number",
    "unavailable unclear inaudible withheld empty blank missing given asked answer voicemail caller speaker owner resident",
    "wife husband spouse partner father mother dad mom mum papa mummy mama brother sister son daughter uncle aunt aunty cousin friend",
    "bhai bhaiya bhabhi didi beta beti pati patni chacha chachi maa behen driver cook maid guard security watchman servant",
    "neighbour neighbor colleague boss manager assistant secretary receptionist family member someone somebody other else",
    "electricals electronics hospital clinic salon school college hotel restaurant garage motors agency associates sons brothers",
    "company pvt ltd limited llp inc corp corporation enterprises enterprise services solutions traders stores store shop bank office team industries group",
    "nahi nahin nai haan han ji kya kyun kaun naam mera main mai hoon hun bas baad mein rehne do koi",
    "पत्नी पति पापा मम्मी माँ मां पिता भाई बहन बेटा बेटी दोस्त ड्राइवर गार्ड चाचा चाची",
    "नहीं नही ना हाँ हां जी क्या क्यों कौन नाम मेरा मैं हूँ हूं बस बाद में कोई रहने दो है कंपनी लिमिटेड सर मैडम",
  ]
    .join(" ")
    .split(" "),
);
/** A word of a name: letters of one script, a mark that belongs to them, and "O'Neil", "Jean-Luc" or "R." */
const LATIN = /^\p{Script=Latin}[\p{Script=Latin}\p{M}]*(?:['’-]\p{Script=Latin}[\p{Script=Latin}\p{M}]*)*\.?$/u;
const HINDI = /^\p{Script=Devanagari}[\p{Script=Devanagari}\p{M}\u200c\u200d]*\.?$/u;
/** "Don't" and "I'll" begin a sentence, and are no name. */
const SHORTENED = /(?:n['’]t|['’](?:ll|ve|re|m|d|s))$/i;
const LONGEST_WORD = 30;
/** A whole name has as many words at most: more is a sentence. */
const MOST_WORDS = 3;

const isWordOfName = (word: string): boolean =>
  word.length <= LONGEST_WORD &&
  (LATIN.test(word) || HINDI.test(word)) &&
  !SHORTENED.test(word) &&
  !NOT_NAMES.has(word.toLowerCase().replace(/\.$/, ""));

/** The first name in what was given, a capital first where it was typed small; null where that is no name. */
export function firstNameSaid(given: string | null): string | null {
  const words = (given ?? "")
    .normalize("NFC")
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "");
  const [first] = words;
  if (first === undefined || words.length > MOST_WORDS || !words.every(isWordOfName)) return null;
  const name = first.replace(/\.$/, "");
  const [initial = ""] = Array.from(name);
  const isOneCase = name === name.toLowerCase() || (name.length > 1 && name === name.toUpperCase());
  return isOneCase ? `${initial.toUpperCase()}${name.slice(initial.length).toLowerCase()}` : name;
}
