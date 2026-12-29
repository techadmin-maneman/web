// The one way a person is written from a number someone typed, or wrote to us from: made if nobody holds it, and never
// renamed if somebody does, since anyone can type a number into a form. Only a name that came with no proof the number
// was theirs, WhatsApp's or a form's, makes way for one that does (docs/decisions/0396-whoever-writes-is-a-lead.md).

import { agreedSinceSql, askedNotSql } from "../../lib/asked-not.ts";
import { hasNumberSql } from "../../lib/mobile.ts";
import { personOfNumberSql, signInNumberSql } from "../../lib/second-numbers.ts";
import { graceEnds } from "../booking/hold-stages.ts";

interface TypedPerson {
  readonly id: string;
  readonly mobile: string;
  readonly name: string;
  readonly testRecord: boolean;
  /**
   * "becomes": they asked us for something, so we may message them, even a person we knew, but one who asked us not to
   * contact them, which only a number proved takes back. "as_before": a person we knew keeps whether we may, and a new
   * one is not yet contactable.
   */
  readonly contactable: "becomes" | "as_before";
  readonly at: string;
  /** The pincode they told ops on a call, which a person already held keeps none of. */
  readonly pincode?: string | undefined;
  /** Whether the name came with the number proved, or on a call: one that did is never replaced. */
  readonly nameProved: boolean;
}

/** Whether the person row is contactable now, by a number typed and not proved: no, where they asked us not to. */
const unlessAskedNot = `iif(${askedNotSql("people.id")}, 0, 1)`;

/** Someone we knew has left their details, with their number typed and not proved: contactable, unless they asked so. */
export const contactableByTyping = (db: D1Database, personId: string): D1PreparedStatement =>
  db.prepare(`UPDATE people SET contactable = ${unlessAskedNot} WHERE id = ?1`).bind(personId);

export function personByMobile(db: D1Database, person: TypedPerson): D1PreparedStatement {
  const held = person.contactable === "becomes" ? `DO UPDATE SET contactable = ${unlessAskedNot}` : "DO NOTHING";
  return db
    .prepare(
      `INSERT INTO people (id, created_at, mobile_e164, name, contactable, test_record, pincode, name_unproved)
       VALUES (?1, ?2, ${signInNumberSql("?3")}, ?4, ?5, ?6, ?7, ?8) ON CONFLICT (mobile_e164) ${held}`,
    )
    .bind(
      person.id,
      person.at,
      person.mobile,
      person.name,
      person.contactable === "becomes" ? 1 : 0,
      person.testRecord ? 1 : 0,
      person.pincode ?? null,
      person.nameProved ? 0 : 1,
    );
}

/**
 * A name typed for the number, for whoever holds it. Given with the number `proved`, or on a call, it takes the place of
 * one that was not, or of none, for good; from a form anyone can fill in, only of none, until a proved one comes. Once
 * they have a visit on the books, the name it was booked under stands.
 */
export function nameTyped(
  db: D1Database,
  typed: { readonly mobile: string; readonly name: string; readonly proved: boolean },
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE people SET name = ?2, name_unproved = 1 - ?3
       WHERE id = ${personOfNumberSql("?1")}
         AND (name = '' OR (name_unproved = 1 AND ?3 = 1 AND client_since IS NULL))`,
    )
    .bind(typed.mobile, typed.name, typed.proved ? 1 : 0);
}

/** The pincode told on a call by someone who had never proved their number to us, where we have none of theirs. */
export function pincodeTold(db: D1Database, personId: string, pincode: string | undefined): D1PreparedStatement {
  return db
    .prepare(
      "UPDATE people SET pincode = COALESCE(pincode, ?2) WHERE id = ?1 AND name_unproved = 1 AND erased_at IS NULL",
    )
    .bind(personId, pincode ?? null);
}

/**
 * They asked us not to contact them again, `at`, for a batch of the caller's: they are on no list to call, unless they have
 * agreed to it since.
 */
export const notContactable = (db: D1Database, personId: string, at: Date): D1PreparedStatement =>
  db
    .prepare(`UPDATE people SET contactable = 0 WHERE id = ?1 AND NOT ${agreedSinceSql("?1", "?2")}`)
    .bind(personId, at.toISOString());

/** Somebody known to us since `at`, where a call of theirs read only now says they were here by then. */
export const knownSince = (db: D1Database, personId: string, at: Date): D1PreparedStatement =>
  db.prepare("UPDATE people SET created_at = ?2 WHERE id = ?1 AND created_at > ?2").bind(personId, at.toISOString());

/** Whether a call made the lead `lead`, which has its ID: one settled, or one to us that is still to be. */
export const madeByCallSql = (lead: string): string =>
  `(EXISTS (SELECT 1 FROM calls made WHERE made.id = ${lead}.id) OR EXISTS (SELECT 1 FROM calls_to_us heard WHERE heard.id = ${lead}.id))`;

/** The same, for a batch that makes their lead by that call: refused with it where another call of theirs has made one. */
export const knownSinceCall = (db: D1Database, personId: string, at: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE people SET created_at = IIF(EXISTS (SELECT 1 FROM leads l WHERE l.person_id = ?1 AND ${madeByCallSql("l")}),
         NULL, MIN(created_at, ?2)) WHERE id = ?1`,
    )
    .bind(personId, at.toISOString());

/** One who asked so and now asks us for something themselves, signed in or their number proved, has asked it no more. */
export const contactableAgain = (db: D1Database, personId: string): D1PreparedStatement =>
  db
    .prepare(`UPDATE people SET contactable = 1 WHERE id = ?1 AND erased_at IS NULL AND ${askedNotSql("people.id")}`)
    .bind(personId);

/**
 * So has one whose visit, booked in the app themselves on the hold `holdId`, is confirmed: not at the tap to pay, which
 * may book nothing, nor by a move.
 */
export const contactableOnceBooked = (db: D1Database, holdId: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE people SET contactable = 1
       WHERE id = (SELECT h.person_id FROM slot_holds h WHERE h.id = ?1
           AND h.confirmed_at <= ${graceEnds("h")} AND h.state <> 'released' AND h.moves_appointment_id IS NULL
           AND h.booked_from = 'app')
         AND erased_at IS NULL AND ${askedNotSql("people.id")}`,
    )
    .bind(holdId);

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

/**
 * For a caller's batch: someone left with no number to sign in with signs in with the second one they had last. Nothing
 * for anyone who has one, or has no second. A note that it is somebody else's comes with it, by migration 0345's triggers,
 * as nobody entered a code on it.
 */
export const signInWithSecond = (db: D1Database, personId: string): D1PreparedStatement[] => [
  db
    .prepare(
      `UPDATE people SET mobile_e164 = COALESCE((SELECT mobile_e164 FROM second_numbers WHERE person_id = ?1
          ORDER BY added_at DESC, mobile_e164 LIMIT 1), mobile_e164)
       WHERE id = ?1 AND NOT ${hasNumberSql("mobile_e164")}`,
    )
    .bind(personId),
  db
    .prepare("DELETE FROM second_numbers WHERE mobile_e164 = (SELECT mobile_e164 FROM people WHERE id = ?1)")
    .bind(personId),
];
