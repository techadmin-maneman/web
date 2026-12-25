// What a call's kind comes to on its flow's page, in words: whether it has one, what the branches ask that it does not
// find out, whether its calls wait, and what it finds out since the flow was published
// (docs/decisions/0461-what-a-call-is-told.md).

import type { CallStep } from "@rules/policy/flow-words.ts";
import { callSaid } from "../content/call-said.ts";
import type { CallStanding } from "./call-said.ts";
import { saysLength, type Kinds } from "./finds.ts";
import type { FlowView } from "./flow-view.ts";
import { goneName } from "./branch-reads.ts";
import { kindName } from "./publish-words.ts";

const { notes } = callSaid.kind;

export const kindOf = (kinds: Kinds, id: string | undefined): Kinds[number] | undefined =>
  kinds.find((kind) => kind.id === id);

interface KindNote {
  readonly tone: "warning" | "info";
  readonly words: string;
  /** Whether it leads to where a kind is approved. */
  readonly leads?: boolean;
}

/** One lost, by its name. */
const lostNamed = (flow: FlowView, { answer, choice }: FlowView["lost"][number]) => ({
  answer: goneName(flow, answer) ?? answer,
  choice,
});

/** That a call has no kind, or that there is none to give it. */
const saysNoKind = ({ call_kinds: kinds }: FlowView): string =>
  kinds.length > 0 ? notes.none : `${callSaid.kind.unapproved}.`;

/** What is said over a call's kind: what holds the flow back, for whoever may put it right, then whether calls wait. */
export function kindNotes(
  flow: FlowView,
  step: Pick<CallStep, "id" | "call_kind" | "longest">,
  { call, mayChange }: { readonly call: CallStanding | null; readonly mayChange: boolean },
): KindNote[] {
  const kind = kindOf(flow.call_kinds, step.call_kind);
  if (kind === undefined) {
    if (!mayChange) return [];
    return [{ tone: "warning", words: saysNoKind(flow), ...(flow.call_kinds.length === 0 && { leads: true }) }];
  }
  const gone = flow.lost.filter(({ call: asked }) => asked === step.id);
  const had = kindOf(flow.call_kinds, call?.going?.words.call_kind);
  const findsAll = gone.every(({ answer, choice }) =>
    had?.finds.some(
      (ask) => ask.key === answer && (choice === null || (ask.type === "one_of" && ask.options.includes(choice))),
    ),
  );
  const before = had !== undefined && had.id !== kind.id && findsAll ? had.name : null;
  const names = [
    ...new Map(gone.map((each) => [`${each.answer} ${each.choice ?? ""}`, lostNamed(flow, each)])).values(),
  ];
  const branches = new Set(gone.map(({ step: branch }) => branch)).size;
  return [
    ...(mayChange && names.length > 0
      ? [{ tone: "warning", words: notes.lost(kind.name, names, branches, before) } as const]
      : []),
    ...(kind.waits ? [{ tone: "info", words: notes.waits(kind.name, saysLength(step.longest)) } as const] : []),
  ];
}

/** Said over a branch's rows of what it asks that its calls do not find out; null where they find out all of it. */
export function lostNote(flow: FlowView, branch: string): string | null {
  const gone = flow.lost.filter(({ step }) => step === branch);
  const says = [...new Set(gone.map(({ call }) => call))].map((call) => {
    const names = gone.filter((each) => each.call === call).map((each) => lostNamed(flow, each));
    const kind = kindName(flow, call);
    return kind === null ? saysNoKind(flow) : notes.lostHere(kind, names);
  });
  return says.length === 0 ? null : [...new Set(says)].join(" ");
}

/** The answers a call of a kind brings back that the flow, as it was published with that kind, knew nothing of. */
export function newAnswers(flow: FlowView, step: string, kind: string | undefined): ReadonlySet<string> {
  const inForce = flow.versions.find(({ version }) => version === flow.version)?.definition ?? null;
  const live = inForce?.steps.find(({ id }) => id === step);
  if (kind === undefined || live?.kind !== "call" || live.call_kind !== kind) return new Set();
  const had = new Set(live.asks.map(({ key }) => key));
  const finds = kindOf(flow.call_kinds, kind)?.finds ?? [];
  return new Set(finds.map(({ key }) => key).filter((key) => !had.has(key)));
}
