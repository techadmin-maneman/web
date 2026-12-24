// A message's words as its drawer shows them (./said.ts), from the server's answer: those going out, and the new ones
// where there are any.

import type { components } from "../api-schema.ts";
import { said as copy } from "../content/said.ts";
import { typedFrom, type Language, type Past, type StepSaid } from "./said.ts";

/** As the API answers it. */
export type MessageWords = components["schemas"]["MessageWords"];

type Shown = Pick<StepSaid, "look" | "details" | "longest" | "now" | "next" | "changed">;

/** Whether clients get it in any words now: not so one ops wrote until WhatsApp has passed its first. */
const goesOut = ({ going }: MessageWords): boolean => going.en !== null;

const textIn = (words: MessageWords["going"] | NonNullable<MessageWords["new"]>, language: Language): string | null =>
  words[language]?.text ?? null;

/**
 * Whether the new words say anything in a language that those going out do not, a button's label included. Read from the
 * words, not from who set them: once ops go back, a language carried over may differ from what goes out.
 */
function changedIn({ going, new: next }: MessageWords, language: Language): boolean {
  const words = next?.[language] ?? null;
  if (words === null) return false;
  const before = going[language];
  const labels = (of: typeof words | NonNullable<typeof before>) => of.buttons.map(({ label }) => label).join("\n");
  return before?.text !== words.text || labels(before) !== labels(words);
}

const OVER = ["refused", "promotional", "not_received"] as const;
type Over = (typeof OVER)[number];

/**
 * The first language whose new words will reach nobody as they are, and why. One WhatsApp refused is told of before one
 * it never got: approving again sends only the lost, and is not offered while the other needs new words.
 */
function overIn({ new: next }: MessageWords) {
  const over = (["en", "hi"] as const).flatMap((language) => {
    const text = next?.[language] ?? null;
    const status = OVER.find((each) => each === text?.status);
    return text === null || status === undefined ? [] : [{ language, status, reason: text.reason }];
  });
  return over.find(({ status }) => status !== "not_received") ?? over[0] ?? null;
}

const warning = (words: string) => ({ tone: "warning", words }) as const;

/** Where the new words stand, and the language to open on: the one WhatsApp will not send. */
export function standsOf(message: MessageWords): Pick<StepSaid, "note" | "opensOn"> {
  const { standing, new: next } = message;
  if (standing === "unreadable") return { note: warning(copy.notes.unread) };
  if (standing === null || next === null) return { note: null };
  const notes = goesOut(message) ? copy.notes : copy.notes.first;
  const over = overIn(message);
  if (over !== null) {
    const { language, status, reason } = over;
    const name = copy.languages[language];
    const says: Record<Over, string> = {
      refused: next.went_out === null ? notes.refused(name, reason) : notes.taken(name),
      promotional: notes.promotional(name),
      not_received: copy.notes.lost(name),
    };
    return { note: warning(says[status]), opensOn: language };
  }
  if (standing === "approved" && !message.submits) return { note: { tone: "info", words: notes.stays } };
  if (standing !== "draft") return { note: { tone: "info", words: notes.waits } };
  if (next.hi === null) return { note: warning(copy.approve.missing) };
  const [en, hi] = [changedIn(message, "en"), changedIn(message, "hi")];
  if (en === hi) return { note: { tone: "info", words: notes.draft } };
  const names = [copy.languages.en, copy.languages.hi] as const;
  return { note: warning(en ? copy.notes.one(names[0], names[1]) : copy.notes.one(names[1], names[0])) };
}

const detailsIn = ({ details }: MessageWords): StepSaid["details"] =>
  details.map(({ number, ...detail }) => ({ mark: `{{${String(number)}}}`, ...detail }));

export function shownOf(message: MessageWords): Shown {
  const { going, longest, new: next } = message;
  return {
    look: "read",
    details: detailsIn(message),
    longest: longest.text,
    now: { en: textIn(going, "en"), hi: textIn(going, "hi") },
    next: next === null ? null : { en: textIn(next, "en"), hi: textIn(next, "hi") },
    changed: { en: changedIn(message, "en"), hi: changedIn(message, "hi") },
  };
}

/** The words going out and each before them, a button's label told too where the versions differ in it. */
export function pastOf(message: MessageWords, language: Language): Past[] {
  const details = detailsIn(message);
  const labels = message.history.map((past) => past[language]?.buttons.map(({ label }) => label) ?? []);
  const hasChanged = (label: string) => labels.some((each) => each.length > 0 && !each.includes(label));
  return message.history.map(({ approved, [language]: words }) => {
    if (words === null) return { approved, text: null };
    const told = words.buttons.filter(({ label }) => hasChanged(label)).map(({ label }) => copy.history.button(label));
    return { approved, text: [typedFrom(words.text, details), ...told].join("\n") };
  });
}

/** What going back from the words going out asks: which languages come back, and whether newer words go with them. */
export function backAsks({ history, standing }: MessageWords): string {
  const isOnItsWay = standing === "approved" || standing === "with_whatsapp";
  return copy.history.body((history[1]?.hi ?? null) !== null, isOnItsWay);
}

export const hasBoth = ({ new: next }: MessageWords): boolean =>
  (next?.en ?? null) !== null && (next?.hi ?? null) !== null;

/** Whether its new words may be let go: the only words a message has stay, unless nobody can read them. */
export const mayLetGo = (message: MessageWords): boolean =>
  message.standing === "unreadable" || (message.standing !== null && goesOut(message));

/** Whether a test may go, in the words going out: new ones are tried once WhatsApp has passed them. */
export const mayTry = (message: MessageWords): boolean =>
  goesOut(message) && (message.standing === null || message.standing === "unreadable");

/** Whether they wait on an approval of ours: a draft, or ones that never reached WhatsApp. */
export const isToApprove = ({ standing }: MessageWords): boolean => standing === "draft" || standing === "not_received";

/** The last change made to the new words; null where they have none of their own. */
export function lastSet({ new: next }: MessageWords) {
  const sets = (["en", "hi"] as const).flatMap((language) => {
    const set = next?.[language]?.set ?? null;
    return set === null ? [] : [{ ...set, language }];
  });
  return sets.toSorted((one, other) => other.at.localeCompare(one.at))[0] ?? null;
}

/** Where a language's words stand with WhatsApp: the new ones, or those going out, which it may not have passed yet. */
export function standsIn(message: MessageWords, language: Language, isPassed: boolean): keyof typeof copy.stands {
  const { going, new: next } = message;
  if (next !== null) {
    const status = next[language]?.status ?? "missing";
    return status === "approved" && !message.submits ? "stays" : status;
  }
  if (going[language] === null) return "missing";
  return isPassed ? "passed" : "with_whatsapp";
}

/** A language's words as a change of them begins: the new ones, else those going out. */
export function wordsFrom({ going, new: next, hindi_buttons: first }: MessageWords, language: Language) {
  const words = next?.[language] ?? going[language];
  return { text: words?.text ?? "", buttons: words?.buttons ?? first ?? [] };
}
