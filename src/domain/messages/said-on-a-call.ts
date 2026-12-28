// What somebody says during a call of WhatsApp messages about the visit they book on it
// (docs/decisions/0474-a-demo-booked-on-a-call.md).

import { ON_CALL_LINE } from "../../config/notices-whatsapp-lines.ts";
import { consentGiven, recordConsent } from "../privacy/consents.ts";
import { withdrawalStatements } from "./stop-messages.ts";

/** Whether a WhatsApp about the visit can go. */
export type Messages = "yes" | "no";

export const visitMessagesAgreed = (db: D1Database, personId: string): Promise<boolean> =>
  consentGiven(db, personId, "whatsapp_visits");

interface Said {
  readonly personId: string;
  readonly requestId: string;
  readonly now: Date;
}

/**
 * Their no, a row of its own each time it is said, whatever stood before: a yes said before it that lands after it is
 * dated before it, and so never stands over it.
 */
export function refusedOnCall(db: D1Database, { personId, requestId, now }: Said): D1PreparedStatement[] {
  const no = { personId, purposes: [], source: "on_call", ipHash: null, requestId, now } as const;
  const { consent, audit } = withdrawalStatements(db, no, "whatsapp_visits", "always");
  return [consent.statement, audit];
}

export const agreedOnCall = (db: D1Database, { personId, now }: Said): D1PreparedStatement =>
  recordConsent(db, {
    ...({ person: { id: personId }, purpose: "whatsapp_visits", granted: true, source: "on_call" } as const),
    ...({ notice: ON_CALL_LINE.version, rule: "if_changed", ipHash: null, givenAt: now.toISOString() } as const),
  }).statement;
