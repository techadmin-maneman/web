// Puts people whose demo, visit or credits were recorded before a flow began into it, at the wait their status calls for
// (docs/decisions/0439-the-flow-engine.md), by hand: scripts/ops/place-in-flow.ts. From there the engine's own passes
// take them on, so a message already sent does not go again.

import { cameAt } from "../../policy/flow-times.ts";
import { holdsPlace } from "../../policy/flow-place.ts";
import { actionsAfter, isBranch, isEnd, isWait, type Walkable } from "../../policy/flow-walk.ts";
import { createLogger } from "../../log.ts";
import { reminderHoursAt } from "../booking/allotment-lock.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { closingBefore, spanOf, type FlowToRun, type Pass, type Source } from "./pass.ts";
import { entering, placeSet, stepOf } from "./runs.ts";
import { servedBy } from "./served.ts";
import { TIMED_SOURCES } from "./sources.ts";
import { figuresOf, loadFlows } from "./timed.ts";

/** Past any visit booked, service due or credit's end. */
const AHEAD_MS = 2 * 365 * 86_400_000;

interface Start {
  readonly person_id: string;
  readonly subject_kind: string;
  readonly subject_id: string;
  readonly event: string;
  readonly counted_from: string;
  readonly moment_at: string;
  readonly has_run: number;
}

/** A wait from the one they are placed at on, and what may go after it. */
interface Coming {
  readonly wait: string;
  readonly at: string;
  /** Whether it is a day, with no time of its own. */
  readonly byDay: boolean;
  readonly messages: readonly string[];
  /** Whether its messages are still to come, may go at the next pass, or are past their time, sent before it or not. */
  readonly when: "to_come" | "now" | "too_late";
}

interface PlacedPerson {
  readonly person: string;
  /**
   * `none`: nothing of theirs starts the flow. `in_it`: the flow has had a run about each thing that does. `changed`: it
   * was entered, or the person erased, since it was read.
   */
  readonly state: "none" | "in_it" | "to_place" | "placed" | "changed";
  readonly about: { readonly kind: string; readonly id: string; readonly moment: string } | null;
  readonly coming: readonly Coming[];
}

/** The steps one leads to; also the one gone to where a wait's time had passed, or where nothing came. */
function nextsOf(step: Exclude<Walkable["steps"][number], { kind: "end" }>): string[] {
  if (isBranch(step)) return [step.otherwise, ...step.paths.map(({ next }) => next)];
  if (!isWait(step)) return step.if_none === undefined ? [step.next] : [step.next, step.if_none];
  const other = "events" in step.until ? step.until.if_none : step.until.if_past;
  return typeof other === "string" ? [step.next, other] : [step.next];
}

/** Every step that can be reached from one, itself left out. */
function reachedFrom(steps: Walkable["steps"], id: string): Set<string> {
  const found = new Set<string>();
  const toRead = [id];
  for (const each of toRead) {
    const step = steps.find((one) => one.id === each);
    if (step === undefined || isEnd(step)) continue;
    for (const next of nextsOf(step).filter((one) => !found.has(one))) {
      found.add(next);
      toRead.push(next);
    }
  }
  return found;
}

/** The waits a source serves that count from what started the run, those it lists that judge nothing among them. */
const waitsOf = (pass: Pass, flow: FlowToRun, source: Source): string[] => [
  ...source.waits,
  ...servedBy(pass, flow, source).flatMap(({ wait, by }) => (by === "moment" ? wait : [])),
];

function comingFrom(pass: Pass, flow: FlowToRun, wait: string, moment: Date): Coming[] {
  const steps = flow.versions.get(flow.version)?.steps ?? [];
  const reached = reachedFrom(steps, wait);
  // A path's own wait sends nothing that the wait it stands beside does not.
  const served = TIMED_SOURCES.filter((source) => source.flow === flow.id).flatMap((source) =>
    waitsOf(pass, flow, source),
  );
  return steps.flatMap((step) => {
    if (!isWait(step) || !served.includes(step.id) || (step.id !== wait && !reached.has(step.id))) return [];
    const at = cameAt(step, moment, pass.valueOf);
    const span = spanOf(flow, step.id, pass);
    if (at === null || span === null) return [];
    const instant = moment.toISOString();
    const came = span.from !== null && instant < span.from ? "too_late" : "now";
    const messages = actionsAfter(steps, step).flatMap(({ template }) => template ?? []);
    const byDay = "by" in step.until && "days" in step.until.by;
    return [{ wait: step.id, at: at.toISOString(), byDay, messages, when: instant >= span.to ? "to_come" : came }];
  });
}

/**
 * Of each person, the start nearest to now that has no run: the last visit done, the one next to come, the credits first
 * to end. Placed again, they are given the next; where each has a run, the nearest.
 */
async function nearestStarts(
  pass: Pass,
  flow: FlowToRun,
  source: Source,
  people: readonly string[],
): Promise<Map<string, Start>> {
  const from = (closingBefore(pass, flow, source) ?? pass.now).toISOString();
  const to = new Date(pass.now.getTime() + AHEAD_MS).toISOString();
  const starts = await source.starts(pass, { from, to }, flow);
  const { results } = await pass.db
    .prepare(
      `SELECT s.*, EXISTS (SELECT 1 FROM flow_runs r WHERE r.flow_id = ?2 AND r.subject_id = s.subject_id) AS has_run
       FROM (${starts.sql}) s WHERE s.person_id IN (SELECT value FROM json_each(?1))`,
    )
    .bind(JSON.stringify(people), source.flow, null, null, ...starts.values)
    .all<Start>();
  const away = ({ moment_at: moment }: Start) => Math.abs(Date.parse(moment) - pass.now.getTime());
  const at = pass.now.toISOString();
  // Each fit has check-ins of its own; of any other flow only the last visit done is followed.
  const overtaken = (start: Start) =>
    source.flow !== "fit" &&
    results.some((one) => one.person_id === start.person_id && start.moment_at < one.moment_at && one.moment_at <= at);
  const nearestLast = results
    .filter((start) => !overtaken(start))
    .toSorted((a, b) => b.has_run - a.has_run || away(b) - away(a));
  return new Map(nearestLast.map((start) => [start.person_id, start]));
}

/** Enters one run at a wait, every message before it passed over, in one batch. One already there is left as it is. */
async function place(
  pass: Pass,
  flow: FlowToRun,
  start: Start,
  { wait, passed }: { readonly wait: string; readonly passed: readonly string[] },
): Promise<boolean> {
  const at = pass.now.toISOString();
  const one = {
    sql: `SELECT value ->> '$.person_id' AS person_id, value ->> '$.subject_kind' AS subject_kind,
        value ->> '$.subject_id' AS subject_id, value ->> '$.event' AS event, value ->> '$.counted_from' AS counted_from,
        value ->> '$.moment_at' AS moment_at, ?6 AS came_at
      FROM json_each(?5) JOIN people p ON p.id = value ->> '$.person_id' AND p.erased_at IS NULL`,
    values: [JSON.stringify([start]), at],
  };
  const version = flow.versions.get(flow.version);
  const standsAt = version !== undefined && holdsPlace(version) ? wait : null;
  const [entered] = await pass.db.batch([
    entering(pass.db, flow, one, pass.now),
    pass.db
      .prepare(
        `INSERT INTO flow_steps_done (run_id, step, kind, state, result, at)
         SELECT r.id, s.value, 'message', 'done', 'passed_over', ?4 FROM flow_runs r, json_each(?5) s
         WHERE r.flow_id = ?1 AND r.subject_id = ?2 AND r.counted_from = ?3 AND r.started_at = ?4
         ON CONFLICT (run_id, step) DO NOTHING`,
      )
      .bind(flow.id, start.subject_id, start.counted_from, at, JSON.stringify(passed)),
    pass.db
      .prepare(
        `UPDATE flow_runs SET ${placeSet("?5", "NULL")}, step_since = ?4
         WHERE ?5 IS NOT NULL AND flow_id = ?1 AND subject_id = ?2 AND counted_from = ?3 AND started_at = ?4
           AND ${stepOf("flow_runs")} IS NULL`,
      )
      .bind(flow.id, start.subject_id, start.counted_from, at, standsAt),
  ]);
  return (entered?.results.length ?? 0) > 0;
}

/** Says where each person would stand and what comes next, and, with `apply`, puts them there. */
export async function placePeople(
  db: D1Database,
  given: { readonly flow: string; readonly wait: string; readonly people: readonly string[]; readonly apply: boolean },
  now: Date,
): Promise<PlacedPerson[]> {
  const [inputs, hours, [loaded]] = await Promise.all([
    readOpsInputs(db, now),
    reminderHoursAt(db, now),
    loadFlows(db, [given.flow]),
  ]);
  const flow = loaded?.on === true ? loaded.flow : null;
  const steps = flow?.versions.get(flow.version)?.steps;
  const { promotionTimes } = inputs;
  const pass: Pass = { db, now, log: createLogger(), hours, valueOf: figuresOf(inputs), kinds: {}, promotionTimes };
  const sources = TIMED_SOURCES.filter((each) => each.flow === given.flow);
  const source = sources.find((each) =>
    flow === null ? each.waits.includes(given.wait) : waitsOf(pass, flow, each).includes(given.wait),
  );
  if (source === undefined) {
    const known = TIMED_SOURCES.map(({ flow, waits }) => `${flow}: ${waits.join(", ")}`).join("; ");
    throw new Error(`no timed flow ${given.flow} has a wait ${given.wait}. They are ${known}`);
  }
  if (flow === null || steps === undefined) throw new Error(`the flow ${given.flow} is off, or cannot be run`);

  const passed = steps
    .filter(isWait)
    .filter((wait) => wait.id !== given.wait && reachedFrom(steps, wait.id).has(given.wait))
    .flatMap((wait) => actionsAfter(steps, wait).map(({ id }) => id));
  const starts = await nearestStarts(pass, flow, source, given.people);
  const answers: PlacedPerson[] = [];
  for (const person of new Set(given.people)) {
    const start = starts.get(person);
    if (start === undefined) {
      answers.push({ person, state: "none", about: null, coming: [] });
      continue;
    }
    const about = { kind: start.subject_kind, id: start.subject_id, moment: start.moment_at };
    if (start.has_run === 1) {
      answers.push({ person, state: "in_it", about, coming: [] });
      continue;
    }
    const coming = comingFrom(pass, flow, given.wait, new Date(start.moment_at));
    if (!given.apply) answers.push({ person, state: "to_place", about, coming });
    else if (await place(pass, flow, start, { wait: given.wait, passed }))
      answers.push({ person, state: "placed", about, coming });
    else answers.push({ person, state: "changed", about, coming: [] });
  }
  return answers;
}
