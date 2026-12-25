// The agent each kind of call has at the calling provider, as our own rows have it
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md). What brings one in step is in ./keeping-agents.ts.

import type { AgentInUse } from "../../providers/calling/index.ts";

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
