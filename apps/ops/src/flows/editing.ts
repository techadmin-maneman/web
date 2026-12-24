// What ops may change on a flow's page, and the keeping of it: each edit is the whole flow as it leaves it
// (./flow-edit.ts), kept as the flow's draft, which sends nothing until it is published.

import { unansweredInMade } from "@rules/policy/flow-answers.ts";
import { editProblems, fromTheHour, madeEditProblems, textOf } from "@rules/policy/flow-edits.ts";
import { misreadIn, type FlowDefinition } from "@rules/policy/flows.ts";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { addAgainBy, editing as copy, supersededBy } from "../content/flow-drawers.ts";
import type { Flow } from "./flow-view.ts";

/** What an edit came to, as the API answers it, with who changed the flow first where that is why and it is known. */
export type Sent =
  { readonly ok: true; readonly body: unknown } | ({ readonly ok: false; readonly first?: string | null } & Failure);

/** The words for a refused edit, by its code. */
const refusedWords = (first: string | null): Readonly<Record<string, string>> =>
  first === null ? copy.errors : { ...copy.errors, superseded: supersededBy(first), add_again: addAgainBy(first) };

export interface Editing {
  /** The words for what was last refused, for a form that says it itself. */
  readonly errors: Readonly<Record<string, string>>;
  /** The flow as a release last brought it. */
  readonly release: FlowDefinition;
  /** Every version it has had, for an ID none of them has used. */
  readonly versions: readonly FlowDefinition[];
  /** An edit as it would be kept: a message it leaves to go at midnight goes from the reminder hour instead. */
  readonly kept: (now: FlowDefinition) => FlowDefinition;
  /** Whether an edit changes anything, nothing that is locked, and leaves no branch reading a step that has gone. */
  readonly allows: (now: FlowDefinition | null) => now is FlowDefinition;
  /** Null once it is kept, else why it is not. */
  readonly keep: (now: FlowDefinition) => Promise<string | null>;
  /** The same with its answer, for a form that says itself what was refused. */
  readonly send: (now: FlowDefinition) => Promise<Sent>;
}

/** Null for a flow nobody may change, and for one with a version that cannot be read. */
export function editingOf(
  flow: Pick<Flow, "made" | "mark" | "locked" | "step_locks" | "version" | "versions">,
  shown: FlowDefinition,
  /** Sends an edit made from the flow of a mark. */
  send: (mark: string, now: FlowDefinition) => Promise<Sent>,
  /** Who was found to have changed it first, at the last edit refused. */
  first: string | null = null,
): Editing | null {
  const { made, locked, mark, step_locks: locks, versions } = flow;
  const inForce = versions.find(({ version }) => version === flow.version)?.definition ?? null;
  // The versions come newest first.
  const brought = versions.find((each) => each.published_at !== null && each.published_by === null)?.definition ?? null;
  // One ops made has none in force before its first publish, and never one of a release's.
  const from = made && flow.version === null ? shown : inForce;
  const release = made ? from : brought;
  if (locked || mark === null || locks === null || from === null || release === null) return null;
  const standing = textOf(shown);
  // A message an edit leaves to go at midnight goes from the reminder hour with it, so "At once" is no choice there.
  const kept = (now: FlowDefinition): FlowDefinition => fromTheHour(from, now);
  // A call's words are in what stands only once they are approved, so no other edit is refused for them.
  const said = new Map(shown.steps.flatMap((step) => (step.kind === "call" ? [[step.id, [step]] as const] : [])));
  const problemsOf = (now: FlowDefinition): string[] =>
    made ? [...madeEditProblems(now, inForce, said), ...unansweredInMade(now)] : editProblems(from, now, locks, said);
  const misread = new Set(misreadIn(shown));
  const breaksNone = (now: FlowDefinition): boolean => misreadIn(now).every((problem) => misread.has(problem));
  return {
    errors: refusedWords(first),
    release,
    versions: versions.flatMap(({ definition }) => (definition === null ? [] : [definition])),
    kept,
    allows: (now): now is FlowDefinition =>
      now !== null && textOf(kept(now)) !== standing && breaksNone(now) && problemsOf(kept(now)).length === 0,
    keep: async (now) => {
      const answer = await send(mark, kept(now));
      return answer.ok ? null : errorText(refusedWords(answer.first ?? null), answer);
    },
    send: (now) => send(mark, kept(now)),
  };
}
