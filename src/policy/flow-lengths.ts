// The lengths a flow's steps hold (./flows.ts), and the settings they link to: what each stands at, and the waits those
// settings put out of order.

import { inDaytime } from "./flow-daytime.ts";
import {
  conditionsOf,
  reachedFrom,
  type FlowDefinition,
  type FlowStep,
  type Length,
  type SettingAmount,
} from "./flows.ts";

/** The lengths a step holds: how long it waits, how late it may go, how long since. */
function lengthsOf(step: FlowStep): Length[] {
  const asked = conditionsOf(step).flatMap((each) => ("within" in each ? [each.within] : []));
  switch (step.kind) {
    case "message":
      return typeof step.late === "object" ? [step.late, ...asked] : asked;
    case "call":
      return [step.longest];
    case "wait": {
      const length = "events" in step.until ? step.until.longest : step.until.by;
      return length === null ? [] : [length];
    }
    case "branch":
      return asked;
    case "end":
      return [];
  }
}

/** A length that is a setting's: its name, and the figure of it where it holds several. */
export type SettingLink = Omit<SettingAmount, "plus">;

/** The number an amount stands at: its own, or its setting's with what is added; null where that names none. */
export function amountNow(
  amount: number | SettingAmount,
  valueOf: (link: SettingLink) => number | null,
): number | null {
  if (typeof amount === "number") return amount;
  const { plus = 0, ...link } = amount;
  const value = valueOf(link);
  return value === null ? null : value + plus;
}

/** Every setting a flow's lengths link to, in the order of its steps. */
export const linksOf = ({ steps }: FlowDefinition): SettingLink[] =>
  steps
    .flatMap(lengthsOf)
    .flatMap((length): (number | SettingAmount)[] => Object.values(length))
    .flatMap((amount) => {
      if (typeof amount === "number") return [];
      const { plus: _, ...link } = amount;
      return [link];
    });

const minutesOf = (at: string): number => Number(at.slice(0, 2)) * 60 + Number(at.slice(3));

/**
 * When a wait for a time ends: what it counts from, in days or in minutes, and how many minutes after that; null for any
 * other. One in days is taken from the start of its moment's day.
 */
function timeOf(step: FlowStep, valueOf: (link: SettingLink) => number | null) {
  if (step.kind !== "wait" || "events" in step.until) return null;
  const { until } = step;
  const moment = "before" in until ? until.before : until.after;
  const [by] = Object.entries(until.by);
  if (by === undefined) return null;
  const [unit, amount] = by;
  const given = amountNow(amount, valueOf);
  if (given === null) return null;
  const from = typeof moment === "object" ? `step ${moment.step}` : moment;
  const length = given * { days: 24 * 60, hours: 60, minutes: 1 }[unit as "days" | "hours" | "minutes"];
  const time = unit === "days" && until.at !== undefined ? minutesOf(inDaytime(until.at)) : 0;
  const at = ("before" in until ? -length : length) + time;
  return { counts: `${unit === "days" ? "days" : "minutes"} from ${from}`, at };
}

/** Two waits out of order, by their steps' IDs: `step` stands first in the flow, and ends after `before`. */
export interface Swapped {
  readonly step: string;
  readonly before: string;
}

/**
 * The waits that end after one that follows them, with the settings as they stand: what is sent after the later one is
 * late from the start. Only waits from one moment are held against each other, and days never against hours or minutes.
 */
export function swappedWaits(
  { steps: list }: FlowDefinition,
  valueOf: (link: SettingLink) => number | null,
): Swapped[] {
  const steps = new Map(list.map((step) => [step.id, step]));
  return list.flatMap((earlier) => {
    const first = timeOf(earlier, valueOf);
    if (first === null) return [];
    const after = reachedFrom(steps, earlier.id);
    return list.flatMap((later) => {
      const then = after.has(later.id) ? timeOf(later, valueOf) : null;
      const early = then !== null && then.counts === first.counts && then.at < first.at;
      return early ? [{ step: earlier.id, before: later.id }] : [];
    });
  });
}

/** Two waits out of order, in words for whoever mends them. */
export const swappedWords = ({ step, before }: Swapped): string => `${before} comes before ${step}, which it follows`;
