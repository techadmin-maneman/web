// A message's words as its drawer shows them (./said.ts), from the server's answer: those going out, and the new ones
// where there are any.

import type { components } from "../api-schema.ts";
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
