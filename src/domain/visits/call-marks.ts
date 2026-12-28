// The marks of a call on a visit in the console (docs/decisions/0476-a-visit-moved-on-a-call.md): that it was booked on
// one, which stays whatever ops change after, and that a call moved it to where it is, which goes once anybody moves it.
// They are staff's alone: a visit's summary, which its client reads too, has none.

/** When the call was, and its ID where the Timeline of the visit's client has it; null while it does not. */
interface OnACall {
  readonly at: string;
  readonly call: string | null;
}

export interface CallMarks {
  readonly booked: OnACall | null;
  /** `was_start`: when the visit was to start before that move. */
  readonly moved: (OnACall & { readonly was_start: string }) | null;
}

/** The call of the hold `h` as OnACall has it, for the visit `a`: its own time, or the hold's while it has none. */
const CALL = `'at', COALESCE(c.placed_at, u.began_at, h.created_at), 'call', IIF(c.person_id = a.person_id
    AND (c.made_to_us = 1 OR (c.placed_at IS NOT NULL AND c.result IS NOT NULL)), c.id, NULL)`;
const ITS_CALL = "LEFT JOIN calls c ON c.id = h.call_id LEFT JOIN calls_to_us u ON u.id = h.call_id";

/** The marks of the visit `a`, a row of appointments, as JSON for callMarksIn. */
export const CALL_MARKS = `json_object(
  'booked', json((SELECT json_object(${CALL}) FROM slot_holds h ${ITS_CALL}
    WHERE h.appointment_id = a.id AND h.call_id IS NOT NULL AND h.moves_appointment_id IS NULL AND h.state = 'booked')),
  'moved', json((SELECT json_object(${CALL}, 'was_start', v.was_start)
    FROM visit_changes v JOIN slot_holds h ON h.id = v.hold_id ${ITS_CALL}
    WHERE v.id = (SELECT m.id FROM visit_changes m WHERE m.appointment_id = a.id AND m.kind = 'moved'
        ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1)
      AND h.call_id IS NOT NULL AND v.now_start = a.window_start
      AND NOT EXISTS (SELECT 1 FROM dispatch_moves d WHERE d.appointment_id = a.id AND d.was_start <> d.now_start
        AND d.created_at > v.created_at))))`;

export const callMarksIn = (json: string): CallMarks => JSON.parse(json) as CallMarks;

/** The marks of each of a client's visits, by its ID. */
export async function callMarksOf(db: D1Database, personId: string): Promise<Map<string, CallMarks>> {
  const { results } = await db
    .prepare(`SELECT a.id, ${CALL_MARKS} AS marks FROM appointments a WHERE a.person_id = ?1`)
    .bind(personId)
    .all<{ id: string; marks: string }>();
  return new Map(results.map(({ id, marks }) => [id, callMarksIn(marks)]));
}
