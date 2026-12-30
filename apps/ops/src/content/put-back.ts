// What an Undo that could not put a thing back says. In a file of its own, as the console's first page has no use for it.

import { FAILED, NOT_PERMITTED, OFFLINE } from "./common.ts";

const NOT_BACK = "It can’t be put back now.";
/** Why an Undo did not put back what was taken off, after the thing's name (../lib/put-back.ts). */
export const PUT_BACK = {
  not_found: NOT_BACK,
  not_changeable: NOT_BACK,
  invalid_request: NOT_BACK,
  not_permitted: NOT_PERMITTED,
  offline: OFFLINE,
  // A second try is safe, as one that is back already stays as it is.
  unconfirmed: "We couldn’t confirm that went through.",
  unknown: FAILED,
} as const;
