// The daily look at our agents at the calling provider (docs/decisions/0457-an-agent-for-each-kind-of-call.md): one
// changed there is put back, one deleted is made again, one made twice is deleted, and so is that of a kind retired a
// month. What is to be sent again is only marked here: ./keeping-agents.ts sends it.

import { DAY_MS } from "../../lib/durations.ts";
import { briefChanged } from "../../policy/call-agents.ts";
import type { Answered, Edited } from "../../providers/calling/agents.ts";
import { listCallKinds } from "./call-kinds.ts";
import { agentRows, hashOf, wantedAgents, type AgentRow, type Keeping, type Wanted } from "./keeping-agents.ts";

/** How long a retired kind's agent is kept, for it may come back. */
const RETIRED_KEPT_MS = 30 * DAY_MS;

export interface AgentFound {
  readonly kind: string;
  readonly found: "edited" | "gone" | "twice";
}

/**
 * Marks an agent as not in step, unless a job has it, with `kept` written only where it was. `isGone` is whether there
 * is none any more.
 */
async function toSendAgain(
  { db, keeper, now }: Keeping,
  row: AgentRow,
  isGone: boolean,
  kept: readonly D1PreparedStatement[] = [],
): Promise<boolean> {
  const marked = db
    .prepare(
      `UPDATE call_agents SET live_hash = NULL, next_hash = NULL, next_version = NULL, fault = NULL, fault_detail = NULL,
         fault_since = NULL, try_at = NULL, agent_id = iif(?5, NULL, agent_id),
         live_version = iif(?5, NULL, live_version), synced_at = iif(?5, NULL, synced_at)
       WHERE kind_id = ?1 AND provider = ?2 AND agent_id IS ?3 AND (held_until IS NULL OR held_until <= ?4)`,
    )
    .bind(row.kind_id, keeper.name, row.agent_id, now.toISOString(), isGone ? 1 : 0);
  const [done] = await db.batch([marked, ...kept]);
  return done?.meta.changes === 1;
}

/** What was changed by our own names for it, each once: both languages' prompts hold the one brief. */
function partsOf(edits: readonly Edited[], brief: string): { readonly part: string; readonly now: string }[] {
  const parts = new Map<string, string>();
  const add = (part: string, now: string): void => {
    if (!parts.has(part)) parts.set(part, now);
  };
  for (const { ours } of edits) {
    if (ours !== undefined && ours.part !== "words") {
      add(ours.part, ours.text);
      continue;
    }
    const now = ours === undefined ? null : briefChanged(ours.text, brief);
    if (now === null) add("other", "");
    else add("brief", now);
  }
  return Array.from(parts, ([part, now]) => ({ part, now }));
}

/** What was changed at the provider of an agent that was in step, its words and what its calls are read for. */
async function editsOf(
  { keeper, budget }: Keeping,
  id: string,
  { made }: Wanted,
): Promise<Answered<readonly Edited[]> | null> {
  if (made.state !== "made" || !budget.spend(2)) return null;
  const words = await keeper.edited(id, made.spec);
  if (words.state !== "done") return words;
  const results = await keeper.resultChanges(id, made.spec);
  if (results.state !== "done") return results;
  return { state: "done", value: [...words.value, ...results.value.map(({ name }) => ({ part: name, now: "" }))] };
}

async function lookAt(keeping: Keeping, row: AgentRow, wanted: Wanted): Promise<AgentFound | null> {
  const { db, keeper, now } = keeping;
  const { agent_id: id, kind_id: kind } = row;
  if (id === null || wanted.made.state !== "made") return null;
  // One still to be brought in step is not as we would have it, and nobody changed it.
  if (row.next_hash !== null || row.live_hash !== (await hashOf(keeper, wanted.made.spec))) return null;
  const edits = await editsOf(keeping, id, wanted);
  if (edits?.state === "gone") return (await toSendAgain(keeping, row, true)) ? { kind, found: "gone" } : null;
  if (edits?.state !== "done" || edits.value.length === 0) return null;
  const said = edits.value.map(({ part, now: there }) => ({ part, now: there }));
  const parts = partsOf(edits.value, wanted.kind.live?.shape.brief ?? "");
  const kept = db
    .prepare(
      `INSERT INTO call_agent_edits (id, kind_id, provider, edits, parts, found_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE changes() = 1`,
    )
    .bind(crypto.randomUUID(), kind, keeper.name, JSON.stringify(said), JSON.stringify(parts), now.toISOString());
  return (await toSendAgain(keeping, row, false, [kept])) ? { kind, found: "edited" } : null;
}

/** Looks at every agent of ours, as far as the run's outside calls go; what it found, for whoever tells of it. */
export async function checkAgents(keeping: Keeping): Promise<readonly AgentFound[]> {
  const { db, keeper, budget, now } = keeping;
  // Read before the provider's list, so that one made meanwhile is not taken for a second.
  const rows = await agentRows(db, keeper.name);
  const kinds = new Map((await listCallKinds(db)).map((kind) => [kind.id, kind]));
  const found: AgentFound[] = [];
  const listed = budget.spend(1) ? await keeper.list() : null;
  for (const { id, kind } of listed?.state === "done" ? listed.value : []) {
    const ours = rows.get(kind)?.agent_id ?? null;
    if (!kinds.has(kind) || ours === null || ours === id || !budget.spend(1)) continue;
    if ((await keeper.remove(id)).state === "done") found.push({ kind, found: "twice" });
  }
  const wanted = new Map((await wantedAgents(db)).map((each) => [each.kind.id, each]));
  for (const row of rows.values()) {
    const retired = kinds.get(row.kind_id)?.retired ?? null;
    const isLongRetired = retired !== null && now.getTime() - Date.parse(retired.at) >= RETIRED_KEPT_MS;
    if (isLongRetired && row.agent_id !== null && budget.spend(1)) {
      const { state } = await keeper.remove(row.agent_id);
      if (state === "done" || state === "gone") await toSendAgain(keeping, row, true);
    }
    const want = wanted.get(row.kind_id);
    const one = want === undefined ? null : await lookAt(keeping, row, want);
    if (one !== null) found.push(one);
  }
  return found;
}
