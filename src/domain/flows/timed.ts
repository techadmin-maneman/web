// The flows whose messages wait for a time, as a job runs them (docs/decisions/0439-the-flow-engine.md): each read with
// the version in force and those its runs are still on, then served its pass (./pass.ts). One that cannot be walked sends
// nothing and is answered, for ops to be told.

import { storedJson } from "../../lib/stored-json.ts";
import type { Rows } from "../../lib/rows.ts";
import type { ValueOf } from "../../policy/flow-times.ts";
import { ENGINE, FlowDefinition, problemsOf } from "../../policy/flows.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { hasHourCome, serve, type FlowToRun, type Pass, type Source } from "./pass.ts";
import { callStep, messageStep, type Held } from "./step-kinds.ts";

/** The settings a timed flow's lengths link to, as the job has them. */
export type TimedFigures = Pick<
  OpsInputs,
  "checkInDays" | "creditReminderDays" | "nextVisitDays" | "ownPatchNudgeDays"
>;

/** The number a link stands at, from the figures a job has read; null for a setting no timed flow links to. */
export function figuresOf(given: TimedFigures): ValueOf {
  const figures = new Map<string, number | Readonly<Record<string, number>>>([
    ["booking_days", given.nextVisitDays],
    ["check_in_days", given.checkInDays],
    ["credit_reminder_days", given.creditReminderDays],
    ["own_patch_nudge_days", given.ownPatchNudgeDays],
  ]);
  return ({ setting, key }) => {
    const held = figures.get(setting);
    const value = typeof held === "object" && key !== undefined ? held[key] : held;
    return typeof value === "number" ? value : null;
  };
}

/** A flow a job asked for: as it is run, null where it cannot be, and why it cannot. */
interface Loaded {
  readonly id: string;
  /** As the console names it. */
  readonly name: string;
  /** Off, it takes nobody new (`entering`, ./runs.ts), and whoever is in it goes on to its end. */
  readonly on: boolean;
  readonly flow: FlowToRun | null;
  readonly problems: readonly string[];
}

type VersionRow = Pick<Rows["flow_versions"], "version" | "definition">;
type FlowRow = Pick<Rows["flows"], "id" | "name" | "is_on">;
/** The version is null together, for a flow with none published. */
type LoadedRow = FlowRow & (VersionRow | { readonly version: null; readonly definition: null });

/** A version's steps, or what is wrong with it. Who may edit its steps is not asked: a run only walks them. */
function stepsOf({ version, definition: text }: VersionRow): FlowDefinition | string[] {
  let definition: FlowDefinition;
  try {
    definition = storedJson(FlowDefinition, text, "flow_versions.definition");
  } catch {
    return [`version ${String(version)} cannot be read`];
  }
  const problems = problemsOf(definition);
  return problems.length === 0 ? definition : problems;
}

/** A flow from the versions in force that this release can run, the newest first. One in force that cannot be walked stops it whole. */
function loaded(id: string, found: readonly LoadedRow[]): Loaded {
  const rows = found.filter((row) => row.version !== null);
  const [first] = found;
  const about = { id, name: first?.name ?? id, on: first?.is_on === 1 };
  const [newest] = rows;
  if (newest === undefined) return { ...about, flow: null, problems: ["it has no published version"] };
  const versions = new Map<number, FlowDefinition>();
  const problems: string[] = [];
  for (const row of rows) {
    const steps = stepsOf(row);
    if (Array.isArray(steps)) problems.push(...steps);
    else versions.set(row.version, steps);
  }
  const { version } = newest;
  return { ...about, flow: versions.has(version) ? { id, version, versions } : null, problems };
}

export async function loadFlows(db: D1Database, ids: readonly string[]): Promise<Loaded[]> {
  const { results } = await db
    .prepare(
      `SELECT f.id, f.name, f.is_on, v.version, v.definition FROM flows f
       LEFT JOIN flow_versions v ON v.flow_id = f.id AND v.live_at IS NOT NULL AND v.engine <= ?2
       WHERE f.id IN (SELECT value FROM json_each(?1)) ORDER BY f.id, v.version DESC`,
    )
    .bind(JSON.stringify(ids), ENGINE)
    .all<LoadedRow>();
  const rows = Map.groupBy(results, (row) => row.id);
  return ids.map((id) => loaded(id, rows.get(id) ?? []));
}

/** What a timed pass is given: the time, the hours and the figures ops set, and, for a test, what is held back. */
export interface TimedPass extends Omit<Pass, "valueOf" | "kinds"> {
  readonly figures: TimedFigures;
  readonly held?: Held;
}

export interface TimedDone {
  /** The messages written, for the queue. */
  readonly messages: readonly string[];
  /** Each flow looked at, with what is wrong with it; none for one that is well. */
  readonly flows: readonly Pick<Loaded, "id" | "name" | "problems">[];
}

/** What a pass over the flows is made with, from what a job is given. */
export function passOf({ figures, held, ...rest }: TimedPass): Pass {
  return { ...rest, valueOf: figuresOf(figures), kinds: { message: messageStep(rest.db, held), call: callStep } };
}

/** One job's pass over the flows its sources are of; none that waits for an hour not come in any city is answered. */
export async function serveTimed(given: TimedPass, sources: readonly Source[]): Promise<TimedDone> {
  const pass = passOf(given);
  const loadedOf = new Map(
    (await loadFlows(given.db, [...new Set(sources.map(({ flow }) => flow))])).map((each) => [each.id, each]),
  );
  const messages: string[] = [];
  const looked = new Map<string, Loaded>();
  for (const source of sources) {
    const found = loadedOf.get(source.flow);
    if (found === undefined || !hasHourCome(pass, found.flow, source)) continue;
    looked.set(found.id, found);
    if (found.flow !== null) messages.push(...(await serve(pass, found.flow, source)));
  }
  return { messages, flows: [...looked.values()].map(({ id, name, problems }) => ({ id, name, problems })) };
}
