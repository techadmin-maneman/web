// Whether a message ops wrote still goes, asked as it is sent, which may be long after its step was reached, as when
// WhatsApp was down (docs/decisions/0443-messages-and-calls-ops-write.md), and one of the code's that waited for a call
// (./late-messages.ts). Nothing reads what ops' words say, so it is held to all that held its step: its run is read again
// and judged by the engine's own code, as though the step were not done. Its reminder hour alone is not asked again. In a
// flow ops made it is asked too whether a later run has said it since.

import { createLogger } from "../../log.ts";
import { walkedBy } from "../../policy/flow-after-messages.ts";
import { holdsPlace, isTakenBack, settle, waitsBefore } from "../../policy/flow-place.ts";
import { isMet, walk, type Action, type Walkable } from "../../policy/flow-walk.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { sourcesOf } from "./made-flows.ts";
import { openRuns, type OpenRun } from "./open-runs.ts";
import { closingBefore, nowOf, type FlowToRun, type Pass, type Source } from "./pass.ts";
import { onceBy } from "./step-kinds.ts";
import { figuresOf, loadFlows } from "./timed.ts";

/** A queued message, by the step of the run that wrote it. */
interface Written {
  readonly flow: string;
  readonly runId: string;
  readonly step: string;
  readonly writtenAt: string;
  /** Whether a call held it. */
  readonly wasHeld?: boolean;
  /** Whether it let it go by the next opening, so that a day or so many hours on is not late. */
  readonly isLetGoInTime?: boolean;
}

/**
 * The flow with that step's day, or its so many hours, waived. What comes of a time holds as ever: its visit begun, or its
 * next message due. One timed ahead of a moment, such as a visit, goes no later than that.
 */
function neverLate(flow: FlowToRun, step: string): FlowToRun {
  const versions = [...flow.versions].map(([number, version]) => {
    const waits = waitsBefore(version, step);
    const isAhead = waits.length > 0 && waits.every(({ until }) => "before" in until);
    const steps = version.steps.map((each) => {
      if (each.id !== step || each.kind !== "message") return each;
      if (each.late !== "same_day" && typeof each.late !== "object") return each;
      return { ...each, late: isAhead ? ("until_moment" as const) : ("any" as const) };
    });
    return [number, { ...version, steps }] as const;
  });
  return { ...flow, versions: new Map(versions) };
}

/** The run as it is read now, the first way of its flow's that finds it; null where what it is about no longer stands. */
async function readAgain(pass: Pass, { flow, runId, writtenAt, wasHeld = false }: Written) {
  const sources = await sourcesOf(pass.db, flow);
  const ways = new Map(sources.map((each) => [each.reads, each]));
  for (const source of ways.values()) {
    const [run] = await openRuns(pass, source, { sending: runId, writtenAt, wasHeld });
    if (run !== undefined) return { run, source };
  }
  return null;
}

/** Whether a later run of a flow ops made has said the same since, about the same thing. */
const saidSince = async (db: D1Database, { runId, step, writtenAt }: Written): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 FROM flow_runs r JOIN flows f ON f.id = r.flow_id AND f.made_at IS NOT NULL
         JOIN flow_runs later ON later.flow_id = r.flow_id AND later.subject_id = r.subject_id
           AND later.subject_kind = r.subject_kind AND later.id <> r.id
         JOIN outbound_messages m ON m.flow_run_id = later.id AND m.flow_step = ?2
       WHERE r.id = ?1 AND m.created_at > ?3 AND m.state IN ('queued', 'sent')`,
    )
    .bind(runId, step, writtenAt)
    .first()) !== null;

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

/** Whether another message that left while a call held this one holds it back, by the step's own `unless`. */
function isHeldBack({ steps }: Walkable, step: string, { lastLeft, now: facts }: OpenRun, now: Date): boolean {
  const kinds = new Map(steps.map((each) => [each.id, onceBy(each as Action)]));
  const sentAt = (other: string) => lastLeft.get(kinds.get(other) ?? "") ?? null;
  const read = { ...facts, sentAt, gone: () => false };
  const said = steps.find(({ id }) => id === step) as Action | undefined;
  return (said?.unless ?? []).some((each) => "sent" in each && isMet(each, read, now));
}

/** Whether the run would do the step now, from where it was as the step was reached, with every fact as it stands. */
function wouldDo(
  pass: Pass,
  flow: FlowToRun,
  { run, source }: { readonly run: OpenRun; readonly source: Source },
  { step, writtenAt }: Written,
): boolean {
  const versions = walkedBy(flow.versions, source);
  // One on a version of a later release's goes on by the newest here, as in a pass.
  const version = versions.get(run.version) ?? (run.version > flow.version ? versions.get(flow.version) : null);
  if (version === null || version === undefined) return false;
  const written = new Date(writtenAt);
  const doneBefore = new Map([...run.now.done].filter(([id, { at }]) => id !== step && at <= written));
  const then = { ...run, now: { ...run.now, done: doneBefore } };
  const facts = nowOf(then, { flow: version, gone: source.gone, now: pass.now });
  if (isHeldBack(version, step, run, pass.now)) return false;
  if (holdsPlace(version)) {
    // The step a path aside goes back to is not known here: a run that ended has lost it.
    if (isTakenBack(version, step, facts)) return false;
    return settle(version, facts, { step, left: null }, pass).open?.step.id === step;
  }
  return walk(version, facts, pass, run.from).open.some((open) => open.step.id === step);
}

/** Why a message no longer goes; null while it does. */
export async function stillGoes(db: D1Database, written: Written, now: Date): Promise<string | null> {
  const [figures, [loaded]] = await Promise.all([readOpsInputs(db, now), loadFlows(db, [written.flow])]);
  const own = loaded?.flow ?? null;
  if (own === null) return "its flow cannot be run";
  const flow = written.isLetGoInTime === true ? neverLate(own, written.step) : own;
  const pass: Pass = { db, now, log: createLogger(), hours: 0, valueOf: figuresOf(figures), kinds: {} };
  const found = await readAgain(pass, written);
  if (found === null) return "what it is about has changed";
  if (isClosed(pass, flow, found) || !wouldDo(pass, flow, found, written)) return "its step would not go now";
  return (await saidSince(db, written)) ? "a later one says it" : null;
}
