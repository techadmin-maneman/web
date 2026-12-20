// The hair patch a person wears, on their page, and as a contact with a lead who wears another brand's is logged
// (docs/decisions/0407-the-patch-they-wear.md).

import { PATCH_NAMES } from "@rules/config/patch-kinds.ts";
import { changed, FAILED, NOT_PERMITTED, OFFLINE } from "./common.ts";

export const currentPatch = {
  title: "Hair patch",
  none: "None recorded.",
  mark: "Mark own hair patch",
  change: "Change",
  brand: "Brand",
  /** The brand of every one of ours. */
  ours: "Mane Man",
  kind: "Type",
  choose: "Choose",
  kinds: PATCH_NAMES,
  fitted: "Fitted",
  ends: "Replace due",
  lastService: "Last service",
  nextService: "Next due",
  /** Beneath the boxes, as they are filled in. */
  endsIn: (month: string) => `Replace due ${month}`,
  serviceOn: (day: string) => `next service due ${day}`,
  /** Where that is all there is to say. */
  serviceAlone: (day: string) => `Next service due ${day}`,
  leaveEmpty: "Leave a date empty if they don’t know it.",
  notKnown: "Not known",
  /** Of ours, where its fit recorded none. */
  notRecorded: "Not recorded",
  /** Before our first service of ours. */
  noneYet: "None yet",
  call: "Call on",
  /** In the place of the day of the call. */
  stopped: "Asked us not to",
  stop: "They asked us not to call about it",
  save: "Save",
  saving: "Saving…",
  saved: "Hair patch saved.",
  /** Beneath the boxes, as they are marked: whether the welcome goes. */
  welcome: {
    goes: "They’ll get the welcome message on WhatsApp, with a link to book.",
    no_consent: "They haven’t agreed to messages, so no welcome goes.",
  },
  welcomed: "Marked. The welcome message is on its way.",
  errors: {
    not_permitted: NOT_PERMITTED,
    kind: "Choose a type.",
    fitted_month: "Pick a month.",
    last_service_date: "Pick a day up to today.",
    not_found: changed("We’ve fitted them since, or they’re gone."),
    offline: OFFLINE,
    unknown: FAILED,
  },
};
