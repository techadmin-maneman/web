// Bringing the agent of each kind of call in step with its kind and the library
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md). One kind a run, held by the job that has it. Each step is
// written down as it is done, so a run that stops half way is gone on with by the next, and calls keep the words before
// until the whole change is ready.

import type { CallBudget } from "../../lib/call-budget.ts";
import { HOUR_MS, MINUTE_MS } from "../../lib/durations.ts";
import type { Rows } from "../../lib/rows.ts";
import type { Logger } from "../../log.ts";
import { agentOf, type AgentFile, type AgentSpec } from "../../policy/call-agents.ts";
import type { CallKindShape } from "../../policy/call-kinds.ts";
import type { AgentKeeper, Answered, ResultChange } from "../../providers/calling/agents.ts";
import { ourWordsBack } from "./agent-edits.ts";
import { versionsInCalls } from "./call-agents.ts";
import { listCallKinds, type CallKind } from "./call-kinds.ts";
import { callRules } from "./call-rules.ts";

const TRY_AGAIN_MS = 15 * MINUTE_MS;
/** How long a job may have a kind before another may take it: longer than any run. */
const HELD_MS = 10 * MINUTE_MS;
/** How long a provider that cannot be reached is tried before anybody is told. */
export const TOLD_AFTER_MS = HOUR_MS;

export interface Keeping {
  readonly db: D1Database;
  readonly keeper: AgentKeeper;
  /** The run's outside calls: one refused is made by the next run. */
  readonly budget: CallBudget;
  readonly now: Date;
  readonly log: Logger;
}

/** Why an agent is not in step: the first is tried again by itself, the others wait for somebody. */
export const FAULTS = ["unreachable", "refused", "too_long"] as const;
type Fault = (typeof FAULTS)[number];
export type AgentRow = Rows["call_agents"];
/** What one run came to: `kind` is the one it had, and `state` how far it got. */
export interface Kept {
  readonly kind: string;
  /** `key_refused` is of our key and no kind's fault: its row says unreachable. */
  readonly state: "in_step" | "stopped" | "gone" | "key_refused" | Fault;
  /** Whether the provider answered all it was asked, and was asked something: only that says it can be reached. */
  readonly isAnswered: boolean;
  /** Since when it has failed; null where it did not. */
  readonly since: string | null;
  /** Whether its calls wait meanwhile, and do not go by the words before. */
  readonly waits: boolean;
}

/** Whether a kind's calls wait: it has no words live, or a wish not to be called would not be heard on them. */
export const isWaiting = ({ live_version: live, not_heard_since: since }: AgentRow): boolean =>
  live === null || since !== null;

export interface Wanted {
  readonly kind: CallKind;
  /** The kind's version its agent is to carry. */
  readonly version: number;
  readonly made: ReturnType<typeof agentOf>;
}

/** What the agent of a version is given of the library as it now stands: our own item, and the files it picks. */
export async function filesNow(db: D1Database): Promise<(shape: CallKindShape) => AgentFile[]> {
  const { results } = await db
    .prepare(
      `SELECT i.id, i.name, i.role, i.added_by IS NULL AS own, v.text FROM library_items i
       JOIN library_versions v ON v.item_id = i.id AND v.replaced_at IS NULL WHERE i.retired_at IS NULL`,
    )
    .all<AgentFile>();
  const files = new Map(results.map((file) => [file.id, file]));
  const own = results.filter((file) => file.own === 1);
  return ({ library }) => [...own, ...library.flatMap((id) => files.get(id) ?? [])];
}

/** Every kind in use that is approved, with the agent it comes to now. */
export async function wantedAgents(db: D1Database): Promise<readonly Wanted[]> {
  const [kinds, filesOf, rules] = await Promise.all([listCallKinds(db), filesNow(db), callRules(db)]);
  return kinds.flatMap((kind) => {
    if (kind.retired !== null || kind.live === null) return [];
    const { shape, version } = kind.live;
    return [{ kind, version, made: agentOf(kind.id, shape, filesOf(shape), rules) }];
  });
}

export async function hashOf(keeper: AgentKeeper, spec: AgentSpec): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(keeper.carries(spec)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function agentRows(db: D1Database, provider: string): Promise<ReadonlyMap<string, AgentRow>> {
  const { results } = await db.prepare("SELECT * FROM call_agents WHERE provider = ?1").bind(provider).all<AgentRow>();
  return new Map(results.map((row) => [row.kind_id, row]));
}

export type Changes = Partial<Omit<AgentRow, "kind_id" | "provider">>;

/** Writes to a kind's row while this job has it; false where another has taken it since. */
export async function write(
  { db, keeper }: Keeping,
  { kind, job }: { readonly kind: string; readonly job: string },
  changes: Changes,
): Promise<boolean> {
  const names = Object.keys(changes);
  const sets = names.map((name, index) => `${name} = ?${String(index + 4)}`).join(", ");
  const { meta } = await db
    .prepare(`UPDATE call_agents SET ${sets} WHERE kind_id = ?1 AND provider = ?2 AND held_by = ?3`)
    .bind(kind, keeper.name, job, ...Object.values(changes))
    .run();
  return meta.changes === 1;
}

/** Takes a kind for a job; null where another has it. */
export async function hold({ db, keeper, now }: Keeping, kind: string, job: string): Promise<AgentRow | null> {
  return db
    .prepare(
      `INSERT INTO call_agents (kind_id, provider, held_by, held_until) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (kind_id, provider) DO UPDATE SET held_by = excluded.held_by, held_until = excluded.held_until
         WHERE held_until IS NULL OR held_until <= ?5 RETURNING *`,
    )
    .bind(kind, keeper.name, job, new Date(now.getTime() + HELD_MS).toISOString(), now.toISOString())
    .first<AgentRow>();
}
export const LET_GO = { held_by: null, held_until: null } as const;
const WELL = { fault: null, fault_detail: null, fault_since: null, try_at: null } as const;
const NOT_MADE = {
  agent_id: null,
  live_version: null,
  live_hash: null,
  synced_at: null,
  next_version: null,
  asks_old: 0,
  not_heard_since: null,
  rules_sent: null,
} as const;

/** `step_gone` is of what a step names, a version saved before for one: the agent itself is there. */
export type Failed = Exclude<Answered<unknown>, { state: "done" }> | { readonly state: "later" | "step_gone" };
export class Stopped extends Error {
  readonly why: Failed;
  constructor(why: Failed) {
    super(why.state);
    this.why = why;
  }
}

/** One outside call of the run's, for its value. One that did not go well throws `Stopped`. */
async function ask<Value>({ budget }: Keeping, call: () => Promise<Answered<Value>>): Promise<Value> {
  if (!budget.spend(1)) throw new Stopped({ state: "later" });
  const answered = await call();
  if (answered.state === "done") return answered.value;
  throw new Stopped(answered);
}

/** Goes on only with an agent that bears our name for this environment: one renamed or not there is not ours to change. */
async function mustBeOurs(keeping: Keeping, agent: string): Promise<void> {
  const listed = await ask(keeping, () => keeping.keeper.list());
  if (!listed.some(({ id }) => id === agent)) throw new Stopped({ state: "gone" });
}

/** The same of an agent it already has: what is refused of one the provider no longer has is no fault of its words. */
export async function askOf<Value>(
  keeping: Keeping,
  agent: string,
  call: () => Promise<Answered<Value>>,
): Promise<Value> {
  try {
    return await ask(keeping, call);
  } catch (error) {
    if (!(error instanceof Stopped) || !["refused", "gone"].includes(error.why.state)) throw error;
    await mustBeOurs(keeping, agent);
    throw error.why.state === "refused" ? error : new Stopped({ state: "step_gone" });
  }
}

/** Makes one change of what an agent's calls are read for. A question that is gone was changed meanwhile: look again. */
export const change = (keeping: Keeping, agent: string, { run }: ResultChange): Promise<null> =>
  askOf(keeping, agent, async () => {
    const answered = await run();
    return answered.state === "gone" ? { state: "unreachable" } : answered;
  });

/** What the calls and the tries of a kind that are open are to be read for, by the versions they went on. */
async function askedInCalls({ db, keeper, now }: Keeping, kind: string): Promise<ReadonlySet<string>> {
  const open = (await versionsInCalls(db, keeper.name, now)).get(kind) ?? [];
  return new Set(open.flatMap((version) => keeper.asks({ ...version, kind })));
}

/** Takes out what the words before had calls read for, but for what a call still open went on: 1 where any is left. */
async function takeOut(
  keeping: Keeping,
  { kind, agent }: { readonly kind: string; readonly agent: string },
  changes: readonly ResultChange[],
): Promise<0 | 1> {
  const gone = changes.filter(({ after }) => after);
  if (gone.length === 0) return 0;
  const asked = await askedInCalls(keeping, kind);
  for (const each of gone) if (!asked.has(each.name)) await change(keeping, agent, each);
  return gone.some(({ name }) => asked.has(name)) ? 1 : 0;
}

/** The agent a kind has, or one made where it has none: one made whose answer was lost is there by its name. */
export async function agentFor(keeping: Keeping, spec: AgentSpec, id: string | null): Promise<string> {
  if (id !== null) {
    await mustBeOurs(keeping, id);
    return id;
  }
  const listed = await ask(keeping, () => keeping.keeper.list());
  const lost = listed.find(({ kind }) => kind === spec.kind);
  return lost?.id ?? (await ask(keeping, () => keeping.keeper.make(spec)));
}

interface ToBring {
  readonly spec: AgentSpec;
  readonly hash: string;
  readonly version: number;
}

/**
 * Takes the questions of the words before out of an agent in step, and says whether it could. One that fails is no fault,
 * as calls go by the new words: it is tried again later.
 */
async function takeOutOld(
  keeping: Keeping,
  { kind, job, agent }: { readonly kind: string; readonly job: string; readonly agent: string },
  read: () => Promise<readonly ResultChange[]>,
): Promise<boolean> {
  const at = { kind, job };
  try {
    await write(keeping, at, { asks_old: await takeOut(keeping, { kind, agent }, await read()) });
    return true;
  } catch (error) {
    if (!(error instanceof Stopped) || error.why.state === "gone") throw error;
    await write(keeping, at, { try_at: new Date(keeping.now.getTime() + TRY_AGAIN_MS).toISOString(), ...LET_GO });
    return false;
  }
}

/**
 * Every step from where the kind's row says the last run got to. Each that did not go well throws `Stopped`. What a row
 * says is live is written in one, so it is never of two versions. Answers whether the provider did all it was asked.
 */
async function bringInStep(
  keeping: Keeping,
  { spec, hash, version }: ToBring,
  row: AgentRow,
  job: string,
): Promise<boolean> {
  const { keeper, now } = keeping;
  const at = { kind: spec.kind, job };
  const keep = async (changes: Changes): Promise<void> => {
    if (!(await write(keeping, at, changes))) throw new Stopped({ state: "later" });
  };
  let { next_version: next } = row;
  if (row.next_hash !== hash) {
    next = null;
    // From here it may have questions beside those its calls go by.
    await keep({ next_hash: hash, next_version: null, asks_old: 1 });
  }
  const agent = await agentFor(keeping, spec, row.agent_id);
  if (row.agent_id === null) await keep({ agent_id: agent });
  if (next === null) {
    next = await askOf(keeping, agent, () => keeper.save(agent, spec));
    await keep({ next_version: next });
  }
  const live = next;
  const changes = await askOf(keeping, agent, () => keeper.resultChanges(agent, spec));
  for (const each of changes.filter(({ after }) => !after)) await change(keeping, agent, each);
  // Which rules it goes by is not known until the answer to this is.
  if (spec.toUs !== undefined) await keep({ rules_sent: null });
  await askOf(keeping, agent, () => keeper.goLive(agent, live));
  await keep({
    rules_sent: spec.toUs === undefined ? null : JSON.stringify(spec.toUs),
    ...{ live_version: live, live_hash: hash, kind_version: version, synced_at: now.toISOString() },
    ...{ next_hash: null, next_version: null, not_heard_since: null, ...WELL },
  });
  await ourWordsBack(keeping, spec.kind).run();
  return takeOutOld(keeping, { ...at, agent }, () => Promise.resolve(changes));
}

/** Whether an agent in step has questions of the words before that no open call needs any more. */
async function hasOldToForget(keeping: Keeping, row: AgentRow | undefined, { spec, hash }: ToBring): Promise<boolean> {
  // Not where its newest words wait for somebody: its calls go by the words before.
  if (row?.live_hash !== hash) return false;
  if (row.asks_old !== 1 || (row.try_at !== null && row.try_at > keeping.now.toISOString())) return false;
  const own = new Set(keeping.keeper.asks(spec));
  return [...(await askedInCalls(keeping, spec.kind))].every((name) => own.has(name));
}

/** Takes those questions out, and says whether it could. */
async function forgetOld(keeping: Keeping, { spec }: ToBring, row: AgentRow, job: string): Promise<boolean> {
  const { agent_id: agent } = row;
  if (agent === null) return false;
  return takeOutOld(keeping, { kind: spec.kind, job, agent }, async () => {
    await mustBeOurs(keeping, agent);
    return askOf(keeping, agent, () => keeping.keeper.resultChanges(agent, spec));
  });
}

/** What a run that stopped leaves behind for the next. */
function leaves(
  why: Failed,
  row: AgentRow,
  now: Date,
): { state: Kept["state"]; since: string | null; changes: Changes } {
  if (why.state === "later") return { state: "stopped", since: null, changes: {} };
  if (why.state === "gone") return { state: "gone", since: null, changes: { ...NOT_MADE, ...WELL } };
  const fault = why.state === "refused" ? "refused" : "unreachable";
  // One refused is not tried again as it is, so each refusal is a new one.
  const isStill = fault === "unreachable" && row.fault === fault;
  const since = (isStill ? row.fault_since : null) ?? now.toISOString();
  const again = fault === "refused" ? null : new Date(now.getTime() + TRY_AGAIN_MS).toISOString();
  const detail = why.state === "refused" ? why.code : null;
  const state = why.state === "key_refused" ? why.state : fault;
  // Its version is saved again: the one it named is no longer there.
  const lost = why.state === "step_gone" ? { next_version: null } : {};
  return { state, since, changes: { fault, fault_detail: detail, fault_since: since, try_at: again, ...lost } };
}

/** Whether there is something to do for a kind now: not where it is in step, waits its turn, or was refused as it is. */
function isDue(row: AgentRow | undefined, { hash, version }: { hash: string; version: number }, now: Date): boolean {
  if (row === undefined) return true;
  if (row.live_hash === hash && row.next_hash === null)
    return row.kind_version !== version || row.fault !== null || row.next_version !== null;
  if (row.next_hash !== hash) return true;
  return row.fault !== "refused" && (row.try_at === null || row.try_at <= now.toISOString());
}

/** Brings the first kind that is out of step in step, or as far as it gets; null where all are. */
export async function keepAgents(keeping: Keeping): Promise<Kept | null> {
  const { db, keeper, now, log } = keeping;
  const rows = await agentRows(db, keeper.name);
  for (const { kind, version, made } of await wantedAgents(db)) {
    const row = rows.get(kind.id);
    if (made.state === "unfinished") continue;
    const job = crypto.randomUUID();
    if (made.state === "too_long") {
      const over = String(made.over);
      if (row?.fault === "too_long" && row.fault_detail === over) continue;
      const held = await hold(keeping, kind.id, job);
      if (held === null) continue;
      const since = now.toISOString();
      const fault = { fault: "too_long", fault_detail: over, fault_since: since, try_at: null } as const;
      // A change given up half way: its calls go by what `live_hash` says. The version saved for it stays named, as the
      // provider may have it current.
      await write(keeping, { kind: kind.id, job }, { ...fault, next_hash: null, ...LET_GO });
      return { kind: kind.id, state: "too_long", isAnswered: false, since, waits: isWaiting(held) };
    }
    const wanted = { spec: made.spec, version, hash: await hashOf(keeper, made.spec) };
    const isInStep = !isDue(row, wanted, now);
    if (isInStep && !(await hasOldToForget(keeping, row, wanted))) continue;
    const held = await hold(keeping, kind.id, job);
    if (held === null) continue;
    try {
      let isAnswered = false;
      if (held.live_hash !== wanted.hash || held.next_hash !== null || held.next_version !== null) {
        isAnswered = await bringInStep(keeping, wanted, held, job);
      } else if (isInStep) isAnswered = await forgetOld(keeping, wanted, held, job);
      // Approved again with nothing it carries changed: there is nothing to send.
      else await write(keeping, { kind: kind.id, job }, { kind_version: version });
      await write(keeping, { kind: kind.id, job }, { ...WELL, ...LET_GO });
      return { kind: kind.id, state: "in_step", isAnswered, since: null, waits: false };
    } catch (error) {
      if (!(error instanceof Stopped)) throw error;
      const { state, since, changes } = leaves(error.why, held, now);
      await write(keeping, { kind: kind.id, job }, { ...changes, ...LET_GO });
      log.warn("call_agent_not_in_step", { kind: kind.id, state });
      return { kind: kind.id, state, isAnswered: false, since, waits: isWaiting(held) };
    }
  }
  return null;
}
