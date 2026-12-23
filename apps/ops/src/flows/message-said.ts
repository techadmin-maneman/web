// A message's words as its drawer shows them (./said.ts), from the server's answer: those going out, and the new ones
// where there are any.

import type { components } from "../api-schema.ts";
import { said as copy } from "../content/said.ts";
import type { Language, StepSaid } from "./said.ts";

/** As the API answers it. */
export type MessageWords = components["schemas"]["MessageWords"];

type Shown = Pick<StepSaid, "look" | "details" | "longest" | "now" | "next" | "changed">;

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

/** The first language whose new words will reach nobody as they are, and why. */
function overIn({ new: next }: MessageWords) {
  for (const language of ["en", "hi"] as const) {
    const text = next?.[language] ?? null;
    const status = OVER.find((each) => each === text?.status);
    if (text !== null && status !== undefined) return { language, status, reason: text.reason };
  }
  return null;
}

const warning = (words: string) => ({ tone: "warning", words }) as const;

/** Where the new words stand, and the language to open on: the one WhatsApp will not send. */
export function standsOf(message: MessageWords): Pick<StepSaid, "note" | "opensOn"> {
  const { standing, new: next } = message;
  if (standing === "unreadable") return { note: warning(copy.notes.unread) };
  if (standing === null || next === null) return { note: null };
  const over = overIn(message);
  if (over !== null) {
    const { language, status, reason } = over;
    const name = copy.languages[language];
    const says: Record<Over, string> = {
      refused: next.went_out === null ? copy.notes.refused(name, reason) : copy.notes.taken(name),
      promotional: copy.notes.promotional(name),
      not_received: copy.notes.lost(name),
    };
    return { note: warning(says[status]), opensOn: language };
  }
  if (standing !== "draft") return { note: { tone: "info", words: copy.notes.waits } };
  if (next.hi === null) return { note: warning(copy.approve.missing) };
  const [en, hi] = [changedIn(message, "en"), changedIn(message, "hi")];
  if (en === hi) return { note: { tone: "info", words: copy.notes.draft } };
  const names = [copy.languages.en, copy.languages.hi] as const;
  return { note: warning(en ? copy.notes.one(names[0], names[1]) : copy.notes.one(names[1], names[0])) };
}

export function shownOf(message: MessageWords): Shown {
  const { details, going, longest, new: next } = message;
  return {
    look: "read",
    details: details.map(({ number, ...detail }) => ({ mark: `{{${String(number)}}}`, ...detail })),
    longest: longest.text,
    now: { en: textIn(going, "en"), hi: textIn(going, "hi") },
    next: next === null ? null : { en: textIn(next, "en"), hi: textIn(next, "hi") },
    changed: { en: changedIn(message, "en"), hi: changedIn(message, "hi") },
  };
}
