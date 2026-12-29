// What came of the visits asked for on a call to us (docs/decisions/0476-a-visit-moved-on-a-call.md), as its line on the
// Timeline says it: the visit it booked or moved, as that stands, and what they were told is so and is not.

import type { VisitType } from "../../config/visit-types.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { paidNotBooked } from "../booking/hold-stages.ts";
import { ledTo, ledToSql, type LedTo, type LedToRow } from "./call-tasks.ts";
import { PUT_RIGHT, TOLD_BOOKED, TOLD_MOVED } from "./late-yes-tasks.ts";

/** Care's two tasks for what somebody was told on a call and is not so. */
export const TOLD_LATE = ["told_booked", "told_moved"] as const;

export interface VisitOfCall {
  readonly did: "booked" | "moved";
  readonly type: VisitType;
  /** When it starts now, whoever changed it since. */
  readonly starts_at: string;
  readonly cancelled: boolean;
}

/** Whether the hold `h` stands, booked or on its way to be: one let go booked and moved nothing. */
const STANDS = `(h.state = 'booked' OR ${paidNotBooked("h")})`;

/** Of the call `c`, the visit it booked, else the one it moved last, as VisitOfCall in JSON; null where it did neither. */
const visitOfCallSql = (c: string): string =>
  `(SELECT json_object('did', IIF(h.moves_appointment_id IS NULL, 'booked', 'moved'), 'type', COALESCE(a.type, h.type),
      'starts_at', IIF(h.state = 'booked', COALESCE(a.window_start, h.starts_at), h.starts_at),
      'cancelled', json(IIF(a.status = 'cancelled', 'true', 'false')))
    FROM slot_holds h LEFT JOIN appointments a ON a.id = COALESCE(h.appointment_id, h.moves_appointment_id)
    WHERE h.call_id = ${c}.id AND h.person_id = ${c}.person_id AND ${STANDS}
    ORDER BY h.moves_appointment_id IS NOT NULL, h.created_at DESC LIMIT 1)`;

/**
 * Those of the person ?3 as the board has them, one past its lapse closed; then those that left it, but where it was put
 * right since, by whomever, or the call has since got them the very time. `?1`: now; `?2`: the lapse days ago.
 */
const TOLD = `SELECT t.id, t."group", t.since >= ?2 AS open FROM (${TOLD_BOOKED} UNION ALL ${TOLD_MOVED}) t WHERE t.person_id = ?3
  UNION ALL
  SELECT x.subject_id, x.task_group, 0 FROM task_exits x JOIN (SELECT l.*, ?3 AS person_id FROM late_yeses l) y ON y.call_id = x.subject_id
  WHERE x.task_group IN (${TOLD_LATE.map((group) => `'${group}'`).join(", ")})
    AND x.subject_id IN (SELECT id FROM calls WHERE person_id = ?3 AND made_to_us = 1)
    AND NOT ${PUT_RIGHT}
    AND NOT EXISTS (SELECT 1 FROM slot_holds h WHERE h.call_id = y.call_id AND h.starts_at = y.starts_at
      AND h.confirmed_at >= y.asked_at AND ${STANDS})`;

export interface ToldLate {
  readonly group: (typeof TOLD_LATE)[number];
  readonly open: boolean;
}

/** What the person was told is so on each call, by its ID, and whether it is Care's to put right still. */
export async function toldLateOf(
  db: D1Database,
  personId: string,
  { now, lapseDays }: { readonly now: Date; readonly lapseDays: number },
): Promise<Map<string, ToldLate>> {
  const { results } = await db
    .prepare(TOLD)
    .bind(now.toISOString(), new Date(now.getTime() - lapseDays * DAY_MS).toISOString(), personId)
    .all<{ id: string; group: ToldLate["group"]; open: number }>();
  // An open one comes last, over the exit of the same task before it came back.
  return new Map(
    results.sort((a, b) => a.open - b.open).map(({ id, group, open }) => [id, { group, open: open === 1 }]),
  );
}

/** What a call to us left behind, for its line on the Timeline and in the chat: Care's tasks, and the visit it booked or moved. */
export interface CameOfCall {
  readonly led_to: (LedTo | ToldLate)[];
  readonly visit: VisitOfCall | null;
}
/** The same of the call `c`, but for what they were told late (toldLateOf). */
export const cameOfCallSql = (c: string): string => `${ledToSql(c)}, ${visitOfCallSql(c)} AS visit`;
export type CameOfCallRow = LedToRow & { readonly id: string; readonly visit: string | null };

export const cameOfCall = (call: CameOfCallRow, told: ReadonlyMap<string, ToldLate>): CameOfCall => ({
  led_to: [told.get(call.id) ?? [], ledTo(call)].flat(),
  visit: call.visit === null ? null : (JSON.parse(call.visit) as VisitOfCall),
});
