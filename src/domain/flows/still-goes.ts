// Whether a message ops wrote still goes, asked as it is sent, which may be long after its step was reached, as when
// WhatsApp was down (docs/decisions/0443-messages-and-calls-ops-write.md). Nothing reads what its words say, so it is held
// to all that held its step: its run is read again and judged by the engine's own code, as though the step were not done.
// Its reminder hour alone is not asked again. In a flow ops made it is asked too whether a later run has said it since, and
// whether the visit it is about was called off, which the flow may not ask.

import { createLogger } from "../../log.ts";
import { holdsPlace, isTakenBack, settle } from "../../policy/flow-place.ts";
import { walk } from "../../policy/flow-walk.ts";
import { fallsOf, type FlowDefinition } from "../../policy/flows.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { allSources } from "./made-flows.ts";
import { openRuns, type OpenRun } from "./open-runs.ts";
import { closingBefore, nowOf, type FlowToRun, type Pass, type Source } from "./pass.ts";
import { versionOf } from "./run-places.ts";
import { definitionOf } from "./sharing.ts";
import { figuresOf, loadFlows } from "./timed.ts";

/** A queued message, by the step of the run that wrote it. */
interface Written {
  readonly flow: string;
  readonly runId: string;
  readonly step: string;
  readonly writtenAt: string;
}

/** The run as it is read now, the first way of its flow's that finds it; null where what it is about no longer stands. */
async function readAgain(pass: Pass, { flow, runId, writtenAt }: Written) {
  const sources = (await allSources(pass.db)).filter((source) => source.flow === flow);
  const ways = new Map(sources.map((each) => [each.reads, each]));
  for (const source of ways.values()) {
    const [run] = await openRuns(pass, source, { sending: runId, writtenAt });
    if (run !== undefined) return { run, source };
  }
  return null;
}

/** Whether a version says what becomes of whoever's visit is called off. */
const asksOfCalledOff = (flow: FlowDefinition): boolean =>
  fallsOf(flow).some(({ happens }) => happens === "visit_called_off") ||
  flow.steps.some(
    (step) =>
      step.kind === "branch" &&
      step.paths.some(({ when }) => when.some((each) => Object.values(each).includes("visit_cancelled"))),
  );

/** Why one of a flow ops made is not to go, whatever its step would do; null where nothing stands against it. */
async function overtaken(db: D1Database, { runId, step, writtenAt }: Written): Promise<string | null> {
  const found = await db
    .prepare(
      `SELECT v.definition,
         EXISTS (SELECT 1 FROM flow_runs later JOIN outbound_messages m ON m.flow_run_id = later.id AND m.flow_step = ?2
           WHERE later.flow_id = r.flow_id AND later.subject_id = r.subject_id AND later.subject_kind = r.subject_kind
             AND later.id <> r.id AND m.created_at > ?3 AND m.state IN ('queued', 'sent')) AS said_since,
         r.event IN ('visit_booked', 'visit_moved') AND r.subject_kind = 'appointment'
           AND EXISTS (SELECT 1 FROM appointments a WHERE a.id = r.subject_id AND a.status = 'cancelled') AS is_off
       FROM flow_runs r JOIN flows f ON f.id = r.flow_id AND f.made_at IS NOT NULL
         JOIN flow_versions v ON v.flow_id = r.flow_id AND v.version = ${versionOf("r")}
       WHERE r.id = ?1`,
    )
    .bind(runId, step, writtenAt)
    .first<{ definition: string; said_since: number; is_off: number }>();
  if (found?.said_since === 1) return "a later one says it";
  if (found?.is_off !== 1) return null;
  const version = definitionOf(found.definition);
  return version !== null && asksOfCalledOff(version) ? null : "its visit was called off";
}

/** Whether the engine reads no such run any more, as one whose visit is past. */
function isClosed(
  pass: Pass,
  flow: FlowToRun,
  { run, source }: { readonly run: OpenRun; readonly source: Source },
): boolean {
  const before = closingBefore(pass, flow, source);
  const moment = run.now.moments[source.reads(pass, () => "NULL").moment.name];
  return before !== null && moment !== undefined && moment < before;
}

/** Whether the run would do the step now, from where it was as the step was reached, with every fact as it stands. */
function wouldDo(
  pass: Pass,
  flow: FlowToRun,
  { run, source }: { readonly run: OpenRun; readonly source: Source },
  { step, writtenAt }: Written,
): boolean {
  // One on a version of a later release's goes on by the newest here, as in a pass.
  const version =
    flow.versions.get(run.version) ?? (run.version > flow.version ? flow.versions.get(flow.version) : null);
  if (version === null || version === undefined) return false;
  const written = new Date(writtenAt);
  const doneBefore = new Map([...run.now.done].filter(([id, { at }]) => id !== step && at <= written));
  const then = { ...run, now: { ...run.now, done: doneBefore } };
  const facts = nowOf(then, { flow: version, gone: source.gone, now: pass.now });
  if (holdsPlace(version)) {
    // The step a path aside goes back to is not known here: a run that ended has lost it.
    if (isTakenBack(version, step, facts)) return false;
    return settle(version, facts, { step, left: null }, pass).open?.step.id === step;
  }
  return walk(version, facts, pass, run.from).open.some((open) => open.step.id === step);
}

/** Why a message ops wrote no longer goes; null while it does. */
export async function stillGoes(db: D1Database, written: Written, now: Date): Promise<string | null> {
  const [figures, [loaded]] = await Promise.all([readOpsInputs(db, now), loadFlows(db, [written.flow])]);
  const flow = loaded?.flow ?? null;
  if (flow === null) return "its flow cannot be run";
  const pass: Pass = { db, now, log: createLogger(), hours: 0, valueOf: figuresOf(figures), kinds: {} };
  const found = await readAgain(pass, written);
  if (found === null) return "what it is about has changed";
  if (isClosed(pass, flow, found) || !wouldDo(pass, flow, found, written)) return "its step would not go now";
  return overtaken(db, written);
}
