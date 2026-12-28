// What somebody said yes to on a call and was told WhatsApp will confirm (docs/decisions/0476-a-visit-moved-on-a-call.md), as our
// answer could wait no longer. It is kept as it is told, before anything else can fail, and Care are told of one that cannot be.

import { ALERT_WORDS } from "../../config/alert-words.ts";
import { HOUR_MS } from "../../lib/durations.ts";
import { personOfNumberSql, standingRecordSql } from "../../lib/second-numbers.ts";
import { within } from "../../lib/within.ts";
import type { Logger } from "../../log.ts";
import type { AlertOnce } from "../platform/alerts.ts";

export interface LateYes {
  readonly callId: string;
  readonly what: "demo" | "move";
  /** The start they said yes to. */
  readonly startsAt: string;
  /** When the request came in. */
  readonly askedAt: string;
}

/** What the work comes to know of it, before or after it is kept. */
export interface KnownOfIt {
  visit?: { readonly id: string; readonly start: string };
  isTaken?: boolean;
  personId?: string;
}

/** What runs after an answer is ended about 30 seconds on: when each try begins, and how long it is given. */
export const LATE_YES_TRIES = { at: [0, 5_000, 12_000], eachMs: 4_000 } as const;

export const callNotKept = (callId: string): string => `call_yes_not_kept:${callId}`;

const keep = (db: D1Database, yes: LateYes, known: KnownOfIt): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO late_yeses (call_id, what, starts_at, asked_at, why, visit_id, was_start) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (call_id) DO UPDATE SET what = excluded.what, starts_at = excluded.starts_at, asked_at = excluded.asked_at,
         why = excluded.why, visit_id = excluded.visit_id, was_start = excluded.was_start
       WHERE excluded.asked_at > asked_at`,
    )
    .bind(yes.callId, yes.what, yes.startsAt, yes.askedAt, ...valuesOf(known));

const valuesOf = ({ visit, isTaken }: KnownOfIt) =>
  [isTaken === true ? "taken" : null, visit?.id ?? null, visit?.start ?? null] as const;

/** Never an insert, so that a slow request brings back no row taken out or erased since. */
const fillIn = (db: D1Database, { callId, askedAt }: LateYes, known: KnownOfIt): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE late_yeses SET why = COALESCE(?3, why), visit_id = COALESCE(?4, visit_id), was_start = COALESCE(?5, was_start)
       WHERE call_id = ?1 AND asked_at = ?2`,
    )
    .bind(callId, askedAt, ...valuesOf(known));

/** Takes out one whose very time was asked for again since, on the same call, and answered in time: they know what came of it. */
export const answeredInTime = (
  db: D1Database,
  { callId, startsAt, askedAt }: Omit<LateYes, "what">,
): Promise<unknown> =>
  db
    .prepare("DELETE FROM late_yeses WHERE call_id = ?1 AND starts_at = ?2 AND asked_at < ?3")
    .bind(callId, startsAt, askedAt)
    .run();

/** Whether Care were told of the call `call` by an alert, open or resolved. */
const toldOf = (call: string): string =>
  `EXISTS (SELECT 1 FROM alerts WHERE key = '${callNotKept("")}' || ${call} AND told_at IS NOT NULL)`;

/** Lets go of those of calls to us that are settled on nobody, once Care were told: no task can be made of one. */
export const letGoOfTold = (db: D1Database): D1PreparedStatement =>
  db.prepare(
    `DELETE FROM late_yeses WHERE EXISTS (SELECT 1 FROM calls_to_us h WHERE h.id = call_id AND h.settled_at IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = call_id) AND ${toldOf("call_id")}`,
  );

/** How long a call to us may go unsettled before what was said yes to on it is Care's all the same. */
export const UNSETTLED_FOR_MS = HOUR_MS;

/** Whose the call to us `h` is while it is not settled: the record its number was let go by, else the one that has it. */
export const heardFromSql = (h: string): string =>
  `IIF(${h}.let_go_by IS NULL, ${personOfNumberSql(`${h}.mobile_e164`)}, ${standingRecordSql(`${h}.let_go_by`)})`;

/** Tells Care, once, of each on a call to us that nobody's record has: settled on nobody, or an hour on with nobody known. */
export async function tellOfNobodys(db: D1Database, alertOnce: AlertOnce, now: Date): Promise<void> {
  const { results } = await db
    .prepare(
      `SELECT y.call_id AS id FROM late_yeses y JOIN calls_to_us h ON h.id = y.call_id
       WHERE NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = y.call_id) AND NOT ${toldOf("y.call_id")}
         AND (h.settled_at IS NOT NULL OR y.asked_at <= ?1 AND ${heardFromSql("h")} IS NULL)`,
    )
    .bind(new Date(now.getTime() - UNSETTLED_FOR_MS).toISOString())
    .all<{ id: string }>();
  for (const { id } of results) await alertOnce({ key: callNotKept(id), message: ALERT_WORDS.call_yes_not_kept() });
}

interface Keeping {
  readonly db: D1Database;
  readonly alertOnce: AlertOnce;
  readonly log: Logger;
  /** Filled in by the work as it goes on. */
  readonly known: KnownOfIt;
  /** Done once the work is, whatever came of it. */
  readonly worked: Promise<unknown>;
  readonly tries?: { readonly at: readonly number[]; readonly eachMs: number };
}

/** Keeps it, and what is known of it once the work is done; it never throws. */
export async function keepLateYes(yes: LateYes, keeping: Keeping): Promise<void> {
  const { db, alertOnce, log, known, worked, tries = LATE_YES_TRIES } = keeping;
  const began = Date.now();
  for (const at of tries.at) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, at - (Date.now() - began))));
    try {
      await within(tries.eachMs, keep(db, yes, known).run());
    } catch (error) {
      log.warn("call_yes_not_kept", { call: yes.callId, error });
      continue;
    }
    await worked;
    await fillIn(db, yes, known)
      .run()
      .catch((error: unknown) => {
        log.warn("call_yes_not_filled_in", { call: yes.callId, error });
      });
    return;
  }
  const link = known.personId === undefined ? {} : { link: `/clients/${known.personId}` };
  await alertOnce({ key: callNotKept(yes.callId), message: ALERT_WORDS.call_yes_not_kept(), ...link });
}
