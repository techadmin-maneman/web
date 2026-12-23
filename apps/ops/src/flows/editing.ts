// What ops may change on a flow's page, and the keeping of it: each edit is the whole flow as it leaves it
// (./flow-edit.ts), kept as the flow's draft, which sends nothing until it is published.

import { editProblems, textOf } from "@rules/policy/flow-edits.ts";
import type { FlowDefinition } from "@rules/policy/flows.ts";
import type { Flow } from "./flow-view.ts";

export interface Editing {
  /** The flow as a release last brought it. */
  readonly release: FlowDefinition;
  /** Every version it has had, for an ID none of them has used. */
  readonly versions: readonly FlowDefinition[];
  /** Whether an edit changes anything, and nothing that is locked. */
  readonly allows: (now: FlowDefinition | null) => now is FlowDefinition;
  /** Null once it is kept, else why it is not. */
  readonly keep: (now: FlowDefinition) => Promise<string | null>;
}

/** Null for a flow nobody may change, and for one with a version that cannot be read. */
export function editingOf(
  flow: Pick<Flow, "mark" | "locked" | "step_locks" | "version" | "versions">,
  shown: FlowDefinition,
  /** Sends an edit made from the flow of a mark. */
  send: (mark: string, now: FlowDefinition) => Promise<string | null>,
): Editing | null {
  const { locked, mark, step_locks: locks, versions } = flow;
  const inForce = versions.find(({ version }) => version === flow.version)?.definition ?? null;
  // The versions come newest first.
  const brought = versions.find((each) => each.published_at !== null && each.published_by === null)?.definition ?? null;
  if (locked || mark === null || locks === null || inForce === null || brought === null) return null;
  const standing = textOf(shown);
  return {
    release: brought,
    versions: versions.flatMap(({ definition }) => (definition === null ? [] : [definition])),
    allows: (now): now is FlowDefinition =>
      now !== null && textOf(now) !== standing && editProblems(inForce, now, locks).length === 0,
    keep: (now) => send(mark, now),
  };
}
