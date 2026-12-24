// Who has started a flow and has no run yet: the engine enters a run only once its first wait may have come (./pass.ts),
// so a demo done this morning or a visit booked for next week is in none. Each is counted at the wait they will be
// entered at, for showing; and as a draft is published each is entered, to finish on the version they started on.

import type { Logger } from "../../log.ts";
import type { ValueOf } from "../../policy/flow-times.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../policy/job-visibility.ts";
import { problemsOf, type FlowDefinition } from "../../policy/flows.ts";
import { enteredIn, spanOf, type FlowToRun, type Pass, type Source } from "./pass.ts";
import { ENTERED_PER_PASS, entering, enterRuns } from "./runs.ts";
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

/** The waits a source's starts may stand at, and the starts from the first of them on; null where it starts nobody. */
async function startsOf(pass: Pass, flow: FlowToRun, source: Source) {
  const waits = servedBy(pass, flow, source).flatMap(({ wait, by }) => {
    // Nobody starts at a wait that counts from a step: the step is still to come.
    const span = by === "moment" ? spanOf(flow, wait, pass) : null;
    return span === null ? [] : [{ wait, from: span.from }];
  });
  if (waits.length === 0) return null;
  // Null is no lower limit, and each source has its own way of reading it.
  const froms = waits.flatMap((each) => each.from ?? []).toSorted();
  const from = froms.length < waits.length ? null : (froms[0] ?? null);
  const to = new Date(pass.now.getTime() + AHEAD_MS).toISOString();
  return { waits, starts: await source.starts(pass, enteredIn(pass, flow, source, { from, to }), flow) };
}

/** What a source will enter from now on. What has started and may be entered is asked as `entering` asks it (./runs.ts). */
async function comingFrom(pass: Pass, flow: FlowToRun, source: Source): Promise<Coming[]> {
  const found = await startsOf(pass, flow, source);
  if (found === null) return [];
  const { waits, starts } = found;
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

interface OneVersion {
  readonly id: string;
  readonly version: number;
  readonly definition: FlowDefinition;
}

/** A flow by one version of it, with what enters it; nothing does for one the engine cannot walk (./timed.ts). */
const startedOn = (
  reads: ComingReads,
  { id, version, definition }: OneVersion,
): { readonly pass: Pass; readonly flow: FlowToRun; readonly sources: readonly Source[] } => ({
  // No start asks the hour.
  pass: { ...reads, hours: DAY_BEFORE_REMINDER_HOUR, kinds: {} },
  flow: { id, version, versions: new Map([[version, definition]]) },
  sources: problemsOf(definition).length > 0 ? [] : TIMED_SOURCES.filter((source) => source.flow === id),
});

/** Everyone who has started a flow and has no run of it yet, each start once, at the first of the waits it may stand at. */
export async function comingInto(
  reads: ComingReads,
  { on, ...of }: OneVersion & { readonly on: boolean },
): Promise<Coming[]> {
  // The engine enters nobody it has no run of into a flow that is off.
  if (!on) return [];
  const { pass, flow, sources } = startedOn(reads, of);
  const found = (await Promise.all(sources.map((source) => comingFrom(pass, flow, source)))).flat();
  const places = of.definition.steps.map((step) => step.id);
  const first = found.toSorted((a, b) => places.indexOf(a.step) - places.indexOf(b.step));
  return [...Map.groupBy(first, (each) => each.subject_id).values()].flatMap((starts) => starts.slice(0, 1));
}

/**
 * The writes that enter whoever has started by version `of` and had not by `was`, the one in force before it, as where
 * the first wait is longer: by the new one they started before the flow began, so no pass would take them. They start
 * as it does. For the batch that puts the version in force or switches the flow on, after it: both land, or neither.
 */
export async function newlyStarted(
  reads: ComingReads,
  was: OneVersion,
  of: OneVersion,
): Promise<D1PreparedStatement[]> {
  const [old, next] = [startedOn(reads, was), startedOn(reads, of)];
  const writes: D1PreparedStatement[] = [];
  for (const source of next.sources) {
    const [before, now] = [await startsOf(old.pass, old.flow, source), await startsOf(next.pass, next.flow, source)];
    if (before === null || now === null) continue;
    const { results } = await reads.db
      .prepare(
        `SELECT s.subject_id FROM (${now.starts.sql}) s
         WHERE s.came_at <= ?2 AND s.came_at < (SELECT f.begins_at FROM flows f WHERE f.id = ?1)
           AND NOT EXISTS (SELECT 1 FROM flow_runs had WHERE had.flow_id = ?1 AND had.subject_id = s.subject_id)`,
      )
      .bind(of.id, reads.now.toISOString(), null, null, ...now.starts.values)
      .all<{ subject_id: string }>();
    const { sql, values } = before.starts;
    for (let at = 0; at < results.length; at += ENTERED_PER_PASS) {
      const subjects = results.slice(at, at + ENTERED_PER_PASS).map((each) => each.subject_id);
      const started = {
        sql: `SELECT c.person_id, c.subject_kind, c.subject_id, c.event, c.counted_from, c.moment_at, ?3 AS came_at
          FROM (${sql}) c WHERE c.came_at >= (SELECT f.begins_at FROM flows f WHERE f.id = ?1)
            AND EXISTS (SELECT 1 FROM flow_versions v WHERE v.flow_id = ?1 AND v.version = ?2 AND v.live_at IS NOT NULL)
            AND c.subject_id IN (SELECT value FROM json_each(?${String(values.length + 5)}))`,
        values: [...values, JSON.stringify(subjects)],
      };
      writes.push(entering(reads.db, next.flow, started, reads.now));
    }
  }
  return writes;
}

/** Enters each of those on the version in force, before a newer one is and takes them. */
export async function enterStarted(reads: ComingReads, of: OneVersion): Promise<void> {
  const { pass, flow, sources } = startedOn(reads, of);
  for (const source of sources) {
    const found = await startsOf(pass, flow, source);
    if (found === null) continue;
    const { sql, values } = found.starts;
    // ?3 is now (`entering`): a service not due yet has started nothing.
    const started = { sql: `SELECT c.* FROM (${sql}) c WHERE c.came_at <= ?3`, values };
    let entered = 1;
    while (entered > 0) entered = await enterRuns(pass.db, flow, started, pass.now);
  }
}
