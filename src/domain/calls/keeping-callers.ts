// Keeps a caller to play from a real call (docs/decisions/0465-calls-reviewed.md). The card is its kind's and names
// neither the call nor the person, so it stays once both are gone.

import { callerAsKept, callerRefusal, type Caller, type CallerRefusal } from "../../policy/kept-callers.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import type { TeamSeen } from "./calls-counted.ts";
import { personOnCall } from "./reviewing-calls.ts";

export type CallerKept =
  { readonly outcome: "done" | "nothing" | "taken" } | { readonly outcome: "wrong"; readonly why: CallerRefusal };

/** Our cities, and what the person's addresses name: a caller says none of them. */
async function placesOf(db: D1Database, person: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT name AS place FROM cities
       UNION SELECT city FROM addresses WHERE person_id = ?1 UNION SELECT locality FROM addresses WHERE person_id = ?1
       UNION SELECT building FROM addresses WHERE person_id = ?1 UNION SELECT landmark FROM addresses WHERE person_id = ?1`,
    )
    .bind(person)
    .all<{ place: string | null }>();
  return results.flatMap(({ place }) => place ?? []);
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
  const refused = callerRefusal(caller, { name: call.person, places: await placesOf(db, call.person_id) });
  if (refused !== null) return { outcome: "wrong", why: refused };
  const { name, part, goes_well } = callerAsKept(caller);
  const [kept] = await db.batch([
    db
      .prepare(
        `INSERT INTO call_callers (id, kind_id, name, part, goes_well, kept_by, kept_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), call.kind_id, name, part, goes_well, written.actor.id, written.now.toISOString()),
    auditStatementWhen(
      db,
      opsEntry(written, "call.keep_caller", { kind: "call_kind", id: call.kind_id }),
      written.now,
      ITS_OWN,
    ),
  ]);
  if (kept?.meta.changes === 1) return { outcome: "done" };
  const same = await db
    .prepare(
      "SELECT 1 FROM call_callers WHERE kind_id = ?1 AND name = ?2 AND part = ?3 AND goes_well = ?4 AND kept_by = ?5",
    )
    .bind(call.kind_id, name, part, goes_well, written.actor.id)
    .first();
  return { outcome: same === null ? "taken" : "done" };
}
