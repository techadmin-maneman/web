// The flows the migrations bring, in force, as the Flows page reads them.

import type { FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
import { CALL_TIMES } from "../../../../src/policy/calls.ts";
import { linksOf } from "../../../../src/policy/flow-lengths.ts";
import { FlowDefinition } from "../../../../src/policy/flows.ts";
import { databaseThrough } from "../../database/migrations.ts";

/** Every link stands at 3. */
export const FLOW_READS: readonly FlowRead[] = databaseThrough()
  .prepare(`SELECT flow_id, MAX(version), definition FROM flow_versions WHERE live_at IS NOT NULL GROUP BY flow_id`)
  .all()
  .map((row) => {
    const definition = FlowDefinition.parse(JSON.parse(String(row.definition)));
    const links = linksOf(definition).map((link) => ({ ...link, value: 3 }));
    return {
      id: String(row.flow_id),
      definition,
      brought: definition,
      links,
      reminder_hour: 18,
      call_hours: CALL_TIMES,
    };
  });

/** A flow with a wait that sends whoever it is past for to a step, as a version may hold though the page offers no such. */
export function pastSent(flow: FlowRead, wait: string, to: string): FlowRead {
  const steps = flow.definition.steps.map((step) =>
    step.id === wait && step.kind === "wait" && "by" in step.until
      ? { ...step, until: { ...step.until, if_past: to } }
      : step,
  );
  return { ...flow, definition: { ...flow.definition, steps } };
}

export function flowRead(id: string): FlowRead {
  const flow = FLOW_READS.find((each) => each.id === id);
  if (flow === undefined) throw new Error(`no flow ${id}`);
  return flow;
}

/** Two kinds a call may be of, all made up: the second finds out nothing the first does but the day. */
export const CALL_KINDS: NonNullable<FlowRead["call_kinds"]> = [
  {
    ...{ id: "demo", name: "Demo booking", told: ["first_name", "area"], waits: false },
    finds: [
      { key: "wants_demo", name: "Wants a demo", type: "yes_no" },
      { key: "day", name: "Day they want", type: "day" },
      { key: "holds", name: "What holds them back", type: "one_of", options: ["Time", "Family"] },
    ],
  },
  {
    ...{ id: "service", name: "Service due", told: [], waits: true },
    finds: [{ key: "day", name: "Day they want", type: "day" }],
  },
];
