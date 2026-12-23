// Why WhatsApp will not send a message's new words, said as the console says it: "WhatsApp refused the Hindi: …"
// (docs/decisions/0442-new-wording-goes-to-whatsapp.md). WhatsApp gives a code; MSG91, refusing first, a sentence.

import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { plain } from "../../providers/messaging/msg91-templates.ts";

const REASONS: Readonly<Partial<Record<string, string>>> = {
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

/** A refusal's reason in words, with no full stop; null where WhatsApp gave none, or one that is no sentence. */
export function reasonInWords(reason: string | null, language: ChatLanguage): string | null {
  if (reason === null) return null;
  const code = reason.toUpperCase();
  if (code === "TAG_CONTENT_MISMATCH")
    return language === "hi" ? "too much of it is in English" : "not all of it is in English";
  return REASONS[code] ?? plain(reason)?.replace(/\.\s*$/, "") ?? null;
}
