// Why ops decided what they did about a client: a piece's failure, and a no-show's ruling.
//
// The console asked for a reason wherever the prompts do, but only the browser
// insisted, so a grant of credits could be approved, and a client charged, with
// no reason at all. Every route below now refuses such a decision itself.
//
// The reason is kept with the decision, beside who made it. It is not written
// to the audit log, which holds IDs, counts and codes only and can never be
// blanked when the client is erased (docs/decisions/0031-access-and-audit.md);
// the log's entry names the decision, and the decision holds its reason.

import { isOneOf } from "../lib/one-of.ts";

/**
 * Which decisions need a reason, queue by queue. Everything that charges or
 * refuses the client does; confirming a number change or erasing an account
 * does only what the client asked for. A held referral reward released takes
 * none, as the redesign draws it: the hold's signals already say why it was
 * held. One kept held does (docs/decisions/0333-the-last-screens-as-drawn.md).
 */
const NEEDS_A_REASON = {
  referral: ["reject"],
  no_show: ["charged", "waived"],
  // A disputed charge, refunded or upheld.
  no_show_dispute: ["refunded", "upheld"],
  number_change: ["reject"],
  deletion: ["reject"],
} as const;

type ReasonedQueue = keyof typeof NEEDS_A_REASON;

/** The longest reason kept: a sentence or two, not a case file. */
export const REASON_MAX_CHARS = 300;

export const needsReason = (queue: ReasonedQueue, decision: string): boolean =>
  isOneOf(NEEDS_A_REASON[queue], decision);

/**
 * How long the client's profile shows ops' decision on a change of number, or their rejection of a request to delete
 * the account, with its reason. PLACEHOLDER.
 */
export const DECISION_SHOWN_DAYS = 30;
