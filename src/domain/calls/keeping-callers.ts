// Keeps a caller to play from a real call (docs/decisions/0465-calls-reviewed.md). The card is its kind's and names
// neither the call nor the person, so it stays once both are gone.

import { callerAsKept, callerRefusal, type Caller, type CallerRefusal } from "../../policy/kept-callers.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import type { TeamSeen } from "./calls-counted.ts";
import { personOnCall, stillReviewable } from "./reviewing-calls.ts";

export type CallerKept =
  { readonly outcome: "done" | "nothing" | "taken" } | { readonly outcome: "wrong"; readonly why: CallerRefusal };

/** Our cities, and what the person's addresses name, those they left too: a caller says none of them. */
async function placesOf(db: D1Database, person: string): Promise<string[]> {
  const [cities, homes] = await db.batch<Readonly<Record<string, string | null>>>([
    db.prepare("SELECT name FROM cities"),
    db
      .prepare("SELECT line1, line2, building, tower, locality, city, landmark FROM addresses WHERE person_id = ?1")
      .bind(person),
  ]);
  return [...(cities?.results ?? []), ...(homes?.results ?? [])]
    .flatMap((row) => Object.values(row))
    .flatMap((place) => place ?? []);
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
