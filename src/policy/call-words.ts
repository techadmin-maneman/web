// What ops may write of a flow's call: its script in both languages, with the one detail that may say, and the names of
// what it finds out, which its caller is given too.

import { addsAddress, isWrittenIn, wordRefusal, type WordRefusal } from "./word-checks.ts";
import type { CallWords } from "./flows.ts";

/** The longest a call's script may be, in characters. */
export const LONGEST_SCRIPT = 1200;
/** The longest the name of something to find out, or one of a list's answers, may be. */
export const LONGEST_NAME = 100;
/** The most a call may find out, and the most answers one of its lists may have. */
const MOST = 20;

/** Where a script says its person's first name. */
export const FIRST_NAME = "{{1}}";
export const saysFirstName = (script: string): boolean => script.includes(FIRST_NAME);

const GREETING = [
  "hi|hello|hey|hii|helo|good (?:morning|afternoon|evening)|thanks|thank you|welcome|namaste|namaskar",
  "नमस्ते|नमस्कार|हाय|हैलो|हेलो|हलो|सुप्रभात|धन्यवाद|शुक्रिया",
].join("|");
/** The first name as it is called out, with the space or the comma before it: after a greeting, or set off by commas. */
const CALLED = new RegExp(
  `(?:(?<=(?:^|[^\\p{L}\\p{M}])(?:${GREETING})(?: there)?)[ \\t]+|[ \\t]*,[ \\t]*)\\{\\{1\\}\\}(?=(?:[ \\t]+(?:ji|जी))?[ \\t]*(?:[,.!?।:;–—-]|$))`,
  "giu",
);

/** A line with each first name called out in it, and the space or comma before that, given by `as`. */
export const markCalled = (line: string, as: (before: string) => string): string =>
  line.replace(CALLED, (called) => as(called.slice(0, -FIRST_NAME.length)));

/** A line said to somebody whose name we do not have: "Hi {{1}}, this is Asha" is "Hi, this is Asha". Null where it cannot be read so. */
export function withoutName(line: string): string | null {
  const said = markCalled(line, () => "");
  return saysFirstName(said) ? null : said;
}

/** What stands for a first name we do not have in words the assistant reads and never says. */
export const NO_NAME = "(name not known)";

/** What a call is for, as the assistant is given it for this person: with no name to say, it is told so. */
export const scriptFor = (script: string, firstName: string): string =>
  firstName.trim() === ""
    ? (withoutName(script) ?? script.replaceAll(FIRST_NAME, NO_NAME))
    : script.replaceAll(FIRST_NAME, () => firstName);

export type Refusal = WordRefusal | "link";
export type NameRefusal = Refusal | "line_break";
interface AskRefusal {
  /** Which of its boxes: its name, or the choices of a list. */
  readonly box: "name" | "choices";
  readonly why: NameRefusal | "asked_twice" | "choice_twice" | "too_many_choices";
}
export type CallWordRefusal =
  | { readonly at: "en" | "hi"; readonly why: Refusal | "language" }
  | { readonly at: "asks"; readonly ask: null; readonly why: "too_many" }
  /** It names a kind of call that is not there, or is retired. */
  | { readonly at: "call_kind"; readonly why: "gone" }
  /** `ask` is the place of the thing to find out that is refused, from 0. */
  | ({ readonly at: "asks"; readonly ask: number } & AskRefusal);

/** Why a line is refused beside one with its details alone, and no address, UPI ID or phone number typed in. */
function lineRefusal(text: string, details: string, longest: number): Refusal | null {
  // A brace left over, a full-width one too, is a detail typed wrong, which would be said as it was typed.
  if (/[{}]/.test(text.replaceAll(FIRST_NAME, "").normalize("NFKC"))) return "holes";
  const refused = wordRefusal(text, details, "site", longest);
  return refused ?? (addsAddress(text, "") ? "link" : null);
}

/** Why a text that may say the first name is refused, whichever language it is in. */
export function textRefusal(text: string, longest: number): Refusal | null {
  const names = text.split(FIRST_NAME).length - 1;
  return lineRefusal(text, Array.from({ length: names }, () => FIRST_NAME).join(" "), longest);
}

/** Why what a call says in a language is refused. */
export const scriptRefusal = (
  script: string,
  language: "en" | "hi",
  longest = LONGEST_SCRIPT,
): Refusal | "language" | null => textRefusal(script, longest) ?? (isWrittenIn(script, language) ? null : "language");

/** Whether two names are one, however they are typed. */
export const isSame = (one: string, other: string): boolean => one.trim().toLowerCase() === other.trim().toLowerCase();

type Ask = CallWords["asks"][number];

/** Why a line the caller is given is refused: the name of something to find out, or one of a list. */
export function nameRefusal(name: string, longest = LONGEST_NAME): NameRefusal | null {
  // The caller is given these one a line, so a second line would be read as an instruction of its own.
  return lineRefusal(name, "", longest) ?? (/[\r\n\v\f\u0085\u2028\u2029]/.test(name) ? "line_break" : null);
}

function choicesRefusal(choices: readonly string[]): AskRefusal["why"] | null {
  if (choices.length > MOST) return "too_many_choices";
  for (const choice of choices) {
    const why = nameRefusal(choice);
    if (why !== null) return why;
  }
  const isTwice = choices.some((choice, at) => choices.slice(0, at).some((other) => isSame(choice, other)));
  return isTwice ? "choice_twice" : null;
}

/** Why one thing to find out is refused, beside those before it. */
function askRefusal(ask: Ask, before: readonly Ask[]): AskRefusal | null {
  const isAsked = before.some(({ key, name }) => isSame(key, ask.key) || isSame(name, ask.name));
  const named = nameRefusal(ask.name) ?? (isAsked ? "asked_twice" : null);
  if (named !== null) return { box: "name", why: named };
  const listed = ask.type === "one_of" ? choicesRefusal(ask.options) : null;
  return listed === null ? null : { box: "choices", why: listed };
}

/** Why the words of a call may not be kept; null where they may. The Hindi may be left empty until it is written. */
export function callWordRefusal({ script, asks }: CallWords): CallWordRefusal | null {
  for (const at of ["en", "hi"] as const) {
    if (at === "hi" && script.hi.trim() === "") continue;
    const why = scriptRefusal(script[at], at);
    if (why !== null) return { at, why };
  }
  if (asks.length > MOST) return { at: "asks", ask: null, why: "too_many" };
  for (const [ask, each] of asks.entries()) {
    const refused = askRefusal(each, asks.slice(0, ask));
    if (refused !== null) return { at: "asks", ask, ...refused };
  }
  return null;
}
