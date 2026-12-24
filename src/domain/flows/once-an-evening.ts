// One reminder of a visit a day, whichever flow sends it (docs/decisions/0445-what-starts-a-flow.md, point 9): a flow that
// went off finishes with whoever it has, and the one in its place takes their visit as it is moved. A message gives way
// only to one that reaches the client, about the same visit on the same day. A flow ops made may start anew as a visit is
// moved, and then its own earlier run counts too.

import { MINUTE_MS } from "../../lib/durations.ts";
import { addDays, indiaDate } from "../../lib/india-time.ts";
import { offsetOf, type ValueOf } from "../../policy/flow-times.ts";
import { actionsAfter, isWait, type Action, type Walkable } from "../../policy/flow-walk.ts";
import type { OpenRun } from "./open-runs.ts";
import { isPromotionSql } from "./promotions.ts";
import { versionOf } from "./runs.ts";
import { definitionOf } from "./sharing.ts";
import { messageKindOf, REMINDER, tellsOfVisit } from "./step-kinds.ts";

/** How long one WhatsApp took may still be refused by it, in minutes: until then, or its delivery, it holds as one queued. */
const REFUSED_WITHIN = 5;

/** How far from the visit a step goes, by each wait before it that leads there. */
const fromVisit = (steps: Walkable["steps"], id: string, valueOf: ValueOf) =>
  steps.flatMap((wait) => {
    if (!isWait(wait) || !("before" in wait.until) || wait.until.before !== "visit") return [];
    const offset = offsetOf(wait, valueOf);
    return offset !== null && actionsAfter(steps, wait).some((step) => step.id === id) ? [offset] : [];
  });

/** How far from the visit's day a step goes, by each wait of days before it; none for any other step. */
const daysFromVisit = (steps: Walkable["steps"], id: string, valueOf: ValueOf): number[] =>
  fromVisit(steps, id, valueOf).flatMap((offset) => ("days" in offset ? [offset.days] : []));

interface Told {
  readonly run: string;
  /** Whether the flow's own, in another run. */
  readonly own: number;
  readonly visit: string;
  readonly kind: string;
  readonly step: string;
  readonly definition: string;
  /** When it was written. */
  readonly at: string;
  /** When the visit was to start as this was written, before any move since. */
  readonly stood: string;
  readonly state: "queued" | "sent";
  readonly promotes: number;
  /** Whether both flows are on, which is ops' choice: each then says its own. */
  readonly together: number;
}

/** When the visit `a` was to start at the time `at`: where its first move since took it from, or where it stands. */
export const stoodAt = (at: string): string =>
  `COALESCE((SELECT moved.was_start FROM (
       SELECT c.created_at, c.was_start FROM visit_changes c WHERE c.appointment_id = a.id AND c.kind = 'moved'
       UNION ALL SELECT d.created_at, d.was_start FROM dispatch_moves d WHERE d.appointment_id = a.id AND d.now_start <> d.was_start) moved
     WHERE moved.created_at > ${at} ORDER BY moved.created_at LIMIT 1), a.window_start)`;

interface Reads {
  readonly db: D1Database;
  readonly now: Date;
  readonly valueOf: ValueOf;
}

/**
 * What other flows have said of the visits a pass is about, read once and only as a reminder is about to go. One that took
 * another's place, as a late move makes, is the same visit, by the day the other stood on.
 */
export class RemindedToday {
  readonly #reads: Reads;
  readonly #flow: string;
  readonly #runs: readonly OpenRun[];
  #told: Promise<readonly Told[]> | null = null;

  constructor(reads: Reads, flow: string, runs: readonly OpenRun[]) {
    this.#reads = reads;
    this.#flow = flow;
    this.#runs = runs;
  }

  /**
   * What another flow, or another run of this one, has said this evening of a run's visit, on the day it now stands on, that
   * a step of the run would say again: `sent`, or `queued` while it may yet be refused. Null for nothing.
   */
  async by({ id, about, now: run }: OpenRun, step: Action, steps: Walkable["steps"]): Promise<Told["state"] | null> {
    const { now, valueOf } = this.#reads;
    const visit = run.moments.visit;
    if (about.kind !== "appointment" || visit === undefined || messageKindOf(step) === null) return null;
    const reminds = messageKindOf(step) === REMINDER;
    const days = daysFromVisit(steps, step.id, valueOf);
    if (days.length === 0 && !reminds) return null;
    this.#told ??= this.#read();
    const stands = indiaDate(visit);
    // One that goes late, as the other was still queued, is of the evening it was for.
    const fors = fromVisit(steps, step.id, valueOf).map((offset) =>
      "days" in offset ? addDays(stands, offset.days) : indiaDate(new Date(visit.getTime() + offset.ms)),
    );
    const evenings = [indiaDate(now), ...fors];
    // The same step is the same message. Another flow's is as good where both tell of the visit, or are one of the code's,
    // unless ops keep both flows on.
    const repeats = ({ kind, own, together, promotes, ...told }: Told): boolean => {
      if (kind === REMINDER && reminds) return true;
      if (own === 1) return told.step === step.id;
      const tells = kind === REMINDER || (kind === "flow_message" && promotes === 0);
      const isSame = kind !== "flow_message" && kind === messageKindOf(step);
      return together === 0 && (isSame || (tells && tellsOfVisit(step)));
    };
    const same = (await this.#told).filter(
      ({ kind, stood, ...told }) =>
        told.run !== id &&
        told.visit === about.id &&
        evenings.includes(indiaDate(new Date(told.at))) &&
        indiaDate(new Date(stood)) === stands &&
        repeats({ kind, stood, ...told }) &&
        // The reminder is one whatever wait leads to it, one of hours before the visit too.
        (kind === REMINDER || daysFromVisit(definitionOf(told.definition)?.steps ?? [], told.step, valueOf).length > 0),
    );
    return same.find(({ state }) => state === "sent")?.state ?? same[0]?.state ?? null;
  }

  async #read(): Promise<readonly Told[]> {
    const { db, now } = this.#reads;
    const visits = this.#runs.flatMap(({ about }) => (about.kind === "appointment" ? [about.id] : []));
    const { results } = await db
      .prepare(
        `WITH RECURSIVE same (visit, id) AS (
           SELECT given.value, given.value FROM json_each(?1) given
           UNION SELECT same.visit, c.appointment_id FROM same JOIN slot_holds h ON h.appointment_id = same.id
             JOIN visit_changes c ON c.person_id = h.person_id AND c.hold_id = h.id AND c.kind = 'replaced')
         SELECT o.id AS run, o.flow_id = ?2 AS own, same.visit, m.kind, m.flow_step AS step, v.definition, m.created_at AS at,
           CASE WHEN m.state = 'sent' AND m.delivered_at IS NULL AND m.sent_at > ?3 THEN 'queued' ELSE m.state END AS state,
           ${stoodAt("m.created_at")} AS stood, ${isPromotionSql("m")} AS promotes,
           f.is_on = 1 AND (SELECT me.is_on FROM flows me WHERE me.id = ?2) = 1 AS together
         FROM same JOIN outbound_messages m ON m.subject_id = same.id AND m.subject_kind = 'appointment'
           JOIN appointments a ON a.id = m.subject_id
           JOIN flow_runs o ON o.id = m.flow_run_id
           JOIN flows f ON f.id = o.flow_id AND (o.flow_id <> ?2 OR f.made_at IS NOT NULL)
           JOIN flow_versions v ON v.flow_id = o.flow_id AND v.version = ${versionOf("o")}
         WHERE m.state IN ('queued', 'sent')`,
      )
      .bind(
        JSON.stringify([...new Set(visits)]),
        this.#flow,
        new Date(now.getTime() - REFUSED_WITHIN * MINUTE_MS).toISOString(),
      )
      .all<Told>();
    return results;
  }
}
