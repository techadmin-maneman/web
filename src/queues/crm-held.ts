// What the CRM consumer's writes share: whether the CRM is held off as a whole
// (docs/decisions/0203-a-vendor-down-is-held-off.md), a person's name and number as its record has them, and a failure
// in words fit for a log line and an alert.

import type { Dependencies } from "../dependencies.ts";
import { heldUntil, noteOutage } from "../domain/platform/vendor-breakers.ts";
import { hasNumber } from "../lib/has-number.ts";
import { hasName } from "../lib/person-name.ts";
import { scrubString } from "../log.ts";
import { isRefusal } from "../providers/provider-error.ts";

/** Whether the CRM is held off now: its work waits, uncounted, for the sweeper. */
export const crmHeld = async (db: D1Database, deps: Dependencies): Promise<boolean> =>
  (await heldUntil(db, "crm", deps.now())) !== null;

/** A failed try: whether it held the CRM off, being the CRM's own failure, so it counts against no record. */
export const heldBy = async (db: D1Database, deps: Dependencies, error: unknown): Promise<boolean> =>
  !isRefusal(error) && (await noteOutage(db, { vendor: "crm", now: deps.now(), alertOnce: deps.alertOnce }));

/**
 * A person as their CRM record has them: no number where theirs is now another client's, and where they gave no name,
 * their number in its place, else "No name", as the CRM takes no record without one.
 */
export function asTheCrmHas(person: { readonly name: string; readonly mobile_e164: string }) {
  const mobileE164 = hasNumber(person.mobile_e164) ? person.mobile_e164 : null;
  return { name: hasName(person.name) ? person.name : (mobileE164 ?? "No name"), mobileE164 };
}

/** A failure as a log line or an alert quotes it: its message, scrubbed, at most 300 characters. */
export function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return scrubString(message).slice(0, 300);
}
