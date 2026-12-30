// The agent each kind of call has at the calling provider, as our own rows have it
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md). What brings one in step is in ./keeping-agents.ts.

import { ANSWERS_OUR_LINE, type CallKindShape } from "../../policy/call-kinds.ts";
import type { AgentInUse } from "../../providers/calling/index.ts";
import { shapeOf, versionShapes, type KeptShape } from "./call-kinds.ts";
import { ASKED_FOR_MS } from "./calls.ts";

/** The agents new calls go by at a provider. One of a retired kind is none, and one never brought live waits. */
export async function agentsInUse(db: D1Database, provider: string): Promise<readonly AgentInUse[]> {
  const { results } = await db
    .prepare(
      `SELECT a.kind_id AS kind, a.agent_id AS id, a.live_version AS version, a.kind_version AS kindVersion
       FROM call_agents a JOIN call_kinds k ON k.id = a.kind_id
       WHERE a.provider = ?1 AND a.agent_id IS NOT NULL AND a.live_version IS NOT NULL AND k.retired_at IS NULL
         AND k.id <> ?2`,
    )
    .bind(provider, ANSWERS_OUR_LINE)
    .all<AgentInUse>();
  return results;
}

/**
 * The provider no longer has the agent a call was to go by, or its version: the calls of its kind wait, until the daily
 * check has it put right (./checking-agents.ts). One brought live since is another version, and stands.
 */
export const agentMissing = (db: D1Database, provider: string, agent: AgentInUse): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE call_agents SET live_version = NULL
       WHERE kind_id = ?1 AND provider = ?2 AND agent_id = ?3 AND live_version = ?4`,
    )
    .bind(agent.kind, provider, agent.id, agent.version);

/** An agent that would not hear a wish not to be called (./hearing-stops.ts): its kind's calls wait until it would. */
export const stopNotHeard = (db: D1Database, provider: string, agent: AgentInUse, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE call_agents SET not_heard_since = ?5
       WHERE kind_id = ?1 AND provider = ?2 AND agent_id = ?3 AND live_version = ?4 AND not_heard_since IS NULL`,
    )
    .bind(agent.kind, provider, agent.id, agent.version, now.toISOString());

/** It would again. */
export const stopHeard = (db: D1Database, provider: string, kind: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE call_agents SET not_heard_since = NULL WHERE kind_id = ?1 AND provider = ?2 AND not_heard_since IS NOT NULL`,
    )
    .bind(kind, provider);

/** The version of a kind its agent carries at a provider; null where it has none. */
export async function versionInUse(db: D1Database, provider: string, kind: string): Promise<CallKindShape | null> {
  const version = await db
    .prepare("SELECT kind_version FROM call_agents WHERE provider = ?1 AND kind_id = ?2")
    .bind(provider, kind)
    .first<number | null>("kind_version");
  if (version === null) return null;
  const [found] = await versionShapes(db, [{ kind, version }]);
  return found?.shape ?? null;
}

/**
 * What the calls and the tries still open at a provider went on, each kind's versions: those to be read for what they were
 * asked.
 */
export async function versionsInCalls(
  db: D1Database,
  provider: string,
  now: Date,
): Promise<ReadonlyMap<string, readonly CallKindShape[]>> {
  const since = new Date(now.getTime() - ASKED_FOR_MS).toISOString();
  const { results: calls } = await db
    .prepare(
      `SELECT kind_id AS kind, kind_version AS version FROM calls
       WHERE state IN ('placing', 'placed') AND provider = ?1 AND placed_at > ?2 AND kind_version IS NOT NULL
       UNION SELECT ?3, kind_version FROM calls_to_us
       WHERE ask_at IS NOT NULL AND provider = ?1 AND kind_version IS NOT NULL`,
    )
    .bind(provider, since, ANSWERS_OUR_LINE)
    .all<{ readonly kind: string; readonly version: number }>();
  const { results: tries } = await db
    .prepare(
      `SELECT kind_id AS kind, shape, worked, moves_too FROM call_tries
       WHERE state IN ('placing', 'calling') AND provider = ?1 AND placed_at > ?2`,
    )
    .bind(provider, since)
    .all<KeptShape & { readonly kind: string }>();
  const open = [
    ...(await versionShapes(db, calls)),
    ...tries.map(({ kind, ...kept }) => ({ kind, shape: shapeOf(kept) })),
  ];
  const byKind = Map.groupBy(open, ({ kind }) => kind);
  return new Map([...byKind].map(([kind, versions]) => [kind, versions.map(({ shape }) => shape)]));
}
