// How long a flow's wait is for what is timed outside the engine, such as a move a client has yet to answer: read from
// the version in force, so the length is set in the flow and nowhere else (docs/decisions/0436-flows-as-data.md).

import { storedJson } from "../../lib/stored-json.ts";
import { inMinutes } from "../../policy/flow-lengths.ts";
import type { ValueOf } from "../../policy/flow-times.ts";
import { ENGINE, FlowDefinition, type FlowStep } from "../../policy/flows.ts";

function stepsOf(text: string): readonly FlowStep[] {
  try {
    return storedJson(FlowDefinition, text, "flow_versions.definition").steps;
  } catch {
    return [];
  }
}

/**
 * When a wait begun at `from` has waited its longest; null where it has no longest, the flow has no such wait, or its
 * version cannot be read, which its own page tells ops of.
 */
export async function waitEndsAt(
  db: D1Database,
  { flow, wait }: { readonly flow: string; readonly wait: string },
  from: Date,
  valueOf: ValueOf,
): Promise<Date | null> {
  const text = await db
    .prepare(
      `SELECT definition FROM flow_versions WHERE flow_id = ?1 AND live_at IS NOT NULL AND engine <= ${String(ENGINE)}
       ORDER BY version DESC LIMIT 1`,
    )
    .bind(flow)
    .first<string>("definition");
  if (text === null) return null;
  const step = stepsOf(text).find(({ id }) => id === wait);
  if (step?.kind !== "wait" || !("events" in step.until) || step.until.longest === null) return null;
  // Someone asked in the evening has a day to answer, not until midnight.
  const minutes = inMinutes(step.until.longest, valueOf);
  return minutes === null ? null : new Date(from.getTime() + minutes * 60_000);
}
