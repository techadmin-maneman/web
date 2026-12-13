// Whether a number typed into the site was proved with its WhatsApp code (src/policy/number-proof.ts), as the forms
// that act on it ask before they do.

import type { Context } from "hono";
import { mobileHashOf, numberProved, numberProvedLately } from "../domain/clients/number-codes.ts";
import { toE164 } from "../lib/mobile.ts";
import type { AppEnv } from "./context.ts";

/** Whether the code `codeId` proved this number, and still does. No code proves nothing. */
export async function provedNumber(c: Context<AppEnv>, codeId: string | null, mobileE164: string): Promise<boolean> {
  if (codeId === null) return false;
  const mobileHash = await mobileHashOf(c.var.config.settings.ipHashSalt, mobileE164);
  return numberProved(c.env.DB, { id: codeId, mobileHash, now: c.var.deps.now() });
}

/** Whether a code proved this number, as typed, within the last 30 minutes, on whichever form. */
export async function provedLately(c: Context<AppEnv>, mobile: string): Promise<boolean> {
  const mobileE164 = toE164(mobile);
  if (mobileE164 === null) return false;
  const mobileHash = await mobileHashOf(c.var.config.settings.ipHashSalt, mobileE164);
  return numberProvedLately(c.env.DB, { mobileHash, now: c.var.deps.now() });
}
