// What each job runs of the timed flows (src/scheduled/cron.ts), for the tests that hold every one of them to a rule.

import { AFTER_DEMO, AFTER_FIT, FIT_NUDGES, INVITE, REVIEW } from "../../../src/domain/flows/after-visit.ts";
import { CREDITS_ENDING } from "../../../src/domain/flows/credits-ending.ts";
import { NEXT_SERVICE } from "../../../src/domain/flows/next-service.ts";
import { OWN_PATCH_CARE, OWN_PATCH_NUDGE } from "../../../src/domain/flows/own-patch.ts";
import type { Source } from "../../../src/domain/flows/pass.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";

/** Each source, with the event its runs start from. */
export const SOURCES: readonly (readonly [Source, string])[] = [
  [AFTER_DEMO, "demo_done"],
  [FIT_NUDGES, "demo_done"],
  [AFTER_FIT, "fit_done"],
  [REVIEW, "fit_done"],
  [INVITE, "service_done"],
  [OWN_PATCH_CARE, "own_patch_service_done"],
  [OWN_PATCH_NUDGE, "own_patch_marked"],
  [NEXT_SERVICE, "service_due"],
  [CREDITS_ENDING, "credits_ending"],
  [EVENING_BEFORE, "visit_booked"],
  [TWO_HOURS_BEFORE, "visit_booked"],
];
