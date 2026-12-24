// What a call finds out, as its boxes hold each answer (./CallFinds.tsx): a name, a type and, for one of a list, its
// choices with commas between; and how late the call may go, in words.

import { isSame } from "@rules/policy/call-words.ts";
import type { Failure } from "@maneman/web-kit/refusal";
import type { Ask } from "@rules/policy/flow-asks.ts";
import type { Length } from "@rules/policy/flows.ts";
import { callSaid as copy } from "../content/call-said.ts";
import { steps } from "../content/flows.ts";
import type { CallWords } from "./call-said.ts";

export interface AskTyped {
  readonly name: string;
  readonly type: Ask["type"];
  /** Kept while another type is chosen, so that choosing the list again finds them. */
  readonly choices: string;
}

export const NEW_ASK: AskTyped = { name: "", type: "yes_no", choices: "" };

export const typedOf = (ask: Ask): AskTyped => ({
  name: ask.name,
  type: ask.type,
  choices: ask.type === "one_of" ? ask.options.join(", ") : "",
});

const choicesOf = (typed: string): string[] =>
  typed
    .split(",")
    .map((choice) => choice.trim())
    .filter((choice) => choice !== "");

/** What an answer may be, in words: its type, or the choices of a list. */
export const saysType = (ask: Ask): string =>
  ask.type === "one_of" ? ask.options.join(", ") : (copy.finds.types.find(([type]) => type === ask.type)?.[1] ?? "");

/** The box that keeps an answer from being kept; null where none does. */
export function missingIn({ name, type, choices }: AskTyped): "name" | "choices" | null {
  if (name.trim() === "") return "name";
  return type === "one_of" && choicesOf(choices).length < 2 ? "choices" : null;
}

/** How often it is tried, as its two boxes hold it. */
export interface TriesTyped {
  readonly most: string;
  readonly apart: string;
}
export const MOST_APART = 72;
/** A whole number from 1 to the most it may be; null for anything else typed. */
export const within = (typed: string, most: number): number | null =>
  /^\d{1,3}$/.test(typed.trim()) && Number(typed) >= 1 && Number(typed) <= most ? Number(typed) : null;

/** A refusal of one answer by the box it names, as `missingIn` does: "asks.1.choices.price" is "choices.price". */
export const inItsBox = <Refused extends Failure>(refused: Refused): Refused => ({
  ...refused,
  fields: refused.fields?.map((field) => field.replace(/^asks\.\d+\./, "")),
});

/** The answer as it is kept. A branch asks after it by its key, so that stays as its name changes. */
export function askOf({ name, type, choices }: AskTyped, key: string): Ask {
  const said = { key, name: name.trim() };
  return type === "one_of" ? { ...said, type, options: choicesOf(choices) } : { ...said, type };
}

/**
 * A key of its own for a new answer, from its name: "Day that suits" is "day_that_suits". `used` has the answers taken
 * out since, which a branch may still read: one of the same name and type is that answer again, and has its key back.
 */
export function keyFor({ name, type }: AskTyped, asks: readonly Ask[], used: readonly Ask[]): string {
  const now = new Set(asks.map(({ key }) => key));
  const again = used.findLast((ask) => !now.has(ask.key) && ask.type === type && isSame(ask.name, name));
  if (again !== undefined) return again.key;
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  const own = words === "" ? "answer" : words;
  const taken = new Set([...used.map(({ key }) => key), ...now]);
  let key = own;
  for (let nth = 2; taken.has(key); nth += 1) key = `${own}_${String(nth)}`;
  return key;
}

const amountOf = (many: number, unit: keyof typeof steps.units): string =>
  `${String(many)} ${steps.units[unit][many === 1 ? 0 : 1]}`;

/** "Up to 4 hours later". A day of it is 24 hours, as the engine counts it (`overAt`, src/policy/flow-times.ts). */
export function saysLate(longest: Length): string {
  const [unit, many] = Object.entries(longest)[0] as [keyof typeof steps.units, Length[keyof Length]];
  if (typeof many !== "number") return copy.late.set;
  const days = { days: many, hours: many / 24, minutes: null }[unit];
  if (days === null || !Number.isInteger(days)) return copy.late.value(amountOf(many, unit));
  return days === 1 ? copy.late.day : copy.late.value(amountOf(days, "days"));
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

/** What both languages of a call share, each as it reads: what it finds out, how late it may go and its tries. */
export const SHARED: readonly Part[] = [
  {
    title: copy.finds.title,
    lines: ({ asks }) =>
      asks.length === 0 ? [copy.finds.nothing] : asks.map((ask) => `${ask.name}: ${saysType(ask)}`),
    areAnswers: ({ asks }) => asks.length > 0,
  },
  { title: copy.late.label, lines: ({ longest }) => [saysLate(longest)] },
  { title: copy.tries.label, lines: ({ tries, hours_apart: apart }) => [copy.tries.value(tries, apart)] },
];
