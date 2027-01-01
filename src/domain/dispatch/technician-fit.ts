// Which technicians may take a job on the board: those switched on, in its city and out of training, and for a first fit those
// trained to fit (docs/decisions/0117-a-technician-takes-visits-in-their-own-city.md,
// docs/decisions/0119-blackouts-by-city-and-trained-fitters.md,
// docs/decisions/0278-a-technician-in-training-takes-no-visits.md).

import { isAFitting } from "../../config/visit-types.ts";
import { bookingCity, type Technician } from "../booking/occupancy.ts";
import type { LiveJob } from "./dispatch-landing.ts";
import { inTraining, outOfTrainingSql } from "../../policy/training.ts";

/**
 * Why a technician may not take the visit; null where they may. Nobody switched off may, the visit's own technician
 * included, who otherwise always may. Another must be out of training, work in the visit's city, where that is known,
 * and be trained to fit for a first fit.
 */
export async function whyNotThem(
  db: D1Database,
  job: LiveJob,
  technicianId: string,
  /** The day the visit would be theirs, by which they must be out of training. */
  day: string,
): Promise<"switched_off" | "in_training" | "other_city" | "not_trained" | null> {
  const row = await db
    .prepare(
      `SELECT ${bookingCity("?2", "?3")} AS visit_city, t.city AS technician_city, t.active, t.fits_trained,
         t.training_end_date
       FROM technicians t WHERE t.id = ?1`,
    )
    .bind(technicianId, job.service_pincode, job.person_id)
    .first<{
      visit_city: string | null;
      technician_city: string | null;
      active: number;
      fits_trained: number;
      training_end_date: string | null;
    }>();
  if (row?.active === 0) return "switched_off";
  if (technicianId === job.technician_id) return null;
  if (row !== null && inTraining(row.training_end_date, day)) return "in_training";
  const where = row?.visit_city ?? null;
  if (where !== null && row?.technician_city !== where) return "other_city";
  return isAFitting(job.type) && row?.fits_trained !== 1 ? "not_trained" : null;
}

/** One who may take a job, with the day their training ends, for a caller judging more than one day. */
export type RoomTechnician = Technician & { readonly training_until: string | null };

/**
 * Whether they may take the job on `date`, of a week judged a day at a time (roomTechnicians asked for its last day):
 * not on a day they are still in training, as a move there is refused; the job's own technician always may.
 */
export const mayTakeOn = (technician: RoomTechnician, job: LiveJob, date: string): boolean =>
  technician.id === job.technician_id || !inTraining(technician.training_until, date);

/**
 * Who the board offers a job to: its own technician, and the others out of training by `day` who work in its city, or
 * all where it is unknown; for a first fit, only those trained to fit. A test client's visit goes only to a test
 * technician, and a client's to none, as booking keeps them (src/domain/booking/occupancy.ts).
 */
export function roomTechnicians(db: D1Database, job: LiveJob, day: string): Promise<RoomTechnician[]> {
  return db
    .prepare(
      `SELECT t.id, t.name, t.initials, t.training_end_date AS training_until FROM technicians t
       WHERE t.active = 1 AND (t.id = ?1 OR ((${bookingCity("?2", "?3")} IS NULL OR t.city = ${bookingCity("?2", "?3")})
         AND (?4 = 0 OR t.fits_trained = 1) AND ${outOfTrainingSql("t", "?5")}
         AND t.test_record = (SELECT COALESCE(MAX(p.test_record), 0) FROM people p WHERE p.id = ?3)))
       ORDER BY t.name`,
    )
    .bind(job.technician_id, job.service_pincode, job.person_id, isAFitting(job.type) ? 1 : 0, day)
    .all<RoomTechnician>()
    .then((all) => all.results);
}
