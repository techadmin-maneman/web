// The token a booking form is sent with, which WhatsApp gives back with everything pressed in it
// (docs/decisions/0376-booking-inside-whatsapp.md): the number it was sent to and its language, signed. So the form asks
// for no number and no code, and nothing typed in it can name someone else's.

import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { signToken, verifyToken, type SigningKeys } from "../../lib/signed-token.ts";

/** Whose form it is, and the language it is in. */
export interface FormHolder {
  readonly mobileE164: string;
  readonly language: ChatLanguage;
}

const SUBJECT = /^book:(en|hi):(\+\d{8,15})$/;

/** A form's token, which works for a day. */
export const bookingFormToken = (keys: SigningKeys, holder: FormHolder, now: Date): Promise<string> =>
  signToken(keys, "whatsapp_form", `book:${holder.language}:${holder.mobileE164}`, new Date(now.getTime() + DAY_MS));

/** Whose form a token says it is; null for one that is not ours, or is over. */
export async function holderOf(keys: SigningKeys, token: string, now: Date): Promise<FormHolder | null> {
  const [, language, mobileE164] = SUBJECT.exec((await verifyToken(keys, "whatsapp_form", token, now)) ?? "") ?? [];
  if (mobileE164 === undefined || (language !== "en" && language !== "hi")) return null;
  return { mobileE164, language };
}
