// The readable copy's part for the patch a client wears that we did not supply (./my-data.ts;
// docs/decisions/0407-the-patch-they-wear.md).

import { day, named, text, time, type Part } from "./my-data-fields.ts";
import { PATCH_NAMES } from "./patch-kinds.ts";

export const CURRENT_PATCH_PART: Part = {
  title: "The hair patch you wear",
  fields: {
    brand: text("Brand"),
    kind: named("Type", PATCH_NAMES),
    fitted_month: text("Month it was fitted"),
    ends_month: text("Month it is due to be replaced"),
    last_service_date: day("Last serviced elsewhere"),
    calls_stopped_at: time("You asked us not to call about it"),
    recorded_at: time("Recorded"),
    answered_at: time("You answered our questions about it"),
    replaced_at: time("Replaced by the next"),
  },
};
