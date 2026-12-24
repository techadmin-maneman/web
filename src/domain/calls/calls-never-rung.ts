// The flows whose call the hours leave no time for (docs/decisions/0441-calls-in-the-flows.md), so that ops are told of
// whoever is in one and will not be rung: on the version in force, or on an older one they are left to finish.

import type { CallTimes } from "../../policy/calls.ts";
import { neverRungIn } from "../../policy/flow-place-by.ts";
import { holdsPlace } from "../../policy/flow-place.ts";
import type { ValueOf } from "../../policy/flow-times.ts";
import { reachedFrom, type FlowDefinition } from "../../policy/flows.ts";
import { stepOf, versionOf } from "../flows/runs.ts";
import type { Loaded } from "../flows/timed.ts";

export interface FlowHours {
  readonly id: string;
  readonly name: string;
  /** Whether it rings nobody, or not all who are in it. */
  readonly never: boolean;
  /** How many are in it with such a call still to come. */
  readonly waiting: number;
}

/** The versions of a flow with such a call, each with the steps it is still to come from. */
function versionsOf({ flow }: Loaded, times: CallTimes, valueOf: ValueOf) {
  return [...(flow?.versions ?? [])].flatMap(([version, definition]) => {
    if (!holdsPlace(definition)) return [];
    const { steps: all }: Pick<FlowDefinition, "steps"> = definition;
    const never = neverRungIn({ steps: all }, times, valueOf);
    if (never.length === 0) return [];
    const byId = new Map(all.map((step) => [step.id, step]));
    const steps = [...byId.keys()].filter((id) => never.some((call) => call === id || reachedFrom(byId, id).has(call)));
    return [{ version, steps }];
  });
}

/** Each flow looked at. Who is in one is read only where a version of some flow has such a call. */
export async function neverRung(
  db: D1Database,
  flows: readonly Loaded[],
  { times, valueOf }: { readonly times: CallTimes; readonly valueOf: ValueOf },
): Promise<FlowHours[]> {
  const found = flows.map((each) => ({ ...each, never: versionsOf(each, times, valueOf) }));
  const versions = found.flatMap(({ id, never }) => never.map((each) => ({ flow: id, ...each })));
  const waiting = new Map<string, number>();
  if (versions.length > 0) {
    const { results } = await db
      .prepare(
        `SELECT r.flow_id, COUNT(*) AS waiting FROM json_each(?1) v JOIN flow_runs r ON r.flow_id = v.value ->> '$.flow'
         WHERE r.ended_at IS NULL AND ${versionOf("r")} = v.value ->> '$.version' AND (${stepOf("r")} IS NULL
           OR ${stepOf("r")} IN (SELECT s.value FROM json_each(v.value, '$.steps') s))
         GROUP BY r.flow_id`,
      )
      .bind(JSON.stringify(versions))
      .all<{ flow_id: string; waiting: number }>();
    for (const row of results) waiting.set(row.flow_id, row.waiting);
  }
  return found.map(({ id, name, on, flow, never }) => {
    const left = waiting.get(id) ?? 0;
    const inForce = on && never.some(({ version }) => version === flow?.version);
    return { id, name, never: inForce || left > 0, waiting: left };
  });
}
