// The token a form inside WhatsApp is sent with, which WhatsApp gives back with everything pressed in it
// (docs/decisions/0376-booking-inside-whatsapp.md): which form it is, the number it was sent to and its language, signed. So
// a form asks for no number and no code, and nothing typed in it can name someone else's.

import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { signToken, verifyToken, type SigningKeys } from "../../lib/signed-token.ts";

/** Our forms: booking a consultation, the try-on's look, and the questions before a visit. */
export type WhatsappForm = "book" | "look" | "questions";

/** Which form it is, whose, and the language it is in. */
export interface FormHolder {
  readonly form: WhatsappForm;
  readonly mobileE164: string;
  readonly language: ChatLanguage;
}

const SUBJECT = /^(book|look|questions):(en|hi):(\+\d{8,15})$/;

/** A form's token, which works for a day. */
export const formToken = (keys: SigningKeys, { form, language, mobileE164 }: FormHolder, now: Date): Promise<string> =>
  signToken(keys, "whatsapp_form", `${form}:${language}:${mobileE164}`, new Date(now.getTime() + DAY_MS));

/** Whose form a token says it is; null for one that is not ours, or is over. */
export async function holderOf(keys: SigningKeys, token: string, now: Date): Promise<FormHolder | null> {
  const subject = await verifyToken(keys, "whatsapp_form", token, now);
  const [, form, language, mobileE164] = SUBJECT.exec(subject ?? "") ?? [];
  if (mobileE164 === undefined) return null;
  return { form: form as WhatsappForm, language: language as ChatLanguage, mobileE164 };
}
