// The readable copy's part for the patch a client wears that we did not supply (./my-data.ts;
// docs/decisions/0407-the-patch-they-wear.md).

import { named, text, time, type Part } from "./my-data-fields.ts";
import { PATCH_NAMES } from "./patch-kinds.ts";

export const CURRENT_PATCH_PART: Part = {
  title: "The hair patch you wear",
  fields: {
    kind: named("Type", PATCH_NAMES),
    fitted_month: text("Month it was fitted"),
    ends_month: text("Month it ends"),
    calls_stopped_at: time("You asked us not to call about it"),
    recorded_at: time("Recorded"),
    replaced_at: time("Replaced by the next"),
  },
};
