// Whether a number typed into the site was proved with its WhatsApp code (src/policy/number-proof.ts), as the forms
// that act on it ask before they do.

import type { Context } from "hono";
import { personWithMobile } from "../domain/booking/form-person.ts";
import { leadNumberProved } from "../domain/booking/public-lead.ts";
import { keepNumberProved } from "../domain/clients/number-checked.ts";
import { mobileHashOf, numberProved, numberProvedLately } from "../domain/clients/number-codes.ts";
import { toE164 } from "../lib/mobile.ts";
import type { AppEnv } from "./context.ts";
import { visitorOf } from "./visitor.ts";

/** Whether the code `codeId` proved this number, and still does. No code proves nothing. */
export async function provedNumber(c: Context<AppEnv>, codeId: string | null, mobileE164: string): Promise<boolean> {
  if (codeId === null) return false;
  const mobileHash = await mobileHashOf(c.var.config.settings.ipHashSalt, mobileE164);
  return numberProved(c.env.DB, { id: codeId, mobileHash, now: c.var.deps.now() });
}

async function markProved(c: Context<AppEnv>, mobileE164: string): Promise<void> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const mobileHash = await mobileHashOf(c.var.config.settings.ipHashSalt, mobileE164);
  if (!(await numberProvedLately(db, { mobileHash, now }))) return;
  const personId = await personWithMobile(db, mobileE164);
  if (personId !== null) await leadNumberProved(db, { personId, ipHash: (await visitorOf(c)).ipHash, now });
  await keepNumberProved(db, { mobile: mobileE164, now, log: c.var.log });
}

/**
 * Marks the lead left with this number, as typed, where a code proved it in the last 30 minutes on whichever form: /book
 * then asks for none (docs/decisions/0391-cohorts-before-a-booking.md). The lead is kept whether or not it is marked.
 */
export async function markProvedAlready(c: Context<AppEnv>, mobile: string): Promise<void> {
  const mobileE164 = toE164(mobile);
  if (mobileE164 === null) return;
  await markProved(c, mobileE164).catch((error: unknown) => {
    c.var.log.warn("lead_not_marked", { error });
  });
}
