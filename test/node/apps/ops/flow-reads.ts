// The flows the migrations bring, in force, as the Flows page reads them.

import type { FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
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
    return { id: String(row.flow_id), definition, brought: definition, links, reminder_hour: 18 };
  });

export function flowRead(id: string): FlowRead {
  const flow = FLOW_READS.find((each) => each.id === id);
  if (flow === undefined) throw new Error(`no flow ${id}`);
  return flow;
}
