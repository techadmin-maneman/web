// A client's name, number, city, invite and last chat, and an ask not to be contacted, written onto their CRM lead
// (src/queues/crm-sync.ts). What the lead is owed is kept in D1 until it has it (src/domain/clients/contact-updates.ts), so the sweeper sends again what the queue
// leaves.

import { LAST_CONTACT_REASONS } from "../config/crm.ts";
import { MAX_SYNC_ATTEMPTS, QUICK_RETRY_DELAY_SECONDS } from "../config/pipeline.ts";
import { ALERT_WORDS } from "../config/alert-words.ts";
import type { Dependencies } from "../dependencies.ts";
import { contactUpdateSent, contactUpdateTried, owedUpdate } from "../domain/clients/contact-updates.ts";
import { passLeadOn } from "../domain/clients/merged-outside.ts";
import { noteAnswered } from "../domain/platform/vendor-breakers.ts";
import { askedNotSql } from "../lib/asked-not.ts";
import { indiaDate } from "../lib/india-time.ts";
import type { Logger } from "../log.ts";
import { isRefusal } from "../providers/provider-error.ts";
import { backoffSeconds, DONE, type Settle } from "./consumer.ts";
import { asTheCrmHas, crmHeld, describe, heldBy } from "./crm-held.ts";

/** Deliveries of a contact update the queue tries before leaving it to the sweeper, which sends what is still owed. */
export const MAX_CONTACT_UPDATE_ATTEMPTS = 3;

interface PersonRow {
  readonly mobile_e164: string;
  readonly name: string;
  readonly zoho_lead_id: string | null;
  readonly city: string | null;
  readonly invite_code: string | null;
  readonly asked_not: number;
  /** When their last closed chat closed, and why; both empty where none has. */
  readonly last_closed_at: string | null;
  readonly last_close_reason: string | null;
  /** Whether a lead of theirs is still to be sent, which makes the record. */
  readonly lead_to_come: number;
}

/** Their last closed chat, as the CRM records it: India's date, and what it was about. */
function lastContactOf(row: PersonRow): { date: string; reason: string | null } | null {
  if (row.last_closed_at === null) return null;
  const reason = row.last_close_reason === null ? null : (LAST_CONTACT_REASONS[row.last_close_reason] ?? null);
  return { date: indiaDate(new Date(row.last_closed_at)), reason };
}

/** What became of a person whose record is gone, for the CRM's note on it. */
export const whyGone = (mergedInto: string | null): "erased" | "merged" => (mergedInto === null ? "erased" : "merged");

/** Whether a lead written for a record merged meanwhile is the kept record's now: it is then written again with that one. */
export const isPassedOn = async (
  db: D1Database,
  lead: { readonly personId: string; readonly crmLeadId: string | null; readonly now: Date },
): Promise<boolean> =>
  lead.crmLeadId !== null && (await passLeadOn(db, { merged: lead.personId, lead: lead.crmLeadId, now: lead.now }));

/**
 * The person was erased, or merged into another record of theirs, while their lead or a change of theirs was being
 * written to the CRM, so that write may have landed after the erasure's and put their details back. It is blanked again, unless
 * the lead is the other record's now; if that fails, the sweeper retries the erasure.
 */
export async function eraseAgain(
  { db, deps, log }: { readonly db: D1Database; readonly deps: Dependencies; readonly log: Logger },
  { personId, crmLeadId }: { readonly personId: string; readonly crmLeadId: string | null },
): Promise<void> {
  if (await isPassedOn(db, { personId, crmLeadId, now: deps.now() })) return;
  const mergedInto = await db
    .prepare("SELECT merged_into FROM people WHERE id = ?1")
    .bind(personId)
    .first<string>("merged_into");
  try {
    await deps.crm.erasePerson(personId, crmLeadId, whyGone(mergedInto));
    log.info("crm_erased_after_sync", { person_id: personId });
  } catch (error) {
    await oweErasure(db, personId, describe(error));
    log.error("crm_erasure_failed", { person_id: personId, error });
  }
}

/** Leaves an erased person's CRM record for the sweeper to blank, though it was blanked before. */
export async function oweErasure(db: D1Database, personId: string, reason: string): Promise<void> {
  await db
    .prepare("UPDATE people SET crm_erased_at = NULL, crm_erasure_attempts = 0, crm_erasure_error = ?2 WHERE id = ?1")
    .bind(personId, reason)
    .run();
}

export const erasedSince = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db.prepare("SELECT erased_at FROM people WHERE id = ?1").bind(personId).first("erased_at")) !== null;

/**
 * Writes a person's name and number, the city of their address, the invite they came
 * through, their last closed chat and that they asked us not to contact them onto their CRM record, read afresh from D1,
 * with a note when ops have just attached the invite. A number that is another client's now is blanked. Nothing is
 * written for an erased person or one the CRM never had; one whose lead is still on its way is owed it until then.
 * What is owed stays owed until the lead has it (src/domain/clients/contact-updates.ts): a failure is tried again on
 * the queue, then by the sweeper; the CRM refusing the record tells ops to write it by hand.
 */
export async function updateContact(
  db: D1Database,
  deps: Dependencies,
  log: Logger,
  { personId, inviteAttached, attempts }: { personId: string; inviteAttached: boolean; attempts: number },
): Promise<Settle> {
  // Read before the person, so what is owed while this runs stays owed.
  const owed = await owedUpdate(db, personId);
  const person = await db
    .prepare(
      `SELECT p.mobile_e164, p.name, p.zoho_lead_id,
         (SELECT city FROM addresses a WHERE a.person_id = p.id AND a.replaced_at IS NULL
          ORDER BY a.created_at DESC LIMIT 1) AS city,
         (SELECT r.code FROM referral_attributions r WHERE r.referred_person_id = p.id) AS invite_code,
         ${askedNotSql("p.id")} AS asked_not, last.closed_at AS last_closed_at, last.close_reason AS last_close_reason,
         EXISTS (SELECT 1 FROM leads l WHERE l.person_id = p.id AND l.source <> 'tryon'
           AND (l.sync_state = 'pending' OR (l.sync_state = 'failed' AND l.sync_attempts < ?2))) AS lead_to_come
       FROM people p
       LEFT JOIN conversations last ON last.id = (SELECT c.id FROM conversations c
         WHERE c.person_id = p.id AND c.closed_at IS NOT NULL ORDER BY c.closed_at DESC LIMIT 1)
       WHERE p.id = ?1 AND p.erased_at IS NULL`,
    )
    .bind(personId, MAX_SYNC_ATTEMPTS)
    .first<PersonRow>();
  const settled = owed === null ? [] : [contactUpdateSent(db, personId, owed)];
  if (person === null) {
    if (settled.length > 0) await db.batch(settled);
    return DONE;
  }
  if (await crmHeld(db, deps)) {
    log.info("crm_held", { person_id: personId });
    return DONE;
  }
  try {
    const { crmLeadId } = await deps.crm.updateContact(
      {
        personId,
        ...asTheCrmHas(person),
        city: person.city,
        inviteCode: person.invite_code,
        inviteAttached: inviteAttached || owed?.inviteAttached === true,
        lastContact: lastContactOf(person),
        askedNot: person.asked_not === 1,
      },
      person.zoho_lead_id,
    );
    const found = crmLeadId !== null && crmLeadId !== person.zoho_lead_id;
    const written = [
      ...(found ? [db.prepare("UPDATE people SET zoho_lead_id = ?2 WHERE id = ?1").bind(personId, crmLeadId)] : []),
      ...(crmLeadId === null && person.lead_to_come === 1 ? [contactUpdateTried(db, personId, deps.now())] : settled),
    ];
    if (written.length > 0) await db.batch(written);
    await noteAnswered(db, "crm", deps.resolveAlert);
    if (await erasedSince(db, personId)) await eraseAgain({ db, deps, log }, { personId, crmLeadId });
    await deps.resolveAlert(`crm_contact_update:${personId}`);
    log.info("crm_contact_updated", { person_id: personId, found: crmLeadId !== null });
    return DONE;
  } catch (error) {
    const reason = describe(error);
    log.warn("crm_contact_update_failed", { person_id: personId, attempt: attempts, reason });
    // It may have landed all the same, its answer lost.
    if (await erasedSince(db, personId)) {
      await eraseAgain({ db, deps, log }, { personId, crmLeadId: person.zoho_lead_id });
      return DONE;
    }
    if (isRefusal(error)) {
      await deps.alertOnce({
        key: `crm_contact_update:${personId}`,
        message: ALERT_WORDS.crm_contact_update({ client: personId, attempts, reason }),
        link: `/clients/${personId}`,
      });
      if (settled.length > 0) await db.batch(settled);
      return DONE;
    }
    const held = await heldBy(db, deps, error);
    await contactUpdateTried(db, personId, deps.now()).run();
    if (held || attempts >= MAX_CONTACT_UPDATE_ATTEMPTS) return DONE;
    return { retryAfterSeconds: backoffSeconds(attempts, QUICK_RETRY_DELAY_SECONDS) };
  }
}
