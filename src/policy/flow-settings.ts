// The waits that left Settings for the flow each belongs to, where ops now set them (docs/decisions/0439-the-flow-engine.md).
// What was last set is still read, by each version whose wait links to it, so none of them may be listed or set again.

import type { OpsSettingName } from "./ops-settings.ts";

/** Each such setting, and the flow that holds its waits. */
export const SET_IN_FLOWS = {
  move_proposal_hours: "moves",
  credit_reminder_days: "credits",
  check_in_days: "fit",
  own_patch_nudge_days: "own",
} as const satisfies Partial<Record<OpsSettingName, string>>;

export const isSetInFlow = (name: string): name is keyof typeof SET_IN_FLOWS => Object.hasOwn(SET_IN_FLOWS, name);

/** The figures that left a rule whose others stay. */
const FIGURES_IN_FLOWS: Partial<Record<string, readonly string[]>> = {
  booking_days: ["reminder_before_due"],
} satisfies Partial<Record<OpsSettingName, readonly string[]>>;

const isFigureInFlow = (name: string, key: string): boolean => FIGURES_IN_FLOWS[name]?.includes(key) ?? false;

/** A rule's figures, or what is said of each, without those a flow holds. */
export const outsideFlows = <Each>(name: string, figures: Readonly<Record<string, Each>>): Record<string, Each> =>
  Object.fromEntries(Object.entries(figures).filter(([key]) => !isFigureInFlow(name, key)));

/** The figures of a rule that a flow holds; none for most. */
export const insideFlows = <Each>(name: string, figures: Readonly<Record<string, Each>>): Record<string, Each> =>
  Object.fromEntries(Object.entries(figures).filter(([key]) => isFigureInFlow(name, key)));
