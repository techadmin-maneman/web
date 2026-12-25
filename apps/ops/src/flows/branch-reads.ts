// What a branch reads of the messages and calls before it, which gives it its name and its paths theirs: whether a message
// went, whether they replied, how a call ended, or what was said on it. Null for one that asks anything else.

import type { FlowStep } from "@rules/policy/flows.ts";
import type { FlowRead } from "./step-words.ts";

type Of<Kind extends FlowStep["kind"]> = Extract<FlowStep, { kind: Kind }>;
type Branch = Of<"branch">;
type Condition = Branch["paths"][number]["when"][number];

export type Reads =
  | { readonly kind: "went" | "replied" | "ended" | "said" }
  /** One answer alone, which may be that of several calls that each ask it. */
  | { readonly kind: "answer"; readonly name: string };

const WENT: ReadonlySet<string> = new Set(["sent", "not_sent"]);

type Read = Pick<FlowRead, "definition" | "call_kinds"> & {
  readonly versions?: readonly { readonly definition: Pick<FlowRead["definition"], "steps"> | null }[];
};

/**
 * What an answer its call no longer finds out was called: by its key, as a kind that has it says, or else as a version of
 * the flow did; null where none has.
 */
export const goneName = (
  { call_kinds: kinds = [], versions = [] }: Pick<Read, "call_kinds" | "versions">,
  answer: string,
): string | null =>
  [
    ...kinds.flatMap(({ finds }) => finds),
    ...versions.flatMap(({ definition }) =>
      (definition?.steps ?? []).flatMap((step) => (step.kind === "call" ? step.asks : [])),
    ),
  ].find(({ key }) => key === answer)?.name ?? null;

/** What a call's question is called, one its kind no longer has too; null where it is not known. */
export function askedName(flow: Read, asked: { step: string; answer: string }): string | null {
  const call = flow.definition.steps.find(({ id }) => id === asked.step);
  if (call?.kind !== "call") return null;
  return call.asks.find(({ key }) => key === asked.answer)?.name ?? goneName(flow, asked.answer);
}

function readsOne(flow: Read, asked: Condition): Reads | null {
  if ("answer" in asked) {
    const name = askedName(flow, asked);
    return name === null ? null : { kind: "answer", name };
  }
  if (!("result" in asked)) return null;
  if (asked.result === "replied") return { kind: "replied" };
  if (WENT.has(asked.result)) return { kind: "went" };
  return flow.definition.steps.some(({ id, kind }) => id === asked.step && kind === "call") ? { kind: "ended" } : null;
}

const isSame = (one: Reads, other: Reads): boolean =>
  one.kind === other.kind && (one.kind !== "answer" || other.kind !== "answer" || one.name === other.name);

export function readsOf(flow: Read, { paths }: Branch): Reads | null {
  const all = paths.flatMap(({ when }) => when.map((asked) => readsOne(flow, asked)));
  const [first] = all;
  if (first === undefined || first === null) return null;
  if (all.every((each) => each !== null && isSame(each, first))) return first;
  // A message that went or not is nothing they said.
  return all.every((each) => each !== null && each.kind !== "went") ? { kind: "said" } : null;
}

/** What everyone else is, where one path alone leaves a single thing for them to be; null where it does not. */
export function restOf(
  reads: Reads,
  { paths }: Branch,
): "went" | "didnt_go" | "yes_or_unknown" | "no_or_unknown" | null {
  const [only, ...others] = paths;
  const asked = only?.when[0];
  if (asked === undefined || others.length > 0) return null;
  if (reads.kind === "went" && "result" in asked && only?.when.length === 1)
    return asked.result === "sent" ? "didnt_go" : "went";
  if (reads.kind !== "answer" || !only?.when.every((each) => "is" in each && "is" in asked && each.is === asked.is))
    return null;
  if (!("is" in asked) || typeof asked.is !== "boolean") return null;
  return asked.is ? "no_or_unknown" : "yes_or_unknown";
}

/**
 * What a branch may read of the steps before it, the nearest first: how each message and call went, and each answer a call
 * is to find out, a yes or no and each choice of a list by itself.
 */
export function readable(
  before: readonly FlowStep[],
  results: Readonly<Record<"message" | "call", readonly string[]>>,
) {
  return before.toReversed().flatMap((step): Condition[] => {
    if (step.kind !== "message" && step.kind !== "call") return [];
    const went = results[step.kind].map((result) => ({ step: step.id, result }));
    if (step.kind === "message") return went;
    const said = step.asks.flatMap((ask): Condition[] => {
      const its = { step: step.id, answer: ask.key };
      if (ask.type === "yes_no") return [true, false].map((is) => ({ ...its, is }));
      return ask.type === "one_of" ? ask.options.map((is) => ({ ...its, is })) : [{ ...its, known: true }];
    });
    return [...went, ...said];
  });
}
