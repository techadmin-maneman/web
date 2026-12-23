// Why WhatsApp will not send a message's new words, said as the console says it: "WhatsApp refused the Hindi: …"
// (docs/decisions/0441-new-wording-goes-to-whatsapp.md). WhatsApp gives a code; MSG91, refusing first, a sentence.

import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { NOT_RECEIVED } from "./wordings-at-whatsapp.ts";

const REASONS: Readonly<Partial<Record<string, string>>> = {
  [NOT_RECEIVED]: "it didn’t reach WhatsApp",
  ABUSIVE_CONTENT: "it reads as abusive",
  ARCHIVED: "it was archived there",
  CATEGORY_NOT_AVAILABLE: "we can’t send this kind of message",
  DELETED: "it was deleted there",
  DISABLED: "it was switched off for poor quality",
  INVALID_FORMAT: "its layout isn’t allowed",
  PAUSED: "it was paused for poor quality",
  PENDING_DELETION: "it was deleted there",
  SCAM: "it reads as a scam",
};

const isCode = (reason: string): boolean => /^[A-Z][A-Z_]*$/.test(reason);

/** A refusal's reason in words; null where WhatsApp gave none, or a code we have no words for. */
export function reasonInWords(reason: string | null, language: ChatLanguage): string | null {
  if (reason === null) return null;
  const code = reason.toUpperCase();
  if (code === "TAG_CONTENT_MISMATCH")
    return language === "hi" ? "too much of it is in English" : "not all of it is in English";
  return REASONS[code] ?? (isCode(reason) ? null : reason);
}
