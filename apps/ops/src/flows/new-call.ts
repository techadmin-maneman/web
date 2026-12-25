// A new call as its drawer holds it (./AddCall.tsx), and its words as they are sent.

import { MOST_TRIES } from "@rules/policy/calls.ts";
import type { Length } from "@rules/policy/flows.ts";
import { isReadable } from "@rules/policy/word-checks.ts";
import type { Failure } from "@maneman/web-kit/refusal";
import { CALL_DETAILS, type CallWords } from "./call-said.ts";
import { MOST_APART, within, type TriesTyped } from "./finds.ts";
import { keptFrom, type Language } from "./said.ts";

export interface CallTyped {
  /** Its kind, by its ID; empty until one is chosen. */
  readonly kind: string;
  readonly name: string;
  readonly text: Readonly<Record<Language, string>>;
  readonly tries: TriesTyped;
}

export const NEW_CALL: CallTyped = {
  kind: "",
  name: "",
  text: { en: "", hi: "" },
  tries: { most: "3", apart: "2" },
};

/** What of the tries is not a number they may be; null where both are. */
export function wrongTries({ most, apart }: TriesTyped): "most" | "apart" | null {
  if (within(most, MOST_TRIES) === null) return "most";
  return within(apart, MOST_APART) === null ? "apart" : null;
}

/** The boxes it cannot be sent without; its English words, which either language's box may hide, only once no other is. */
export function missingOf({ kind, name, text, tries }: CallTyped): readonly string[] {
  const missing = [
    ...(kind === "" ? ["call_kind"] : []),
    ...(isReadable(name) ? [] : ["called"]),
    ...(wrongTries(tries) === null ? [] : ["tries"]),
  ];
  return missing.length === 0 && text.en.trim() === "" ? ["text_en"] : missing;
}

/**
 * Its words as they are sent, a Hindi with nothing typed being empty; null where its tries are not numbers. What it finds
 * out is its kind's, so none of that is sent.
 */
export function wordsOf({ kind, text, tries }: CallTyped, longest: Length): CallWords | null {
  const [most, apart] = [within(tries.most, MOST_TRIES), within(tries.apart, MOST_APART)];
  if (most === null || apart === null) return null;
  const said = (language: Language) => keptFrom(text[language], CALL_DETAILS).trim();
  const script = { en: said("en"), hi: said("hi") };
  return { call_kind: kind, script, asks: [], tries: most, hours_apart: apart, longest };
}

/** A refusal by the boxes on the screen, and the language it is of: "hi.price" is "text_hi.price". */
export function inItsBoxes<Refused extends Failure>(
  refused: Refused,
): { readonly refused: Refused; readonly language: Language | null } {
  const [, language, why] = /^(en|hi)\.(.+)$/.exec(refused.fields?.[0] ?? "") ?? [];
  if (why === undefined) return { refused, language: null };
  const its = language === "hi" ? "hi" : "en";
  return { refused: { ...refused, fields: [`text_${its}.${why}`] }, language: its };
}
