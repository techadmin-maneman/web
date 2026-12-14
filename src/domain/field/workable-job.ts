// The job a technician's step is written to, and what the phone has already sent for it (./tech-jobs.ts).

import type { VisitType } from "../../config/visit-types.ts";
import type { AppointmentStatus } from "../visits/visit-status.ts";
import type { OneVisitState } from "../../policy/one-visit.ts";
import { rulesFrom, type CityRules } from "../cities/city-rules.ts";

/** The job the technician may write to now: their own and live. */
export interface WorkableJob {
  readonly id: string;
  readonly personId: string;
  readonly type: VisitType;
  /** Which service of its type it is sold as; null where none is kept. */
  readonly tier: string | null;
  /** Where a consultation and fit in one visit stands; null for any other visit. */
  readonly oneVisit: OneVisitState | null;
  readonly fsmId: string;
  readonly status: AppointmentStatus;
  readonly windowStart: Date;
  readonly technicianId: string;
  /** The city it is in. */
  readonly city: string | null;
  /** The rules its city sets for itself (src/domain/cities/city-rules.ts), read with the job. */
  readonly cityRules: CityRules;
}

export async function workableJob(db: D1Database, jobId: string): Promise<WorkableJob | null> {
  const row = await db
    .prepare(
      `SELECT id, person_id, type, tier, one_visit, fsm_id, status, window_start, technician_id, service_city,
         (SELECT json_group_object(s.key, json(s.value)) FROM city_settings s WHERE s.city = appointments.service_city)
           AS city_rules
       FROM appointments
       -- A draft is no technician's yet, whoever it is with (src/domain/booking/allotment-lock.ts).
       WHERE id = ?1 AND deleted_at IS NULL AND technician_draft = 0`,
    )
    .bind(jobId)
    .first<{
      id: string;
      person_id: string;
      type: VisitType;
      tier: string | null;
      one_visit: OneVisitState | null;
      fsm_id: string;
      status: AppointmentStatus;
      window_start: string;
      technician_id: string | null;
      service_city: string | null;
      city_rules: string | null;
    }>();
  const technicianId = row?.technician_id ?? null;
  if (row === null || technicianId === null) return null;
  return {
    id: row.id,
    personId: row.person_id,
    type: row.type,
    tier: row.tier,
    oneVisit: row.one_visit,
    fsmId: row.fsm_id,
    status: row.status,
    windowStart: new Date(row.window_start),
    technicianId,
    city: row.service_city,
    cityRules: rulesFrom(row.city_rules),
  };
}
