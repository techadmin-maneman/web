// The agent each kind of call has at the calling provider, as our own rows have it
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md). What brings one in step is in ./keeping-agents.ts.

import type { Rows } from "../../lib/rows.ts";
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

/** How a kind's agent stands: what its page says of it. */
export interface AgentStanding {
  /** `getting_ready` has none that a call could go by yet; `not_updated` goes by the words before, for `fault`. */
  readonly state: "up_to_date" | "updating" | "getting_ready" | "not_updated";
  /** When it was last brought in step; null until it was. */
  readonly synced: string | null;
  /** `detail` is the provider's code, or how many characters too long. */
  readonly fault: { readonly why: string; readonly detail: string | null; readonly since: string } | null;
}

type StandingRow = Pick<
  Rows["call_agents"],
  "live_version" | "live_hash" | "kind_version" | "next_hash" | "synced_at" | "fault" | "fault_detail" | "fault_since"
>;

/** How the agent of a kind stands against its approved version. One not looked at by the job yet is getting ready. */
export async function agentStanding(
  db: D1Database,
  { provider, kind, version }: { readonly provider: string; readonly kind: string; readonly version: number },
): Promise<AgentStanding> {
  const row = await db
    .prepare(
      `SELECT live_version, live_hash, kind_version, next_hash, synced_at, fault, fault_detail, fault_since
       FROM call_agents WHERE provider = ?1 AND kind_id = ?2`,
    )
    .bind(provider, kind)
    .first<StandingRow>();
  if (row === null) return { state: "getting_ready", synced: null, fault: null };
  const { fault: why, fault_since: since, fault_detail: detail, synced_at: synced } = row;
  const fault = why === null || since === null ? null : { why, detail, since };
  const isInStep = row.live_hash !== null && row.next_hash === null && row.kind_version === version;
  if (fault !== null) return { state: "not_updated", synced, fault };
  if (row.live_version === null) return { state: "getting_ready", synced, fault };
  return { state: isInStep ? "up_to_date" : "updating", synced, fault };
}
