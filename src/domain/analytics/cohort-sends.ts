// Growth's WhatsApp messages to a PostHog cohort's members (ADR 0367): a row in cohort_sends for each member a send
// queued one for, the message's subject, and what the message says once its turn in the paced line comes.

import { PUBLIC_ORIGIN, type EnvironmentName } from "../../config/environments.ts";
import { COHORT_TEMPLATES, type CohortTemplate } from "../../config/message-templates.ts";
import { firstNameOf } from "../../lib/names.ts";
import type { Composed } from "../messages/visit-message-text.ts";
import { consentGiven } from "../privacy/consents.ts";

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
