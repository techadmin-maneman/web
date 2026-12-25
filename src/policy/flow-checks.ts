// What a draft is held to before it is published (docs/decisions/0436-flows-as-data.md), each fault naming its step for
// the page to say in words: the waits in order, every way leading somewhere, launch messages only to those who said yes,
// every message approved, none with new words WhatsApp has yet to pass, and none at a time its words deny.

import { kindlessIn, lostAnswersIn, type KindsNow } from "./flow-kinds.ts";
import { swappedWaits, type SettingLink } from "./flow-lengths.ts";
import { daylessIn, endlessIn } from "./flow-moments.ts";
import { callTimesNow, neverRungIn } from "./flow-place-by.ts";
import { untrueIn, type Untrue } from "./flow-timing.ts";
import type { WordProblem } from "./flow-words.ts";
import { fallsOf, followsOf, nowhereIn, publishProblems, unreachedIn } from "./flows.ts";
import type { FlowDefinition, FlowStep, Nowhere, StepLocks } from "./flows.ts";
import type { TimeSaid } from "./time-words.ts";
import type { WordingStanding } from "./wording-standings.ts";

export type PublishFault =
  | { readonly check: "waits"; readonly step: string; readonly before: string }
  | ({ readonly check: "nowhere" } & Omit<Nowhere, "to">)
  | { readonly check: "unreached"; readonly step: string }
  | { readonly check: "launches"; readonly step: string }
  | { readonly check: "approved"; readonly step: string }
  /** A wait that counts from a day not everyone who comes to it has, or a message that may go until one. */
  | { readonly check: "day"; readonly step: string }
  /** It has no message and no call. */
  | { readonly check: "empty" }
  /** It has new words: the ones going out go on until WhatsApp passes these, or they are given up. */
  | { readonly check: "new_words"; readonly step: string; readonly standing: WordingStanding }
  /** A call with no kind to go by: none was chosen, or it is not there. */
  | { readonly check: "no_kind"; readonly step: string }
  /** A step asks after an answer, or a choice, that its call's kind does not find out. */
  | {
      readonly check: "answer_gone";
      readonly step: string;
      readonly call: string;
      readonly answer: string;
      readonly choice: string | null;
    }
  /** It has a call, and none is placed here yet: whoever came to it would wait for nothing. */
  | { readonly check: "calls_off" }
  | ({ readonly check: "untrue" } & Untrue)
  /** The words ops wrote for a step may not go out as they stand (./flow-words.ts). */
  | ({ readonly check: "words" } & WordProblem)
  /** Anything else that stops it being walked, for whoever mends it. */
  | { readonly check: "whole"; readonly problem: string };

interface CheckedAgainst {
  readonly locks: StepLocks | null;
  /** Whether ops made it: what starts it may change, so what each start brings is asked. */
  readonly made: boolean;
  readonly valueOf: (link: SettingLink) => number | null;
  /** The messages WhatsApp has approved, and those that go only with a yes to launches, by template. */
  readonly approved: ReadonlySet<string>;
  readonly launches: ReadonlySet<string>;
  /** Where the new words WhatsApp has not passed stand, by template. */
  readonly standings: ReadonlyMap<string, WordingStanding>;
  /** The calls whose new words no one has approved, by step. */
  readonly callsToApprove: ReadonlySet<string>;
  /** Whether calls are placed at all. */
  readonly callsOn: boolean;
  readonly kinds: KindsNow;
  /** The times the words going out name, in either language, by template. */
  readonly times: ReadonlyMap<string, readonly TimeSaid[]>;
  /** The version in force; null where there is none, or it cannot be read. */
  readonly was: FlowDefinition | null;
}

type Branch = Extract<FlowStep, { kind: "branch" }>;
/** A step come to, and whether the way there asked for a yes to launches. */
interface Come {
  readonly id: string;
  readonly agreed: boolean;
}

/** Where a branch leads, each path with what it says of the yes: its own question, or a "no" asked before it. */
function pathsFrom({ paths, otherwise }: Branch, agreed: boolean): Come[] {
  let known = agreed;
  const led = paths.map(({ when, next }): Come => {
    const come = {
      id: next,
      agreed: known || when.every((each) => "fact" in each && each.fact === "agreed_to_launches"),
    };
    known ||= when.some((each) => "not" in each && each.not === "agreed_to_launches");
    return come;
  });
  return [...led, { id: otherwise, agreed: known }];
}

const nextOf = (step: FlowStep, agreed: boolean): Come[] =>
  step.kind === "branch" ? pathsFrom(step, agreed) : followsOf(step).map((id) => ({ id, agreed }));

/** The steps some way leads to without a yes to launches asked for on it. */
function reachedUnasked(flow: FlowDefinition): ReadonlySet<string> {
  const steps = new Map(flow.steps.map((step) => [step.id, step]));
  const left: Come[] = [
    ...flow.steps.slice(0, 1).map(({ id }) => ({ id, agreed: false })),
    ...fallsOf(flow).flatMap((fall) =>
      "next" in fall ? [{ id: fall.next, agreed: fall.happens === "agreed_to_launches" }] : [],
    ),
    ...(flow.asides ?? []).map(({ next }) => ({ id: next, agreed: false })),
  ];
  const seen = new Set<string>();
  const unasked = new Set<string>();
  for (let come = left.pop(); come !== undefined; come = left.pop()) {
    const { id, agreed } = come;
    const step = steps.get(id);
    if (step === undefined || seen.has(`${id} ${String(agreed)}`)) continue;
    seen.add(`${id} ${String(agreed)}`);
    if (!agreed) unasked.add(id);
    left.push(...nextOf(step, agreed));
  }
  return unasked;
}

const isEmpty = ({ steps }: FlowDefinition): boolean =>
  !steps.some(({ kind }) => kind === "message" || kind === "call");

/** Why a draft may not be published; empty where it may. A message switched off is asked for no consent, approval or new words. */
export function publishFaults(flow: FlowDefinition, against: CheckedAgainst): PublishFault[] {
  const { locks, made, valueOf, approved, launches, standings, callsToApprove, callsOn, kinds, times, was } = against;
  const unasked = reachedUnasked(flow);
  const sent = flow.steps.filter((step) => step.kind === "message" && step.off !== true);
  const told = (has: (template: string, id: string) => boolean): string[] =>
    sent.flatMap((step) => (step.kind === "message" && has(step.template, step.id) ? [step.id] : []));
  const calls = flow.steps.filter((step) => step.kind === "call" && step.off !== true);
  const nowhere = nowhereIn(flow);
  const unreached = unreachedIn(flow);
  // What a step out of reach reads is not before it: that is told of once every step is reached.
  const whole = nowhere.length + unreached.length > 0 ? [] : publishProblems(flow, locks);
  const kindless = new Set(kindlessIn({ steps: calls }, kinds));
  const lost = lostAnswersIn(flow);
  const isToldElse = new Set(lost.map(({ problem }) => problem));
  return [
    ...(made && isEmpty(flow) ? [{ check: "empty" as const }] : []),
    ...[...(made ? daylessIn(flow) : []), ...endlessIn(flow, made)].map((step) => ({ check: "day" as const, step })),
    ...swappedWaits(flow, valueOf).map((swapped) => ({ check: "waits" as const, ...swapped })),
    ...nowhere.map(({ of, id }) => ({ check: "nowhere" as const, of, id })),
    ...unreached.map((step) => ({ check: "unreached" as const, step })),
    ...told((template, id) => launches.has(template) && unasked.has(id)).map((step) => ({
      check: "launches" as const,
      step,
    })),
    ...told((template) => !approved.has(template)).map((step) => ({ check: "approved" as const, step })),
    ...sent.flatMap((step) => {
      const standing = step.kind === "message" ? standings.get(step.template) : undefined;
      return standing === undefined ? [] : [{ check: "new_words" as const, step: step.id, standing }];
    }),
    ...calls
      .filter(({ id }) => callsToApprove.has(id))
      .map(({ id }) => ({ check: "new_words" as const, step: id, standing: "draft" as const })),
    ...[...kindless].map((step) => ({ check: "no_kind" as const, step })),
    // Once it has a kind, that says what may be asked after it.
    ...lost
      .filter(({ call }) => !kindless.has(call))
      .map(({ problem: _, ...gone }) => ({ check: "answer_gone" as const, ...gone })),
    ...(calls.length > 0 && !callsOn ? [{ check: "calls_off" as const }] : []),
    ...untrueIn(was, flow, times).map((untrue) => ({ check: "untrue" as const, ...untrue })),
    ...whole.filter((problem) => !isToldElse.has(problem)).map((problem) => ({ check: "whole" as const, problem })),
    ...neverRungIn(flow, callTimesNow(valueOf), valueOf).map((id) => ({
      check: "whole" as const,
      problem: `${id} is never within the call hours`,
    })),
  ];
}
