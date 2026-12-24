// What a branch may ask of whoever comes to it, for its drawer to offer (./BranchRows.tsx): what the flow's engine reads
// of the people in it (@rules/policy/flow-answers.ts), but for what another of its paths asks already.

import { answersOf } from "@rules/policy/flow-answers.ts";
import type { FlowStep } from "@rules/policy/flows.ts";
import type { When } from "./flow-edit.ts";
import { whenWords, type FlowRead } from "./step-words.ts";

type Branch = Extract<FlowStep, { kind: "branch" }>;
export type Condition = When[number];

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

export const keyOf = (asked: Condition): string => JSON.stringify(asked);

/** What a path of a branch may ask: what it asks now, and what none of the others does. A new path is at -1. */
export function asksFor({ id, made }: Pick<FlowRead, "id" | "made">, { paths }: Branch, at: number): Condition[] {
  const answers = answersOf(id, made);
  const now = paths[at]?.when ?? [];
  const taken = new Set(paths.flatMap(({ when }) => when.map(keyOf)));
  const free = ASKED.filter((asked) => answers.includes("fact" in asked ? asked.fact : asked.not));
  return [...now, ...free.filter((asked) => !taken.has(keyOf(asked)))];
}

/** What may be asked, each by its key and its words. */
export const askChoices = (flow: FlowRead, asks: readonly Condition[]) =>
  asks.map((asked) => [keyOf(asked), whenWords(flow, [asked])] as const);
