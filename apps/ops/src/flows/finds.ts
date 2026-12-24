// What a call finds out, as its boxes hold each answer (./CallFinds.tsx): a name, a type and, for one of a list, its
// choices with commas between; and how late the call may go, in words.

import type { Ask, Length } from "@rules/policy/flows.ts";
import { callSaid as copy } from "../content/call-said.ts";
import { steps } from "../content/flows.ts";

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

/** The answer as it is kept. A branch asks after it by its key, so that stays as its name changes. */
export function askOf({ name, type, choices }: AskTyped, key: string): Ask {
  const said = { key, name: name.trim() };
  return type === "one_of" ? { ...said, type, options: choicesOf(choices) } : { ...said, type };
}

/**
 * A key of its own for a new answer, from its name: "Day that suits" is "day_that_suits". `used` has those of answers
 * taken out since, which a branch may still read.
 */
export function keyFor(name: string, asks: readonly Ask[], used: readonly string[]): string {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  const own = words === "" ? "answer" : words;
  const taken = new Set([...used, ...asks.map(({ key }) => key)]);
  let key = own;
  for (let nth = 2; taken.has(key); nth += 1) key = `${own}_${String(nth)}`;
  return key;
}

/** "Up to 4 hours later". */
export function saysLate(longest: Length): string {
  const [unit, many] = Object.entries(longest)[0] as [keyof typeof steps.units, Length[keyof Length]];
  if (typeof many !== "number") return copy.late.set;
  if (unit === "days" && many === 1) return copy.late.day;
  const [one, several] = steps.units[unit];
  return copy.late.value(`${String(many)} ${many === 1 ? one : several}`);
}
