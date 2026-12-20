// The invite a person came with, on their page, and attaching one.

import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

export const clientInvite = {
  title: "Invite",
  erased: "Erased client",
  grant: "Reward",
  grants: {
    pending: "Given once this client is fitted",
    held: "Held for review",
    approved: "Given",
    granted: "Given",
    rejected: "Rejected",
    expired: "None: the invite lapsed",
    clawed_back: "Reversed: first fit refunded",
  },
  since: "Since",
  attachedBy: "Attached by",
  why: "Reason",
  none: "No invite.",
  /** For a friend who booked away from the invite's page; it opens the form in a drawer. */
  attach: "Attach an invite",
  form: {
    code: "Invite code",
    reason: "Reason",
    save: "Attach invite",
    saving: "Attaching…",
    errors: {
      not_permitted: NOT_PERMITTED,
      unknown_invite: "No invite with that code.",
      own_invite: "That’s their own invite.",
      invalid_request: "Enter the code and a reason.",
      not_found: "This client no longer exists.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  news: {
    attached: "Invite attached.",
    already_invited: "Already attached.",
  },
};
