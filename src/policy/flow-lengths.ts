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

/** The settings a flow's length may stand at: those the engine reads with each pass (../domain/flows/timed.ts). */
const LINKED_SETTINGS = ["booking_days", "check_in_days", "credit_reminder_days", "own_patch_nudge_days"] as const;
export type LinkedSetting = (typeof LINKED_SETTINGS)[number];
export const isLinkedSetting = (name: string): name is LinkedSetting =>
  (LINKED_SETTINGS as readonly string[]).includes(name);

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
export const linksOf = (flow: FlowDefinition): SettingLink[] => linkedIn(flow).map(({ plus: _, ...link }) => link);

/** Each length of a flow that is a setting's, as it is written, with what is added to it. */
export const linkedIn = ({ steps }: FlowDefinition): SettingAmount[] =>
  steps
    .flatMap(lengthsOf)
    .flatMap((length): (number | SettingAmount)[] => Object.values(length))
    .flatMap((amount) => (typeof amount === "number" ? [] : [amount]));

const minutesOf = (at: string): number => Number(at.slice(0, 2)) * 60 + Number(at.slice(3));

/** A length in minutes, a day as its 24 hours; null where it is a setting's that names none. */
export function inMinutes(length: Length, valueOf: (link: SettingLink) => number | null): number | null {
  const of = (amount: number | SettingAmount, each: number): number | null => {
    const now = amountNow(amount, valueOf);
    return now === null ? null : now * each;
  };
  if ("days" in length) return of(length.days, 1440);
  return "hours" in length ? of(length.hours, 60) : of(length.minutes, 1);
}

/** When a wait for a time ends: what it counts from, and how many minutes after it; null for any other. */
function timeOf(step: FlowStep, valueOf: (link: SettingLink) => number | null) {
  if (step.kind !== "wait" || "events" in step.until) return null;
  const { until } = step;
  const moment = "before" in until ? until.before : until.after;
  const length = inMinutes(until.by, valueOf);
  if (length === null) return null;
  const isTimed = "days" in until.by && until.at !== undefined;
  return {
    counts: typeof moment === "object" ? `step ${moment.step}` : moment,
    inDays: "days" in until.by,
    isTimed,
    at: ("before" in until ? -length : length) + (isTimed ? minutesOf(inDaytime(until.at ?? "")) : 0),
  };
}

/**
 * How many minutes after one wait another ends, a day as its 24 hours; null where nothing says: they count from two
 * moments, or one ends at a time of day and the other hours after a moment whose own time nobody knows here.
 */
export function minutesAfter(
  wait: FlowStep,
  other: FlowStep,
  valueOf: (link: SettingLink) => number | null,
): number | null {
  const [its, from] = [timeOf(wait, valueOf), timeOf(other, valueOf)];
  if (its === null || its.counts !== from?.counts) return null;
  if (its.inDays !== from.inDays && (its.isTimed || from.isTimed)) return null;
  return its.at - from.at;
}

/** Two waits out of order, by their steps' IDs: `step` stands first in the flow, and ends after `before`. */
export interface Swapped {
  readonly step: string;
  readonly before: string;
}

/**
 * The waits that end after one that follows them, with the settings as they stand: what is sent after the later one is
 * late from the start. Only waits from one moment are held against each other, a day as its 24 hours.
 */
export function swappedWaits(
  { steps: list }: FlowDefinition,
  valueOf: (link: SettingLink) => number | null,
): Swapped[] {
  const steps = new Map(list.map((step) => [step.id, step]));
  return list.flatMap((earlier) => {
    if (earlier.kind !== "wait") return [];
    const after = reachedFrom(steps, earlier.id);
    return list.flatMap((later) => {
      const minutes = after.has(later.id) ? minutesAfter(later, earlier, valueOf) : null;
      return minutes !== null && minutes < 0 ? [{ step: earlier.id, before: later.id }] : [];
    });
  });
}

/** Two waits out of order, in words for whoever mends them. */
export const swappedWords = ({ step, before }: Swapped): string => `${before} comes before ${step}, which it follows`;
