// Keeps a caller to play: from a real call (docs/decisions/0465-calls-reviewed.md), or written by hand for its kind. The
// card is its kind's and names neither the call nor the person, so it stays once both are gone.

import { callerAsKept, callerRefusal, type Caller, type CallerRefusal } from "../../policy/kept-callers.ts";
import { ELSEWHERE } from "../../policy/leads.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import type { Team } from "../../policy/call-kinds.ts";
import { stillTheirs } from "./call-kind-changes.ts";
import type { TeamSeen } from "./calls-counted.ts";
import { personOnCall, stillReviewable } from "./reviewing-calls.ts";

export type CallerKept =
  { readonly outcome: "done" | "nothing" | "taken" } | { readonly outcome: "wrong"; readonly why: CallerRefusal };

/** Whether a pincode is one we were ever given of a person: an address's, a visit's, or one they asked about. */
const isTheirs = (person: string): string =>
  [
    `SELECT pincode FROM people WHERE id = ${person}`,
    ...["addresses", "leads", "waitlist_entries", "slot_holds", "consultation_requests"].map(
      (table) => `SELECT pincode FROM ${table} WHERE person_id = ${person}`,
    ),
    `SELECT service_pincode FROM appointments WHERE person_id = ${person}`,
  ]
    .map((given) => `pincode IN (${given})`)
    .join(" OR ");
/** Delhi's districts that are a word of their own, and no place alone. */
const SIDES = "'CENTRAL', 'EAST', 'NORTH', 'SOUTH', 'WEST'";
/** What a post office is called after its place: "Saket SO". */
const OFFICE = /\s+(?:[SBHP]\.?|GP)O\.?$/i;

/**
 * What a caller may not say of a person, in one JSON text: their name, then our cities, one of which is a lead's or a
 * visit's, and every other place we hold of them, those they left too: what their addresses name, the city they wait for
 * or staff set, and what their pincodes are of.
 */
const heldSql = (person: string): string => `(SELECT json_array(held.name, json_array(
  NULLIF(held.said_city, '${ELSEWHERE}'),
  (SELECT json_group_array(name) FROM cities),
  (SELECT json_group_array(json_array(line1, line2, building, tower, locality, city, landmark)) FROM addresses
     WHERE person_id = ${person}),
  (SELECT json_group_array(city) FROM waitlist_entries WHERE person_id = ${person}),
  (SELECT json_group_array(area) FROM serviceable_pincodes WHERE ${isTheirs(person)}),
  (SELECT json_group_array(json_array(IIF(district IN (${SIDES}), NULL, district), office_names)) FROM pincode_directory
     WHERE ${isTheirs(person)}))) FROM people held WHERE held.id = ${person})`;

/** Places as they are held, however deep. */
type Places = readonly (string | null | Places)[];
const namesOf = (places: Places): string[] =>
  places
    .flatMap((place) => (typeof place === "object" && place !== null ? namesOf(place) : (place?.split(";") ?? [])))
    .map((place) => place.replace(OFFICE, ""));

/** What became of a caller not kept anew: there as it was sent, or another of its name; null where its kind has neither. */
async function standsAs(db: D1Database, kind: string, caller: Caller, by: string): Promise<CallerKept | null> {
  const isSame = await db
    .prepare(
      `SELECT name = ?2 AND part = ?3 AND goes_well = ?4 AND kept_by = ?5 AS same FROM call_callers
       WHERE kind_id = ?1 AND name = ?2 COLLATE NOCASE`,
    )
    .bind(kind, caller.name, caller.part, caller.goes_well, by)
    .first<number>("same");
  return isSame === null ? null : { outcome: isSame === 1 ? "done" : "taken" };
}

/** Adds a caller written by hand to a kind the team still has. One sent again as it was is kept once. */
export async function addCaller(
  db: D1Database,
  { id, team }: { readonly id: string; readonly team: Team },
  given: Caller,
  written: Written,
): Promise<CallerKept> {
  const refused = callerRefusal(given, { name: "", places: [] });
  if (refused !== null) return { outcome: "wrong", why: refused };
  const caller = callerAsKept(given);
  const [kept] = await db.batch([
    db
      .prepare(
        `INSERT INTO call_callers (id, kind_id, name, part, goes_well, kept_by, kept_at)
         SELECT ?3, ?1, ?4, ?5, ?6, ?7, ?8 WHERE ${stillTheirs(1)} ON CONFLICT DO NOTHING`,
      )
      .bind(
        ...[id, team, crypto.randomUUID(), caller.name, caller.part, caller.goes_well],
        ...[written.actor.id, written.now.toISOString()],
      ),
    auditStatementWhen(db, opsEntry(written, "call_kind.add_caller", { kind: "call_kind", id }), written.now, ITS_OWN),
  ]);
  if (kept?.meta.changes === 1) return { outcome: "done" };
  return (await standsAs(db, id, caller, written.actor.id)) ?? { outcome: "nothing" };
}

/** How often it is held against what we have of the person, where more of them is added just as it is kept. */
const TRIES = 3;

/** Keeps a caller for the kind a call was of. One sent again as it was is kept once; another of its name is `taken`. */
export async function keepCaller(
  db: D1Database,
  seen: readonly TeamSeen[],
  { id, caller, tries = TRIES }: { readonly id: string; readonly caller: Caller; readonly tries?: number },
  written: Written,
): Promise<CallerKept> {
  const call = await personOnCall(db, seen, id);
  if (call === null) return { outcome: "nothing" };
  const held = await db
    .prepare(`SELECT ${heldSql("?1")} AS held`)
    .bind(call.person_id)
    .first<string>("held");
  if (held === null) return { outcome: "nothing" };
  const [theirs, places] = JSON.parse(held) as [string, Places];
  const refused = callerRefusal(caller, { name: `${theirs} ${call.name_said ?? ""}`, places: namesOf(places) });
  if (refused !== null) return { outcome: "wrong", why: refused };
  const card = callerAsKept(caller);
  const [kept] = await db.batch([
    db
      .prepare(
        `INSERT INTO call_callers (id, kind_id, name, part, goes_well, kept_by, kept_at)
         SELECT ?3, r.kind_id, ?4, ?5, ?6, ?7, ?8 FROM calls r
         WHERE r.id = ?2 AND r.person_id = ?9 AND ${heldSql("?9")} = ?10 AND ${stillReviewable("?2")}
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        ...[JSON.stringify(seen), id, crypto.randomUUID(), card.name, card.part, card.goes_well],
        ...[written.actor.id, written.now.toISOString(), call.person_id, held],
      ),
    auditStatementWhen(
      db,
      opsEntry(written, "call.keep_caller", { kind: "call_kind", id: call.kind_id }),
      written.now,
      ITS_OWN,
    ),
  ]);
  if (kept?.meta.changes === 1) return { outcome: "done" };
  if ((await personOnCall(db, seen, id))?.person_id !== call.person_id) return { outcome: "nothing" };
  const stands = await standsAs(db, call.kind_id, card, written.actor.id);
  if (stands !== null) return stands;
  // Something of theirs was added since it was read: it is held against that too.
  return tries > 1 ? keepCaller(db, seen, { id, caller, tries: tries - 1 }, written) : { outcome: "nothing" };
}
