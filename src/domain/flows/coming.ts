// Who has started a flow and has no run yet: the engine enters a run only once its first wait may have come (./pass.ts),
// so a demo done this morning or a visit booked for next week is in none. Each is counted at the wait they will be
// entered at. Read for showing alone: nothing is entered here.

import type { Logger } from "../../log.ts";
import type { ValueOf } from "../../policy/flow-times.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../policy/job-visibility.ts";
import { problemsOf, type FlowDefinition } from "../../policy/flows.ts";
import { spanOf, type FlowToRun, type Pass, type Source } from "./pass.ts";
import { servedBy } from "./served.ts";
import { TIMED_SOURCES } from "./sources.ts";

/** Past any visit booked, service due or credit's end. */
const AHEAD_MS = 2 * 365 * 86_400_000;

export interface ComingReads {
  readonly db: D1Database;
  readonly now: Date;
  readonly log: Logger;
  readonly valueOf: ValueOf;
}

/** Someone a pass will enter, and the wait they will stand at. */
export interface Coming {
  readonly person_id: string;
  readonly subject_id: string;
  readonly step: string;
}

type Start = Omit<Coming, "step"> & { readonly moment_at: string };

/** What a source will enter from now on. What has started and may be entered is asked as `entering` asks it (./runs.ts). */
async function comingFrom(pass: Pass, flow: FlowToRun, source: Source): Promise<Coming[]> {
  const waits = servedBy(pass, flow, source).flatMap(({ wait, by }) => {
    // Nobody starts at a wait that counts from a step: the step is still to come.
    const span = by === "moment" ? spanOf(flow, wait, pass) : null;
    return span === null ? [] : [{ wait, from: span.from }];
  });
  if (waits.length === 0) return [];
  // Null is no lower limit, and each source has its own way of reading it.
  const froms = waits.flatMap((each) => each.from ?? []).toSorted();
  const from = froms.length < waits.length ? null : (froms[0] ?? null);
  const to = new Date(pass.now.getTime() + AHEAD_MS).toISOString();
  const starts = await source.starts(pass, { from, to });
  const { results } = await pass.db
    .prepare(
      `SELECT s.person_id, s.subject_id, s.moment_at FROM (${starts.sql}) s
       WHERE s.came_at <= ?2
         AND NOT EXISTS (SELECT 1 FROM flow_runs r WHERE r.flow_id = ?1 AND r.subject_id = s.subject_id
           AND r.counted_from = s.counted_from AND r.outcome IS NOT 'superseded')
         AND (s.came_at >= (SELECT f.begins_at FROM flows f WHERE f.id = ?1)
           OR EXISTS (SELECT 1 FROM flow_runs had WHERE had.flow_id = ?1 AND had.subject_id = s.subject_id))`,
    )
    .bind(flow.id, pass.now.toISOString(), null, null, ...starts.values)
    .all<Start>();
  return results.flatMap(({ person_id, subject_id, moment_at: moment }) => {
    const at = waits.find((each) => each.from === null || moment >= each.from);
    return at === undefined ? [] : [{ person_id, subject_id, step: at.wait }];
  });
}

/** Everyone who has started a flow and has no run of it yet, each start once, at the first of the waits it may stand at. */
export async function comingInto(
  { db, now, log, valueOf }: ComingReads,
  flow: { readonly id: string; readonly on: boolean; readonly version: number; readonly definition: FlowDefinition },
): Promise<Coming[]> {
  const { id, on, version, definition } = flow;
  // The engine enters nobody it has no run of into a flow that is off, and nobody into one it cannot walk (./timed.ts).
  if (!on || problemsOf(definition).length > 0) return [];
  const pass: Pass = {
    db,
    now,
    log,
    // No start asks the hour.
    hours: DAY_BEFORE_REMINDER_HOUR,
    valueOf,
    kinds: {},
  };
  const entered: FlowToRun = { id, version, versions: new Map([[version, definition]]) };
  const sources = TIMED_SOURCES.filter((source) => source.flow === id);
  const found = (await Promise.all(sources.map((source) => comingFrom(pass, entered, source)))).flat();
  const places = definition.steps.map((step) => step.id);
  const first = found.toSorted((a, b) => places.indexOf(a.step) - places.indexOf(b.step));
  return [...Map.groupBy(first, (each) => each.subject_id).values()].flatMap((starts) => starts.slice(0, 1));
}
