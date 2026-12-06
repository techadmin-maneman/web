// Growth's WhatsApp messages to a PostHog cohort's members (ADR 0367): a row in cohort_sends for each member a send
// queued one for, the message's subject, and what the message says once its turn in the paced line comes.

import { PUBLIC_ORIGIN, type EnvironmentName } from "../../config/environments.ts";
import { COHORT_TEMPLATES, type CohortTemplate } from "../../config/message-templates.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { firstNameOf } from "../../lib/names.ts";
import { clientCityOf } from "../clients/places.ts";
import { joinPacedLine } from "../messages/paced-line.ts";
import { queueCohortMessage } from "../messages/queued-messages.ts";
import type { Composed } from "../messages/visit-message-text.ts";
import { consentGiven } from "../privacy/consents.ts";
import { IN_NOW, REACH } from "./usage-console.ts";

const isCohortTemplate = (name: string): name is CohortTemplate =>
  (COHORT_TEMPLATES as readonly string[]).includes(name);

/**
 * What a cohort's message says. It leaves minutes after the send, in the paced line, so the consent is read again
 * here: one withdrawn meanwhile stops it, and an erased client's send is gone.
 */
export async function composeCohortMessage(
  db: D1Database,
  sendId: string,
  personId: string,
  environment: EnvironmentName,
): Promise<Composed> {
  if (!(await consentGiven(db, personId, "whatsapp_launches")))
    return { skip: "no consent to WhatsApp about launches" };
  const row = await db
    .prepare(
      `SELECT s.template, p.name FROM cohort_sends s JOIN people p ON p.id = s.person_id
       WHERE s.id = ?1 AND s.person_id = ?2`,
    )
    .bind(sendId, personId)
    .first<{ template: string; name: string }>();
  if (row === null) return { skip: "no such send" };
  if (!isCohortTemplate(row.template)) return { skip: "not a cohort template" };
  const name = firstNameOf(row.name);
  return row.template === "cohort_consultation_v1"
    ? { template: row.template, params: [name, `${PUBLIC_ORIGIN[environment]}/book`] }
    : { template: row.template, params: [name] };
}

/** A member to call: one who let us contact them, and has not turned our WhatsApp off. */
export interface CallRow {
  readonly id: string;
  readonly name: string;
  readonly city: string | null;
  readonly mobile_e164: string;
}

/** What a send would do: of the members the caller reaches, who gets it, who to call, and how many had it lately. */
export interface CohortSendPlan {
  readonly members: number;
  /** The members it goes to, newest to the cohort first. */
  readonly sending: readonly string[];
  readonly toCall: readonly CallRow[];
  /** Members it would go to who had this template within the gap. */
  readonly hadIt: number;
}

const PLANNED = `SELECT client.id, client.name, ${clientCityOf("client")} AS city, client.mobile_e164, ${REACH} AS reach,
    EXISTS (SELECT 1 FROM cohort_sends s WHERE s.person_id = client.id AND s.template = ?3 AND s.created_at >= ?4)
      AS had_it
  FROM usage_cohort_members m JOIN people client ON client.id = m.person_id
  WHERE m.cohort_id = ?2 AND ${IN_NOW}
  ORDER BY m.joined_at DESC, client.name, client.id`;

const TO_CALL = `SELECT client.id, client.name, ${clientCityOf("client")} AS city, client.mobile_e164
  FROM usage_cohort_members m JOIN people client ON client.id = m.person_id
  WHERE m.cohort_id = ?2 AND ${IN_NOW} AND ${REACH} = 'call'
  ORDER BY m.joined_at DESC, client.name, client.id`;

const isOpen = async (db: D1Database, cohortId: number): Promise<boolean> =>
  (await db
    .prepare("SELECT 1 FROM usage_cohorts WHERE posthog_id = ?1 AND removed_at IS NULL")
    .bind(cohortId)
    .first()) !== null;

/** An open cohort's members the caller reaches by a call, newest to the cohort first; null for a closed or unknown one. */
export async function cohortCalls(
  db: D1Database,
  input: { readonly cohortId: number; readonly reach: string | null },
): Promise<CallRow[] | null> {
  if (!(await isOpen(db, input.cohortId))) return null;
  const { results } = await db.prepare(TO_CALL).bind(input.reach, input.cohortId).all<CallRow>();
  return results;
}

/**
 * Who a cohort template would reach in an open cohort, as its members stand now: on WhatsApp, those whose latest word
 * on news of launches is yes and who have not had it within `gapDays`; on the call list, those the console reaches by
 * a call (./usage-console.ts, REACH). Null for a closed or unknown cohort.
 */
export async function cohortSendPlan(
  db: D1Database,
  input: {
    readonly cohortId: number;
    readonly template: CohortTemplate;
    readonly reach: string | null;
    readonly gapDays: number;
    readonly now: Date;
  },
): Promise<CohortSendPlan | null> {
  if (!(await isOpen(db, input.cohortId))) return null;
  const since = new Date(input.now.getTime() - input.gapDays * DAY_MS).toISOString();
  const { results } = await db
    .prepare(PLANNED)
    .bind(input.reach, input.cohortId, input.template, since)
    .all<CallRow & { reach: "whatsapp" | "call" | "none"; had_it: number }>();
  const onWhatsApp = results.filter((row) => row.reach === "whatsapp");
  return {
    members: results.length,
    sending: onWhatsApp.filter((row) => row.had_it === 0).map((row) => row.id),
    toCall: results
      .filter((row) => row.reach === "call")
      .map(({ id, name, city, mobile_e164 }) => ({ id, name, city, mobile_e164 })),
    hadIt: onWhatsApp.filter((row) => row.had_it === 1).length,
  };
}

/** A member's send: its row, its message, and the message's place in the paced line. */
export interface CohortSend {
  readonly id: string;
  readonly messageId: string;
  readonly personId: string;
  readonly delaySeconds: number;
  readonly dueAt: string;
}

/**
 * The statements that send a cohort template to the members `sending` names, for the caller's batch: a cohort_sends
 * row for each who has not had it within `gapDays`, read again as the batch writes so a send confirmed twice goes
 * once, and their message, at their turn in the paced line, only where that row was written.
 */
export async function cohortSendStatements(
  db: D1Database,
  input: {
    readonly cohortId: number;
    readonly template: CohortTemplate;
    readonly sending: readonly string[];
    readonly gapDays: number;
    readonly now: Date;
  },
): Promise<{ sends: CohortSend[]; statements: D1PreparedStatement[] }> {
  const at = input.now.toISOString();
  const since = new Date(input.now.getTime() - input.gapDays * DAY_MS).toISOString();
  const sends = await joinPacedLine(
    db,
    input.now,
    input.sending.map((personId) => ({ id: crypto.randomUUID(), messageId: crypto.randomUUID(), personId })),
  );
  const statements = sends.flatMap((send) => [
    db
      .prepare(
        `INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5
         WHERE NOT EXISTS (SELECT 1 FROM cohort_sends s WHERE s.person_id = ?3 AND s.template = ?4 AND s.created_at >= ?6)
           AND EXISTS (SELECT 1 FROM people p WHERE p.id = ?3 AND p.erased_at IS NULL)`,
      )
      .bind(send.id, input.cohortId, send.personId, input.template, at, since),
    queueCohortMessage(db, {
      id: send.messageId,
      personId: send.personId,
      kind: "cohort_message",
      subject: { kind: "cohort_send", id: send.id },
      at,
      dueAt: send.dueAt,
    }),
  ]);
  return { sends, statements };
}

/** Of `sends`, those whose row the batch wrote: a send confirmed twice at once writes each member's once. */
export async function writtenSends(db: D1Database, sends: readonly CohortSend[]): Promise<CohortSend[]> {
  const { results } = await db
    .prepare("SELECT id FROM cohort_sends WHERE id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(sends.map((send) => send.id)))
    .all<{ id: string }>();
  const written = new Set(results.map((row) => row.id));
  return sends.filter((send) => written.has(send.id));
}
