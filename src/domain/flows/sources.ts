// What the jobs run of the timed flows, all of it: for placing someone at a wait (./placing.ts) and for the looks that
// follow a flow whole (./moving.ts).

import { AFTER_DEMO, AFTER_FIT, FIT_NUDGES, INVITE, REVIEW } from "./after-visit.ts";
import { CREDITS_ENDING } from "./credits-ending.ts";
import { NEXT_SERVICE } from "./next-service.ts";
import { OWN_PATCH_CARE, OWN_PATCH_NUDGE } from "./own-patch.ts";
import type { Source } from "./pass.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "./visit-day.ts";

export const TIMED_SOURCES: readonly Source[] = [
  EVENING_BEFORE,
  TWO_HOURS_BEFORE,
  AFTER_DEMO,
  FIT_NUDGES,
  AFTER_FIT,
  REVIEW,
  INVITE,
  NEXT_SERVICE,
  CREDITS_ENDING,
  OWN_PATCH_CARE,
  OWN_PATCH_NUDGE,
];
