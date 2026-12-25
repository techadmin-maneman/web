// A flow's calls held against the kinds of call as they are now (./call-kinds.ts): what a call finds out is its kind's, so
// a step keeps a copy of those answers, for the branches after it to read.

import type { Ask } from "./flow-asks.ts";
import { answerProblem, conditionsOf, type FlowDefinition } from "./flows.ts";

/** What each kind a call may be of finds out now, by its ID. One retired, or never approved, is none of them. */
export type KindsNow = ReadonlyMap<string, readonly Ask[]>;

/** A flow with what each call finds out as its kind has it now; one of no such kind keeps its own. */
export const withKindsAnswers = (flow: FlowDefinition, kinds: KindsNow): FlowDefinition => ({
  ...flow,
  steps: flow.steps.map((step) => {
    const finds = step.kind === "call" && step.call_kind !== undefined ? kinds.get(step.call_kind) : undefined;
    return finds === undefined ? step : { ...step, asks: [...finds] };
  }),
});

/** The calls with no kind to go by: none named, or one that is not there. */
export const kindlessIn = ({ steps }: Pick<FlowDefinition, "steps">, kinds: KindsNow): string[] =>
  steps.flatMap((step) =>
    step.kind === "call" && (step.call_kind === undefined || !kinds.has(step.call_kind)) ? [step.id] : [],
  );

/**
 * What is wrong with the kinds an edit gives its calls: one newly named has to be there, and one a call has is changed
 * with its words alone (`moves`), as they are approved for it.
 */
export function kindProblems(
  was: FlowDefinition | null,
  now: FlowDefinition,
  { kinds, moves }: { readonly kinds: KindsNow; readonly moves: string | null },
): string[] {
  const before = new Map(was?.steps.map((step) => [step.id, step]));
  return now.steps.flatMap((step) => {
    if (step.kind !== "call") return [];
    const old = before.get(step.id);
    const [kind, had] = [step.call_kind, old?.kind === "call" ? old.call_kind : undefined];
    if (kind === had) return [];
    if (kind !== undefined && !kinds.has(kind)) return [`${step.id} is of a kind that is not there`];
    return old === undefined || step.id === moves ? [] : [`${step.id} has a kind its words were not written for`];
  });
}

/** An answer, or a choice of one, that a step asks after and its call does not find out. */
export interface LostAnswer {
  readonly step: string;
  readonly call: string;
  readonly answer: string;
  /** The choice of that answer, where it finds out the answer and not that; null where it is the answer itself. */
  readonly choice: string | null;
  /** As `misreadIn` tells of it. */
  readonly problem: string;
}

/** Each step with an answer it asks after that its call does not find out, once an answer or a choice. */
export function lostAnswersIn({ steps }: Pick<FlowDefinition, "steps">): LostAnswer[] {
  const calls = new Map(steps.flatMap((step) => (step.kind === "call" ? [[step.id, step] as const] : [])));
  const lost = steps.flatMap((step) =>
    conditionsOf(step).flatMap((asked): LostAnswer[] => {
      const call = "answer" in asked ? calls.get(asked.step) : undefined;
      if (!("answer" in asked) || call === undefined) return [];
      const problem = answerProblem(call, step.id, asked);
      const has = call.asks.find(({ key }) => key === asked.answer);
      const choice = has?.type === "one_of" && "is" in asked && typeof asked.is === "string" ? asked.is : null;
      return problem === null ? [] : [{ step: step.id, call: call.id, answer: asked.answer, choice, problem }];
    }),
  );
  return [
    ...new Map(lost.map((each) => [JSON.stringify([each.step, each.call, each.answer, each.choice]), each])).values(),
  ];
}
