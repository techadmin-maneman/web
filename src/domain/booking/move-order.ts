// Two moves of one visit (docs/decisions/0476-a-visit-moved-on-a-call.md): the last one asked for stands, however they land.
// A move counts from when it was asked for: the moment its hold was confirmed.

import { statusIn, VISIT_LIVE, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { visitBegun } from "../visits/visit-begun.ts";
import { paidNotBooked } from "./hold-stages.ts";

/** Whether a move of visit `a` asked for after `saidAt` is booked already. */
export const movedLater = (saidAt: string): string =>
  `EXISTS (SELECT 1 FROM slot_holds later WHERE later.appointment_id = a.id AND later.moves_appointment_id = a.id
     AND later.state = 'booked' AND later.confirmed_at > ${saidAt})`;

/** Whether visit `a` can still be moved by a move asked for at `saidAt`: not begun, and by none asked for later. */
export const movableBy = (saidAt: string): string =>
  `${statusIn("a.status", VISIT_NOT_BEGUN)} AND a.deleted_at IS NULL AND NOT ${visitBegun("a")} AND NOT ${movedLater(saidAt)}`;

/**
 * Refuses the batch where the visit a call's hold moves is no longer as it was looked at, at `start`, or another move of it
 * waits to be booked: a hold is never without its person. So one asked for twice never takes a second technician's time.
 */
export const movedSinceRead = (db: D1Database, holdId: string, start: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE slot_holds SET person_id = NULL WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM appointments a
         WHERE a.id = slot_holds.moves_appointment_id AND a.person_id = slot_holds.person_id AND a.window_start = ?2
           AND ${statusIn("a.status", VISIT_LIVE)} AND ${movableBy("slot_holds.confirmed_at")}
           AND NOT EXISTS (SELECT 1 FROM slot_holds other WHERE other.moves_appointment_id = a.id
             AND other.id <> slot_holds.id AND ${paidNotBooked("other")}))`,
    )
    .bind(holdId, start.toISOString());
