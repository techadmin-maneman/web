// What each of two records has outside, as they become one: a lead in the CRM, and a customer in Books with the CRM
// Contact that follows it. Where only the record let go has one, it is the kept client's from now on. Where both do, its
// lead is blanked by the erasure's own pass (../../queues/crm-sync.ts), and its customer stays with the invoices issued
// to it, which Books keeps, until the client is erased (../books/books-erasure.ts). The kept ones are written again with
// the client as they now are.

import { oweContactUpdate } from "../clients/contact-updates.ts";
import type { Pair } from "./merge-records.ts";

interface OutsideIds {
  readonly lead: string | null;
  readonly customer: string | null;
  readonly contact: string | null;
}

const outsideIds = (db: D1Database, personId: string): Promise<OutsideIds | null> =>
  db
    .prepare(
      "SELECT zoho_lead_id AS lead, books_customer_id AS customer, crm_contact_id AS contact FROM people WHERE id = ?1",
    )
    .bind(personId)
    .first<OutsideIds>();

/** The statements, to follow the two people rows' own in the merge's batch, which empty the one let go. */
export async function outsideStatements(db: D1Database, pair: Pair, now: Date): Promise<D1PreparedStatement[]> {
  const { kept, merged } = pair;
  const at = now.toISOString();
  const gave = await outsideIds(db, merged);
  return [
    ...(gave === null ? [] : [...leadStatements(db, pair, gave, at), ...customerStatements(db, pair, gave, at)]),
    db.prepare("DELETE FROM crm_contact_updates WHERE person_id = ?1").bind(merged),
    oweContactUpdate(db, { personId: kept, inviteAttached: false, now }),
    db.prepare("UPDATE people SET books_details_changed_at = ?2 WHERE id = ?1").bind(kept, at),
  ];
}

/** That the record let go, ?1, has just given this up: it has none now, and the kept one has none yet. */
const givenUp = (column: string): string =>
  `${column} IS NULL AND EXISTS (SELECT 1 FROM people gave WHERE gave.id = ?1 AND gave.${column} IS NULL)`;

/** The lead passed on, where the kept record has none; there is then nothing of the one let go for the CRM to blank. */
function leadStatements(
  db: D1Database,
  { kept, merged }: Pair,
  { lead }: OutsideIds,
  at: string,
): D1PreparedStatement[] {
  if (lead === null) return [];
  return [
    db
      .prepare(
        `UPDATE people SET zoho_lead_id = NULL, crm_erased_at = ?4 WHERE id = ?1 AND zoho_lead_id = ?3
           AND EXISTS (SELECT 1 FROM people k WHERE k.id = ?2 AND k.zoho_lead_id IS NULL)`,
      )
      .bind(merged, kept, lead, at),
    db
      .prepare(`UPDATE people SET zoho_lead_id = ?3 WHERE id = ?2 AND ${givenUp("zoho_lead_id")}`)
      .bind(merged, kept, lead),
  ];
}

/** The customer and its Contact passed on, where the kept record has none: no two records may name one customer. */
function customerStatements(
  db: D1Database,
  { kept, merged }: Pair,
  { customer, contact }: OutsideIds,
  at: string,
): D1PreparedStatement[] {
  if (customer === null) return [];
  return [
    db
      .prepare(
        `UPDATE people SET books_customer_id = NULL, crm_contact_id = NULL, books_erased_at = ?4
         WHERE id = ?1 AND books_customer_id = ?3
           AND EXISTS (SELECT 1 FROM people k WHERE k.id = ?2 AND k.books_customer_id IS NULL)`,
      )
      .bind(merged, kept, customer, at),
    db
      .prepare(
        `UPDATE people SET books_customer_id = ?3, crm_contact_id = COALESCE(crm_contact_id, ?4)
         WHERE id = ?2 AND ${givenUp("books_customer_id")}`,
      )
      .bind(merged, kept, customer, contact),
  ];
}

/**
 * A lead the CRM wrote for a record while it was being merged, passed on to the kept client where they have none, or
 * have this very one, and written again with them as they are. Whether it is theirs: if not, it is to be blanked.
 */
export async function passLeadOn(
  db: D1Database,
  written: { readonly merged: string; readonly lead: string; readonly now: Date },
): Promise<boolean> {
  const { merged, lead, now } = written;
  const kept = await db
    .prepare(
      `SELECT k.id FROM people m JOIN people k ON k.id = m.merged_into
       WHERE m.id = ?1 AND k.erased_at IS NULL AND (k.zoho_lead_id IS NULL OR k.zoho_lead_id = ?2)`,
    )
    .bind(merged, lead)
    .first<string>("id");
  if (kept === null) return false;
  await db.batch([
    db
      .prepare("UPDATE people SET zoho_lead_id = NULL, crm_erased_at = COALESCE(crm_erased_at, ?2) WHERE id = ?1")
      .bind(merged, now.toISOString()),
    db.prepare("UPDATE people SET zoho_lead_id = ?2 WHERE id = ?1 AND zoho_lead_id IS NULL").bind(kept, lead),
    oweContactUpdate(db, { personId: kept, inviteAttached: false, now }),
  ]);
  return true;
}
