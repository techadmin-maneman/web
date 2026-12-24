// A new message as its drawer holds it (./AddMessage.tsx), and as it is sent.

import { isAboutVisit } from "@rules/policy/flow-words.ts";
import type { FlowDefinition } from "@rules/policy/flows.ts";
import { OWN_DETAILS, type OwnMessageKind } from "@rules/policy/own-messages.ts";
import { isReadable } from "@rules/policy/word-checks.ts";
import type { Failure } from "@maneman/web-kit/refusal";
import type { components } from "../api-schema.ts";
import { adding as copy } from "../content/flow-add.ts";
import { keptFrom, type Detail, type Language } from "./said.ts";

type NewWords = components["schemas"]["OwnMessageAdd"];

export interface MessageTyped {
  readonly name: string;
  readonly kind: OwnMessageKind | "";
  readonly text: Readonly<Record<Language, string>>;
  readonly label: Readonly<Record<Language, string>>;
  /** Whether it has a button, which opens the booking page. */
  readonly hasButton: boolean;
}

export const NEW_MESSAGE: MessageTyped = {
  ...{ name: "", kind: "", hasButton: false },
  ...{ text: { en: "", hi: "" }, label: { en: "", hi: "" } },
};

/** What the words may fill in: the visit's day only in a flow about a visit. */
export const detailsOf = (flow: Pick<FlowDefinition, "starts">): readonly Detail[] =>
  (["first_name", "visit_day", "booking_link"] as const)
    .filter((detail) => detail !== "visit_day" || isAboutVisit(flow))
    .map((detail) => {
      const name = copy.details[detail];
      return { mark: `{{${String(OWN_DETAILS[detail])}}}`, name, en: name, hi: name };
    });

/** The boxes of its words, one of each language, so what is refused of one is never said of the other. */
export const SAYS_BOXES = ["text_en", "text_hi", "labels_en", "labels_hi"] as const;

/** The box it cannot be sent without; null where none is. */
export function missingOf({ name, kind, text, label, hasButton }: MessageTyped): string | null {
  if (!isReadable(name)) return "name";
  if (kind === "") return "kind";
  if (text.en.trim() === "") return "text_en";
  return hasButton && label.en.trim() === "" ? "labels_en" : null;
}

/** As it is sent; a Hindi with nothing typed is not written yet. */
export function sentOf(flow: string, typed: MessageTyped, details: readonly Detail[]): NewWords | null {
  const { name, kind, text, label, hasButton } = typed;
  if (kind === "") return null;
  const said = (language: Language) => ({
    text: keptFrom(text[language], details).trim(),
    button: hasButton ? label[language].trim() : null,
  });
  const hasHindi = text.hi.trim() !== "" || (hasButton && label.hi.trim() !== "");
  return { flow, name: name.trim(), kind, words: { en: said("en"), hi: hasHindi ? said("hi") : null } };
}

/** A refusal by its boxes, "hi.text.price" as "text_hi.price", and the language to be read first. */
export function inItsLanguage<Refused extends Failure>(
  refused: Refused,
): { readonly refused: Refused; readonly language: Language | null } {
  const fields = refused.fields ?? [];
  const language = (["en", "hi"] as const).find((each) => fields.some((field) => field.startsWith(`${each}.`)));
  if (language === undefined) return { refused, language: null };
  return {
    refused: { ...refused, fields: fields.map((field) => field.replace(/^(en|hi)\.(\w+)/, "$2_$1")) },
    language,
  };
}
