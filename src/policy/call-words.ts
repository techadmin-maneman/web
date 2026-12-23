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
const FIRST_NAME = "{{1}}";
export const saysFirstName = (script: string): boolean => script.includes(FIRST_NAME);

/** A script as its person hears it; null where it says a name and there is none, as it is never said with a gap. */
export const scriptFor = (script: string, firstName: string): string | null =>
  saysFirstName(script) && firstName.trim() === "" ? null : script.replaceAll(FIRST_NAME, () => firstName);

type Refusal = WordRefusal | "link";
type AskRefusal = Refusal | "asked_twice" | "line_break";
export type CallWordRefusal =
  | { readonly at: "en" | "hi"; readonly why: Refusal | "language" }
  | { readonly at: "asks"; readonly why: AskRefusal };

/** Why a line is refused beside one with its details alone, and no address, UPI ID or phone number typed in. */
function lineRefusal(text: string, details: string, longest: number): Refusal | null {
  // A brace left over is a detail typed wrong, which would be said as it was typed.
  if (/[{}]/.test(text.replaceAll(FIRST_NAME, ""))) return "holes";
  const refused = wordRefusal(text, details, "site", longest);
  return refused ?? (addsAddress(text, "") ? "link" : null);
}

function scriptRefusal(script: string, language: "en" | "hi"): Refusal | "language" | null {
  const names = script.split(FIRST_NAME).length - 1;
  const refused = lineRefusal(script, Array.from({ length: names }, () => FIRST_NAME).join(" "), LONGEST_SCRIPT);
  return refused ?? (isWrittenIn(script, language) ? null : "language");
}

const hasTwice = (names: readonly string[]): boolean =>
  new Set(names.map((name) => name.trim().toLowerCase())).size < names.length;

function askRefusal(asks: CallWords["asks"]): AskRefusal | null {
  if (asks.length > MOST) return "length";
  for (const ask of asks) {
    const options = ask.type === "one_of" ? ask.options : [];
    if (options.length > MOST) return "length";
    for (const name of [ask.name, ...options]) {
      const refused = lineRefusal(name, "", LONGEST_NAME);
      if (refused !== null) return refused;
      // The caller is given these one a line, so a second line would be read as an instruction of its own.
      if (/[\r\n]/.test(name)) return "line_break";
    }
    if (hasTwice(options)) return "asked_twice";
  }
  return hasTwice(asks.map(({ key }) => key)) || hasTwice(asks.map(({ name }) => name)) ? "asked_twice" : null;
}

/** Why the words of a call may not be kept; null where they may. The Hindi may be left empty until it is written. */
export function callWordRefusal({ script, asks }: CallWords): CallWordRefusal | null {
  for (const at of ["en", "hi"] as const) {
    if (at === "hi" && script.hi.trim() === "") continue;
    const why = scriptRefusal(script[at], at);
    if (why !== null) return { at, why };
  }
  const why = askRefusal(asks);
  return why === null ? null : { at: "asks", why };
}
