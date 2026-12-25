// The agent each kind of call has at the calling provider, as our own rows have it
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md). What brings one in step is in ./keeping-agents.ts.

import type { CallKindShape } from "../../policy/call-kinds.ts";
import { FIRST_NAME } from "../../policy/call-words.ts";
import { OWN_ITEM } from "../../policy/library.ts";
import type { AgentInUse } from "../../providers/calling/index.ts";
import { versionShapes } from "./call-kinds.ts";
import { ASKED_FOR_MS } from "./calls.ts";

/** The agents new calls go by at a provider. One of a retired kind is none, and one never brought live waits. */
export async function agentsInUse(db: D1Database, provider: string): Promise<readonly AgentInUse[]> {
  const { results } = await db
    .prepare(
      `SELECT a.kind_id AS kind, a.agent_id AS id, a.live_version AS version, a.kind_version AS kindVersion
       FROM call_agents a JOIN call_kinds k ON k.id = a.kind_id
       WHERE a.provider = ?1 AND a.agent_id IS NOT NULL AND a.live_version IS NOT NULL AND k.retired_at IS NULL`,
    )
    .bind(provider)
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

/**
 * Whether a file a kind's agent carries says the first name, as its own words may (`saysName`): ours, or one it picks.
 * One replaced or retired since the agent was last brought in step is carried still.
 */
export async function filesSayName(
  db: D1Database,
  {
    provider,
    kind,
    library,
  }: { readonly provider: string; readonly kind: string; readonly library: readonly string[] },
): Promise<boolean> {
  const found = await db
    .prepare(
      `SELECT 1 FROM library_items i JOIN library_versions v ON v.item_id = i.id
       LEFT JOIN call_agents a ON a.kind_id = ?1 AND a.provider = ?2
       WHERE i.id IN (SELECT value FROM json_each(?3))
         AND (v.replaced_at IS NULL OR v.replaced_at > a.synced_at) AND (i.retired_at IS NULL OR i.retired_at > a.synced_at)
         AND (instr(v.text, ?4) > 0 OR instr(i.name, ?4) > 0) LIMIT 1`,
    )
    .bind(kind, provider, JSON.stringify([OWN_ITEM, ...library]), FIRST_NAME)
    .first();
  return found !== null;
}

/** What the calls still open at a provider went on, each kind's versions: those to be read for what they were asked. */
export async function versionsInCalls(
  db: D1Database,
  provider: string,
  now: Date,
): Promise<ReadonlyMap<string, readonly CallKindShape[]>> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT kind_id AS kind, kind_version AS version FROM calls
       WHERE state IN ('placing', 'placed') AND provider = ?1 AND placed_at > ?2 AND kind_version IS NOT NULL`,
    )
    .bind(provider, new Date(now.getTime() - ASKED_FOR_MS).toISOString())
    .all<{ readonly kind: string; readonly version: number }>();
  const byKind = Map.groupBy(await versionShapes(db, results), ({ kind }) => kind);
  return new Map([...byKind].map(([kind, versions]) => [kind, versions.map(({ shape }) => shape)]));
}
