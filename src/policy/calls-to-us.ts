// What a call made to us comes to (docs/decisions/0470-calls-to-us.md).

import { CALL_RESULTS, HUNG_UP } from "./calls.ts";

export const RESULTS_TO_US = [...CALL_RESULTS, HUNG_UP] as const;
export type ResultToUs = (typeof RESULTS_TO_US)[number];

/** Whether Care took a call to us that was passed to them. */
export const PASSED = ["taken", "missed"] as const;
export type Passed = (typeof PASSED)[number];
