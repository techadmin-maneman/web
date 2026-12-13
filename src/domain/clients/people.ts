// The one way a person is written from a number someone typed, or wrote to us from: made if nobody holds it, and never
// renamed if somebody does, since anyone can type a number into a form. Only a name WhatsApp gave us makes way for one
// its owner typed (docs/decisions/0396-whoever-writes-is-a-lead.md).

import { insertRow } from "../../lib/sql.ts";

interface TypedPerson {
  readonly id: string;
  readonly mobile: string;
  readonly name: string;
  readonly testRecord: boolean;
  /**
   * "becomes": they asked us for something, so we may message them, even a person we knew. "as_before": a person we
   * knew keeps whether we may, and a new one is not yet contactable.
   */
  readonly contactable: "becomes" | "as_before";
  readonly at: string;
  /** The pincode they told ops on a call, which a person already held keeps none of. */
  readonly pincode?: string | undefined;
  /** The name is the one they gave themselves on WhatsApp, or they gave none there. */
  readonly nameFromWhatsapp?: true;
}

export function personByMobile(db: D1Database, person: TypedPerson): D1PreparedStatement {
  return insertRow(
    db,
    "people",
    {
      id: person.id,
      created_at: person.at,
      mobile_e164: person.mobile,
      name: person.name,
      contactable: person.contactable === "becomes" ? 1 : 0,
      test_record: person.testRecord ? 1 : 0,
      pincode: person.pincode ?? null,
      name_from_whatsapp: person.nameFromWhatsapp === true ? 1 : 0,
    },
    person.contactable === "becomes"
      ? "ON CONFLICT (mobile_e164) DO UPDATE SET contactable = 1"
      : "ON CONFLICT (mobile_e164) DO NOTHING",
  );
}

/**
 * A name typed for the number, for whoever holds it. It takes the place of one from WhatsApp, or of none: for good where
 * the number was `proved`, or they told us on a call; else, from a form anyone can fill in, only where there is none,
 * until a proved one comes.
 */
export function nameTyped(
  db: D1Database,
  typed: { readonly mobile: string; readonly name: string; readonly proved: boolean },
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE people SET name = ?2, name_from_whatsapp = 1 - ?3
       WHERE mobile_e164 = ?1 AND erased_at IS NULL AND (name = '' OR (name_from_whatsapp = 1 AND ?3 = 1))`,
    )
    .bind(typed.mobile, typed.name, typed.proved ? 1 : 0);
}

/** The pincode someone who had only written to us told ops on a call, where we have none of theirs. */
export function pincodeTold(db: D1Database, personId: string, pincode: string | undefined): D1PreparedStatement {
  return db
    .prepare("UPDATE people SET pincode = COALESCE(pincode, ?2) WHERE id = ?1 AND name_from_whatsapp = 1")
    .bind(personId, pincode ?? null);
}

/**
 * When each person `whose` selects became a client: stamped `at`, the write's own time, the first time a visit of
 * theirs is on the books, and never again. `whose` is SQL over ?1, which `list` binds, as a visit's write names the
 * people it moved.
 */
export function becameClients(db: D1Database, whose: string, list: string, at: string): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE people SET client_since = ?2
       WHERE id IN (${whose}) AND client_since IS NULL
         AND EXISTS (SELECT 1 FROM appointments a WHERE a.person_id = people.id)`,
    )
    .bind(list, at);
}
