// A new call as its drawer holds it (./AddCall.tsx), and its words as they are sent.

import { MOST_TRIES } from "@rules/policy/calls.ts";
import type { Length } from "@rules/policy/flows.ts";
import type { Ask } from "@rules/policy/flow-asks.ts";
import { isReadable } from "@rules/policy/word-checks.ts";
import type { Failure } from "@maneman/web-kit/refusal";
import { CALL_DETAILS, type CallWords } from "./call-said.ts";
import { askOf, keyFor, missingIn, MOST_APART, NEW_ASK, within, type AskTyped, type TriesTyped } from "./finds.ts";
import { keptFrom, type Language } from "./said.ts";

export interface CallTyped {
  readonly name: string;
  readonly text: Readonly<Record<Language, string>>;
  readonly asks: readonly AskTyped[];
  readonly tries: TriesTyped;
}

export const NEW_CALL: CallTyped = {
  name: "",
  text: { en: "", hi: "" },
  asks: [NEW_ASK],
  tries: { most: "3", apart: "2" },
};

/** An answer nobody has typed anything of is one nobody asked for. */
const isBlank = ({ name, choices }: AskTyped): boolean => name.trim() === "" && choices.trim() === "";

/** An answer's box, by its place on the screen: a refusal names it "ask1", and "ask1.choices" for its choices. */
export const askBox = (at: number): string => `ask${String(at)}`;

/** What of the tries is not a number they may be; null where both are. */
export function wrongTries({ most, apart }: TriesTyped): "most" | "apart" | null {
  if (within(most, MOST_TRIES) === null) return "most";
  return within(apart, MOST_APART) === null ? "apart" : null;
}

/** The box it cannot be sent without, its own name being "called" as each answer has a "name"; null where none is. */
export function missingOf({ name, text, asks, tries }: CallTyped): string | null {
  if (!isReadable(name)) return "called";
  if (text.en.trim() === "") return "text_en";
  for (const [at, ask] of asks.entries()) {
    const missing = isBlank(ask) ? null : missingIn(ask);
    if (missing !== null) return `${askBox(at)}.${missing}`;
  }
  return wrongTries(tries) === null ? null : "tries";
}

/** Its words as they are sent, a Hindi with nothing typed being empty; null where its tries are not numbers. */
export function wordsOf({ text, asks, tries }: CallTyped, longest: Length): CallWords | null {
  const [most, apart] = [within(tries.most, MOST_TRIES), within(tries.apart, MOST_APART)];
  if (most === null || apart === null) return null;
  const said = (language: Language) => keptFrom(text[language], CALL_DETAILS).trim();
  const found = asks
    .filter((ask) => !isBlank(ask))
    .reduce<readonly Ask[]>((before, ask) => [...before, askOf(ask, keyFor(ask, before, []))], []);
  return { script: { en: said("en"), hi: said("hi") }, asks: [...found], tries: most, hours_apart: apart, longest };
}

/**
 * A refusal by the boxes on the screen, and the language it is of: "hi.price" is "text_hi.price", and "asks.1.name.price"
 * the second answer that was sent, whichever box holds it.
 */
export function inItsBoxes<Refused extends Failure>(
  refused: Refused,
  asks: readonly AskTyped[],
): { readonly refused: Refused; readonly language: Language | null } {
  const [field] = refused.fields ?? [];
  if (field === undefined) return { refused, language: null };
  const [, language, why] = /^(en|hi)\.(.+)$/.exec(field) ?? [];
  if (why !== undefined) {
    const its = language === "hi" ? "hi" : "en";
    return { refused: { ...refused, fields: [`text_${its}.${why}`] }, language: its };
  }
  const [, nth, rest] = /^asks\.(\d+)\.(.+)$/.exec(field) ?? [];
  const sent = [...asks.entries()].filter(([, ask]) => !isBlank(ask))[Number(nth ?? Number.NaN)];
  if (sent === undefined || rest === undefined) return { refused, language: null };
  return { refused: { ...refused, fields: [`${askBox(sent[0])}.${rest}`] }, language: null };
}
