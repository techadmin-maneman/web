// What somebody says during a call of WhatsApp messages about the visit they book on it
// (docs/decisions/0475-a-demo-booked-on-a-call.md): each answer a row of its own, dated when it was said, so that the latest
// said stands however late it lands.

import { ON_CALL_LINE } from "../../config/notices-whatsapp-lines.ts";
import { standingRecordSql } from "../../lib/second-numbers.ts";
import { latestConsentSql, recordConsent } from "../privacy/consents.ts";
import { withdrawalStatements } from "./stop-messages.ts";

/** Whether a WhatsApp about the visit can go. */
export type Messages = "yes" | "no";

/** Whether the latest word of theirs is yes: of whoever's record stands for them by now. */
export const visitMessagesAgreed = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare(`SELECT ${latestConsentSql(standingRecordSql("?1"), "whatsapp_visits")} AS granted`)
    .bind(personId)
    .first<number>("granted")) === 1;

export interface SaidOnCall {
  readonly callId: string;
  readonly personId: string;
  readonly requestId: string;
  readonly now: Date;
}

function noOn(
  db: D1Database,
  { personId, requestId, now }: SaidOnCall,
  givenAt: string | { readonly onCall: string },
): D1PreparedStatement[] {
  const no = { personId, purposes: [], source: "on_call", ipHash: null, requestId, now, givenAt } as const;
  const { consent, audit } = withdrawalStatements(db, no, "whatsapp_visits", "each_time");
  return [consent.statement, audit];
}

/** Their no, said now. */
export const refusedOnCall = (db: D1Database, said: SaidOnCall): D1PreparedStatement[] =>
  noOn(db, said, said.now.toISOString());

/**
 * The no this call, or another of theirs not settled yet, keeps from before we had a record of them
 * (calls_to_us.no_messages_at), if any. It goes ahead of whatever may have a message go to them: whether they are on record
 * is read by each request when it gets there.
 */
export const refusedBeforeKnown = (db: D1Database, said: SaidOnCall): D1PreparedStatement[] =>
  noOn(db, said, { onCall: said.callId });

/** Their yes, said now. */
export const agreedOnCall = (db: D1Database, said: SaidOnCall): D1PreparedStatement[] => [
  ...refusedBeforeKnown(db, said),
  recordConsent(db, {
    ...({ person: { id: said.personId }, purpose: "whatsapp_visits", granted: true, source: "on_call" } as const),
    ...({ notice: ON_CALL_LINE.version, rule: "each_time", ipHash: null, givenAt: said.now.toISOString() } as const),
  }).statement,
];
