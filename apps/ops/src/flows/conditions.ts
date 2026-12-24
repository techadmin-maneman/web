// What a branch may ask of whoever comes to it, for its drawer to offer (./BranchRows.tsx): how the messages and calls
// before it went and what was said on a call, then what the flow's engine reads of the people in it
// (@rules/policy/flow-answers.ts), but for what another of its paths asks already.

import { CALL_RESULTS, NOT_CALLED } from "@rules/policy/calls.ts";
import { answersOf } from "@rules/policy/flow-answers.ts";
import type { FlowStep } from "@rules/policy/flows.ts";
import { readable } from "./branch-reads.ts";
import { stepsBefore, type When } from "./flow-edit.ts";
import { nameWords, whenWords, type FlowRead } from "./step-words.ts";

type Branch = Extract<FlowStep, { kind: "branch" }>;
export type Condition = When[number];

const RESULTS = { message: ["not_sent", "sent", "replied"], call: [...CALL_RESULTS, NOT_CALLED] } as const;

const ASKED = [
  { fact: "fit_booked" },
  { fact: "fit_was_booked" },
  { fact: "on_order" },
  { fact: "own_patch" },
  { fact: "demo_lost" },
  { not: "agreed_to_launches" },
  { not: "agreed_to_visits" },
  { fact: "replacement" },
  { fact: "review_asked" },
  { fact: "booked_since" },
] as const satisfies readonly Condition[];

/** A condition as one line whichever order its parts are kept in, as the server may send them back in another. */
export const keyOf = (asked: Condition): string =>
  JSON.stringify(Object.fromEntries(Object.entries(asked).sort(([one], [other]) => (one < other ? -1 : 1))));

/** What a path of a branch may ask: what it asks now, and what none of the others does. A new path is at -1. */
export function asksFor(
  flow: FlowRead,
  { id, paths }: Pick<Branch, "id" | "paths">,
  at: number,
  before = stepsBefore(flow.definition, id),
): Condition[] {
  const answers = answersOf(flow.id, flow.made);
  const now = paths[at]?.when ?? [];
  const taken = new Set(paths.flatMap(({ when }) => when.map(keyOf)));
  const free = [
    ...readable(before, RESULTS),
    ...ASKED.filter((asked) => answers.includes("fact" in asked ? asked.fact : asked.not)),
  ];
  return [...now, ...free.filter((asked) => !taken.has(keyOf(asked)))];
}

/** What may be asked, each by its key and its words; two that say the same of two steps each name theirs. */
export function askChoices(flow: FlowRead, asks: readonly Condition[]): (readonly [key: string, words: string])[] {
  const said = asks.map((asked) => whenWords(flow, [asked]));
  return asks.map((asked, at) => {
    const words = said[at] ?? "";
    const step = "step" in asked ? flow.definition.steps.find(({ id }) => id === asked.step) : undefined;
    const isTwice = said.indexOf(words) !== said.lastIndexOf(words);
    const named = isTwice && (step?.kind === "message" || step?.kind === "call");
    return [keyOf(asked), named ? `${nameWords(flow, step)}: ${words}` : words] as const;
  });
}
