// One pass of a flow (docs/decisions/0439-the-flow-engine.md): it enters the runs due from the records, reads those
// whose wait may have come with every fact as it stands, walks each, and settles what may be done. Once is held by the
// writes (./runs.ts), so a pass may be made again, or by two at once.

import type { MessageKind } from "../../config/message-kinds.ts";
import { hasNumberSql } from "../../lib/mobile.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import type { SqlValue } from "../../lib/sql.ts";
import type { Logger } from "../../log.ts";
import { cameAt, cameIfBefore, openSpan, type Span, type ValueOf } from "../../policy/flow-times.ts";
import {
  actionsAfter,
  isWait,
  walk,
  type Action,
  type FlowFact,
  type RunNow,
  type Wait,
  type Walkable,
} from "../../policy/flow-walk.ts";
import { holdsPlace, mayReturn, settle, type Place } from "../../policy/flow-place.ts";
import type { FlowDefinition, FlowStep } from "../../policy/flows.ts";
import { reminderHourCame, type ReminderHours } from "../cities/city-rules.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import {
  closeRuns,
  enterRuns,
  leftOf,
  letGoPastLongest,
  recordResult,
  stepOf,
  versionOf,
  writePass,
  type Starts,
  type Stood,
} from "./runs.ts";
import { messageKindOf, type StepKind } from "./step-kinds.ts";

/** How many messages of a kind a pass writes, whichever waits they follow, well inside a cron run's 50 outside calls; one held back takes no place. */
const PER_PASS = 20;

/** The messages a client is sent one of a pass, whatever each is about: a second, about another visit, goes at the next. */
const ONE_A_PASS: ReadonlySet<MessageKind> = new Set<MessageKind>([
  "fit_nudge",
  "fit_last_nudge",
  "review_request",
  "referral_nudge",
  "own_patch_nudge",
]);

/** A version as it is run: one with fall-offs holds each run at a place, and any other is walked from its start. */
type Version = Walkable & Partial<Pick<FlowDefinition, "falls" | "asides">>;

/** A flow as it is run: its versions that came into force, and the one a run entered now starts on. */
export interface FlowToRun {
  readonly id: string;
  readonly version: number;
  readonly versions: ReadonlyMap<number, Version>;
}

/** What a pass is made with. */
export interface Pass {
  readonly db: D1Database;
  readonly now: Date;
  readonly log: Logger;
  readonly hours: ReminderHours;
  readonly valueOf: ValueOf;
  readonly kinds: Readonly<Partial<Record<string, StepKind>>>;
}

/** Binds a value, and answers its placeholder. */
type Bind = (value: SqlValue) => string;

/** What a flow's runs are read with, as SQL over `r`, the run, and `p`, its person. */
export interface RunReads {
  /** Joined after them. */
  readonly joins?: string;
  /** Whether what started the run still stands: one that does not is left as it is, and may stand again. */
  readonly stands: string;
  /** Whose reminder hour is asked; null where no message of it waits for one. */
  readonly city: string | null;
  /** What its messages are about; the run's own subject without one. */
  readonly about?: string;
  /** The moment its waits count from, by name; the run's own without `sql`. */
  readonly moment: { readonly name: "visit" | "service_due" | "credits_end" | "trigger"; readonly sql?: string };
  /** When what it is about was there. */
  readonly since?: string;
  /** Which messages `m` went about the same: those about the run's subject without one. */
  readonly sent?: string;
  readonly facts: Readonly<Partial<Record<FlowFact, string>>>;
  /** A step done by the write that started the run, where the walk begins. */
  readonly known?: { readonly step: string; readonly result: string; readonly at: string };
}

/** What a job runs of a flow: the waits it serves, and how its runs are entered and read. */
export interface Source {
  readonly flow: string;
  readonly waits: readonly string[];
  /** `reach` is what a moment must be in for a message of its waits to go now. */
  readonly starts: (pass: Pass, reach: Span) => Starts | Promise<Starts>;
  readonly reads: (pass: Pass, bind: Bind) => RunReads;
  /** Whether the moment a run was entered with may have changed, so open runs are found by it as it stands now. */
  readonly momentMoves?: true;
  /**
   * Whether what went before a step's time settles it: `ever` where a message about the same goes once, `since` where
   * one before the step's time does not count, `never` where the step's own `unless` holds it instead.
   */
  readonly gone: "ever" | "since" | "never";
  /** Runs whose moment is before this are closed; null where none is closed by its moment. */
  readonly closesBefore: (pass: Pass) => Date | null;
}

type Row = Readonly<Record<string, string | number | null>>;

/** A run as it is read. */
interface OpenRun {
  readonly id: string;
  readonly version: number;
  readonly personId: string;
  readonly standsAt: string | null;
  /** The step a fall-off took it from. */
  readonly left: string | null;
  /** What was told of the client and not looked at yet, as this was read. */
  readonly told: readonly string[];
  readonly about: { readonly kind: string; readonly id: string };
  readonly from: string | undefined;
  readonly now: Omit<RunNow, "sentAt" | "gone">;
  readonly lastSent: ReadonlyMap<string, Date>;
  readonly reach: Parameters<StepKind["ask"]>[1];
}

const text = (row: Row, column: string): string => String(row[column] ?? "");
const dateOf = (value: string | number | null | undefined): Date | null =>
  typeof value === "string" ? new Date(value) : null;

interface DoneStep {
  readonly step: string;
  readonly state: "waiting" | "done";
  readonly result: string | null;
  readonly at: string;
}

function runOf(row: Row, reads: RunReads): OpenRun {
  const steps = JSON.parse(text(row, "steps")) as DoneStep[];
  const done = new Map(
    steps.flatMap(({ step, result, at }) => (result === null ? [] : [[step, { result, at: new Date(at) }] as const])),
  );
  const knownAt = dateOf(row.known_at);
  const { known, moment } = reads;
  if (known !== undefined && typeof row.known_result === "string" && knownAt !== null)
    done.set(known.step, { result: row.known_result, at: knownAt });
  const at = dateOf(row.moment);
  const asked = Object.keys(reads.facts) as FlowFact[];
  const consents = [
    ...(row.launches_agreed === 1 ? (["agreed_to_launches"] as const) : []),
    ...(row.visits_agreed === 1 ? (["agreed_to_visits"] as const) : []),
  ];
  // A flow that reads a consent its own way is held to that.
  const facts = [
    ...asked.filter((fact) => row[`is_${fact}`] === 1),
    ...consents.filter((consent) => !asked.includes(consent)),
  ];
  const sent = JSON.parse(text(row, "sent")) as Record<string, string>;
  return {
    id: text(row, "id"),
    version: Number(row.version),
    personId: text(row, "person_id"),
    standsAt: row.step === null ? null : text(row, "step"),
    left: row.step_left === null ? null : text(row, "step_left"),
    told: JSON.parse(text(row, "told")) as string[],
    about: { kind: text(row, "subject_kind"), id: text(row, "about") },
    from: known?.step,
    now: {
      event: text(row, "event") as RunNow["event"],
      moments: { trigger: dateOf(row.moment_at) ?? undefined, ...(at === null ? {} : { [moment.name]: at }) },
      since: dateOf(row.since),
      facts: new Set(facts),
      done,
      waiting: new Set(steps.filter(({ state }) => state === "waiting").map(({ step }) => step)),
    },
    lastSent: new Map(Object.entries(sent).map(([kind, last]) => [kind, new Date(last)])),
    reach: {
      erased: row.erased === 1,
      hasNumber: row.has_number === 1,
      askedNot: row.asked_not === 1,
      agreedToVisits: row.visits_agreed === 1,
      agreedToLaunches: row.launches_agreed === 1,
      hourCame: row.hour_came === 1,
    },
  };
}

/** The waits a run stands at with nothing left before them, and what its moment must be before for one to have come. */
interface Later {
  readonly waits: readonly string[];
  readonly before: string;
}

/** Which of a flow's open runs are read: those whose moment is in a span, every one but those at a later wait, one by its ID, or some people's. */
export type Which =
  Span | { readonly run: string } | { readonly people: readonly string[] } | { readonly later: Later } | "every";

function whichSql(which: Which, moment: string, bind: Bind): string {
  if (which === "every") return "1 = 1";
  if ("later" in which) {
    const { waits, before } = which.later;
    const standsLater = `${stepOf("r")} IN (SELECT value FROM json_each(${bind(JSON.stringify(waits))}))`;
    return `(${stepOf("r")} IS NULL OR NOT ${standsLater} OR ${moment} < ${bind(before)})`;
  }
  if ("run" in which) return `r.id = ${bind(which.run)}`;
  if ("people" in which) return `r.person_id IN (SELECT value FROM json_each(${bind(JSON.stringify(which.people))}))`;
  const { from, to } = which;
  return `${from === null ? "" : `r.moment_at >= ${bind(from)} AND `}r.moment_at < ${bind(to)}`;
}

/** The open runs that still stand, the earliest first and then by client, each with its facts as they are now. */
export async function openRuns(pass: Pass, source: Source, which: Which): Promise<OpenRun[]> {
  const values: SqlValue[] = [];
  const bind: Bind = (value) => `?${String(values.push(value))}`;
  const reads = source.reads(pass, bind);
  const came = reads.city === null ? null : reminderHourCame(reads.city, values.length + 1, pass.hours, pass.now);
  values.push(...(came?.values ?? []));
  const { known, sent = "m.subject_id = r.subject_id" } = reads;
  const facts = Object.entries(reads.facts).map(([fact, sql]) => `, ${sql} AS is_${fact}`);
  const { results } = await pass.db
    .prepare(
      `SELECT r.id, ${versionOf("r")} AS version, r.event, r.person_id, ${stepOf("r")} AS step, ${leftOf("r")} AS step_left, r.subject_kind, r.moment_at,
         ${reads.about ?? "r.subject_id"} AS about, ${reads.moment.sql ?? "r.moment_at"} AS moment,
         ${reads.since ?? "NULL"} AS since, ${known?.result ?? "NULL"} AS known_result, ${known?.at ?? "NULL"} AS known_at,
         (SELECT json_group_array(json_object('step', d.step, 'state', d.state, 'result', d.result, 'at', d.at))
           FROM flow_steps_done d WHERE d.run_id = r.id) AS steps,
         (SELECT json_group_array(e.id) FROM flow_events e WHERE e.person_id = r.person_id) AS told,
         (SELECT json_group_object(each.kind, each.at) FROM (SELECT m.kind, MAX(m.created_at) AS at
           FROM outbound_messages m WHERE ${sent} GROUP BY m.kind) each) AS sent,
         p.erased_at IS NOT NULL AS erased, ${hasNumberSql("p.mobile_e164")} AS has_number,
         ${askedNotSql("p.id")} AS asked_not, ${latestConsentSql("p.id", "whatsapp_visits")} AS visits_agreed,
         ${latestConsentSql("p.id", "whatsapp_launches")} AS launches_agreed, ${came?.sql ?? "0"} AS hour_came
         ${facts.join("")}
       FROM flow_runs r JOIN people p ON p.id = r.person_id ${reads.joins ?? ""}
       WHERE r.flow_id = ${bind(source.flow)} AND r.ended_at IS NULL AND ${whichSql(which, reads.moment.sql ?? "r.moment_at", bind)} AND ${reads.stands}
       ORDER BY r.counted_from, r.person_id, r.id`,
    )
    .bind(...values)
    .all<Row>();
  return results.map((row) => runOf(row, reads));
}

/** A step a pass is about to start, and the run it is of. */
interface Taken {
  readonly run: OpenRun;
  readonly step: Action;
  readonly id: string;
  readonly answer: "goes" | "not";
}

/** What a run's walk reads, `also` the steps this pass has done for it. */
function nowOf(
  run: OpenRun,
  { flow, gone, now }: { readonly flow: Walkable; readonly gone: Source["gone"]; readonly now: Date },
  also: ReadonlyMap<string, string> = new Map(),
): RunNow {
  const kinds = new Map(flow.steps.map((step) => [step.id, messageKindOf(step as Action)]));
  const lastOf = (step: string) => run.lastSent.get(kinds.get(step) ?? "") ?? null;
  const done = new Map(run.now.done);
  for (const [step, result] of also) done.set(step, { result, at: now });
  return {
    ...run.now,
    done,
    sentAt: lastOf,
    gone: (step, came) => {
      const last = lastOf(step);
      return last !== null && (gone === "ever" || (gone === "since" && last >= came));
    },
  };
}

/**
 * The steps taken by one pass: at most so many of a kind of message, or of a step that sends none, and one message of a
 * kind about the same thing, or to a client.
 */
class Taking {
  readonly taken: Taken[] = [];
  readonly #count = new Map<string, number>();
  readonly #once = new Set<string>();

  hasRoom(step: Action): boolean {
    return (this.#count.get(messageKindOf(step) ?? step.id) ?? 0) < PER_PASS;
  }

  add(taken: Taken): void {
    const kind = messageKindOf(taken.step);
    if (kind !== null) {
      const key = `${kind} ${ONE_A_PASS.has(kind) ? taken.run.personId : taken.run.about.id}`;
      if (this.#once.has(key)) return;
      this.#once.add(key);
    }
    const counted = kind ?? taken.step.id;
    this.#count.set(counted, (this.#count.get(counted) ?? 0) + 1);
    this.taken.push(taken);
  }
}

interface Looked extends Pick<ReturnType<typeof walk>, "open" | "gone" | "standsAt" | "ended"> {
  readonly left: string | null;
}

/** What is open for a run and where it comes to stand, as its version is run; one not looked at yet begins at `from`. */
function lookAt(version: Version, run: RunNow, place: Place & { readonly from: string | undefined }, at: Pass): Looked {
  const { from } = place;
  if (!holdsPlace(version)) return { ...walk(version, run, at, from), left: null };
  const { step, left, open, gone, ended } = settle(version, run, { ...place, step: place.step ?? from ?? null }, at);
  return { open: open === null ? [] : [open], gone, standsAt: step, left, ended };
}

/** Walks each run, does what is open after what `serves` names, and writes it. It answers the messages, for the queue. */
export async function doOpen(
  pass: Pass,
  flow: FlowToRun,
  given: {
    readonly runs: readonly OpenRun[];
    readonly gone: Source["gone"];
    readonly serves: (after: string) => boolean;
    /** What the pass has taken for the waits before this one. */
    readonly taking?: Taking;
  },
): Promise<string[]> {
  const { now, kinds } = pass;
  const { taking = new Taking() } = given;
  const settled: Parameters<typeof writePass>[1]["settled"][number][] = [];
  const begun: { runId: string; step: string; kind: string; madeId: string; dueAt: string; stood?: Stood }[] = [];
  const standing: NonNullable<Parameters<typeof writePass>[1]["standing"]>[number][] = [];
  const ended: NonNullable<Parameters<typeof writePass>[1]["ended"]>[number][] = [];
  for (const run of given.runs) {
    const own = flow.versions.get(run.version);
    // One on a version of a later release's goes on by the newest here, from its start, and keeps its place there.
    const steps = own ?? (run.version > flow.version ? flow.versions.get(flow.version) : undefined);
    if (steps === undefined) continue;
    // Where it was read to stand, which every write of one that holds a place is held to.
    const stood = holdsPlace(steps) ? { stood: { step: run.standsAt, told: run.told } } : {};
    const place = {
      ...(own === undefined ? { step: null, left: null } : { step: run.standsAt, left: run.left }),
      from: run.from,
    };
    const first = lookAt(steps, nowOf(run, { flow: steps, gone: given.gone, now }), place, pass);
    const { open, gone } = first;
    const came = new Map(gone.map((step) => [step, "sent"]));
    for (const step of gone)
      settled.push({ runId: run.id, step, kind: "message", result: "sent", message: null, ...stood });
    for (const { step, after } of open) {
      if (!given.serves(after) || !taking.hasRoom(step)) continue;
      const answer = (await kinds[step.kind]?.ask(step, run.reach)) ?? "held";
      if (answer !== "held") taking.add({ run, step, id: crypto.randomUUID(), answer });
    }
    for (const { step, id, answer } of taking.taken.filter((each) => each.run === run)) {
      const started = kinds[step.kind]?.start(step, answer) ?? "waits";
      if (started === "waits") {
        begun.push({ runId: run.id, step: step.id, kind: step.kind, madeId: id, dueAt: dueAt(step, pass), ...stood });
        continue;
      }
      const message = started.message === null ? null : { id, kind: started.message, subject: run.about };
      settled.push({
        runId: run.id,
        step: step.id,
        kind: step.kind as FlowStep["kind"],
        result: started.result,
        message,
        ...stood,
      });
      came.set(step.id, started.result);
    }
    const reached = { step: first.standsAt, left: first.left, from: run.from };
    const after = lookAt(steps, nowOf(run, { flow: steps, gone: given.gone, now }, came), reached, pass);
    if (first.ended !== null || after.ended !== null)
      ended.push({ runId: run.id, outcome: first.ended ?? after.ended ?? "done", ...stood });
    else if (
      own !== undefined &&
      after.standsAt !== null &&
      (after.standsAt !== run.standsAt || after.left !== run.left)
    )
      standing.push({ runId: run.id, step: after.standsAt, left: after.left, ...stood });
  }
  if (settled.length + begun.length + standing.length + ended.length === 0) return [];
  const { messages, made } = await writePass(pass.db, { settled, begun, standing, ended }, now);
  for (const each of begun) if (made.has(each.madeId)) await kinds[each.kind]?.begun?.(each);
  return messages;
}

/** When a run goes on without a step's result. */
function dueAt(step: Action, { now, valueOf }: Pass): string {
  const longest = step.longest ?? { days: 1 };
  const until = { after: "trigger" as const, by: longest };
  return (cameAt({ id: step.id, kind: "wait", until, next: step.id }, now, valueOf) ?? now).toISOString();
}

/** The widest span a wait's steps may go in, over the versions runs are on, each step then held to its own by the walk. */
export function spanOf(flow: FlowToRun, wait: string, { now, valueOf }: Pass): Span | null {
  const spans = [...flow.versions.values()].flatMap(({ steps }) => {
    const waited = steps.find((step) => step.id === wait);
    if (waited === undefined || !isWait(waited)) return [];
    return actionsAfter(steps, waited).flatMap((step) => {
      const next = steps.find((each) => each.id === step.next);
      const following = next !== undefined && isWait(next) ? next : undefined;
      return openSpan({ wait: waited, late: step.late ?? "any", next: following }, now, valueOf) ?? [];
    });
  });
  return widest(spans);
}

/** The span that holds every one given; null for none. */
function widest(spans: readonly Span[]): Span | null {
  const froms = spans.flatMap(({ from }) => from ?? []).toSorted();
  const to = spans
    .map((span) => span.to)
    .toSorted()
    .at(-1);
  return to === undefined ? null : { from: froms.length < spans.length ? null : (froms[0] ?? null), to };
}

/**
 * The waits after `wait` in any version: a run at one has every step before it settled, so until one of them comes it has
 * nothing to do. One that counts from anything but the runs' own moment is left out, and so is one a run may come back
 * from, so the runs at it are read. Null where none is left.
 */
function laterThan(flow: FlowToRun, wait: string, moment: string, { now, valueOf }: Pass): Later | null {
  const later = [...flow.versions.values()].flatMap((version) => {
    const at = version.steps.findIndex((step) => step.id === wait);
    const waits = version.steps.filter((step, index): step is Wait => isWait(step) && index > at);
    return waits.flatMap((each) => {
      const before = countsFrom(each) === moment ? cameIfBefore(each, now, valueOf) : null;
      const isLeftOut = before === null || (holdsPlace(version) && mayReturn(version, each.id));
      return isLeftOut ? [] : [{ id: each.id, before }];
    });
  });
  const before = later
    .map((each) => each.before)
    .toSorted()
    .at(-1);
  return before === undefined ? null : { waits: later.map(({ id }) => id), before };
}

function countsFrom({ until }: Wait): unknown {
  if ("events" in until) return null;
  return "before" in until ? until.before : until.after;
}

/** Whether the reminder hour has come in any city, for a source that waits for it. */
export function hasHourCome(pass: Pass, source: Source): boolean {
  const { city } = source.reads(pass, () => "NULL");
  return city === null || reminderHourCame(city, 1, pass.hours, pass.now) !== null;
}

/** One job's pass over a flow: the messages it wrote, for the queue. Before any city's hour has come it reads nothing. */
export async function serve(pass: Pass, flow: FlowToRun, source: Source): Promise<string[]> {
  if (!hasHourCome(pass, source)) return [];
  const served = source.waits.flatMap((wait) => {
    const span = spanOf(flow, wait, pass);
    return span === null ? [] : [{ wait, span }];
  });
  const reach = widest(served.map(({ span }) => span));
  if (reach !== null) await enterRuns(pass.db, flow, await source.starts(pass, reach), pass.now);
  const written: string[] = [];
  const taking = new Taking();
  const { moment } = source.reads(pass, () => "NULL");
  for (const { wait, span } of served) {
    const later = laterThan(flow, wait, moment.name, pass);
    const moving = later === null ? "every" : { later };
    const runs = await openRuns(pass, source, source.momentMoves === true ? moving : span);
    written.push(...(await doOpen(pass, flow, { runs, gone: source.gone, serves: (after) => after === wait, taking })));
  }
  const before = source.closesBefore(pass);
  if (before !== null) await closeRuns(pass.db, flow.id, before.toISOString(), pass.now);
  return written;
}

/** Whether a step follows a result, or a wait that counts from one, rather than a wait some job serves by its time. */
const followsResult =
  (sources: readonly Source[]) =>
  (after: string): boolean =>
    !sources.some(({ waits }) => waits.includes(after));

/** Does what follows a result, reading the runs each way the flow's sources do: each way finds its own kind of run. */
async function doFollowing(
  pass: Pass,
  flow: FlowToRun,
  sources: readonly Source[],
  which: { readonly run: string } | "every",
): Promise<string[]> {
  const written: string[] = [];
  const ways = new Map(sources.map((source) => [source.reads, source]));
  for (const source of ways.values()) {
    const runs = await openRuns(pass, source, which);
    written.push(...(await doOpen(pass, flow, { runs, gone: source.gone, serves: followsResult(sources) })));
  }
  return written;
}

/**
 * What a step that waits came to, and all that may follow at once. A result late, given twice, or for a step never
 * begun changes nothing. `sources` are all of the flow's.
 */
export async function resultCame(
  pass: Pass,
  flow: FlowToRun,
  sources: readonly Source[],
  came: { readonly runId: string; readonly step: string; readonly result: string },
): Promise<string[]> {
  if (!(await recordResult(pass.db, came, came.result, pass.now))) return [];
  return doFollowing(pass, flow, sources, { run: came.runId });
}

/** Lets each step go on that has waited its longest, in every flow. */
export const letGo = ({ db, now }: Pass): Promise<string[]> => letGoPastLongest(db, now);

/**
 * What follows a result and could not go as it came, such as a message whose hour had not: only of a flow with a step
 * that waits, so for any other nothing is read.
 */
export async function goOn(pass: Pass, flow: FlowToRun, sources: readonly Source[]): Promise<string[]> {
  const waits = [...flow.versions.values()].some(({ steps }) => steps.some((step) => "longest" in step));
  return waits ? doFollowing(pass, flow, sources, "every") : [];
}
