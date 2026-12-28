// A client's name as staff type it. They correct it on the client's page (docs/decisions/0397-merging-two-clients.md).
// And a booking needs one (docs/decisions/0396-whoever-writes-is-a-lead.md): someone who wrote to us may have given
// none, so staff type it as they book for them. It becomes theirs in the write that makes the booking stand, so a
// booking refused keeps nothing of it. It takes the place of none, and of one WhatsApp or a form gave since staff opened
// the page, which nobody proved. And they may give one to the assistant on a call, which takes the place of none alone
// (docs/decisions/0461-what-a-call-is-told.md). Audited.

import { hasName } from "../../lib/person-name.ts";
import { NAME_SAID } from "../../policy/said-names.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { oweContactUpdateWhen } from "./contact-updates.ts";

/** A name typed for a client whose own is missing or unproved. */
export interface NameForBooking {
  readonly name: string;
  /** The writes that make it theirs, for the batch that confirms their hold or gives it its payment link. */
  readonly keptWith: (holdId: string) => D1PreparedStatement[];
}

/** That nobody proved the name of person ?`person`, not erased since, and hold ?`hold` stands: confirmed, or linked. */
const standsUnnamed = (person: number, hold: number): string =>
  `EXISTS (SELECT 1 FROM slot_holds h JOIN people p ON p.id = h.person_id
     WHERE h.id = ?${String(hold)} AND p.id = ?${String(person)} AND p.erased_at IS NULL
       AND (p.name = '' OR p.name_unproved = 1)
       AND (h.confirmed_at IS NOT NULL OR h.payment_link_id IS NOT NULL))`;

/**
 * What a booking does about the client's name: "missing" where they have none and none was typed; null where theirs
 * stands; else the one typed, to keep with the booking.
 */
export async function nameForBooking(
  db: D1Database,
  typed: Written & { readonly personId: string; readonly name: string | undefined },
): Promise<NameForBooking | "missing" | null> {
  const { personId, name } = typed;
  const held = await db
    .prepare("SELECT name, name_unproved FROM people WHERE id = ?1")
    .bind(personId)
    .first<{ name: string; name_unproved: number }>();
  if (held === null) return null;
  if (name === undefined) return hasName(held.name) ? null : "missing";
  if (hasName(held.name) && held.name_unproved === 0) return null;
  return {
    name,
    keptWith: (holdId) => [
      auditStatementWhen(db, opsEntry(typed, "client.named", { kind: "person", id: personId }), typed.now, {
        sql: standsUnnamed(10, 11),
        binds: [personId, holdId],
      }),
      db
        .prepare(`UPDATE people SET name = ?2, name_unproved = 0 WHERE id = ?1 AND ${standsUnnamed(1, 3)}`)
        .bind(personId, name, holdId),
    ],
  };
}

/** The name given on the call `c`, NULL for none. */
const saidOn = (c: string): string => `json_extract(${c}.answers, '$."${NAME_SAID}"')`;

/**
 * The first name somebody gave on a call that ended `at`, theirs where they have none, and nothing where they have or are
 * erased: one we hold is never written over, but for one a later call gave that was read before this. Of two calls that
 * ended together, the first is the one with the lower ID. None for no name. Nobody proved it, so a booking's takes its place.
 */
export function nameSaidOnCall(
  db: D1Database,
  said: {
    readonly personId: string;
    readonly name: string | null;
    readonly callId: string;
    readonly at?: Date;
    readonly now: Date;
  },
): D1PreparedStatement[] {
  const { personId, name, callId, now, at = now } = said;
  if (name === null) return [];
  // Whether it is theirs, with the person bound at `person`, and when the call ended and its ID after them.
  const isTheirs = (person: number, call: number): string => {
    const thisCall = `(?${String(call)}, ?${String(call + 1)})`;
    return `EXISTS (SELECT 1 FROM people p WHERE p.id = ?${String(person)} AND p.erased_at IS NULL AND (trim(p.name) = ''
       OR (p.name_unproved = 1
         AND EXISTS (SELECT 1 FROM calls c WHERE c.person_id = p.id AND (c.ended_at, c.id) > ${thisCall}
           AND ${saidOn("c")} = p.name)
         AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.person_id = p.id AND (c.ended_at, c.id) < ${thisCall}
           AND ${saidOn("c")} IS NOT NULL))))`;
  };
  const call = [at.toISOString(), callId];
  const entry = {
    ...({
      surface: "ops",
      actor: { kind: "system", id: "calls" },
      action: "client.name_said",
      requestId: null,
    } as const),
    ...{ subject: { kind: "person", id: personId }, detail: { call: callId } },
  };
  return [
    auditStatementWhen(db, entry, now, { sql: isTheirs(10, 11), binds: [personId, ...call] }),
    oweContactUpdateWhen(db, personId, now, { sql: isTheirs(1, 3), binds: call }),
    db
      .prepare(`UPDATE people SET name = ?2, name_unproved = 1 WHERE id = ?1 AND ${isTheirs(1, 3)}`)
      .bind(personId, name, ...call),
  ];
}

/**
 * The client's name as staff corrected it, proved from now on, audited; a name that is theirs already changes nothing.
 * Whether there is such a client, not erased.
 */
export async function renameClient(
  db: D1Database,
  typed: Written & { readonly personId: string; readonly name: string },
): Promise<boolean> {
  const { personId, name } = typed;
  const changes = (person: number, given: number): string =>
    `EXISTS (SELECT 1 FROM people p WHERE p.id = ?${String(person)} AND p.erased_at IS NULL
       AND (p.name <> ?${String(given)} OR p.name_unproved = 1))`;
  const [, , standing] = await db.batch([
    auditStatementWhen(db, opsEntry(typed, "client.rename", { kind: "person", id: personId }), typed.now, {
      sql: changes(10, 11),
      binds: [personId, name],
    }),
    db
      .prepare(`UPDATE people SET name = ?2, name_unproved = 0 WHERE id = ?1 AND ${changes(1, 2)}`)
      .bind(personId, name),
    db.prepare("SELECT 1 FROM people WHERE id = ?1 AND erased_at IS NULL").bind(personId),
  ]);
  return (standing?.results.length ?? 0) > 0;
}
