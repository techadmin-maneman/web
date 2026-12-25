// Bringing the agent of each kind of call in step with its kind and the library
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md). One kind a run, held by the job that has it. Each step is
// written down as it is done, so a run that stops half way is gone on with by the next, and calls keep the words before
// until the whole change is ready.

import type { CallBudget } from "../../lib/call-budget.ts";
import { HOUR_MS, MINUTE_MS } from "../../lib/durations.ts";
import type { Rows } from "../../lib/rows.ts";
import type { Logger } from "../../log.ts";
import { agentOf, type AgentFile, type AgentSpec } from "../../policy/call-agents.ts";
import type { AgentKeeper, Answered } from "../../providers/calling/agents.ts";
import { listCallKinds, type CallKind } from "./call-kinds.ts";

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
  readonly state: "in_step" | "stopped" | "gone" | Fault;
  /** Since when it has failed; null where it did not. */
  readonly since: string | null;
}

export interface Wanted {
  readonly kind: CallKind;
  /** The kind's version its agent is to carry. */
  readonly version: number;
  readonly made: ReturnType<typeof agentOf>;
}

/** Every kind in use that is approved, with the agent it comes to now. */
export async function wantedAgents(db: D1Database): Promise<readonly Wanted[]> {
  const kinds = await listCallKinds(db);
  const { results } = await db
    .prepare(
      `SELECT i.id, i.name, i.role, i.added_by IS NULL AS own, v.text FROM library_items i
       JOIN library_versions v ON v.item_id = i.id AND v.replaced_at IS NULL WHERE i.retired_at IS NULL`,
    )
    .all<AgentFile & { readonly id: string; readonly own: number }>();
  const files = new Map(results.map((file) => [file.id, file]));
  const own = results.filter((file) => file.own === 1);
  return kinds.flatMap((kind) => {
    if (kind.retired !== null || kind.live === null) return [];
    const { shape, version } = kind.live;
    const picked = shape.library.flatMap((id) => files.get(id) ?? []);
    return [{ kind, version, made: agentOf(kind.id, shape, [...own, ...picked]) }];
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

type Changes = Partial<Omit<AgentRow, "kind_id" | "provider">>;

/** Writes to a kind's row while this job has it; false where another has taken it since. */
async function write(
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
async function hold({ db, keeper, now }: Keeping, kind: string, job: string): Promise<AgentRow | null> {
  return db
    .prepare(
      `INSERT INTO call_agents (kind_id, provider, held_by, held_until) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (kind_id, provider) DO UPDATE SET held_by = excluded.held_by, held_until = excluded.held_until
         WHERE held_until IS NULL OR held_until <= ?5 RETURNING *`,
    )
    .bind(kind, keeper.name, job, new Date(now.getTime() + HELD_MS).toISOString(), now.toISOString())
    .first<AgentRow>();
}
const LET_GO = { held_by: null, held_until: null } as const;
const WELL = { fault: null, fault_detail: null, fault_since: null, try_at: null } as const;
const NOT_MADE = { agent_id: null, live_version: null, live_hash: null, synced_at: null, next_version: null } as const;

type Failed = Exclude<Answered<unknown>, { state: "done" }> | { readonly state: "later" };
class Stopped extends Error {
  readonly why: Failed;
  constructor(why: Failed) {
    super(why.state);
    this.why = why;
  }
}

/** Every step from where the kind's row says the last run got to. Each that did not go well throws `Stopped`. */
async function bringInStep(
  keeping: Keeping,
  { spec, hash, version }: { readonly spec: AgentSpec; readonly hash: string; readonly version: number },
  row: AgentRow,
  job: string,
): Promise<void> {
  const { keeper, budget, now } = keeping;
  const at = { kind: spec.kind, job };
  const ask = async <Value>(call: () => Promise<Answered<Value>>, ifGone?: "unreachable"): Promise<Value> => {
    if (!budget.spend(1)) throw new Stopped({ state: "later" });
    const answered = await call();
    if (answered.state === "done") return answered.value;
    throw new Stopped(answered.state === "gone" && ifGone !== undefined ? { state: ifGone } : answered);
  };
  const keep = async (changes: Changes): Promise<void> => {
    if (!(await write(keeping, at, changes))) throw new Stopped({ state: "later" });
  };

  let { agent_id: id, next_version: next } = row;
  if (row.next_hash !== hash) {
    next = null;
    await keep({ next_hash: hash, next_version: null });
  }
  if (id === null) {
    // One made whose answer was lost is there by its name.
    const listed = await ask(() => keeper.list());
    id = listed.find((each) => each.kind === spec.kind)?.id ?? (await ask(() => keeper.make(spec)));
    await keep({ agent_id: id });
  }
  const agent = id;
  if (next === null) {
    next = await ask(() => keeper.save(agent, spec));
    await keep({ next_version: next });
  }
  const live = next;
  const changes = await ask(() => keeper.resultChanges(agent, spec));
  for (const change of changes.filter(({ after }) => !after)) await ask(change.run, "unreachable");
  if (row.live_version !== live) {
    await ask(() => keeper.goLive(agent, live));
    await keep({ live_version: live, kind_version: version });
  }
  for (const change of changes.filter(({ after }) => after)) await ask(change.run, "unreachable");
  await keeping.db
    .prepare(
      "UPDATE call_agent_edits SET put_back_at = ?3 WHERE kind_id = ?1 AND provider = ?2 AND put_back_at IS NULL",
    )
    .bind(spec.kind, keeper.name, now.toISOString())
    .run();
  await keep({
    live_hash: hash,
    kind_version: version,
    synced_at: now.toISOString(),
    next_hash: null,
    next_version: null,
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
  return { state: fault, since, changes: { fault, fault_detail: detail, fault_since: since, try_at: again } };
}

/** Whether there is something to do for a kind now: not where it is in step, waits its turn, or was refused as it is. */
function isDue(row: AgentRow | undefined, { hash, version }: { hash: string; version: number }, now: Date): boolean {
  if (row === undefined) return true;
  if (row.live_hash === hash && row.next_hash === null) return row.kind_version !== version || row.fault !== null;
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
      if ((await hold(keeping, kind.id, job)) === null) continue;
      const since = now.toISOString();
      const fault = { fault: "too_long", fault_detail: over, fault_since: since, try_at: null } as const;
      await write(keeping, { kind: kind.id, job }, { ...fault, next_hash: null, next_version: null, ...LET_GO });
      return { kind: kind.id, state: "too_long", since };
    }
    const wanted = { spec: made.spec, version, hash: await hashOf(keeper, made.spec) };
    if (!isDue(row, wanted, now)) continue;
    const held = await hold(keeping, kind.id, job);
    if (held === null) continue;
    try {
      // Approved again with nothing it carries changed: there is nothing to send.
      if (held.live_hash === wanted.hash && held.next_hash === null)
        await write(keeping, { kind: kind.id, job }, { kind_version: version });
      else await bringInStep(keeping, wanted, held, job);
      await write(keeping, { kind: kind.id, job }, { ...WELL, ...LET_GO });
      return { kind: kind.id, state: "in_step", since: null };
    } catch (error) {
      if (!(error instanceof Stopped)) throw error;
      const { state, since, changes } = leaves(error.why, held, now);
      await write(keeping, { kind: kind.id, job }, { ...changes, ...LET_GO });
      log.warn("call_agent_not_in_step", { kind: kind.id, state });
      return { kind: kind.id, state, since };
    }
  }
  return null;
}
