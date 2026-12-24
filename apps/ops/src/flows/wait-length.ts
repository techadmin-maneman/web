// A wait's length as its boxes hold it (./WaitRows.tsx), and the flow with the wait as they have it.

import type { FlowDefinition, FlowStep } from "@rules/policy/flows.ts";
import { editing as words } from "../content/flow-drawers.ts";
import { countedAt, typedOf, waitFrom, waitOf, type Counted, type Unit } from "./flow-edit.ts";
import type { FlowRead } from "./step-words.ts";

type Wait = Extract<FlowStep, { kind: "wait" }>;

/** The longest a wait may be, in whichever unit it is set. */
export const MOST = 365;

/** A length as its boxes hold it, and what it counts from by its place in what is offered. */
export interface LengthDraft {
  readonly many: string;
  readonly unit: Unit;
  readonly from: string;
}

/** Hours or days, and minutes only for a wait that is in them. */
export const unitsWith = (now: Unit): readonly Unit[] =>
  now === "minutes" ? ["minutes", "hours", "days"] : ["hours", "days"];

const sameMoment = (one: Counted["moment"], other: Counted["moment"]): boolean =>
  typeof one === "object" && typeof other === "object" ? one.step === other.step : one === other;

/** What a wait may count from, the one it does among them: which of them that is, or -1 for one that counts from none. */
export function countsFrom(flow: FlowRead, step: Wait): { readonly all: readonly Counted[]; readonly at: number } {
  if ("events" in step.until) return { all: [], at: -1 };
  const { until } = step;
  const now: Counted =
    "before" in until ? { side: "before", moment: until.before } : { side: "after", moment: until.after };
  const offered = countedAt(flow.definition, step.id);
  const at = offered.findIndex(({ side, moment }) => side === now.side && sameMoment(moment, now.moment));
  return at === -1 ? { all: [now, ...offered], at: 0 } : { all: offered, at };
}

/** How many as its box holds it; null for what is no whole number a wait may be. */
export function manyIn(draft: string, least: number): number | null {
  const typed = draft.trim();
  const many = /^\d{1,3}$/.test(typed) ? Number(typed) : null;
  return many === null || many < least || many > MOST ? null : many;
}

/** The flow with a wait as its boxes have it, or what is wrong with them. */
export function lengthSet(
  flow: FlowRead,
  release: FlowDefinition,
  step: Wait,
  draft: LengthDraft,
): FlowDefinition | string {
  const least = "events" in step.until ? 1 : 0;
  const many = manyIn(draft.many, least);
  if (many === null) return words.length(least, MOST);
  const before = typedOf(flow, step);
  const isSame = before?.many === many && before.unit === draft.unit;
  // One left at the length it had keeps its link, so main reads it as before.
  const set = isSame ? flow.definition : waitOf(flow, release, step.id, { unit: draft.unit, many });
  const { all, at } = countsFrom(flow, step);
  const counted = all[Number(draft.from)];
  return counted === undefined || Number(draft.from) === at ? set : waitFrom(set, step.id, counted);
}
