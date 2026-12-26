// The flows ops made, as they run (docs/decisions/0436-flows-as-data.md). Whoever starts one is in it from that minute,
// at its first step, where a flow a release brought takes them once its first wait may have come (./pass.ts). Each minute
// reads what was recorded lately, and of those in a flow only whom something may be done for now.

import { cameIfBefore } from "../../policy/flow-times.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../policy/job-visibility.ts";
import { dayOfStart } from "../../policy/flow-starts.ts";
import { isWait } from "../../policy/flow-walk.ts";
import { ENGINE_OF_OPS } from "../../policy/flows.ts";
import { clientCityOf } from "../clients/places.ts";
import { beganWithMessageSql, endReplaced } from "./after-messages.ts";
import { startsFrom } from "./event-starts.ts";
import { settleReplaced } from "./following-visits.ts";
import { isOfReplacedSql, madeFacts, VISIT_JOIN } from "./made-facts.ts";
import { openRuns, type NotYet, type RunReads } from "./open-runs.ts";
import { DUE_AT } from "./next-service.ts";
import { doOpen, type FlowToRun, type Pass, type Source } from "./pass.ts";
import { enterRuns } from "./runs.ts";
import { TIMED_SOURCES } from "./sources.ts";
import { loadFlows, type Loaded, type TimedDone } from "./timed.ts";

const HOUR_MS = 3_600_000;
/** How far back a minute looks for what starts a flow, and one minute of each hour, for a record written late. */
const LOOKS_BACK_MS = HOUR_MS;
const LOOKS_FAR_BACK_MS = 48 * HOUR_MS;
const FAR_BACK_AT_MINUTE = 17;

/** The day a run brings with it (`dayOfStart`), as it stands now: its visit's time, or the one that was worked out. */
const DAY_AT = `CASE r.event WHEN 'credits_ending' THEN r.counted_from WHEN 'service_due' THEN ${DUE_AT}
  ELSE IIF(r.subject_kind = 'appointment', a.window_start, NULL) END`;

const reads = (pass: Pass): RunReads => ({
  joins: VISIT_JOIN,
  stands: `p.erased_at IS NULL AND NOT ${isOfReplacedSql("r")}`,
  city: clientCityOf("p"),
  moment: { name: "visit", sql: DAY_AT, of: dayOfStart },
  since: "r.moment_at",
  // What another flow sent them settles no step of this one: ops chose to keep both on.
  sent: "m.flow_run_id = r.id",
  facts: madeFacts(pass),
});

/** The same of whoever is at the steps ops added after a message that goes at once, in a flow a release brought. */
const readsAfterMessage = (pass: Pass): RunReads => {
  const made = reads(pass);
  return { ...made, stands: `${beganWithMessageSql("r")} AND ${made.stands}` };
};

/** A flow ops made, as the jobs that look at every flow read it. */
const sourceOf = (flow: string): Source => ({
  flow,
  waits: [],
  starts: () => ({ sql: "SELECT NULL AS person_id WHERE 0", values: [] }),
  reads,
  gone: "never",
  followsVisits: true,
  closesBefore: () => null,
});

/** A flow a release brought, by the runs its messages that go at once began. */
const sourceAfterMessage = (flow: string): Source => ({
  ...sourceOf(flow),
  reads: readsAfterMessage,
  afterMessages: true,
});

/**
 * Every flow ops made and published, and each a release brought with someone at the steps ops added after its message.
 * Only what ops published has such steps. Without a flow of either kind, this is all a minute reads. One others took
 * starts from comes after them, so that whoever is told of late is in theirs before it looks.
 */
export async function madeSources(db: D1Database): Promise<Source[]> {
  const { results } = await db
    .prepare(
      `SELECT f.id, COALESCE(f.had_by ->> '$[#-1].to', '') AS had_until, 1 AS made FROM flows f
       WHERE f.made_at IS NOT NULL AND f.begins_at IS NOT NULL
       UNION ALL SELECT f.id, '', 0 FROM flows f
       WHERE f.id IN (SELECT v.flow_id FROM flow_versions v WHERE v.engine >= ${String(ENGINE_OF_OPS)})
         AND f.made_at IS NULL AND EXISTS (SELECT 1 FROM flow_runs r
           WHERE r.flow_id = f.id AND r.ended_at IS NULL AND ${beganWithMessageSql("r")})`,
    )
    .all<{ id: string; had_until: string; made: number }>();
  return results
    .toSorted((one, other) => (one.had_until < other.had_until ? -1 : 1))
    .map(({ id, made }) => (made === 1 ? sourceOf(id) : sourceAfterMessage(id)));
}

/** Every way a flow's runs are read: of those a release brought, and of those ops made. */
export const allSources = async (db: D1Database): Promise<Source[]> => [...TIMED_SOURCES, ...(await madeSources(db))];

/**
 * Every way one flow's runs are read, though none of them is open: the message of a run's last step is sent once the run
 * has ended.
 */
export async function sourcesOf(db: D1Database, flow: string): Promise<Source[]> {
  const known = (await allSources(db)).filter((source) => source.flow === flow);
  return [...known, sourceAfterMessage(flow)];
}

/** The waits of every version whose time cannot have come, by what each counts from. */
function notYet(flow: FlowToRun, { now, valueOf }: Pass): NotYet[] {
  return [...flow.versions].flatMap(([version, { steps }]) =>
    steps.flatMap((step) => {
      if (!isWait(step) || "events" in step.until) return [];
      const before = cameIfBefore(step, now, valueOf);
      const from = "before" in step.until ? step.until.before : step.until.after;
      if (before === null) return [];
      return [{ version, step: step.id, from: typeof from === "object" ? { step: from.step } : from, before }];
    }),
  );
}

/** Enters who came about since `from`, each on the version in force as they did, and answers how many. */
async function enterMade(
  pass: Pass,
  { flow, lives }: { readonly flow: FlowToRun; readonly lives: Loaded["lives"] },
  look: { readonly from: Date; readonly hourly: boolean },
): Promise<number> {
  let entered = 0;
  const inForceThen = lives.findIndex((each) => each.from <= look.from.toISOString());
  const since = inForceThen === -1 ? lives : lives.slice(0, inForceThen + 1);
  for (const { version } of since.toReversed()) {
    const { starts = [], only_for = [] } = flow.versions.get(version) ?? {};
    const started = await startsFrom({ starts, only_for }, pass, look);
    if (started !== null) entered += await enterRuns(pass.db, { ...flow, version }, started, pass.now);
  }
  return entered;
}

/** Enters everyone who has started a flow ops made, as it is about to be switched (./switching.ts). */
export async function enterMadeFlow(
  reads: Pick<Pass, "db" | "now" | "log" | "valueOf" | "promotionTimes">,
  id: string,
): Promise<void> {
  const [found] = await loadFlows(reads.db, [id]);
  const flow = found?.flow ?? null;
  if (found === undefined || flow === null) return;
  // The hour a day that is worked out begins at, as each minute's look has it: another would leave out who came since.
  const hours = reads.valueOf({ setting: "reminder_hour" }) ?? DAY_BEFORE_REMINDER_HOUR;
  const pass: Pass = { ...reads, hours, kinds: {} };
  const from = new Date(reads.now.getTime() - LOOKS_FAR_BACK_MS);
  let entered = 1;
  while (entered > 0) entered = await enterMade(pass, { flow, lives: found.lives }, { from, hourly: true });
}

/** What a minute reads of what was recorded. */
function lookAt(now: Date): { readonly from: Date; readonly hourly: boolean } {
  const hourly = now.getUTCMinutes() === FAR_BACK_AT_MINUTE;
  return { from: new Date(now.getTime() - (hourly ? LOOKS_FAR_BACK_MS : LOOKS_BACK_MS)), hourly };
}

async function serveMade(pass: Pass, { flow, lives }: Loaded & { flow: FlowToRun }, source: Source): Promise<string[]> {
  // The message's own send begins those after it.
  if (source.afterMessages !== true) await enterMade(pass, { flow, lives }, lookAt(pass.now));
  const runs = await openRuns(pass, source, { notYet: notYet(flow, pass) });
  return doOpen(pass, flow, { runs, source, serves: () => true });
}

/** What the flows ops made did in a minute, and those it failed in, for the job to fail by once the rest is sent. */
export interface MadeDone extends TimedDone {
  readonly failed: readonly { readonly flow: string; readonly error: unknown }[];
}

/**
 * One minute of the flows ops made: who started one is entered, and each is taken as far as they may go now. Each flow is
 * served alone, so an error in one stops no other.
 */
export async function serveMadeFlows(
  db: D1Database,
  makePass: () => Promise<Pass>,
  sources: readonly Source[],
): Promise<MadeDone> {
  if (sources.length === 0) return { messages: [], flows: [], failed: [] };
  const pass = await makePass();
  const flows = await loadFlows(
    db,
    sources.map((source) => source.flow),
  );
  const messages: string[] = [];
  const failed: { flow: string; error: unknown }[] = [];
  for (const source of sources) {
    const found = flows.find(({ id }) => id === source.flow);
    const flow = found?.flow ?? null;
    if (found === undefined || flow === null) continue;
    try {
      messages.push(...(await serveMade(pass, { ...found, flow }, source)));
    } catch (error) {
      failed.push({ flow: source.flow, error });
    }
  }
  const { from, hourly } = lookAt(pass.now);
  await settleReplaced(db, { from, until: pass.now }, pass.now);
  const after = sources.flatMap(({ flow, afterMessages }) => (afterMessages === true ? [flow] : []));
  if (hourly && after.length > 0) await endReplaced(db, after, pass.now);
  return { messages, flows: flows.map(({ id, name, problems }) => ({ id, name, problems })), failed };
}
