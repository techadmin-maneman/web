// How many tries a number has of the try-on inside WhatsApp in a day
// (docs/decisions/0379-the-try-on-inside-whatsapp.md), apart from the making of a look, which the cron has no part in.

import { mobileHashOf } from "../clients/number-codes.ts";
import { isSpent, type CountedAt } from "../sign-in/rate-limit.ts";

/** What a number may have in a day: photographs looked at, looks asked for, and looks sent. */
const DAILY = ["tryon:form_photo:mobile", "tryon:claim:mobile", "message:result:mobile"] as const;

/** Whether the number is out of tries for the day. Counts nothing. */
export async function isOutOfTries(db: D1Database, mobileE164: string, at: CountedAt): Promise<boolean> {
  const number = await mobileHashOf(at.settings.ipHashSalt, mobileE164);
  const spent = await Promise.all(DAILY.map((scope) => isSpent(db, scope, number, at)));
  return spent.includes(true);
}
