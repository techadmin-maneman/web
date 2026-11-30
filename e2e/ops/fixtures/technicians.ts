// Technicians: the roster, the phones the board does not draw, leave, and what
// each technician has finished.

import type { OpsReply } from "../answer.ts";

type Roster = OpsReply<"/api/technicians">;
type Technician = Roster["technicians"][number];

const technician = (
  n: number,
  name: string,
  initials: string,
  zone: string | null,
  devices: Technician["devices"],
  leave: Technician["leave"] = [],
  city: string | null = "Gurgaon",
): Technician => ({
  id: `88000000-0000-4000-8000-00000000000${String(n)}`,
  name,
  initials,
  zone,
  city,
  mobile: `+9198100000${String(n).padStart(2, "0")}`,
  fits_trained: true,
  training_end_date: null,
  start_date: null,
  // Imran's two visits to come, which switching them off leaves with nobody.
  visits_to_come: n === 1 ? 2 : 0,
  sign_in_stopped_at: null,
  out_of_codes: false,
  devices,
  leave,
  hours: [],
  home: null,
  radius_km: null,
  frappe_url: null,
});

export const TECHNICIANS = {
  technicians: [
    technician(1, "Imran Qureshi", "IQ", "Sec 40–65", [
      {
        device_id: "a41c09e27f3b",
        label: "Chrome on Android",
        last_seen_at: "2027-09-22T05:00:00.000Z",
        revoked_at: null,
        signed_in: true,
      },
      {
        device_id: "5d20be8c61a9",
        label: "Safari on iPhone",
        last_seen_at: "2027-08-04T05:00:00.000Z",
        revoked_at: "2027-08-05T05:00:00.000Z",
        signed_in: false,
      },
    ]),
    technician(
      2,
      "Sandeep Yadav",
      "SY",
      "Sec 1–39",
      // Signed out on their own: not revoked, and no session live.
      [
        {
          device_id: "c7e4f1a8902d",
          label: null,
          last_seen_at: "2027-09-21T05:00:00.000Z",
          revoked_at: null,
          signed_in: false,
        },
      ],
      // Leave ops recorded here, which the dispatch board reads from the same rows (ADR 0062).
      [
        {
          id: "89000000-0000-4000-8000-000000000001",
          from: "2027-10-02",
          to: "2027-10-06",
          from_time: null,
          to_time: null,
          note: "Family wedding",
        },
      ],
    ),
    // Nobody has given them a city yet, so only national staff see them.
    technician(3, "Faizan Ali", "FA", null, [], [], null),
  ],
  switched_off: [],
  default_radius_km: 10,
  cities: ["Gurgaon", "Delhi", "Noida", "Faridabad", "Ghaziabad", "Mumbai", "Bengaluru"],
} satisfies Roster;

/** A technician ops switched off, who cannot sign in and is booked for nothing. */
export const RAVI = {
  id: "88000000-0000-4000-8000-000000000004",
  name: "Ravi Kumar",
  zone: "Sec 66–80",
  city: "Gurgaon",
  mobile: "+919810000004",
  fits_trained: true,
  training_end_date: null,
  start_date: null,
  visits_to_come: 0,
} satisfies Roster["switched_off"][number];

export const TECHNICIAN_ADDED = { id: "88000000-0000-4000-8000-000000000005" } satisfies OpsReply<
  "/api/technicians",
  "post",
  201
>;

/** The visits a technician switched off no longer holds: one with a client, and one with none on our records. */
export const SWITCHED_OFF = {
  visits: [
    {
      appointment_id: "78000000-0000-4000-8000-000000000101",
      starts_at: "2027-09-24T04:30:00.000Z",
      type: "service",
      client: "Rohit Malhotra",
    },
    {
      appointment_id: "78000000-0000-4000-8000-000000000102",
      starts_at: "2027-09-27T09:30:00.000Z",
      type: "consultation",
      client: null,
    },
  ],
} satisfies OpsReply<"/api/technicians/{id}/deactivate", "post">;

/** Leave recorded over no booked job; `jobs` lists those it falls on. */
export const LEAVE_RECORDED = { id: "89000000-0000-4000-8000-000000000002", jobs: [] } satisfies OpsReply<
  "/api/technicians/{id}/leave",
  "post"
>;

/** Sandeep's leave as their page reads it, with a job still booked on its days that ops have yet to move. */
export const SANDEEP_LEAVE = {
  leave: [
    {
      id: "89000000-0000-4000-8000-000000000001",
      from: "2027-10-02",
      to: "2027-10-06",
      from_time: null,
      to_time: null,
      note: "Family wedding",
      jobs: [
        {
          appointment_id: "22000000-0000-4000-8000-000000000001",
          starts_at: "2027-10-04T05:00:00.000Z",
          type: "service",
          client: "Rohit Malhotra",
        },
      ],
    },
  ],
} satisfies OpsReply<"/api/technicians/{id}/leave">;

export const NO_LEAVE = { leave: [] } satisfies OpsReply<"/api/technicians/{id}/leave">;

export const LEAVE_CANCELLED = { cancelled: true } satisfies OpsReply<
  "/api/technicians/{id}/leave/{leave}/cancel",
  "post"
>;

/**
 * What each of them has finished, over the quarter the route counts by default.
 * Faizan's is the board's own line, "18 minutes over on services", against the
 * 90 minutes a service visit is planned for; Sandeep's average is of fewer jobs
 * than they finished, because the phone timed only thirty of them.
 */
export const TECHNICIAN_WORK = {
  from: "2027-06-24",
  to: "2027-09-23",
  technicians: [
    {
      technician_id: "88000000-0000-4000-8000-000000000001",
      jobs: 48,
      timed_jobs: 48,
      on_time_jobs: 46,
      average_minutes: 84,
      average_planned_minutes: 90,
      runs_over: false,
    },
    {
      technician_id: "88000000-0000-4000-8000-000000000002",
      jobs: 34,
      timed_jobs: 30,
      on_time_jobs: 30,
      average_minutes: 91,
      average_planned_minutes: 90,
      runs_over: false,
    },
    {
      technician_id: "88000000-0000-4000-8000-000000000003",
      jobs: 29,
      timed_jobs: 29,
      on_time_jobs: 25,
      average_minutes: 108,
      average_planned_minutes: 90,
      runs_over: true,
    },
  ],
} satisfies OpsReply<"/api/technicians/work">;
