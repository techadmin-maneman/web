// The flows whose messages wait for a time, as a job runs them (docs/decisions/0439-the-flow-engine.md): each read with
// the version in force and those its runs are still on, then served its pass (./pass.ts). One that cannot be walked sends
// nothing and is answered, for ops to be told, as is a step whose words WhatsApp has not passed.

import { storedJson } from "../../lib/stored-json.ts";
import type { Rows } from "../../lib/rows.ts";
import { endingAtCode } from "../../policy/flow-after-messages.ts";
import { isLinkedSetting, type LinkedSetting } from "../../policy/flow-lengths.ts";
import type { ValueOf } from "../../policy/flow-times.ts";
import type { OwnStep, Walkable } from "../../policy/flow-walk.ts";
import { ENGINE, FlowDefinition, type FlowStep, problemsOf } from "../../policy/flows.ts";
import { isOwnMessage, type OwnMessageId } from "../../policy/own-messages.ts";
import { ownSteps } from "../messages/own-messages.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { hasHourCome, serve, type FlowToRun, type Pass, type Source } from "./pass.ts";
import { versionOf } from "./runs.ts";
import { TIMED_SOURCES } from "./sources.ts";
import { callStep, messageStep, type Held } from "./step-kinds.ts";

/** The settings a timed flow's lengths link to, as the job has them, and how often one person may be reached. */
export type TimedFigures = Pick<
  OpsInputs,
  "checkInDays" | "creditReminderDays" | "nextVisitDays" | "ownPatchNudgeDays" | "personLimits" | "promotionTimes"
>;

/** The number a link stands at, from the figures a job has read; null for a setting no timed flow links to. */
export function figuresOf(given: TimedFigures): ValueOf {
  const figures: Readonly<Record<LinkedSetting, number | Readonly<Record<string, number>>>> = {
    booking_days: given.nextVisitDays,
    check_in_days: given.checkInDays,
    credit_reminder_days: given.creditReminderDays,
    own_patch_nudge_days: given.ownPatchNudgeDays,
  };
  return ({ setting, key }) => {
    const held = isLinkedSetting(setting) ? figures[setting] : undefined;
    const value = typeof held === "object" && key !== undefined ? held[key] : held;
    return typeof value === "number" ? value : null;
  };
}

/** A flow a job asked for: as it is run, null where it cannot be, and why it cannot. */
export interface Loaded {
  readonly id: string;
  /** As the console names it. */
  readonly name: string;
  /** Off, it takes nobody new (`entering`, ./runs.ts), and whoever is in it goes on to its end. */
  readonly on: boolean;
  readonly flow: FlowToRun | null;
  /** When each version came into force, the newest first. */
  readonly lives: readonly { readonly version: number; readonly from: string }[];
  readonly problems: readonly string[];
}

type VersionRow = Pick<Rows["flow_versions"], "version" | "definition" | "live_at">;
type FlowRow = Pick<Rows["flows"], "id" | "name" | "is_on" | "made_at" | "takes_until">;
/** The version is null together, for a flow with none published. */
type LoadedRow = FlowRow & (VersionRow | { readonly version: null; readonly definition: null; readonly live_at: null });

/** A version's steps, or what is wrong with it. Who may edit its steps is not asked: a run only walks them. */
function stepsOf({ version, definition: text }: Omit<VersionRow, "live_at">): FlowDefinition | string[] {
  let definition: FlowDefinition;
  try {
    definition = storedJson(FlowDefinition, text, "flow_versions.definition");
  } catch {
    return [`version ${String(version)} cannot be read`];
  }
  const problems = problemsOf(definition);
  return problems.length === 0 ? definition : problems;
}

type FlowToWalk = FlowDefinition & Pick<Walkable, "made">;

/** Before the first step of a flow ops made, by an ID no step of theirs can have. */
const AT_THE_START = "_start";

/**
 * A version ops made, as it is walked. A message no wait is before goes from the write it tells of in a flow a release
 * brought; no write tells of one here, so what its start leads to at once is due as it starts.
 */
export function dueFromTheStart(version: FlowDefinition): FlowToWalk {
  const [first] = version.steps;
  if (first === undefined) return version;
  const until = { after: "trigger", by: { minutes: 0 } } as const;
  const atOnce = (id: string, next: string) => ({ id, kind: "wait", until, next }) as const;
  // The way for a wait whose time had gone by as they started is due then too.
  const steps = version.steps.flatMap((step): FlowStep[] => {
    if (step.kind !== "wait" || "events" in step.until || step.until.if_past === undefined) return [step];
    const past = `${AT_THE_START}_${step.id}`;
    return [{ ...step, until: { ...step.until, if_past: past } }, atOnce(past, step.until.if_past)];
  });
  return { ...version, made: true, steps: [atOnce(AT_THE_START, first.id), ...steps] };
}

/** A version a release brought, as it is walked: where all its messages go at once, only from after one (./after-messages.ts). */
const asReleased = (id: string, version: FlowDefinition): FlowToWalk =>
  TIMED_SOURCES.some(({ flow }) => flow === id) ? version : endingAtCode(version);

/** A flow from the versions in force that this release can run, the newest first. One in force that cannot be walked stops it whole. */
function loaded(id: string, found: readonly LoadedRow[]): Loaded {
  const rows = found.filter((row) => row.version !== null);
  const [first] = found;
  const about = { id, name: first?.name ?? id, on: first?.is_on === 1 };
  const [newest] = rows;
  if (newest === undefined) return { ...about, flow: null, lives: [], problems: ["it has no published version"] };
  const versions = new Map<number, FlowToWalk>();
  const problems: string[] = [];
  for (const row of rows) {
    const steps = stepsOf(row);
    if (Array.isArray(steps)) problems.push(...steps);
    else versions.set(row.version, row.made_at === null ? asReleased(id, steps) : dueFromTheStart(steps));
  }
  const { version } = newest;
  const lives = rows.flatMap((row) => (row.live_at === null ? [] : [{ version: row.version, from: row.live_at }]));
  return { ...about, flow: versions.has(version) ? { id, version, versions } : null, lives, problems };
}

export async function loadFlows(db: D1Database, ids: readonly string[]): Promise<Loaded[]> {
  const { results } = await db
    .prepare(
      `SELECT f.id, f.name, f.is_on, f.made_at, f.takes_until, v.version, v.definition, v.live_at FROM flows f
       LEFT JOIN flow_versions v ON v.flow_id = f.id AND v.live_at IS NOT NULL AND v.engine <= ?2
       WHERE f.id IN (SELECT value FROM json_each(?1)) ORDER BY f.id, v.version DESC`,
    )
    .bind(JSON.stringify(ids), ENGINE)
    .all<LoadedRow>();
  const rows = Map.groupBy(results, (row) => row.id);
  const flows = ids.map((id) => loaded(id, rows.get(id) ?? []));
  const named = flows.flatMap(({ flow }) =>
    [...(flow?.versions.values() ?? [])].flatMap(({ steps }) =>
      steps.flatMap((step) => ("template" in step && isOwnMessage(step.template ?? "") ? [step.template] : [])),
    ),
  );
  if (named.length === 0) return flows;
  const own = await ownSteps(db, [...new Set(named as OwnMessageId[])]);
  return Promise.all(
    flows.map(async (each) => {
      if (each.flow === null) return each;
      const held = await heldWords(db, each.flow, own);
      return { ...each, flow: withOwn(each.flow, own), problems: [...each.problems, ...held] };
    }),
  );
}

/** The versions of a flow that someone is still in. */
async function openVersions(db: D1Database, flow: string): Promise<ReadonlySet<number>> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT ${versionOf("r")} AS version FROM flow_runs r WHERE r.flow_id = ?1 AND r.ended_at IS NULL`,
    )
    .bind(flow)
    .all<{ version: number }>();
  return new Set(results.map(({ version }) => version));
}

/**
 * The steps whose message ops wrote waits for words, as where WhatsApp refused them since, in the version in force and in
 * one before that someone is still in: the rest go on.
 */
async function heldWords(
  db: D1Database,
  { id, version, versions }: FlowToRun,
  own: ReadonlyMap<string, OwnStep>,
): Promise<string[]> {
  const held = [...versions].flatMap(([on, { steps }]) =>
    steps.flatMap((step) => {
      if (!("template" in step) || step.off === true || !isOwnMessage(step.template ?? "")) return [];
      return own.get(step.template ?? "")?.hasWords === true ? [] : [{ on, step: step.id }];
    }),
  );
  if (held.length === 0) return [];
  const open = held.some(({ on }) => on !== version) ? await openVersions(db, id) : new Set<number>();
  const steps = new Set(held.flatMap(({ on, step }) => (on === version || open.has(on) ? [step] : [])));
  return [...steps].map((step) => `the words of "${step}" are not passed by WhatsApp`);
}

/** A flow with what each of its steps sends that ops wrote; a step whose message is not there is left, and held. */
const withOwn = (flow: FlowToRun, own: ReadonlyMap<string, OwnStep>): FlowToRun => ({
  ...flow,
  versions: new Map(
    [...flow.versions].map(([version, definition]) => {
      const steps = definition.steps.map((step) =>
        "template" in step ? { ...step, own: own.get(step.template ?? "") } : step,
      );
      return [version, { ...definition, steps }];
    }),
  ),
});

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
  return {
    ...rest,
    valueOf: figuresOf(figures),
    kinds: { message: messageStep(rest.db, held), call: callStep },
    promotionsADay: figures.personLimits.promotions,
    promotionTimes: figures.promotionTimes,
  };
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
