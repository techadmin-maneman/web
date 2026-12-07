// What a technician may say of a request for items (docs/decisions/0378-tools-and-kits.md), as their app offers it and
// the console shows it.

export const REQUEST_REASONS = ["used_extra", "running_low", "spilled_or_broken", "other"] as const;
export type RequestReason = (typeof REQUEST_REASONS)[number];

/** Whether the reason means the kit holds less than its count says, so the technician gives what is left. */
export const asksWhatIsLeft = (reason: RequestReason): boolean =>
  reason === "used_extra" || reason === "spilled_or_broken";

/** A technician's words on a request, and ops' on declining one. */
export const MAX_REQUEST_NOTE = 200;

/** The most of one item one request or one delivery takes, in SKUs. */
export const MAX_SKUS_SENT = 999;
