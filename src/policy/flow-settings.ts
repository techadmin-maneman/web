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
