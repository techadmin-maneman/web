// A message's words as ./message-words.ts tells them to the console.

import type { ApprovedButton, TemplateForm } from "../../config/approved-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { reasonInWords } from "../../domain/messages/wording-reasons.ts";
import { inParams, labelIsLocked } from "../../domain/messages/wording-edits.ts";
import { neverReached, type WordingText } from "../../domain/messages/wordings.ts";

export const buttonsOf = ({ buttons }: TemplateForm) =>
  buttons.map((button: ApprovedButton) => ({
    kind: button.kind,
    label: "label" in button ? button.label : "",
    locked: button.kind === "copy_code" || labelIsLocked(button),
  }));

export const wordsOf = (form: TemplateForm) => ({ text: inParams(form), buttons: buttonsOf(form) });

/** A claimed text may have reached WhatsApp, so it is told as with it; one that never did was not refused by it. */
function statusOf(text: WordingText): Exclude<WordingText["status"], "asked"> | "not_received" {
  if (neverReached(text)) return "not_received";
  return text.status === "asked" ? "with_whatsapp" : text.status;
}

export const newOf = (text: WordingText | undefined, language: ChatLanguage) =>
  text === undefined
    ? null
    : {
        ...wordsOf(text.form),
        status: statusOf(text),
        reason: reasonInWords(text.reason, language),
        set: text.set,
      };
