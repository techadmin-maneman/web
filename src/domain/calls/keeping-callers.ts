// Keeps a caller to play from a real call (docs/decisions/0465-calls-reviewed.md). The card is its kind's and names
// neither the call nor the person, so it stays once both are gone.

import { callerAsKept, callerRefusal, type Caller, type CallerRefusal } from "../../policy/kept-callers.ts";
import { ELSEWHERE } from "../../policy/leads.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import type { TeamSeen } from "./calls-counted.ts";
import { personOnCall, stillReviewable } from "./reviewing-calls.ts";

export type CallerKept =
  { readonly outcome: "done" | "nothing" | "taken" } | { readonly outcome: "wrong"; readonly why: CallerRefusal };

/** Whether a pincode is one we were ever given of the person bound at ?1: an address's, a visit's, or one they asked about. */
const IS_THEIRS = [
  "SELECT pincode FROM people WHERE id = ?1",
  ...["addresses", "leads", "waitlist_entries", "slot_holds", "consultation_requests"].map(
    (table) => `SELECT pincode FROM ${table} WHERE person_id = ?1`,
  ),
  "SELECT service_pincode FROM appointments WHERE person_id = ?1",
]
  .map((given) => `pincode IN (${given})`)
  .join(" OR ");
/** Delhi's districts that are a word of their own, and no place alone. */
const SIDES = "'CENTRAL', 'EAST', 'NORTH', 'SOUTH', 'WEST'";
/** What a post office is called after its place: "Saket SO". */
const OFFICE = /\s+(?:[SBHP]\.?|GP)O\.?$/i;

/**
 * Our cities, one of which is a lead's or a visit's, and every other place we hold of the person, those they left too:
 * what their addresses name, the city they wait for or staff set, and what their pincodes are of. A caller says none.
 */
async function placesOf(db: D1Database, person: string): Promise<string[]> {
  const of = (sql: string) => db.prepare(sql).bind(person);
  const all = await db.batch<Readonly<Record<string, string | null>>>([
    db.prepare("SELECT name FROM cities"),
    of("SELECT line1, line2, building, tower, locality, city, landmark FROM addresses WHERE person_id = ?1"),
    of(`SELECT NULLIF(said_city, '${ELSEWHERE}') AS city FROM people WHERE id = ?1`),
    of("SELECT city FROM waitlist_entries WHERE person_id = ?1"),
    of(`SELECT area FROM serviceable_pincodes WHERE ${IS_THEIRS}`),
    of(`SELECT IIF(district IN (${SIDES}), NULL, district) AS district, office_names FROM pincode_directory
        WHERE ${IS_THEIRS}`),
  ]);
  return all
    .flatMap(({ results }) => results.flatMap((row) => Object.values(row)))
    .flatMap((place) => place?.split(";") ?? [])
    .map((place) => place.replace(OFFICE, ""));
}

/** Keeps a caller for the kind a call was of. One sent again as it was is kept once; another of its name is `taken`. */
export async function keepCaller(
  db: D1Database,
  seen: readonly TeamSeen[],
  { id, caller }: { readonly id: string; readonly caller: Caller },
  written: Written,
): Promise<CallerKept> {
  const call = await personOnCall(db, seen, id);
  if (call === null) return { outcome: "nothing" };
  const theirs = `${call.person} ${call.name_said ?? ""}`;
  const refused = callerRefusal(caller, { name: theirs, places: await placesOf(db, call.person_id) });
  if (refused !== null) return { outcome: "wrong", why: refused };
  const { name, part, goes_well } = callerAsKept(caller);
  const [kept] = await db.batch([
    db
      .prepare(
        `INSERT INTO call_callers (id, kind_id, name, part, goes_well, kept_by, kept_at)
         SELECT ?3, r.kind_id, ?4, ?5, ?6, ?7, ?8 FROM calls r
         WHERE r.id = ?2 AND r.person_id = ?9 AND ${stillReviewable("?2")} ON CONFLICT DO NOTHING`,
      )
      .bind(
        ...[JSON.stringify(seen), id, crypto.randomUUID(), name, part, goes_well],
        ...[written.actor.id, written.now.toISOString(), call.person_id],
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
  const same = await db
    .prepare(
      "SELECT 1 FROM call_callers WHERE kind_id = ?1 AND name = ?2 AND part = ?3 AND goes_well = ?4 AND kept_by = ?5",
    )
    .bind(call.kind_id, name, part, goes_well, written.actor.id)
    .first();
  return { outcome: same === null ? "taken" : "done" };
}
