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
/** What is no first name in an answer, and is a surname all the same: other words, communities and trades. */
const SURNAMES_TOO = wordsOf(
  "acha along bag bata bathe beard bed beti bhai bhaiya bola bole box bunch call case cat chance coffee complaint",
  "complaints crown curly cut dance dark darker date didi diwali down dried dry dye early edge fall fallen fast fell",
  "felt fine fit fits friday friend gaye gone greying hai hairline hanji hate head ho hoon issue issues ive kal kam",
  "karke keen kitchen late light link low mahina manager many means mein mera mom nai nice papa hair patch hair patches pati patni",
  "place post process quick sample save saw sessions shedding small smell still stock straight subah sure tak take tape",
  "than thin thinner thinning tight tighter till trouble uncomfortable waits way weeks wig word",
  "indian punjabi gujarati marathi bengali tamil telugu malayali kannada rajasthani bihari hindu muslim sikh christian jain",
  "engineer teacher lawyer plumber electrician carpenter mechanic student businessman accountant banker nurse chef painter farmer",
  "shopkeeper salesman builder contractor broker dealer agent barber stylist tailor officer soldier pilot journalist designer",
);
/** What is no name beside the everyday words, those of a call that gave none and Hindi as it is written among them. */
export const NOT_NAMES: ReadonlySet<string> = new Set([
  ...RELATIONS,
  ...SURNAMES_TOO,
  ...wordsOf(
    "none unspecified undisclosed unidentified unintelligible inaudible unclear unavailable withheld redacted omitted hidden",
    "unknown anonymous unnamed null undefined nil na blank empty secret private refused refuses refuse declined declines decline",
    "skip wrong number answer voicemail caller speaker speaking owner resident customer client person user human robot agent",
    "madamji sirji sahab sahib saab boliye haanji hanji hmm hm uh um uhh umm er ah oh hold say says tell told good goodbye",
    "sir madam maam mr mrs ms dr doctor smt shri security company pvt ltd limited llp inc corp corporation enterprises",
    "enterprise services solutions traders stores electricals electronics hospital clinic motors agency associates sons team",
    "industries group bank garage rehne koi nahin next no han sahi meri jaana kahan shaam",
    // Not heard, or not willing.
    "pardon repeat listen kyu kyoon matlab suno suniye sunai awaaz awaz ruko rukiye stop leave fraud scam spam fake bakwas nothing",
    "samjha samjhe phirse dobara chhodo chodo mat batana pata later nope nah yep yup alright fine correct exactly bye",
    "arre arrey yaar yar achha accha acchha theek thik bilkul zaroor jaroor kaam kam bimar beemar busy vyast courier delivery",
    "अरे यार बिल्कुल बिलकुल ज़रूर जरूर काम बिज़ी बिजी कूरियर कोरियर डिलीवरी",
    // What somebody is, or where, after "I am".
    "delhi dilli gurgaon gurugram noida ghaziabad faridabad mumbai pune bangalore bengaluru hyderabad chennai kolkata jaipur",
    "दिल्ली गुड़गांव गुड़गाँव गुरुग्राम नोएडा गाजियाबाद ग़ाज़ियाबाद फरीदाबाद फ़रीदाबाद मुंबई पुणे बेंगलुरु हैदराबाद चेन्नई कोलकाता जयपुर",
    "unwell sick ill fine tired asleep awake outside inside bahar andar out office travelling abroad retired married single bald",
    "नहीं नही ना हाँ हां हांजी जी क्या क्यों कौन कब कहाँ कहां नाम मेरा मेरी मैं हूँ हूं बस बाद में कोई रहने दो है हैं था थी",
    "कंपनी लिमिटेड सर मैडम हेलो हैलो हलो हाय नमस्ते नमस्कार बोलिए बोलो बोल कहिए ठीक अच्छा माफ़ माफ सॉरी थैंक्स धन्यवाद शुक्रिया",
    "कल आज अभी सुबह शाम दोपहर हिंदी हिन्दी अंग्रेज़ी अंग्रेजी गलत नंबर फ़ोन फोन कॉल रुकिए रुको जल्दी व्यस्त मीटिंग घर ऑफिस डॉक्टर",
    "सुनो सुनिए आवाज़ आवाज मतलब दोबारा फिर रुकिये छोड़ो मत बाहर अंदर बीमार पंजाबी गुजराती मराठी बंगाली तमिल छात्र वकील टीचर इंजीनियर",
    "यह वह ये वो आप हम तुम और या पर से को का की के अगर लेकिन प्लीज़ प्लीज ओके यस नो",
  ),
]);

/** A word of a name: letters of one script, a mark that belongs to them, and "O'Neil", "Jean-Luc" or "R." */
const LATIN = /^\p{Script=Latin}[\p{Script=Latin}\p{M}]*(?:['’-]\p{Script=Latin}[\p{Script=Latin}\p{M}]*)*\.?$/u;
const HINDI = /^\p{Script=Devanagari}[\p{Script=Devanagari}\p{M}\u200c\u200d]*\.?$/u;
/** "Don't" and "I'll" begin a sentence, and are no name. */
const SHORTENED = /(?:n['’]t|['’](?:ll|ve|re|m|d|s))$/i;
/** "Speak", "tell" and "listen" as Hindi has them, in any of their forms. */
const HINDI_VERB = /^(?:bol|bata|sun)(?:n[aei]|o|iye|iyega|enge|unga|ungi)$/;
const LONGEST_WORD = 30;
/** A whole name has as many words at most: more is a sentence. */
const MOST_WORDS = 3;

function isWordOfName(word: string, at: number): boolean {
  const small = word.toLowerCase().replace(/\.$/, "");
  return (
    word.length <= LONGEST_WORD &&
    (LATIN.test(word) || HINDI.test(word)) &&
    !SHORTENED.test(word) &&
    !HINDI_VERB.test(small) &&
    (!NOT_NAMES.has(small) || (at > 0 && SURNAMES_TOO.has(small) && !RELATIONS.has(small))) &&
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

/** Our asking them for their own name, in either language and script: a line that only speaks of it asks nothing. */
const YOUR_NAME = String.raw`your (?:(?:good|full|first|own) )*name\b`;
const AAPKA_NAAM = String.raw`\b(?:aap ?ka|apna) (?:(?:shubh|pura|poora|pehla) )*(?:naam|name)`;
const AAPKA_NAAM_HI = "(?:आपका|अपना) (?:(?:शुभ|पूरा|पहला) )*नाम";
/** What makes an asking of the bare words: a question mark, or a "please". */
const ASKED = String.raw`,?(?: (?:please|pleej|plz|प्लीज़|प्लीज)[ .!?।]*$|\?)`;
const ASKS_NAME = new RegExp(
  [
    String.raw`\bwhat(?:['’]s| is) ${YOUR_NAME}`,
    String.raw`\b(?:may|can|could|might) i (?:please |just |also )*(?:know|have|get|ask|take|ask for) ${YOUR_NAME}`,
    String.raw`\b(?:tell|give) (?:me|us) ${YOUR_NAME}`,
    String.raw`(?:^|, |\band )${YOUR_NAME}${ASKED}`,
    String.raw`\bwhom? am i (?:speaking|talking)\b`,
    String.raw`${AAPKA_NAAM}(?: (?:kya|bata\w*|jaan)\b|${ASKED})`,
    String.raw`\bshubh naam(?: kya\b|${ASKED})`,
    String.raw`\bkaun (?:bol|baat kar) rah[aei]\b`,
    `${AAPKA_NAAM_HI}(?: (?:क्या|बता|जान)|${ASKED})`,
    `शुभ नाम(?: क्या|${ASKED})`,
    "कौन (?:बोल|बात कर) रह",
  ]
    .join("|")
    .normalize("NFC"),
  "giu",
);
/** Something else asked in the same breath, "and who came last time": the answer may be to that. */
const ASKS_MORE =
  /(?<![\p{L}\p{M}])(?:and|or|who|whose|when|where|which|aur|ya|kaun|kab|और|या|कौन|कब)(?![\p{L}\p{M}])/iu;
const THANKS =
  /^(?:thank you|thanks|dhanyav?wa+d|shukriya|धन्यवाद|शुक्रिया|थैंक यू)(?: (?:so|very) much| a lot| ji| जी)?[ .!।…]*$/iu;
/** What we said, a sentence at a time, but for a word of thanks, which changes nothing of what was asked. */
const sentencesOf = (said: string): string[] =>
  (said.normalize("NFC").match(/[^.?!।…\n]+[.?!।…]*/gu) ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence) => /\p{L}/u.test(sentence) && !THANKS.test(sentence));
/** Whether the last sentence of what we said asks for their name, and for nothing else. */
function isAsking(sentences: readonly string[]): boolean {
  const last = sentences.at(-1) ?? "";
  const asked = [...last.matchAll(ASKS_NAME)].at(-1);
  return asked !== undefined && !ASKS_MORE.test(last.slice(asked.index + asked[0].length));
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
      const sentences = sentencesOf(said);
      if (sentences.length > 0) answersLeft = isAsking(sentences) ? ANSWERED_WITHIN : 0;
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
