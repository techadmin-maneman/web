// One reminder of a visit a day, whichever flow sends it (docs/decisions/0444-what-starts-a-flow.md, point 9): a flow that
// went off finishes with whoever it has, and the one in its place takes their visit as it is moved.

import type { MessageKind } from "../../config/message-kinds.ts";
import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { offsetOf, type ValueOf } from "../../policy/flow-times.ts";
import { actionsAfter, isWait, type Action, type Walkable } from "../../policy/flow-walk.ts";
import type { OpenRun } from "./open-runs.ts";
import { versionOf } from "./runs.ts";
import { definitionOf } from "./sharing.ts";
import { messageKindOf } from "./step-kinds.ts";

/** The message that tells of tomorrow's visit: a second says nothing new, though ops keep both flows on. */
const REMINDER = "visit_reminder" satisfies MessageKind;

/** Whether a step goes by a wait of so many days before the visit. */
const isReminder = (steps: Walkable["steps"], id: string, valueOf: ValueOf): boolean =>
  steps.some((wait) => {
    if (!isWait(wait) || !("before" in wait.until) || wait.until.before !== "visit") return false;
    const offset = offsetOf(wait, valueOf);
    return offset !== null && "days" in offset && actionsAfter(steps, wait).some((step) => step.id === id);
  });

interface Told {
  readonly visit: string;
  readonly kind: string;
  readonly step: string;
  readonly definition: string;
  /** Whether both flows are on, which is ops' choice: each then says its own. */
  readonly together: number;
}

/** Which visits another flow has reminded of today, read once a pass and only as a reminder is about to go. */
export class RemindedToday {
  readonly #reads: { readonly db: D1Database; readonly now: Date; readonly valueOf: ValueOf };
  readonly #flow: string;
  readonly #runs: readonly OpenRun[];
  #told: Promise<readonly Told[]> | null = null;

  constructor(
    reads: { readonly db: D1Database; readonly now: Date; readonly valueOf: ValueOf },
    flow: string,
    runs: readonly OpenRun[],
  ) {
    this.#reads = reads;
    this.#flow = flow;
    this.#runs = runs;
  }

  /** Whether a step of a run says what another flow has said of its visit today. */
  async holds({ about }: OpenRun, step: Action, steps: Walkable["steps"]): Promise<boolean> {
    const { valueOf } = this.#reads;
    if (about.kind !== "appointment" || messageKindOf(step) === null || !isReminder(steps, step.id, valueOf))
      return false;
    this.#told ??= this.#read();
    return (await this.#told).some(({ visit, kind, together, ...theirs }) => {
      if (visit !== about.id) return false;
      if (kind === REMINDER && messageKindOf(step) === REMINDER) return true;
      return together === 0 && isReminder(definitionOf(theirs.definition)?.steps ?? [], theirs.step, valueOf);
    });
  }

  async #read(): Promise<readonly Told[]> {
    const { db, now } = this.#reads;
    const visits = this.#runs.flatMap(({ about }) => (about.kind === "appointment" ? [about.id] : []));
    const { results } = await db
      .prepare(
        `SELECT m.subject_id AS visit, m.kind, m.flow_step AS step, v.definition,
           f.is_on = 1 AND (SELECT me.is_on FROM flows me WHERE me.id = ?3) = 1 AS together
         FROM json_each(?1) a JOIN outbound_messages m ON m.subject_id = a.value AND m.subject_kind = 'appointment'
           JOIN flow_runs o ON o.id = m.flow_run_id AND o.flow_id <> ?3
           JOIN flows f ON f.id = o.flow_id
           JOIN flow_versions v ON v.flow_id = o.flow_id AND v.version = ${versionOf("o")}
         WHERE m.created_at >= ?2`,
      )
      .bind(JSON.stringify([...new Set(visits)]), indiaInstant(indiaDate(now), "00:00").toISOString(), this.#flow)
      .all<Told>();
    return results;
  }
}
