// What somebody says during a call of WhatsApp messages about the visit they book on it
// (docs/decisions/0474-a-demo-booked-on-a-call.md).

import { ON_CALL_LINE } from "../../config/notices-whatsapp-lines.ts";
import { consentGiven, recordConsent } from "../privacy/consents.ts";
import { withdrawalStatements } from "./stop-messages.ts";

/** Whether a WhatsApp about the visit can go. */
export type Messages = "yes" | "no";

export const visitMessagesAgreed = (db: D1Database, personId: string): Promise<boolean> =>
  consentGiven(db, personId, "whatsapp_visits");

/** The writes of what they said. A no takes back a yes they gave elsewhere; nothing said changes nothing. */
export function saidOfMessages(
  db: D1Database,
  said: {
    readonly personId: string;
    readonly messages: Messages | null;
    readonly requestId: string;
    readonly now: Date;
  },
): D1PreparedStatement[] {
  const { personId, messages, requestId, now } = said;
  if (messages === null) return [];
  if (messages === "no") {
    const withdrawal = { personId, purposes: [], source: "on_call", ipHash: null, requestId, now } as const;
    const { consent, audit } = withdrawalStatements(db, withdrawal, "whatsapp_visits");
    return [consent.statement, audit];
  }
  const yes = {
    ...({ person: { id: personId }, purpose: "whatsapp_visits", granted: true, source: "on_call" } as const),
    ...({ notice: ON_CALL_LINE.version, rule: "if_changed", ipHash: null, givenAt: now.toISOString() } as const),
  };
  return [recordConsent(db, yes).statement];
}
