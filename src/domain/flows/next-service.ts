// The reminder of the next service, as the engine enters and reads it (docs/decisions/0439-the-flow-engine.md): one a last
// visit, from the days before its service falls due until the client is at risk, while nothing is booked. What it says is
// chosen as it goes (src/domain/visits/next-visit.ts).

import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { NEXT_VISIT_DAY_BOUNDS, remindedIfDoneBetween } from "../../policy/next-visit.ts";
import { SERVICE_EVERY_DAYS } from "../../policy/packages.ts";
import { cadenceRange, everyDaysSql } from "../booking/packages.ts";
import { bookedSinceSql, SERVICE_FOLLOWS } from "../visits/next-visit.ts";
import { daysBefore } from "./after-visit.ts";
import { firstWaitSql } from "./first-wait.ts";
import type { FlowToRun, Pass, Source } from "./pass.ts";

/** The day the service after visit `a` of client `p` falls due, by their cadence as it stands. */
const DUE_DAY = `date(a.window_start, '+330 minutes', '+' || ${everyDaysSql("p.package", "p.service_every_days")} || ' days')`;
/** The start of that day in India, as the instants kept are written. */
export const DUE_AT = `strftime('%Y-%m-%dT%H:%M:%fZ', ${DUE_DAY}, '-330 minutes')`;

/** Whether the service after visit `a` is past due, by India's day `today`; never so of a visit no service follows. */
export const overdueSql = (today: string): string => `(${SERVICE_FOLLOWS} AND ${DUE_DAY} < ${today})`;

/** When a client came to be due: the first day the reminder may go, or the close of the visit where that came after it. */
const cameDueAt = (flow: FlowToRun, pass: Pass): string => `MAX(${firstWaitSql(DUE_AT, flow, pass)}, a.synced_at)`;

/** The same for a flow ops made, which names no day of its own: the days ahead ops set, from `hour`. */
export const cameDueFrom = ({ valueOf }: Pass, hour: number): string => {
  const days = valueOf({ setting: "booking_days", key: "reminder_before_due" }) ?? 0;
  return `MAX(strftime('%Y-%m-%dT%H:%M:%fZ', ${DUE_DAY}, '-${String(days)} days', '${String(hour * 60 - 330)} minutes'), a.synced_at)`;
};

const startOf = (day: string): string => indiaInstant(day, "00:00").toISOString();

export const NEXT_SERVICE: Source = {
  flow: "next",
  waits: ["before_due", "past_due"],
  // The visits done in the widest range any cadence reads, each then held to its own client's due day.
  starts: async (pass, { from, to }, flow) => {
    const { db, now } = pass;
    const due = { from: indiaDate(new Date(from ?? 0)), to: addDays(indiaDate(new Date(to)), -1) };
    const done = remindedIfDoneBetween(indiaDate(now), due, await cadenceRange(db));
    return {
      sql: `SELECT a.person_id, 'appointment' AS subject_kind, a.id AS subject_id, 'service_due' AS event,
          a.window_start AS counted_from, ${DUE_AT} AS moment_at, ${cameDueAt(flow, pass)} AS came_at
        FROM appointments a JOIN people p ON p.id = a.person_id
        WHERE ${SERVICE_FOLLOWS} AND a.window_start >= ?5 AND a.window_start < ?6 AND p.erased_at IS NULL
          AND ${DUE_AT} >= ?7 AND ${DUE_AT} < ?8 AND NOT ${bookedSinceSql("?9")}`,
      values: [startOf(done.from), startOf(addDays(done.to, 1)), from ?? "", to, now.toISOString()],
    };
  },
  reads: ({ now }, bind) => ({
    joins: "JOIN appointments a ON a.id = r.subject_id",
    stands: `a.window_start = r.counted_from AND ${SERVICE_FOLLOWS} AND p.erased_at IS NULL`,
    city: "a.service_city",
    moment: { name: "service_due", sql: DUE_AT },
    facts: {
      booked_since: bookedSinceSql(bind(now.toISOString())),
      service_overdue: overdueSql(bind(indiaDate(now))),
    },
  }),
  // The cadence may change while a run is open, and the day the service falls due with it.
  momentMoves: SERVICE_EVERY_DAYS.max,
  gone: "ever",
  // Past the longest cadence and the most days to at risk, no change of either makes a service due again.
  closesBefore: (pass) => daysBefore(pass, SERVICE_EVERY_DAYS.max + NEXT_VISIT_DAY_BOUNDS.at_risk_after_due.max),
};
