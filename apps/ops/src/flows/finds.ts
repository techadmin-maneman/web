// The parts of a call besides what it says (./CallDrawer.tsx), in words: its kind, what that finds out, how late the call
// may go and how often it is tried.

import type { Ask } from "@rules/policy/flow-asks.ts";
import type { Length } from "@rules/policy/flows.ts";
import { callKinds } from "../content/call-kinds.ts";
import { callSaid as copy } from "../content/call-said.ts";
import { steps } from "../content/flows.ts";
import type { CallWords } from "./call-said.ts";
import type { Flow } from "./flow-view.ts";

/** The kinds a call may be of, as the flow is read with them. */
export type Kinds = Flow["call_kinds"];

/** Kinds by name alone. */
export type NamedKinds = readonly Pick<Kinds[number], "id" | "name">[];
/** Every kind words of a call may be of, by name: those of before may be of one retired since. */
export const kindsNamed = ({
  call_kinds: kinds,
  retired_kinds: retired,
}: Pick<Flow, "call_kinds" | "retired_kinds">): NamedKinds => [
  ...kinds,
  ...retired.map(({ id, name }) => ({ id, name: callKinds.library.retired(name) })),
];

/** What an answer may be, in words: its type, or the choices of a list. */
export const saysType = (ask: Ask): string =>
  ask.type === "one_of" ? ask.options.join(", ") : callKinds.types[ask.type];

/** How often it is tried, as its two boxes hold it. */
export interface TriesTyped {
  readonly most: string;
  readonly apart: string;
}
export const MOST_APART = 72;
/** A whole number from 1 to the most it may be; null for anything else typed. */
export const within = (typed: string, most: number): number | null =>
  /^\d{1,3}$/.test(typed.trim()) && Number(typed) >= 1 && Number(typed) <= most ? Number(typed) : null;

const amountOf = (many: number, unit: keyof typeof steps.units): string =>
  `${String(many)} ${steps.units[unit][many === 1 ? 0 : 1]}`;

/**
 * "4 hours", "a day"; null for a length that is a setting's. A day of it is 24 hours, as the engine counts it (`overAt`,
 * src/policy/flow-times.ts).
 */
export function saysLength(longest: Length): string | null {
  const [unit, many] = Object.entries(longest)[0] as [keyof typeof steps.units, Length[keyof Length]];
  if (typeof many !== "number") return null;
  const days = { days: many, hours: many / 24, minutes: null }[unit];
  if (days === null || !Number.isInteger(days)) return amountOf(many, unit);
  return days === 1 ? copy.late.day : amountOf(days, "days");
}

/** "Up to 4 hours later". */
export function saysLate(longest: Length): string {
  const length = saysLength(longest);
  return length === null ? copy.late.set : copy.late.value(length);
}

/** The lengths offered for how late a call may go, by how each reads. */
export const LATES: ReadonlyMap<string, Length> = new Map(
  ([{ hours: 4 }, { hours: 24 }, { hours: 48 }] satisfies Length[]).map((each) => [saysLate(each), each]),
);

interface Part {
  readonly title: string;
  /** One to a line, as the approval has them. */
  readonly lines: (words: CallWords) => readonly string[];
  /** Whether those are answers, each with a name of its own. */
  readonly areAnswers?: (words: CallWords) => boolean;
}

/** What both languages of a call share, each as it reads: its kind, what it finds out, how late it may go and its tries. */
export const sharedBy = (kinds: NamedKinds): readonly Part[] => [
  {
    title: copy.kind.label,
    lines: ({ call_kind: kind }) => [kinds.find(({ id }) => id === kind)?.name ?? copy.kind.none],
  },
  {
    title: copy.finds.title,
    lines: ({ asks }) =>
      asks.length === 0 ? [copy.finds.nothing] : asks.map((ask) => `${ask.name}: ${saysType(ask)}`),
    areAnswers: ({ asks }) => asks.length > 0,
  },
  { title: copy.late.label, lines: ({ longest }) => [saysLate(longest)] },
  { title: copy.tries.label, lines: ({ tries, hours_apart: apart }) => [copy.tries.value(tries, apart)] },
];
