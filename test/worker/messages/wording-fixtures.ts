// What the tests of a message's new words (docs/decisions/0442-new-wording-goes-to-whatsapp.md) add to a text to change
// it, in each language. All made up.

import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";

export const ENDING: Record<ChatLanguage, string> = { en: "See you soon.", hi: "जल्द मिलते हैं।" };

/** A text with one more line; a first Hindi one, which begins from the English, with its words put in Hindi. */
export const changed = (text: string, language: ChatLanguage): string =>
  `${language === "hi" && !/[\u0900-\u097F]/.test(text) ? text.replace(/[A-Za-z][A-Za-z' ]*/g, "नमस्ते ") : text}\n${ENDING[language]}`;
