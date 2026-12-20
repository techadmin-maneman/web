// The patch a person wears that we did not supply, on their page and as a contact with a lead is logged
// (docs/decisions/0407-the-patch-they-wear.md).

import { PATCH_NAMES } from "@rules/config/patch-kinds.ts";
import { changed, FAILED, NOT_PERMITTED, OFFLINE } from "./common.ts";

export const currentPatch = {
  title: "Current hair patch",
  none: "Not recorded yet.",
  change: "Change",
  kind: "Type",
  choose: "Choose",
  kinds: PATCH_NAMES,
  fitted: "Fitted",
  ends: "Ends",
  notKnown: "Not known",
  call: "Call on",
  /** In the place of the day of the call. */
  stopped: "Asked us not to",
  stop: "They asked us not to call about it",
  save: "Save",
  saving: "Saving…",
  saved: "Current hair patch saved.",
  errors: {
    not_permitted: NOT_PERMITTED,
    kind: "Choose a type.",
    fitted_month: "Pick a month.",
    ends_month: "It can’t end before it was fitted.",
    /** Either month, only part typed. */
    part: "Pick a month.",
    not_found: changed("We’ve fitted them since, or they’re gone."),
    offline: OFFLINE,
    unknown: FAILED,
  },
};
