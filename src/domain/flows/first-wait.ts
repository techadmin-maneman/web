// When someone came to start a flow that begins ahead of its moment, such as the day a service falls due: as the first of
// its waits ahead of it came, by the version in force (docs/decisions/0439-the-flow-engine.md).

import { offsetOf } from "../../policy/flow-times.ts";
import { isWait } from "../../policy/flow-walk.ts";
import type { FlowToRun, Pass } from "./pass.ts";

/** That time as SQL over the moment's: the start of the moment's own day where no wait is ahead of it. */
export function firstWaitSql(moment: string, flow: FlowToRun, { valueOf }: Pass): string {
  const offsets = (flow.versions.get(flow.version)?.steps ?? []).flatMap((step) =>
    isWait(step) && "before" in step.until ? (offsetOf(step, valueOf) ?? []) : [],
  );
  const days = offsets.flatMap((offset) => ("days" in offset ? offset.days : []));
  const lengths = offsets.flatMap((offset) => ("ms" in offset ? offset.ms : []));
  const at = (...by: string[]) => `strftime('%Y-%m-%dT%H:%M:%fZ', ${[moment, ...by].join(", ")})`;
  const byDay = at("'+330 minutes'", "'start of day'", `'${String(Math.min(0, ...days))} days'`, "'-330 minutes'");
  if (lengths.length === 0) return byDay;
  const byLength = at(`'${String(Math.min(...lengths) / 1000)} seconds'`);
  return days.length === 0 ? byLength : `MIN(${byDay}, ${byLength})`;
}
