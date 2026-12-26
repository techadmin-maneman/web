// A call's words as its drawer shows them (./said.ts), from the server's answer: those clients hear now, and the new
// ones where there are any.

import { sameCallWords } from "@rules/policy/flow-words.ts";
import type { components } from "../api-schema.ts";
import { callSaid } from "../content/call-said.ts";
import { said as copy } from "../content/said.ts";
import { staffName, whoWords } from "../lib/who.ts";
import { sharedBy, type NamedKinds } from "./finds.ts";
import { typedFrom, type Language, type Past, type StepSaid } from "./said.ts";

/** As the API answers it. */
export type CallStanding = components["schemas"]["CallStanding"];
export type CallWords = components["schemas"]["CallWords"];

/** What a call may fill in: the first name alone. */
export const CALL_DETAILS = [
  { mark: "{{1}}", name: "first name", en: "Rohit", hi: "रोहित" },
] as const satisfies readonly StepSaid["details"][number][];

const textIn = (held: { readonly words: CallWords } | null, language: Language): string | null =>
  held === null || held.words.script[language] === "" ? null : held.words.script[language];

/** Whether the new words say anything in a language that those heard now do not. */
function changedIn({ going, new: next }: CallStanding, language: Language): boolean {
  if (next === null) return false;
  return going === null || textIn(going, language) !== textIn(next, language);
}

function noteOf(call: CallStanding): StepSaid["note"] {
  const { going, new: next, standing } = call;
  if (standing === null || next === null) return null;
  const { notes } = callSaid;
  if (standing === "approved") return { tone: "info", words: going === null ? notes.firstApproved : notes.approved };
  if (next.words.script.hi === "") return { tone: "warning", words: copy.approve.missing };
  const [en, hi] = [changedIn(call, "en"), changedIn(call, "hi")];
  const { languages } = copy;
  if (en !== hi) {
    const words = en ? copy.notes.one(languages.en, languages.hi) : copy.notes.one(languages.hi, languages.en);
    return { tone: "warning", words };
  }
  return { tone: "info", words: going === null ? notes.first : notes.draft };
}

export function shownOf(call: CallStanding): Omit<StepSaid, "noHindi" | "keep" | "rows" | "shared"> {
  const { going, new: next } = call;
  return {
    look: "heard",
    details: CALL_DETAILS,
    longest: call.longest.script,
    now: { en: textIn(going, "en"), hi: textIn(going, "hi") },
    next: next === null ? null : { en: textIn(next, "en"), hi: textIn(next, "hi") },
    changed: { en: changedIn(call, "en"), hi: changedIn(call, "hi") },
    note: noteOf(call),
  };
}

/** The words a change of them begins from: the new ones, else those heard now. */
export const wordsFrom = ({ going, new: next }: CallStanding): CallWords | null => (next ?? going)?.words ?? null;

/** The words heard now and each before them, in one language, with whatever both share that the versions differ in. */
export function pastOf({ history }: CallStanding, language: Language, kinds: NamedKinds): Past[] {
  type Kept = CallStanding["history"][number];
  const differs = sharedBy(kinds).filter(
    ({ lines }) => new Set(history.map(({ words }) => lines(words).join("\n"))).size > 1,
  );
  const shared = ({ words }: Kept) =>
    differs.flatMap(({ title, lines, areAnswers }, at) => {
      const hasAnswers = areAnswers?.(words) === true;
      const told = callSaid.past(title, lines(words), hasAnswers);
      // A line clear of the answers, or what follows reads as one more of them.
      return hasAnswers && at < differs.length - 1 ? [told, ""] : [told];
    });
  return history.map((past) => {
    const text = textIn(past, language);
    return {
      approved: past.approved,
      text: text === null ? null : typedFrom(text, CALL_DETAILS),
      shared: shared(past),
    };
  });
}

export const hasBoth = ({ new: next }: CallStanding): boolean =>
  textIn(next, "en") !== null && textIn(next, "hi") !== null;

/** The approved words a test is made in: the new ones once approved, else those heard now. */
export const testedOf = ({ going, new: next, standing }: CallStanding) => (standing === "approved" ? next : going);

/** Said over the words once they are no longer as they were read: by whom, and in which language where one alone is. */
export function movedWords(now: CallStanding | null, before: CallStanding): string {
  const set = now?.new?.set ?? null;
  if (now === null || set === null || set.at === before.new?.set?.at) return copy.approve.moved;
  const [en, hi] = (["en", "hi"] as const).map(
    (language) => textIn(now.new, language) !== textIn(before.new, language),
  );
  const [last, asked] = [now.new?.words, before.new?.words];
  const isRestSame = last && asked && sameCallWords({ ...last, script: asked.script }, asked);
  if (en === hi || !isRestSame) return copy.approve.moved;
  return copy.approve.changed(staffName(whoWords(set.by)), copy.languages[en ? "en" : "hi"], set.at);
}

/** Said over the words once somebody else left nothing of them to approve. */
export function overWords(now: CallStanding, before: CallStanding): string {
  if (now.standing === "draft") return movedWords(now, before);
  const [last, asked] = [now.new ?? now.going, before.new];
  if (now.standing === null && now.going?.revision === before.going?.revision) return copy.approve.discarded;
  if (last === null || asked === null) return copy.discard.moved;
  if (sameCallWords(last.words, asked.words)) return copy.approve.approved;
  // Ones approved before these were written are what is left once these go.
  const isLeft = last.approved !== null && asked.set !== null && last.approved.at < asked.set.at;
  return isLeft ? copy.approve.discarded : copy.discard.moved;
}

/** Said once letting words go was refused; null where they went by somebody else, as nothing is left to say. */
export function lateWords(now: CallStanding | null, before: CallStanding): string | null {
  if (now?.standing !== null) return copy.discard.moved;
  return now.going?.revision === before.going?.revision ? null : callSaid.discard.late;
}
